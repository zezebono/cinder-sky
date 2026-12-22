"""Integrate shadows at low sun using the same signed field as the sky shader."""
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter, shift
root=Path(__file__).resolve().parents[1]/"presentation"
field=np.fromfile(root/"maritime.volume",np.uint8).reshape(96,256,256,4)
edge=field[...,0].astype("f")*(244./255.)-122.
density=np.clip((edge+41.)/107.,0,1)**1.24
sun=np.array([-.233,.071,-.938])
sun/=np.linalg.norm(sun)
# Integrate at four substeps per slice. Sampling only slice centres misses
# cloud edges at grazing angles.
delta=-sun[[2,0]]/sun[1]*16./20./4.
tau=np.zeros_like(density)
for k in reversed(range(len(density)-1)):
    a=tau[k+1]
    for j in range(4):
        f=(j+.5)*.25
        d=density[k+1]*(1.-f)+density[k]*f
        a=shift(a+d*.125,delta,order=1,mode='grid-wrap')+.125*d
    tau[k]=a
direct=np.exp(-tau*(16./sun[1]*.020*.52))
soft=np.exp(-gaussian_filter(tau,(1.15,2.3,2.3),mode=('nearest','wrap','wrap'))*.38)
out=np.stack([direct,soft],axis=-1)
(root/"twilight.volume").write_bytes((out*255.+.5).astype('uint8').tobytes())
