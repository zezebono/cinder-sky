// Cinder Sky cumulus volume. Build with sh web/atmos/volume.sh.
// A periodic horizontal lattice at 5800/128 metre spacing, with 64 vertical
// samples at y=0..1350 inclusive. Coordinates in the atlas are x,z within a tile.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <vector>
using namespace std;
using V=float __attribute__((ext_vector_type(3)));
constexpr int N=128,H=64,L=N*N*H;
constexpr float W=5800.f,Y=1350.f,dx=W/N,dy=Y/(H-1);
constexpr V pitch={dx,dy,dx}, sun={-.22998f,.45996f,-.85992f};
constexpr float pi=3.14159265f;
float shape[L],rho[L];
V optical[L];
float seed(unsigned n) {
  n^=n>>16; n*=0x7feb352d; n^=n>>15; n*=0x846ca68b; n^=n>>16;
  return (n>>8)*(1.f/16777216);
}
float rnd(){static unsigned i=1817;return seed(++i);}
float sat(float t){return clamp(t,0.f,1.f);}
float sm(float t){t=sat(t);return t*t*(3-2*t);}
float dot(V p,V q){return p.x*q.x+p.y*q.y+p.z*q.z;}
V unit(V v){return v/sqrtf(dot(v,v));}
V polar(float a){return {cosf(a),0,sinf(a)};}
int idx(int x,int y,int z){return (x&127)+N*((z&127)+N*y);}
template<class T>T mix(T a,T b,float t){return a+(b-a)*t;}
template<class T>T sample(const T* field,V p) {
  p/=pitch;
  int x=floorf(p.x),y=clamp(int(p.y),0,H-2),z=floorf(p.z);
  V s=p-V{float(x),float(y),float(z)};
  auto slice=[&](int j){
    return mix(mix(field[idx(x,j,z)],field[idx(x+1,j,z)],s.x),
               mix(field[idx(x,j,z+1)],field[idx(x+1,j,z+1)],s.x),s.z);
  };
  return mix(slice(y),slice(y+1),sat(s.y));
}
// Periodic value noise. Non-power-of-two octave counts reduce alignment.
float noise(V p,int cycles,int channel=0){
  p*=cycles/W;
  int x=floorf(p.x),y=floorf(p.y),z=floorf(p.z);
  V t=p-V{float(x),float(y),float(z)};
  t=t*t*(3.f-2.f*t);
  auto f=[&](int i,int j,int k){
    return seed(((i+cycles)%cycles)*1009u+((k+cycles)%cycles)*20773u+j*351443u+channel*907u);
  };
  auto level=[&](int j){
    return mix(mix(f(x,j,z),f(x+1,j,z),t.x),mix(f(x,j,z+1),f(x+1,j,z+1),t.x),t.z);
  };
  return 2.f*mix(level(y),level(y+1),t.y)-1.f;
}
// Soft union of rising thermals with lobes at several scales.
void puff(V c,V r) {
  V lo=(c-r-240.f)/pitch, hi=(c+r+240.f)/pitch;
  for(int y=max(int(floorf(lo.y)),0);y<=min(int(hi.y),H-1);++y)
    for(int z=floorf(lo.z);z<=int(hi.z);++z)
      for(int x=floorf(lo.x);x<=int(hi.x);++x) {
        V p=(V{float(x),float(y),float(z)}*pitch-c)/r;
        float d=(1.f-sqrtf(dot(p,p)))*min({r.x,r.y,r.z});
        auto &v=shape[idx(x,y,z)];
        float f=max(0.f,31.f-abs(v-d));
        v=max(v,d)+f*f/124.f;
      }
}
void tower(V base,float r,float h) {
  r*=1.036f;
  V axis={-.11f*r,.48f*h,-.05f*r};
  puff(base+axis,V{.81f*r,.49f*h,.78f*r});
  puff(base+axis*.42f,V{1.08f*r,.29f*h,.96f*r});
  for(int i=0;i<17;i++){
    float q=rnd(),a=2*pi*rnd();
    float level=.17f+.69f*q*q;
    float size=r*(.26f+.36f*rnd());
    V center=base+polar(a)*r*(.88f-.47f*q+.37f*rnd())+axis*(level/.48f);
    V radius={size,h*(.145f+.16f*rnd()),size*(.8f+.33f*rnd())};
    puff(center,radius);
    for(int j=0;j<4;j++){
      float b=rnd()*2*pi;
      V offset=polar(b)*(.68f+.31f*rnd());
      offset.y=rnd()*.97f-.17f;
      float small=size*(.22f+.45f*rnd());
      puff(center+offset*radius,V{small,small*(.73f+.47f*rnd()),small});
    }
  }
}
void forms(){
  fill_n(shape,L,-300.f);
  // The bends in the line of cumulus leave glimpses of the ocean between cells.
  // Four towers of unequal width and staggered height to open up
  // intermittent views of the lower cloud deck, sea and horizon.
  tower(V{2090,141,1340},249,765);
  tower(V{2340,147,1290},168,508);
  tower(V{2630,157,1780},320,979);
  tower(V{2820,148,1650},167,690);
  tower(V{3270,142,1060},134,669);
  tower(V{3020,125,1020},124,456);
  tower(V{3920,130,1390},246,822);
  tower(V{4090,138,1480},143,685);
  tower(V{4530,157,2180},206,825);
  tower(V{4680,151,2070},131,613);
  tower(V{5040,133,2320},198,438);
  tower(V{305,142,1060},387,938);
  tower(V{5480,139,1520},216,520);
  tower(V{905,116,3780},317,665);
  tower(V{2170,116,4370},278,429);
  tower(V{3740,121,4530},254,447);
  tower(V{4990,144,4850},262,537);
  tower(V{2660,151,3260},162,312);
  tower(V{3800,129,2840},141,324);
  tower(V{1550,142,2250},226,996);
  tower(V{1310,157,2370},183,696);
  tower(V{5154,157,3280},195,699);
  tower(V{4680,140,3650},285,986);
  tower(V{1130,142,5220},295,1012);
  tower(V{836,136,5070},224,882);
  tower(V{2150,148,5490},258,741);
  tower(V{3390,164,5600},154,818);
  tower(V{3680,125,5410},162,624);
  for(int i=0;i<49;i++){
    float size=64.f+rnd()*99.f;
    tower(V{W*rnd(),125+45*rnd(),W*rnd()},size,size*(.76f+.63f*rnd()));
  }
  for(int y=1;y<H-1;y++)for(int z=0;z<N;z++)for(int x=0;x<N;x++) {
    int i=idx(x,y,z);
    if(shape[i]<-232.f)continue;
    V p=V{float(x),float(y),float(z)}*pitch;
    V warp={noise(p,16,5),noise(p,19,8),noise(p,15,6)};
    V q=p+warp*73.f;
    float d=sample(shape,q);
    float rough=noise(q,38)*45.f+noise(p,65,2)*31.f+noise(q,107,4)*21.f;
    float billow=1.f-abs(noise(q,28,3));
    float density=d+rough+43.f*(billow-.66f)+noise(p,11,1)*39.f;
    // Shared condensation level with ragged, slightly lifted lower wisps.
    float base=sm((p.y-66.f+24.f*noise(p,12,7)+.34f*rough)/109.f);
    rho[i]=sm((density+42.f)/104.f)*base*sm((Y-p.y)/149.f)*
             sat(.95f+.41f*noise(p,48,7)+.25f*noise(q,87,2));
  }
}
// Directional optical depth and hemispherical ambient sky exposure.
float transmittance(V p,V direction,float k){
  float tau=0;
  for(float step=17.f,t=8.5f; t<1850.f; ){
    V q=p+direction*t;
    if(q.y>=Y)break;
    tau+=step*sample(rho,q);
    if(tau*k>6.5f)return 0;
    float next=min(71.f,step*1.18f);
    t+=(step+next)*.5f;
    step=next;
  }
  return expf(-k*tau);
}
void light(){
  for(int y=H-1;y>=0;y--)for(int z=0;z<N;z++)for(int x=0;x<N;x++){
    int i=idx(x,y,z);
    V p=V{float(x),float(y),float(z)}*pitch;
    float g=transmittance(p,sun,.012f);
    float b=2.f*transmittance(p,V{0,1,0},.007f);
    for(int a=0;a<5;a++){
      V dir=polar(a*2.f*pi/5.f)*.735f;dir.y=.67807f;
      b+=transmittance(p,dir,.007f);
    }
    optical[i]={rho[i],g,b/7};
  }
}
void write(const char* path,vector<V>& buffer,int w,int h){
  FILE *f=fopen(path,"wb");
  if(!f)exit(2);
  fprintf(f,"P6\n%d %d\n255\n",w,h);
  for(V p:buffer)for(int j=0;j<3;j++) fputc(int(sat(p[j])*255+.5f),f);
  if(fclose(f))exit(2);
}
void atlas(const char* path){
  vector<V> buffer(L);
  int any=0,moderate=0;
  float highest=0;
  for(int z=0;z<N;z++)for(int x=0;x<N;x++){
    float depth=0;
    for(int y=0;y<H;y++){
      V v=optical[idx(x,y,z)];
      buffer[(y%8)*N+x+1024*((y/8)*N+z)]=v;
      depth+=v.x*dy;
      if(v.x>.2f)highest=max(highest,y/63.f);
    }
    any+=depth>1;
    moderate+=depth>50;
  }
  printf("footprint %.1f%%, moderate %.1f%%, highest %.3f\n",100.f*any/(N*N),100.f*moderate/(N*N),highest);
  write(path,buffer,1024,1024);
}
// Optional independent CPU inspection. First the +Z gallery approach, then overhead.
void preview(const char* path){
  constexpr int w=1000,h=410;
  vector<V> out(w*(w+h));
  for(int y=0;y<w+h;y++)for(int x=0;x<w;x++) {
    V p,d;
    if(y<h){
      p={2900,628,4190};
      d=unit(V{(x-w*.5f)/570,(h*.5f-y)/570,-1});
    }else{
      p={x*W/w,Y,(y-h)*W/w};
      d={0,-1,0};
    }
    V color={0,0,0};
    float tr=1;
    for(float t=0;t<8300 && tr>.002f;t+=25) {
      V q=p+d*t;
      if(q.y<0||q.y>Y)break;
      V v=sample(optical,q);
      float a=1-expf(-v.x*25*.018f);
      V light=V{.235,.283,.343}+V{.41,.446,.475}*v.z+V{.61,.548,.454}*v.y;
      color+=mix(light,V{.65,.78,.88},1.f-expf(-.00004f*t))*(tr*a);
      tr*=1-a;
    }
    out[y*w+x]=color+tr*mix(V{.105,.271,.385},V{.49,.674,.846},sm((d.y+.17f)*4));
  }
  write(path,out,w,w+h);
}
int main(int argc,char**argv){
  if(argc<2||argc>3)return 1;
  forms();
  light();
  atlas(argv[1]);
  if(argc==3)preview(argv[2]);
  return 0;
}
