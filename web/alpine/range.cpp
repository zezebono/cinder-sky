// Cinder Sky • an invented range. Elevations are above lake level in metres.
// Generate a periodic watershed first, carve two glacial basins and a pass,
// then let sediment move down the steepest cuts. No geographic source data.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
#include <cstdint>
#include <random>
using namespace std;
constexpr int N=2048,M=N-1;
constexpr float step=9, span=N*step;
static float map0[N*N];
static inline int at(int x,int z){return (x&M)+((z&M)<<11);}
static inline float wrap(float v){return v-nearbyintf(v/span)*span;}
static float sat(float x){return clamp(x,0.f,1.f);}
static float curve(float x){x=sat(x);return x*x*(3-2*x);}
static float mix(float a,float b,float t){return a+(b-a)*t;}
static uint32_t scramble(uint32_t h){
    h^=h>>16;h*=0x7feb352d;h^=h>>15;h*=0x846ca68b;return h^(h>>16);
}
static float noise(float x,float z,int k,int seed=9){
    x*=k/span;z*=k/span;
    int a=floorf(x),b=floorf(z);
    x-=a;z-=b;
    auto val=[&](int i,int j){
        int u=(a+i+8*k)%k,v=(b+j+8*k)%k;
        unsigned h=scramble(seed*1435u+u*5683u+v*14583451u);
        float dx=x-i,dz=z-j;
        if(h&4){float tmp=dx;dx=(dx+dz)*.707107f;dz=(tmp-dz)*.707107f;}
        return (h&1?-dx:dx)+(h&2?-dz:dz);
    };
    auto fade=[](float t){return t*t*t*(10+t*(6*t-15));};
    return mix(mix(val(0,0),val(1,0),fade(x)),mix(val(0,1),val(1,1),fade(x)),fade(z))*1.47f;
}
static float dome(float x,float z,float east,float north,float sx,float sz,float twist,float exponent){
    float a=wrap(x-east),b=wrap(z+north);
    float u=(a+twist*b)/sx,v=(b-twist*a)/sz;
    return powf(max(0.f,1-(u*u+v*v)),exponent);
}
float field(float x,float z){
    // Warp at several scales, before the larger ridges are uplifted.
    float wx=x+noise(x,z,7,3)*285+noise(x,z,19,71)*91+noise(x,z,60,73)*38+noise(x,z,193,27)*11;
    float wz=z+noise(x,z,9,80)*215+noise(x,z,22,57)*85+noise(x,z,51,72)*41+noise(x,z,176,65)*12;
    float r=0, amp=590, gain=1;
    for(int k=5;k<=1280;k*=2){
        float v=noise(wx,wz,k,k+495);
        float ridge=1-abs(v);ridge*=ridge;
        r+=amp*(ridge-.51f)*gain;
        gain=clamp(gain*ridge*1.5f,.25f,1.f);
        amp*=.555f;
    }
    float rolling=noise(wx,wz,4,351)*510+noise(wx,wz,8,75)*225+noise(wx,wz,17,15)*115;
    float peaks=0;
    peaks+=dome(wx,wz,-2220,4210,1480,2150,.33,.55)*812;
    peaks+=dome(wx,wz,-3300,4430,2030,2650,.62,1.13)*479;
    peaks+=dome(wx,wz,2640,2980,1320,1920,-.20,.82)*525;
    peaks+=dome(wx,wz,3270,5750,1590,1960,.36,.68)*937;
    peaks+=dome(wx,wz,-1530,8970,2570,1740,.32,.9)*1290;
    peaks+=dome(wx,wz,3900,9620,2240,2200,-.09,.92)*1000;
    peaks+=dome(wx,wz,450,11600,3400,2600,.1,1.04)*990;
    peaks+=dome(wx,wz,-3880,-3000,2100,1750,.4,.85)*1350;
    peaks+=dome(wx,wz,2150,-4100,2800,1940,-.4,.95)*1300;
    peaks+=dome(wx,wz,6980,707,1800,4100,-.12,1.2)*1190;
    peaks+=dome(wx,wz,-7280,5600,2350,3500,.23,.99)*920;
    float ridge=max(110.f,765+rolling+r)+peaks;
    float s=-wz;
    // The main valley broadens into a sinuous lake. The taper at each
    // end provides two shallow, stony river inlets.
    float meander=355*sin(s*.00109f+.4f)+215*sin(s*.00187f-.5f)-85;
    float basin=805+253*sin(s*.00145f-.38f)+143*sin(s*.00341f+.65f)+65*sin(s*.0052f);
    basin+=480*dome(wx,wz,820,3600,3100,1670,.10,1.3);
    float bank=abs(wx-meander)-basin;
    float trunc=max(-1750.f-s,s-4850);
    bank+=curve(trunc/880)*max(0.f,basin-90);
    bank+=max(0.f,trunc-1900)*.77;
    float distance=min(bank, (hypotf(wrap(wx-1030)*.81,wrap(wz+3890)) - 1010.f));
    distance=min(distance,hypotf(wrap(wx+3280)*.42,wrap(wz+870)) - 480.f);
    distance=min(distance,hypotf(wrap(wx-6080)*.59,wrap(wz+7480)) - 810.f);
    distance=min(distance,hypotf(wrap(wx+5190)*.65,wrap(wz+9950)) - 1150.f);
    // Forested spits of glacial till, at different distances from the two
    // flight starts. Lower-frequency warp than the surrounding granite.
    const float ox=mix(x,wx,.32f)+noise(x,z,62,8)*45+noise(x,z,177,16)*22;
    const float oz=mix(z,wz,.39f)+noise(x,z,75,75)*48;
    const float toe=hypotf((ox-917+(oz+1180)*.29f)*.80f,(oz+1180)*1.08f);
    const float fore=hypotf((ox+574)*.85f,oz+1810+(ox+510)*.83f);
    distance=max(distance,min(480-toe,300.f));
    distance=max(distance,min(195-fore,90.f));
    // Preserve a skyline notch in the light direction beyond the lake.
    float pass=curve((s-4300)/2100)*curve((12550-s)/2000)*curve((2200-abs(wx-.165f*s))/1720);
    ridge*=1-.51f*pass;
    distance=mix(3300.f,distance,curve((s+5660)/910)*curve((12640-s)/1120));
    float ease=clamp(.5f+noise(wx,wz,13,21),.06f,1.f);
    float surf=65*noise(wx,wz,30,421)+34*noise(wx,wz,73,234)+19*noise(wx,wz,160,97)+8*noise(wx,wz,371,23);
    float rough=16*noise(wx,wz,96,13)+8*noise(wx,wz,192,19)+4*noise(wx,wz,457,349)+1.85*noise(wx,wz,933,122);
    float shore=distance*(.178f+.12f*ease)+surf*.58f+rough;
    float base=mix(shore,ridge+surf+rough,curve((distance-68)/(1160+ease*1500)));
    base+=curve((436-toe)/422)*58;
    // Fresh scree fans over the lower contours and vertical fluting on
    // the steepest outcrops. Avoid making all slopes bare granite.
    float flute=abs(noise(wx*2, wz,55,27))-.28f;
    base+=curve((base-195)/520)*(flute*38+noise(wx,wz,167,88)*12);
    // Talus at the foot of the two strongest cliffs.
    base+=curve(distance/810)*(.47f*peaks)*curve((1390-distance)/580);
    float bars=dome(wx,wz,414,2020,230,442,.49,1.38)*158+dome(wx,wz,-716,2960,310,495,.22,1.6)*140;
    return max(-107.f,base+bars);
}
void erode(){
    mt19937 rng(483273);
    uniform_real_distribution<float> pos(0,N);
    // Distribute material locally without the single-pixel trenches caused
    // by a hard particle kernel. Keep fine crags on the steeper summits.
    for(int i=0;i<1090000;i++){
        float x=pos(rng),z=pos(rng),dx=0,dz=0,load=0,volume=1;
        if(map0[at(x,z)]<4)continue;
        for(int t=0;t<62;t++){
            int ix=floorf(x),iz=floorf(z);
            float u=x-ix,v=z-iz;
            float a=map0[at(ix,iz)],b=map0[at(ix+1,iz)],c=map0[at(ix,iz+1)],d=map0[at(ix+1,iz+1)];
            float h=mix(mix(a,b,u),mix(c,d,u),v);
            if(h<1)break;
            dx=dx*.59f-mix(b-a,d-c,v)*.24f;dz=dz*.59f-mix(c-a,d-b,u)*.24f;
            float inv=1/sqrtf(.00001f+dx*dx+dz*dz);
            dx*=inv;dz*=inv;x+=dx;z+=dz;
            int j=floorf(x),k=floorf(z);
            float hn=mix(mix(map0[at(j,k)],map0[at(j+1,k)],x-j),
                         mix(map0[at(j,k+1)],map0[at(j+1,k+1)],x-j),z-k);
            float drop=h-hn;
            float cap=volume*min(12.f,max(0.f,drop))*2.25f;
            float amount=drop<0?-min(-drop,load):(cap-load)*(load<cap?.13f:.31f);
            amount*=curve(h*.07f);
            load+=amount;
            int q=ix+(u>.5),r=iz+(v>.5);
            map0[at(q,r)]-=amount*.31f;
            for(int s:{-1,1}){
                map0[at(q+s,r)]-=amount*.1225f;
                map0[at(q,r+s)]-=amount*.1225f;
                map0[at(q+s,r-1)]-=amount*.05f;
                map0[at(q+s,r+1)]-=amount*.05f;
            }
            if(drop<-.15f&&load<.05f)break;
            volume*=.976f;
        }
    }
}
int main(){
    for(int i=0;i<N;i++)for(int j=0;j<N;j++)
        map0[i*N+j]=field((j+.5f-N/2)*step,(i+.5f-1408)*step);
    erode();
    fwrite(map0,sizeof(float),N*N,stdout);
}
