"""Run with blender --background --factory-startup --python-exit-code 1 --python web/model/check.py.

Validate saved edits by reopening the two Blender projects independently.
Also inspect the binary glTF index, texture payloads and vertex channels.
"""
from pathlib import Path
import json
import struct
import sys
import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from finish import texture_path


def check(tag):
    path = HERE / ('F22.blend' if tag=='f22' else 'Su57.blend')
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False)
    scene = bpy.context.scene
    editable = {obj.name: obj for obj in scene.objects if obj.type=='MESH'}
    assert len(scene.collection.children)==5
    assert all(name in editable for name in ('Monocoque', 'Crown glass', 'Pilot • visor'))
    assert all(len(face.vertices)==4 for face in editable['Monocoque'].data.polygons)
    channels = [im for im in bpy.data.images if im.source == 'FILE']
    assert len(channels)==3
    assert all(im.packed_file and im.size[:] == (4096,4096) for im in channels)
    path = HERE.parent / 'public/models' / (tag+'.glb')
    glb = path.read_bytes()
    magic,version,size,hsize,kind=struct.unpack_from('<4sIII4s',glb)
    assert magic==b'glTF' and version==2 and size==len(glb) and kind==b'JSON'
    doc = json.loads(glb[20:20+hsize])
    data = memoryview(glb)[28+hsize:]
    assert len(doc['buffers'])==1 and 'uri' not in doc['buffers'][0]
    assert set(m['name'] for m in doc['meshes'])==editable.keys()
    def view(index):
        block = doc['bufferViews'][index]
        start=block.get('byteOffset',0)
        assert 'byteStride' not in block
        return data[start:start+block['byteLength']]
    def array(index):
        acc=doc['accessors'][index]
        width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[acc['type']]
        dtype={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[acc['componentType']]
        arr=np.frombuffer(view(acc['bufferView']),dtype=dtype,count=width*acc['count'],
                          offset=acc.get('byteOffset',0)).reshape(-1,width)
        assert np.isfinite(arr).all()
        return arr
    skin, = [m for m in doc['materials'] if m['name'].startswith('Skin.')]
    p=skin['pbrMetallicRoughness']
    for src,ending in zip((p['baseColorTexture'],p['metallicRoughnessTexture'],skin['normalTexture']),
                          ('paint.jpg','finish.png','slope.png')):
        image=doc['images'][doc['textures'][src['index']]['source']]
        assert view(image['bufferView'])==texture_path(tag, ending).read_bytes()
    painted,triangles=0,0
    for obj in doc['meshes']:
        for prim in obj['primitives']:
            att=prim['attributes']
            pos=array(att['POSITION'])
            norm=array(att['NORMAL'])
            idx=array(prim['indices']).reshape(-1,3)
            assert idx.max()<len(pos)==len(norm) and prim.get('mode',4)==4
            triangles+=len(idx)
            if doc['materials'][prim['material']]==skin:
                assert 'COLOR_0' in att and 'COLOR_1' not in att
                shade=array(att['COLOR_0'])
                assert np.ptp(shade[:,0])>0
                uv=array(att['TEXCOORD_0'])
                assert len(uv)==len(pos) and uv.min()>=0. and uv.max()<=1.
                painted+=1
            if obj['name'] in ['Monocoque','Crown glass']:
                # Compare the complete set of exported positions including editor seam splits.
                orig=np.empty((len(editable[obj['name']].data.vertices),3),np.float32)
                editable[obj['name']].data.vertices.foreach_get('co',orig.ravel())
                orig=orig[:,[0,2,1]]*np.array([1.,1.,-1.],np.float32)
                def point_set(values): return set(map(tuple,np.rint(values*10000).astype(np.int32)))
                assert point_set(orig)==point_set(pos),obj['name']
    assert painted==9
    print(f'PASS {tag} | {len(editable)} objects | {triangles:,} triangles | {painted} UV surfaces | 3 embedded maps | Blender and GLB geometry agree')


for name in ['f22','su57']:
    check(name)
