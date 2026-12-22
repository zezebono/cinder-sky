"""Map a compact, hand-authored mirrored livery atlas in Blender space."""
from pathlib import Path
import numpy as np

_CACHE = {}
S = 192
W, H = 4096, 4096
PLATE_W = 3072
BROW_START = -8.65
BROW_DENSITY = 402
BROW_X = 492


def texture_path(tag, channel):
    """Livery edits override the matching bundled 4K texture."""
    here = Path(__file__).resolve().parent
    name = tag + '-' + channel
    edited = here / 'maps' / name
    return edited if edited.is_file() else here.parent / 'public/models' / name


def material(tag):
    import bpy
    if tag in _CACHE:
        return _CACHE[tag]
    mat = bpy.data.materials.new('Skin.' + tag + '.Satin')
    mat.use_nodes = True
    mat.use_backface_culling = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    def map_node(channel, y):
        p = texture_path(tag, channel)
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(str(p))
        if channel != 'paint.jpg':
            node.image.colorspace_settings.name = 'Non-Color'
        node.image.pack()
        node.label = p.stem
        node.location = (-640, y)
        return node.outputs['Color']
    links = tree.links.new
    links(map_node('paint.jpg', 340), shader.inputs['Base Color'])
    packed = tree.nodes.new('ShaderNodeSeparateColor')
    packed.location = (-320,20)
    links(map_node('finish.png',20), packed.inputs[0])
    links(packed.outputs[1], shader.inputs['Roughness'])
    links(packed.outputs[2], shader.inputs['Metallic'])
    normal = tree.nodes.new('ShaderNodeNormalMap')
    normal.location = (-320,-240)
    links(map_node('slope.png',-300), normal.inputs['Color'])
    links(normal.outputs[0], shader.inputs['Normal'])
    _CACHE[tag] = mat
    return mat


def paint(obj, second):
    tag = 'su57' if second else 'f22'
    mesh = obj.data
    xyz = np.empty(len(mesh.vertices)*3, np.float32)
    loop_indices = np.empty(len(mesh.loops), np.int32)
    mesh.vertices.foreach_get('co', xyz)
    mesh.loops.foreach_get('vertex_index', loop_indices)
    nfaces = len(mesh.polygons)
    normals = np.empty(nfaces*3, np.float32)
    lens = np.empty(nfaces,np.int32)
    mesh.polygons.foreach_get('normal', normals)
    mesh.polygons.foreach_get('loop_total', lens)
    p = xyz.reshape(-1,3)[loop_indices]
    x, y, h = p.T
    z = -y
    a = np.abs(x)
    # Distort just the front quarter of the atlas so the steep sides
    # below the glass retain texel area, and the nose keeps a clean tip.
    front = np.clip((z+9.0)/1.2,0,1) * np.clip((-z-2.1)/1.7,0,1)
    low = np.repeat(normals.reshape(-1,3)[:,2] < 0,lens)
    u = a + .63 * np.maximum(0.,1.-np.where(low,-h,h))*front*np.clip(a/.48,0,1)
    v = z + 11
    # The upright sheets have their own space in each unused front corner.
    center = np.add.reduceat(p,np.cumsum(lens)-lens,axis=0) / lens[:,None]
    cx,cy,ch = center.T
    q = (ch-.035)/(2.17 if second else 3.027)
    face = np.abs(cx)-(2.414+.939*q if second else 1.906+1.137*q)
    leading = 3.28 + 2.46*q if second else 3.27 + 1.498*q
    trailing = 7.344 - .676*q if second else 7.552 - 1.424*q
    taper = .134 + .178*np.exp(-17*np.clip(q, 0, 1))
    is_fin = ((q > -.005) & (q < 1.01) & (np.abs(face) < taper)
              & (-cy >= leading - .018) & (-cy <= trailing + .018))
    if 'Fin' in obj.get('mesh_id',obj.name):
        is_fin[:] = True
    elif 'Monocoque' not in obj.get('mesh_id',obj.name):
        is_fin[:] = False
    is_fin = np.repeat(is_fin,lens)
    u[is_fin] = 6.92 - h[is_fin]
    v[is_fin] = z[is_fin]-2.84
    inner = is_fin & (np.repeat(normals.reshape(-1,3)[:,0],lens)*x < 0)
    v[inner] += 5.0
    low[is_fin] = x[is_fin] > 0
    uv = np.stack(((u+.23+8.*low)*S/W,1.-v*S/H),axis=-1)
    # Two independent close-view strips give the saddle and stencil work
    # twice the linear texel density and correctly oriented markings.
    on_brow = np.repeat((cy > 3.96) & (cy < 8.48), lens)
    on_brow &= (~low) & (~is_fin)
    # Choose a single island per face, including along the centre seam.
    fits = np.repeat(np.maximum.reduceat(u,np.cumsum(lens)-lens) < 1.92,lens)
    on_brow &= fits
    right = np.repeat(cx > 0,lens)
    uv[on_brow,0] = (PLATE_W + 32 + u[on_brow] * BROW_X) / W
    uv[on_brow,1] = 1 - ((z[on_brow]-BROW_START)*BROW_DENSITY
                         + right[on_brow]*(H//2)) / H
    layer = mesh.uv_layers.active or mesh.uv_layers.new(name='Livery')
    layer.data.foreach_set('uv',np.ascontiguousarray(uv,np.float32).ravel())
    mesh.materials.clear()
    mesh.materials.append(material(tag))
    mesh.update()
