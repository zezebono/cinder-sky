"""Build airborne glass fragments from the two canopy meshes.

Run from the project root. Physika uses Blender's Python and NumPy. Its
standalone API only needs the local wheel, without enabling an add-on.

    uv pip install --target .tools/p34/physika/site --no-deps physika==0.2.0
    blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python web/model/fragments.py

Blender is a read-only host for both models. The drop tests and cut geometry
are independent of the subsequent real-time motion inside the game.
"""
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import sys

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / '.tools/p34/physika'
SITE = WORK / 'site'
OUT = ROOT / 'results/web34'
ASSET = ROOT / 'web/public/src/fragments.js'
sys.path.insert(0, str(SITE))
import physika


def canopy(path):
    # The editable sheet in build.py uses 97 rows of 65 vertices. Retain the
    # curved crown away from the pinched ends and the thick rubber frame.
    with bpy.data.libraries.load(str(path)) as (source, target):
        assert 'Crown glass' in source.objects
        target.objects = ['Crown glass']
    obj = target.objects[0]
    sheet = np.array([v.co for v in obj.data.vertices]).reshape(97, 65, 3)
    top = sheet[24:73:8, 14:51:6]
    h,w = top.shape[:2]
    # Give the artwork a closed inner skin before making the planar cuts.
    # Exaggerate edge thickness so that it survives distance rendering.
    dy,dx = np.gradient(top, axis=(0, 1))
    normal = np.cross(dy,dx)
    normal /= np.linalg.norm(normal,axis=-1,keepdims=True)
    underside = top - .043*normal
    v = np.vstack([top.reshape(-1,3), underside.reshape(-1,3)])
    v -= v.mean(axis=0)
    f = []
    n = w*h
    for j in range(h-1):
        for i in range(w-1):
            a = j*w+i
            b,c,d = a+w,a+w+1,a+1
            f.extend(((a,b,c),(a,c,d),(a+n,c+n,b+n),(a+n,d+n,c+n)))
    border = [*range(0,n,w), *range(n-w+1,n), *range(n-w-1,0,-w), *range(w-2,0,-1)]
    for a,b in zip(border,border[1:]+border[:1]):
        f.extend(((a,b+n,b),(a,a+n,b+n)))
    return v, np.array(f)


def volume(v,f):
    a,b,c = np.moveaxis(v[f],1,0)
    return float(np.sum(a*np.cross(b,c))/6)


def microfracture(model,seed):
    path = ROOT / 'web/model' / (model+'.blend')
    vertices,faces = canopy(path)
    expected = volume(vertices,faces)
    assert expected > 0
    # A small tilted spin and a flat studio floor test whether the resulting
    # bonded shell actually separates at contact. No animation is exported.
    scene = physika.Scene(fps=30)
    scene.box('floor',size=(18,18,.2),position=(0,0,-.1),static=True)
    shell = scene.mesh(model,vertices,faces,position=(0,0,1.9),angular_velocity=(1.4,-.2,.42))
    cut = scene.fracture(shell,material='glass',count=10,seed=seed,strength=.001)
    with TemporaryDirectory(dir=WORK) as temp:
        take = scene.bake(Path(temp)/'drop.vsim',frames=75,threads=1)
        frames = list(take.ticks())
        assert len(frames)==75
        start,end = take.poses(0),take.poses(frames[-1])
        pieces = []
        total = 0
        first,final = [],[]
        sizes = []
        for identifier,(name,v,f) in take.meshes():
            if name=='floor':
                continue
            first.append(start[identifier][0])
            final.append(end[identifier][0])
            v = v.astype(float)
            total += volume(v,f)
            # Convert Blender XYZ to Three.js X,Z,-Y, recenter each shard
            # on its AABB, then emit independent triangles for crisp normals.
            v -= (v.min(axis=0)+v.max(axis=0))/2
            points = v[:,[0,2,1]]*[1,1,-1]
            size = float(np.max(np.ptp(points,axis=0)))
            tri = np.round(points[f],5)
            area = np.linalg.norm(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]), axis=1)
            tri = tri[area>1e-9]
            assert len(tri)>0 and np.isfinite(tri).all()
            sizes.append(round(size,4))
            pieces.append(tri.ravel().tolist())
        first,final = np.asarray(first), np.asarray(final)
        # Rigid rotation preserves all inter-centre distances. Changes in
        # pairwise distance prove pieces did more than fall as one assembly.
        def distances(poses):
            return np.linalg.norm(poses[:,None]-poses[None,:],axis=-1)
        separation = float(np.max(np.abs(distances(final)-distances(first))))
        metrics = dict(model=model,source='Crown glass',seed=seed,cut=cut,extent_m=sizes,
                       triangles=sum(len(p)//9 for p in pieces),
                       volume_change=round(total/expected-1,7),
                       frames=len(frames),fps=take.fps,peak_pair_change_m=round(separation,4),
                       start_mean_height_m=round(float(first[:,2].mean()),4),
                       end_mean_height_m=round(float(final[:,2].mean()),4))
        print(metrics,flush=True)
        assert 6<=len(pieces)<=12 and min(sizes)>=.2 and max(sizes)<=1.2
        assert abs(total/expected-1)<.001 and separation>.1
        assert final[:,2].mean()<.35 and final[:,2].min()>-.02
        return pieces,metrics


def main():
    OUT.mkdir(parents=True,exist_ok=True)
    WORK.mkdir(parents=True,exist_ok=True)
    models,reports = zip(*(microfracture(m,s) for m,s in [('F22',23),('Su57',47)]))
    data = '// Generated by web/model/fragments.py using the Cinder Sky crown glass.\n'
    data += 'export const fragments=[\n'
    data += ',\n'.join('  [\n'+',\n'.join('    '+json.dumps(p,separators=(',',':')) for p in plane)
                      +'\n  ]' for plane in models)
    data += '\n]\n'
    assert len(data.encode())<200_000
    ASSET.write_text(data)
    report = dict(blender=bpy.app.version_string,physika=version('physika'),
                  method='Blender library read, Physika standalone glass precut and drop, geometry only',
                  asset=str(ASSET.relative_to(ROOT)),bytes=len(data.encode()),
                  sha256=hashlib.sha256(data.encode()).hexdigest(),models=reports)
    (OUT/'physika.json').write_text(json.dumps(report,indent=2)+'\n')
    print('Wrote',ASSET,len(data.encode()),'bytes')


if __name__=='__main__':
    main()
