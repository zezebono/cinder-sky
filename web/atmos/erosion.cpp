// Cinder Sky. Three continuous, periodic 3D scalar fields for cloud erosion.
// Rebuild with sh web/atmos/erosion.sh. The texture is RGB data, not sRGB.
// For voxel (x,y,z) the atlas pixel is (x + 96*(y%8), z + 96*(y/8)).
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <thread>
#include <vector>

namespace {
constexpr int side = 96, columns = 8, width = side*columns, height = side*side/columns;
constexpr int count = width*height;
using V = float __attribute__((ext_vector_type(3)));

uint32_t hash32(uint32_t n) {
  n ^= n >> 16; n *= 0x7feb352d;
  n ^= n >> 15; n *= 0x846ca68b;
  return n ^ (n >> 16);
}
float value(unsigned key) { return float(hash32(key) >> 8) / 16777216.f; }
float dot(V a, V b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
float mix(float a, float b, float k) { return a+(b-a)*k; }
float square(float x) { return x*x; }

struct Cell { V gradient, point; };
struct Lattice {
  int period;
  std::vector<Cell> cells;

  Lattice(int n, unsigned seed):period(n),cells(n*n*n) {
    for (unsigned i=0; i<cells.size(); ++i) {
      unsigned h=hash32(i+seed);
      // Uniform spherical gradients avoid preferred edge directions.
      float z=value(h)*2-1, r=sqrtf(1-z*z), a=value(h+1)*6.283185307f;
      cells[i].gradient=V{r*cosf(a),r*sinf(a),z};
      cells[i].point=V{value(h+2),value(h+3),value(h+4)}*.9f+.05f;
    }
  }
  int wrap(int p) const { return (p+period)%period; }
  const Cell& at(int x,int y,int z) const {
    return cells[(wrap(z)*period+wrap(y))*period+wrap(x)];
  }
  float perlin(V p) const {
    p*=float(period);
    int x=floorf(p.x),y=floorf(p.y),z=floorf(p.z);
    V s=p-V{float(x),float(y),float(z)};
    V u=s*s*s*(s*(s*6.f-15.f)+10.f);
    auto corner=[&](int i,int j,int k){
      return dot(at(x+i,y+j,z+k).gradient,s-V{float(i),float(j),float(k)});
    };
    auto row=[&](int j,int k) {return mix(corner(0,j,k),corner(1,j,k),u.x);};
    return mix(mix(row(0,0),row(1,0),u.y),mix(row(0,1),row(1,1),u.y),u.z);
  }

  // Inverted nearest distance gives puffs. The second-nearest distance
  // sharpens their seam. Test outer cells only if they could change F1/F2.
  float worley(V p,float ridge=0.f) const {
    p*=float(period);
    int x=floorf(p.x),y=floorf(p.y),z=floorf(p.z);
    V s=p-V{float(x),float(y),float(z)};
    float first=5.f,second=5.f;
    auto visit=[&](int i,int j,int k){
      V q=at(x+i,y+j,z+k).point+V{float(i),float(j),float(k)}-s;
      float d=dot(q,q);
      second=std::min(second,std::max(first,d));
      first=std::min(first,d);
    };
    for(int k=-1;k<=1;k++)
      for(int j=-1;j<=1;j++)
        for(int i=-1;i<=1;i++)visit(i,j,k);
    float test=ridge>0?second:first;
    if(test>1.05f*1.05f) {
      auto dist=[](int i,float t){return square(std::max(0.f,fabsf(i+.5f-t)-.45f));};
      for(int k=-2;k<=2;k++)for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
        if(std::max({abs(i),abs(j),abs(k)})<2)continue;
        if(dist(i,s.x)+dist(j,s.y)+dist(k,s.z)<test)visit(i,j,k);
      }
    }
    return .49f-sqrtf(first)+ridge*(sqrtf(second)-.69f);
  }
};

struct Field {
  Lattice a,b,c,d,warp;
  V phase;
  Field(int n, int m, int k, int coarse, unsigned seed):
     a(n,hash32(seed)), b(m,hash32(seed+1)), c(k,hash32(seed+2)),
     d(43,hash32(seed+3)), warp(coarse,hash32(seed+4)),
     phase{value(seed+5),value(seed+6),value(seed+7)} {}

  V advect(V p) const {
    // Independent, periodic displacements soften cell boundaries without
    // breaking the seams of the repeatable cube.
    V t=p+phase;
    V w={warp.perlin(t),warp.perlin(t.yzx),warp.perlin(t.zxy)};
    return t+w*(.93f/a.period);
  }
  float fractal(V v) const {
    V p=advect(v);
    float broad=.65f*a.worley(p)+.49f*a.perlin(p.zxy);
    float middle=.66f*b.worley(p)+.39f*b.perlin(p.yzx);
    return broad+.415f*middle+.18f*c.perlin(p)+.09f*d.perlin(p);
  }
  float billow(V v) const {
    V p=advect(v);
    return a.worley(p,.53f)+.18f*b.worley(p)+.1f*c.perlin(p);
  }
};

void generate(std::vector<V>& out) {
  // Lattice counts are higher than the dominant spherical frequencies. The
  // measured radial power peaks are 7, 16 and 5 cycles per cube, respectively.
  const Field low(10,18,33,5,709), high(21,31,39,9,1529), cells(5,11,22,3,38591);
  std::vector<std::thread> workers;
  constexpr int threads=6;
  for(int t=0;t<threads;t++)workers.emplace_back([&,t]{
    for(int y=t;y<side;y+=threads)for(int z=0;z<side;z++)for(int x=0;x<side;x++) {
      V p=V{float(x),float(y),float(z)}/float(side);
      int pixel=x+side*(y%columns)+width*(z+side*(y/columns));
      out[pixel]=V{low.fractal(p),high.fractal(p),cells.billow(p)};
    }
  });
  for(auto& t:workers)t.join();
}

// Center and scale over the entire 3D field, never on a slice-by-slice basis.
void normalize(std::vector<V>& data,int channel) {
  for(int iter=0;iter<3;iter++) {
    double sum=0,sum2=0;
    for(V p:data){double v=p[channel];sum+=v;sum2+=v*v;}
    double mean=sum/count,stddev=sqrt(sum2/count-mean*mean);
    for(V& p:data)
      p[channel]=float(std::clamp(.5+.16*(p[channel]-mean)/stddev,0.,1.));
  }
}
}

int main(int argc,char** argv) {
  if(argc!=2)return 1;
  std::vector<V> data(count);
  generate(data);
  for(int i=0;i<3;i++)normalize(data,i);
  std::vector<unsigned char> bytes(count*3);
  for(int i=0;i<count;i++)for(int c=0;c<3;c++)bytes[3*i+c]=int(data[i][c]*255+.5f);
  auto* file=fopen(argv[1],"wb");
  if(!file)return 2;
  fprintf(file,"P6\n%d %d\n255\n",width,height);
  if(fwrite(bytes.data(),1,bytes.size(),file)!=bytes.size())return 3;
  return fclose(file)!=0;
}
