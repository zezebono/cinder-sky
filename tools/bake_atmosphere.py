"""Bake a periodic 3-D droplet density field and two approximations to scattered sunlight."""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter as blurred, shift, distance_transform_edt
from scipy.fft import rfftn, irfftn, fftfreq, rfftfreq

OUT=Path(__file__).resolve().parents[1]/"presentation"
OUT.mkdir(parents=True, exist_ok=True)
N=256
H=96
DX=20.
DY=16.
WIDTH=N*DX
SHAPE=(H,N,N)
rng=np.random.default_rng(72840)
z,x=np.mgrid[:N,:N].astype('f')*DX+DX/2
h=np.arange(H,dtype='f')[:,None,None]*DY+DY/2+240
def sat(t): return np.clip(t,0,1)
def arc(a,b): return (a-b+WIDTH*.5)%WIDTH-WIDTH*.5
def blob(u,v,sx,sz):
    return np.exp(-.5*((arc(x,u)/sx)**2+(arc(z,v)/sz)**2))
def noise2(s):
    n=blurred(rng.standard_normal((N,N),dtype='f'),s,mode='wrap')
    return (n-n.mean())/n.std()
def turbulence():
    freq=(fftfreq(H,DY).astype('f')**2)[:,None,None]+(fftfreq(N,DX).astype('f')**2)[None,:,None]+(rfftfreq(N,DX).astype('f')**2)[None,None,:]
    w=rfftn(rng.standard_normal(SHAPE,dtype='f'),workers=3)
    w*=(freq+1/190**2)**(-1.02)
    f=irfftn(w,workers=3)
    return f/f.std()
# The ocean layer has openings, wispy lowered edges and banks that tower off the flight path.
passage=sat(blob(900,-4940,580,1250)+blob(1340,-6610,550,1150))
ocean=noise2(16)
floor=447+ocean*30+noise2(4)*23
top=682+noise2(12)*82+noise2(5)*50+noise2(2)*19
top=top*(1-passage)+passage*(735+noise2(4)*26)
cover=89+noise2(16)*170+noise2(4)*55
rise=blob(600,-3620,330,570)
cover=np.maximum(cover,rise*520-148)
top=np.maximum(top,rise*301+480)
floor=np.minimum(floor,674-rise*216)
def layer(d,top,floor):
    return np.minimum(np.minimum((top-h)*1.25,(h-floor)*1.5),d)
shape=layer(cover,top,floor)
def build(cx,cz,rx,rz,apex):
    global shape
    # Blend clustered globular thermals of several radii into the shared base.
    for j in range(27):
        rad=(1.0 if j==0 else rng.uniform(.23,.8))
        px=cx+rng.normal()*rx*.53*(j>0)
        pz=cz+rng.normal()*rz*.48*(j>0)
        size=rx*rad
        peak=apex*(1 if j==0 else rng.uniform(.68,1.01))
        py=peak-size*.92
        if py<510: py=518
        idx=int(px/DX)%N
        idz=int(pz/DX)%N
        n=int(max(rx,rz)*rad*1.39/DX)+1
        ix=np.arange(idx-n,idx+n+1)%N
        iz=np.arange(idz-n,idz+n+1)%N
        ixz=np.ix_(np.arange(H),iz,ix)
        v=(arc(x[iz[:,None],ix],px)/(rx*rad))**2+(arc(z[iz[:,None],ix],pz)/(rz*rad))**2
        sphere=size*(1.-np.sqrt(v+((h-py)/(size*.99))**2))
        shape[ixz]=np.maximum(shape[ixz],np.minimum(sphere,(h-444)*1.3))
for p in [(-800,-760,475,610,1510),(2570,-1010,550,610,1480),(3020,-2870,550,610,1220),
          (550,-2770,470,660,1260),(2300,-3930,350,425,1375),(-740,-3810,550,530,1120),
          (-1430,-2150,360,400,1570),(1930,-2570,320,350,1010),(-550,-2190,440,400,1030),
          (90,-4110,216,347,1070)]: build(*p)
# Jitter and curl around the boundary. Per-sample fine erosion is applied in the live shader.
f=turbulence()
g=turbulence()
shape=np.minimum(shape,1750-h)
shape=np.minimum(shape,855-h+(1.-passage)*1700)
shape+=22*f-34*abs(g)+12-20*abs(f*.44+g*.15)
shape=np.minimum(shape, 1730-h)
edge=blurred(shape.astype('f'),.50,mode='wrap')
density=sat((edge+41)/107)**1.24
ambient=blurred(np.cumsum(density[::-1],axis=0)[::-1],(1.4,2.2,2.2),mode='wrap')
ambient=np.exp(-ambient*.109)
# Integrate incoming optical thickness in oblique slice coordinates.
sun=np.array([-.233,.257,-.938])
sun/=np.linalg.norm(sun)
step=-sun[[2,0]]/sun[1]*DY/DX
tau=np.zeros_like(density)
for i in reversed(range(H-1)):
    tau[i]=shift(tau[i+1]+.5*density[i+1],step,order=1,mode='grid-wrap')+.5*density[i]
light=np.exp(-tau*DY/sun[1]*.020)
soft=np.exp(-blurred(tau,(1.1,2.2,2.2),mode='grid-wrap')*.184)
# Keep the signed edge field so that high resolution noise can carve back into the 3-D body.
data=np.stack([sat((edge+122)/244),light**.52,soft,ambient],axis=-1)
print("Volume",data.shape,"MB",data.size/1e6, "coverage", np.mean(density.max(axis=0)>.5))
(OUT/'maritime.volume').write_bytes((data*255+.5).astype(np.uint8).tobytes())
