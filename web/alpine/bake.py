"""Build relief, vegetation and material maps for Cinder Sky. Requires NumPy, SciPy, Pillow and C++17."""
from pathlib import Path
import subprocess, tempfile
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

here=Path(__file__).resolve().parent
out=here.parent/'public/alpine'
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    exe=Path(tmp)/'uplift'
    subprocess.run(['c++','-O3','-std=c++17','-ffast-math',str(here/'range.cpp'),'-o',exe],check=True)
    h=np.frombuffer(subprocess.check_output([exe]),np.float32).reshape(2048,2048)
rng=np.random.default_rng(1759313)
def ease(t):
    t=t.clip(0,1)
    return t*t*(3-2*t)
def norm(a):
    return (a-a.mean())/a.std()
def cloudy(size,ks,rate):
    field=np.zeros((size,size),np.float32)
    for i,k in enumerate(ks):
        a=rng.standard_normal((k,k),dtype=np.float32)
        field+=ndi.zoom(a,size/k,order=3,mode='grid-wrap',grid_mode=True)*rate**i
    return norm(field)
def blur(a,r):
    return ndi.gaussian_filter(a,r,mode='wrap')
def pack(image,name,q):
    im=Image.fromarray(np.clip(np.rint(np.stack(image,axis=-1)*255),0,255).astype('uint8'))
    im.save(out/name,quality=q,method=5)
# Maintain natural continuity where this basin adjoins the next. Detail is
# retained on the ridgeline, but the valley at the tile boundary loses a step.
h=h.copy()
for i in range(48):
    diff=(h[0]-h[-1])*.5*ease(np.float32(1-i/48))
    if i==0: seam=diff
    h[i]-=seam*ease(np.float32(1-i/48))
    h[-1-i]+=seam*ease(np.float32(1-i/48))
h=blur(h,.47)
h-=np.maximum(h-840,0)*.225
# 1/8 m steps in two bytes, unaffected by colour transfer in the renderer.
n=np.rint((h+128)*8).astype('uint16')
Image.fromarray(np.stack([n>>8,n&255,n*0],axis=2).astype('uint8')).save(out/'relief.png',compress_level=6)
dz,dx=np.gradient(blur(h,.86)/9)
slope=np.hypot(dx,dz)
c=cloudy(2048,[19,44,105,255,500,990,2048],.79)
d=cloudy(2048,[63,131,326,634,1189,2048],.90)
cover=ease((h-1.4+d*1.8)/7)*ease((1335-h+125*c)/390)*ease((1.01-slope+.09*d)/.52)
cover*=.23+.77*ease((1.65+.58*c+.55*d)/1.62)
# Ambient occlusion in channels and talus basins at multiple scales.
occl=(blur(h,1.9)-h)/14+(blur(h,6)-h)/60+(blur(h,18)-h)/180
# Downsample biome only. Preserve sub-texel shore exclusion in the scene.
reduce=lambda a: ndi.zoom(a,.5,order=1,mode='grid-wrap',grid_mode=True)
pack([reduce(cover),reduce(.55-.37*occl),reduce(.5+.145*c+.081*d)],'biome.webp',90)
# Seamless oblique fracture planes in granite. Secondary channels encode a
# mottled mineral / scree mix and a carpet of overlapping conifer crowns.
w=1024
y,x=np.mgrid[:w,:w].astype(np.float32)
wx=cloudy(w,[5,14,37,80],.52)
wy=cloudy(w,[8,16,41,89],.52)
chips=cloudy(w,[9,20,42,97,211,416,860],.85)
dust=cloudy(w,[35,62,116,254,570,1024],.94)
u=x+wx*11+chips*1.7
v=y+wy*7+chips*1.5
face=chips*.45+dust*.22
for i,j,a in [(13,4,.51),(-2,7,.42),(49,8,.16),(4,-21,.24),(17,23,.14)]:
    cut=(u*i+v*j)/w
    face+=a*((cut%1)-.6*np.exp(-np.abs((cut+.5)%1-.5)*23))
seed=rng.random((w,w),dtype=np.float32)
pines=ndi.distance_transform_edt(np.tile(seed>.0021,(3,3)))[w:2*w,w:2*w]
trees=norm(np.exp(-(pines/9.4)**1.55)-np.roll(np.exp(-(pines/10)**1.75),(4,2),axis=(0,1))*.58)
pack([.5+norm(face)*.165,.5+norm(dust-.31*chips)*.16,.46+trees*.168+.06*dust],'grain.webp',91)
for t in ('relief.png','biome.webp','grain.webp'):
    print(t,round((out/t).stat().st_size/1048576,2),'MiB')
