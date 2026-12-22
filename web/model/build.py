"""Editable quad models and web meshes for Cinder Sky.
Launch from Blender with --background --factory-startup --python-exit-code 1 --python web/model/build.py
Options after --: [f22|su57] [--clay] [--preview]
"""
import math
import sys
from pathlib import Path
import numpy as np
import bpy
from mathutils import Vector, Matrix

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODELS = HERE.parent / 'public/models'
MODELS.mkdir(exist_ok=True,parents=True)
sys.path.insert(0,str(HERE))
ARGS = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
import sculpt
if '--clay' not in ARGS:
    import finish

def read(tag):
    name = 'f22.dat' if tag=='f22' else 'su.dat'
    src = HERE / 'base' / name
    if not src.is_file():
        src = ROOT / '.tools/form/p191' / name
    with src.open('rb') as f:
        def number():
            return int.from_bytes(f.read(4),'little')
        def block(n,w,dtype='<f4'):
            return np.frombuffer(f.read(n*w*4),dtype).reshape(n,w)
        while name:=f.read(number()).decode():
            nv,ni,nc = number(), number(), number()
            yield name, block(nv,3), block(nv,3), block(ni//3,3,'<i4'), block(nc,4)

def xyz(v):
    """Right-handed Godot to Blender change of basis. glTF export restores Y up."""
    return np.array(v)[:,(0,2,1)] * np.array((1,-1,1),dtype=np.float32)

def material(name, rgb, rough=.45, metal=.12, opacity=1., emissive=0., coat=0., vertex=False):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    mat.use_backface_culling=True
    mat.diffuse_color=(*rgb,opacity)
    mat.roughness=rough
    mat.metallic=metal
    tree=mat.node_tree
    p=tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*rgb,1.)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    if opacity<1:
        p.inputs['Alpha'].default_value=opacity
        if hasattr(mat,'surface_render_method'): mat.surface_render_method='BLENDED'
        else: mat.blend_method='BLEND'
    if emissive:
        p.inputs['Emission Color'].default_value=(*rgb,1.)
        p.inputs['Emission Strength'].default_value=emissive
    if coat:
        p.inputs['Coat Weight'].default_value=coat
        p.inputs['Coat Roughness'].default_value=.112
    if vertex:
        n=tree.nodes.new('ShaderNodeVertexColor')
        n.layer_name='Alloy tint'
        n.location=(-520,150)
        tree.links.new(n.outputs['Color'],p.inputs['Base Color'])
    return mat

def mesh(name, collection, verts, faces, material=None, normals=None, color=None, smooth=False):
    data=bpy.data.meshes.new(name)
    data.from_pydata(xyz(verts).tolist(),[],faces.tolist() if hasattr(faces,'tolist') else faces)
    data.validate(clean_customdata=False)
    data.update()
    obj=bpy.data.objects.new(name,data)
    obj['mesh_id']=name
    collection.objects.link(obj)
    if material: data.materials.append(material)
    if color is not None:
        attr=data.color_attributes.new(name='Alloy tint',type='BYTE_COLOR',domain='POINT')
        rgba=np.clip(color,0.,1.).copy()
        rgba[:,3]=1.
        attr.data.foreach_set("color",rgba.astype(np.float32).ravel())
        data.color_attributes.active_color=attr
    if smooth or normals is not None: data.polygons.foreach_set('use_smooth',np.ones(len(data.polygons),np.bool_))
    if normals is not None:
        data.normals_split_custom_set_from_vertices(xyz(normals).tolist())
    return obj

def quad_sheet(indices):
    # Reverse the Godot winding and restore all parametric rows for loop editing.
    assert (indices[::2,0]==indices[1::2,0]).all()
    assert (indices[::2,2]==indices[1::2,1]).all()
    return np.column_stack((indices[::2,0],indices[1::2,2],indices[::2,2],indices[::2,1]))

def brushed(verts, faces, colors, second):
    # Keep the baked trim and inner seat tub, replace the old low-poly figures.
    i=np.arange(len(faces))
    center=verts[faces].mean(axis=1)
    cabin=(i>=440)&(i<5304)
    rear=~cabin&(center[:,2]>5.695)&(abs(center[:,0])<(2.302 if second else 1.58))
    for label,mask,rough,metal,group in [
            ('Undercut • satin trim',~(cabin|rear),.52,.26,'detail'),
            ('Titanium • edge bands',rear,.479,.644,'detail'),
            ('Tub • graphite', (i>=440)&(i<1208),.71,.10,'inside')]:
        idx, inverse=np.unique(faces[mask,::-1],return_inverse=True)
        mat=material(label,(1.,1.,1.),rough,metal,vertex=True)
        shade=colors[idx].copy()
        if 'Titanium' in label:
            pts=verts[idx]
            z=pts[:,2]-5.69
            phase=np.sin(z*151+pts[:,0]*11.71)
            blue=np.cos(z*9.4+.164*phase)
            shade[:,0]*=.79-.134*blue
            shade[:,1]*=.795-.084*blue
            shade[:,2]*=.819+.094*blue
            shade[:,:3]*=(.77+.11*phase+.092*np.sin(z*73.))[:,None]
        mesh(label, groups[group],verts[idx],inverse.reshape(-1,3),mat,color=shade)

class Batch:
    """Model small parts in editable rows grouped by finish."""
    def __init__(self):
        self.v=[]
        self.f=[]
    def rows(self,rows,closed=True,reverse=False):
        first=len(self.v)
        for j,row in enumerate(rows):
            n=len(row)
            self.v.extend(row)
            if j:
                a=first+(j-1)*n
                for i in range(n if closed else n-1):
                    k=(i+1)%n
                    face=(a+i,a+k,a+n+k,a+n+i)
                    self.f.append(face[::-1] if reverse else face)
    def tube(self,points,r,n=8):
        path=list(map(Vector,points))
        rows=[]
        x=None
        for j,pt in enumerate(path):
            d=(path[min(j+1,len(path)-1)]-path[max(0,j-1)]).normalized()
            if x is None: x=d.orthogonal().normalized()
            y=d.cross(x).normalized()
            x=y.cross(d).normalized()
            rows.append([pt+(x*math.cos(i*math.tau/n)+y*math.sin(i*math.tau/n))*r for i in range(n)])
        self.rows(rows)
    def orb(self,mid,radius,n=20,m=12,angle=0.,power=1.):
        # Superellipsoid; a lower exponent models upholstered square corners.
        rot=Matrix.Rotation(angle,3,'X')
        def signed(x): return math.copysign(abs(x)**power,x)
        rows=[]
        for j in range(m+1):
            b=(j/m-.5)*(math.pi-.0008)
            row=[]
            for i in range(n):
                a=math.tau*i/n
                d=Vector((signed(math.cos(a)*math.cos(b))*radius[0],signed(math.sin(b))*radius[1],signed(math.sin(a)*math.cos(b))*radius[2]))
                row.append(Vector(mid)+rot@d)
            rows.append(row)
        base=len(self.v)
        self.rows(rows,reverse=True)
        self.f.append(tuple(range(base,base+n)))
        top=base+m*n
        self.f.append(tuple(range(top,top+n))[::-1])
    def finish(self,name,group,mat):
        if self.v: return mesh(name,groups[group],self.v,self.f,mat,smooth=True)

def canopy(v,n,f,second):
    # Rebuild the perimeter and mullion as actual curved mouldings.
    glass=material('Canopy',(.066,.126,.167) if second else (.194,.092,.028),
                   .116,.122 if second else .242,.46 if second else .50,coat=.72)
    mesh('Crown glass',groups['glass'],v,quad_sheet(f),glass,n)
    gasket,band,bolts=Batch(),Batch(),Batch()
    A=v.reshape(97,65,3)
    N=n.reshape(97,65,3)
    def surface(t,u,lift=0.):
        t=float(np.clip(t,.0001,.9999))*96
        u=float(np.clip(u,.0001,.9999))*64
        i,j=int(t),int(u)
        s,w=t-i,u-j
        def mix(x):
            return ((1-s)*(x[i,j]*(1-w)+x[i,j+1]*w)+s*(x[i+1,j]*(1-w)+x[i+1,j+1]*w))
        return mix(A)+mix(N)*lift
    for sign in (-1,1):
        def edge(t): return .5+sign*(.408-.068*(abs(t-.5)*2)**11)
        ts=np.linspace(.0035,.997,120)
        gasket.tube([surface(t,edge(t),.001) for t in ts],.018,10)
        band.tube([surface(t,edge(t)+sign*.009,.011) for t in ts],.010,8)
        gasket.tube([surface(t,edge(t)+sign*.018,.002) for t in ts],.009,6)
        for t in np.linspace(.08,.93,19):
            bolts.orb(surface(t,edge(t)+sign*.009,.020),(.006,.006,.006),6,3)
        # A recessed, dual-layer sill follows the hood even in a close side view.
        inner=Batch()
        inner.rows([[surface(t,edge(t)-sign*u,-.021) for t in ts] for u in (-.021,.01,.015,.021)],False,sign<0)
        inner.finish('Crown • rear bedding '+str(sign),'glass',material('Inner textile '+str(sign),(.028,.032,.035),.67,.095))
        for t in [.24,.286,.715,.785,.816]:
            band.tube([surface(t+u,edge(t+u)-sign*.003,.013) for u in (-.007,.007)],.013,8)
            bolts.orb(surface(t,edge(t),.024),(.008,.008,.008),7,5)
    if second:
        us=np.linspace(.095,.905,65)
        def cross(u): return .275+.067*(2*min(u,1-u))**1.65
        gasket.tube([surface(cross(u),u,-.020) for u in us],.055,14)
        # A crowned, pale painted arch over a narrow recessed rubber bed.
        band.rows([[surface(cross(u)+t,u,h) for u in us] for t,h in
                   [(-.015,.003),(-.014,.031),(-.011,.037),(0.,.041),
                    (.011,.037),(.014,.031),(.015,.003)]],False,True)
        for s in (-1,1):
            band.tube([surface(cross(u)+.013*s,u,.031) for u in us],.005,7)
            band.tube([surface(t,.5+s*(.42-.068*(abs(t-.5)*2)**11),.013)
                       for t in ts],.015,10)
        for u in np.linspace(.112,.888,13):
            bolts.orb(surface(cross(u),u,.041),(.006,.006,.006),6,3)
    gasket.finish('Sill and arc • elastomer','glass',material('Seal',(.013,.018,.021),.51,.18))
    sill=material('Pale blue sill',(.438,.514,.591),.38,.315) if second else material('Graphite sill',(.101,.119,.134),.33,.59)
    band.finish('Window surround • rolled lip','glass',sill)
    bolts.finish('Sill • studs','glass',material('Silver',(.34,.35,.34),.32,.59))

def trims(v,f,c):
    # A single draw per beacon color.
    rgb=c[f[:,0],:3]
    is_red=rgb[:,0]>rgb[:,1]
    white=(rgb[:,2]>.4)&is_red
    for mask,label,tint,energy in [(is_red&~white,'Port',(.91,.025,.009),2.),
                                  (~is_red,'Starboard',(.039,.76,.47),2.),
                                  (white,'White',(.91,.825,.733),1.3)]:
        if not np.any(mask): continue
        i,inv=np.unique(f[mask,::-1],return_inverse=True)
        mesh(label,groups['detail'],v[i],inv.reshape(-1,3),material(label,tint,.17,.23,emissive=energy))


def highlights(second):
    """Fit raised details to the real top skin instead of using free-floating decals."""
    from mathutils.bvhtree import BVHTree
    skin=bpy.data.objects['Monocoque'].data
    tree=BVHTree.FromPolygons([v.co.copy() for v in skin.vertices],[p.vertices[:] for p in skin.polygons])
    def top(x,z,h):
        v,n,_,_=tree.ray_cast(Vector((x,-z,4.)),Vector((0.,0.,-1.)),8.)
        if v is None: raise RuntimeError(f'Outside skin: {x},{z}')
        return Vector((v.x,v.z+h,-v.y))
    gasket=Batch()
    lip=Batch()
    bright=Batch()
    if second:
        # Decorative enamel and polished inserts. Project the entire perimeter
        # into the curved shoulder rather than placing a sphere on a flat pad.
        pale,blue,jet=Batch(),Batch(),Batch()
        def ridge(z,w,h):
            return [top(.194-w*math.cos(a),z,h*math.sin(a)-.005)
                    for a in np.linspace(-.09,math.pi+.09,23)]
        blue.rows([ridge(-8.435-.115*math.cos(a),.123*math.sin(a),.155*math.sin(a))
                   for a in np.linspace(.005,math.pi/2,13)],False,True)
        pale.rows([ridge(*p) for p in [(-8.447,.121,.156),(-8.442,.134,.169),
                   (-8.417,.138,.177),(-8.342,.138,.173),(-8.246,.129,.148),
                   (-8.161,.105,.102),(-8.057,.063,.063),(-7.929,.004,.003)]],False,True)
        def cap(batch,x,z,profile):
            batch.rows([[top(x+r*math.cos(a),z+r*math.sin(a),h)
                         for a in np.arange(32)*(math.tau/32)] for r,h in profile],reverse=True)
            if profile[-1][0]<.003:
                batch.f.append(tuple(range(len(batch.v)-32,len(batch.v)))[::-1])
        cap(pale,0.,-4.901,[(.127,-.005),(.12,.018),(.097,.033),(.086,.031),(.081,.002)])
        cap(jet,0.,-4.901,[(.091,.005),(.086,.04),(.074,.067),(.046,.088),(.023,.095),(.002,.098)])
        cap(pale,0.,-4.566,[(.096,-.003),(.091,.015),(.063,.032),(.002,.038)])
        pale.finish('Crown • enamel','detail',material('Pale enamel',(.438,.496,.552),.39,.24))
        blue.finish('Crown • lapis','detail',material('Lapis',(.049,.052,.125),.135,.26,coat=.8))
        jet.finish('Crown • onyx','detail',material('Onyx',(.013,.021,.036),.144,.25,coat=.76))
    def inset(x,z,w,l,b=.063):
        # Raised shoulder with a recessed return, leaving satin paint in the centre.
        b=min(w*.44,b)
        corners=[(-w/2,-l/2+b),(-w/2+b,-l/2),(w/2-b,-l/2),(w/2,-l/2+b),
                 (w/2,l/2-b),(w/2-b,l/2),(-w/2+b,l/2),(-w/2,l/2-b)]
        def loop(d,h):
            path=[]
            for a,c in zip(corners,corners[1:]+corners[:1]):
                count=math.ceil(math.dist(c,a)/.066)
                for t in np.arange(count)/count:
                    dx,dz=Vector(a).lerp(Vector(c),t)
                    path.append(top(x+dx*(1-d/w),z+dz*(1-d/l),h))
            return path
        gasket.rows([loop(-.008,-.004),loop(-.006,.005),loop(.003,.005),loop(.016,-.001)],reverse=True)
        lip.rows([loop(.005,.004),loop(.012,.007),loop(.020,.006),loop(.021,.001)],reverse=True)
        for dx in (-1,1):
            for dz in (-1,1):
                bright.orb(top(x+dx*(w/2-.035),z+dz*(l/2-.065),.004),(.008,.003,.008),6,3)
    # Selected hatches share their outlines with the paint atlas.
    inset(0.,-2.,.605,.82,.10)
    inset(0.,1.24,.43,.491,.10)
    for sign in (-1,1):
        for a,b,w,l in [(.634,.34,.248,.475),(.976,.918,.345,.621),
                        (.643,4.288,.38,.676),(1.697,.097,.285,.46)]:
            inset(a*sign,b,w,l,.1)
        # Capped layers along the broad wing shoulder; sample both lip and studs.
        for t,d in [(.396,.467),(.451,.321),(.704,.455)]:
            if second:
                x=1.314+6.086*t
                lead=-2.762+6.384*t
                trailing=min(5.796-.878*t,11.574-7.168*t)
            else:
                x=1.066+5.778*t
                lead=-2.33+5.292*t
                trailing=min(6.26-1.63*t,10.32-6.32*t)
            inset(sign*x,lead+(trailing-lead)*d,.253,.392)
    for x,z,r,count in [(0.,-.93,.156,5),(.64,2.499,.095,6),(1.116,3.42,.106,7),(.634,-.98,.072,5)]:
        for sign in ((1,-1) if x else (1,)):
            for i in range(count):
                def arc(dx,dz,h):
                    return [top(x*sign+u*(r-dx),z+i*.054+dz,.001+h*(1.-abs(u)**8)) for u in np.linspace(-1.,1.,8)]
                lip.rows([arc(.003,-.020,0.),arc(.005,-.011,.008),arc(.008,.0,.013)],False,True)
                gasket.rows([arc(.008,.0,.013),arc(.008,.002,.001),arc(.003,.015,.0)],False,True)
    gasket.finish('Access • inset seams','detail',material('Oxide',(.052,.06,.066),.52,.2))
    lip.finish('Access • rolled bevels','detail',material('Edge paint',(.142,.166,.18),.45,.29))
    bright.finish('Access • corner trim','detail',material('Dull alloy',(.246,.267,.286),.36,.38))

def core(v,f,second):
    # Rebuild the flat backing card as a shallow inset with a warm painted
    # gradient and rings. This is a decorative, sealed exterior shell.
    tint=[]
    outer=Batch()
    for sign in (-1,1):
        rows=[]
        points=np.unique(v[v[:,0]*sign>0.],axis=0)
        center=np.array((sign*1.52,-.12,7.264)) if second else np.array((sign*.795,-.104,6.794))
        # The source duplicates some end vertices on the seam.
        points=points[np.linalg.norm(points-center,axis=1)>.08]
        points=points[np.argsort(np.arctan2(points[:,1]-center[1],points[:,0]-center[0]))]
        angles=np.arctan2(points[:,1]-center[1],points[:,0]-center[0])
        for r,z,strength in [(1.,0.,.032),(.962,-.003,.11),(.878,-.014,.018),(.829,-.015,.023),
                             (.822,-.017,.37),(.794,-.021,.09),(.716,-.035,.041),(.674,-.028,.047),
                             (.648,-.026,.403),(.612,-.030,.087),(.485,-.044,.045),(.463,-.039,.381),
                             (.426,-.049,.076),(.285,-.051,.04),(.275,-.048,.49),(.167,-.055,.098),
                             (.157,-.068,.050),(.049,-.070,.032),(.001,-.071,.032)]:
            d=points-center
            circular=np.column_stack((np.cos(angles),np.sin(angles)))*(.385 if second else .342)
            t=r**3 if not second else 1.
            d[:,:2]=d[:,:2]*t+circular*(1.-t)
            row=center+d*r
            row[:,2]+=z*(2.34 if second else 1.02)
            rows.append(row)
            for i,theta in enumerate(angles):
                phase=.705+.20*math.cos(16*theta+.38*r)+.092*math.sin(i*27.283)
                beam=np.array((.94,.325,.099))*phase
                tint.append([*(beam*(.78*strength**.64+.093*(1.-r))*max(.11,1.-r*.87)*.39+np.array([.006,.006,.009])),1.])
        outer.rows(rows)
        outer.f.append(tuple(range(len(outer.v)-len(rows[-1]),len(outer.v))))
    mat=material('Core',(1,1,1),.68,.22,vertex=True)
    p=mat.node_tree.nodes.get('Principled BSDF')
    p.inputs['Emission Color'].default_value=(.006,.0019,.001,1.)
    p.inputs['Emission Strength'].default_value=1.
    obj=mesh('Aft • core',groups['detail'],outer.v,outer.f,mat,color=np.array(tint),smooth=True)
    return obj


def contours(verts,normals,faces,second):
    """Subdivide narrow side strips and round highlights, pinning all perimeter points."""
    size=(63,61) if second else (50,35)
    h,w=size
    original=faces.min(axis=1)
    starts=np.where(np.r_[True,np.maximum.accumulate(faces.max(axis=1))[:-1]<original[1:]])[0]
    q=faces.copy()
    blocks=[]
    positions=verts.copy()
    shading=normals.copy()
    sculpt.soften(positions,shading,second)
    for j,k in zip(starts,np.r_[starts[1:],len(faces)]):
        if k-j != (h-1)*(w-1): continue
        i=faces[j:k].min()
        if faces[j:k].max()-i+1!=h*w: continue
        pts=positions[i:i+h*w].reshape(h,w,3)
        ns=shading[i:i+h*w].reshape(h,w,3)
        a=pts[:,:-1].copy()
        v=ns[:,:-1].copy()
        # Retain the sharp inlet opening while easing the longer span aft of it.
        weight=np.minimum(1.,np.arange(h)/4.)[:,None,None]
        delta=(np.roll(a,1,axis=1)+np.roll(a,-1,axis=1)-2*a)
        a+=delta*(.1 if second else .11)*weight
        pts[:,:-1]=a
        pts[:,-1]=a[:,0]
        # Empty edge loops are intentionally split at the wrap seam.
        half=(pts[:,:-1]+pts[:,1:])*.5
        correction=.034*weight*(a+np.roll(a,-1,axis=1)-np.roll(a,1,axis=1)-np.roll(a,-2,axis=1))
        half+=correction
        v+=.094*(np.roll(v,1,axis=1)+np.roll(v,-1,axis=1)-2*v)
        v[1:-1]+=.156*(v[:-2]+v[2:]-2*v[1:-1])
        v/=np.maximum(np.linalg.norm(v,axis=2,keepdims=True),1e-8)
        ns[:,:-1]=v
        ns[:,-1]=v[:,0]
        nh=(ns[:,:-1]+ns[:,1:])*.5
        nh/=np.maximum(np.linalg.norm(nh,axis=2,keepdims=True),1e-8)
        aidx=np.arange(i,i+h*w).reshape(h,w)
        midx=np.arange(len(positions),len(positions)+h*(w-1)).reshape(h,w-1)
        joined=np.empty((h,2*w-1),dtype=np.int32)
        joined[:,::2]=aidx
        joined[:,1::2]=midx
        positions=np.concatenate([positions,half.reshape(-1,3)])
        shading=np.concatenate([shading,nh.reshape(-1,3)])
        new=np.column_stack([b.flatten() for b in [joined[:-1,:-1],joined[1:,:-1],joined[1:,1:],joined[:-1,1:]]])
        if faces[j,1]==i+1: new=new[:,[0,3,2,1]]
        blocks.append(new)
        q[j:k]=-1
    assert len(blocks)==2
    return positions,shading,np.vstack([q[q[:,0]>=0]]+blocks)

def edge_caps(second):
    strip=Batch()
    top=2.205 if second else 3.062
    x=3.353 if second else 3.043
    start=5.74 if second else 4.768
    end=6.668 if second else 6.128
    for side in (-1,1):
        rows=[]
        for v in np.linspace(.005,.995,39):
            thickness=.033*max(.012,math.sin(math.pi*v))**.625*(1.238-.743*v)
            row=[]
            for phi in np.linspace(-.22,math.pi+.22,10):
                row.append((x*side+(thickness+.001)*math.cos(phi),top+.002+.007*math.sin(phi),start+(end-start)*v))
            rows.append(row)
        strip.rows(rows,False)
    tint=(.37,.396,.415) if second else (.047,.058,.07)
    strip.finish('Fin • upper bead','detail',material('Lip cap',tint,.383,.386))

def setup(tag):
    global groups
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc=bpy.context.scene
    sc.name='Cinder Sky • '+('F-22' if tag=='f22' else 'Su-57')
    groups={}
    for k,t in [('skin','01  Surface'),('panels','02  Articulated'),('glass','03  Glazing'),('inside','04  Pilot and tub'),('detail','05  Edge treatments')]:
        col=bpy.data.collections.new(t)
        sc.collection.children.link(col)
        groups[k]=col
    second=tag=='su57'
    clay=material('Skin.Clay',(.186,.228,.283) if second else (.275,.307,.342),.445,.21)
    for name,v,n,f,c in read(tag):
        if name=='Brushed metal':
            brushed(v,f,c,second)
            sculpt.fluting(Batch,material,v,f,second)
        elif name=='Smoked glass':
            canopy(v,n,f,second)
            sculpt.cabin(Batch,material,second)
        elif name=='Incandescence':
            core(v,f,second)
        elif name=='Position lights':
            trims(v,f,c)
        else:
            q=quad_sheet(f)
            if name=='Monocoque':
                v,n,q=contours(v,n,q,second)
            obj=mesh(name,groups['skin' if name=='Monocoque' else 'panels'],v,q,clay,n)
            if '--clay' not in ARGS:
                finish.paint(obj, second)
    highlights(second)
    edge_caps(second)
    sculpt.support(Batch,material,second)
    if '--no-bake' not in ARGS and '--clay' not in ARGS:
        sculpt.ambient(list(sc.objects),ROOT/'.tools/forge11',tag)
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.region_3d.view_distance=24.
            space.region_3d.view_rotation=Vector((-1,-.82,-.46)).to_track_quat('-Z','Y')
            space.overlay.show_overlays=False
            space.shading.color_type='TEXTURE'
            space.shading.show_cavity=True
            space.shading.type='MATERIAL'
    bpy.context.preferences.filepaths.save_version=0
    bpy.context.view_layer.update()
    bpy.context.view_layer.objects.active=bpy.data.objects['Monocoque']
    print('Built',tag,len(sc.objects),'objects',sum(sum(len(p.vertices)-2 for p in ob.data.polygons) for ob in sc.objects),'triangles')
    if '--study' in ARGS:
        preview(sc,tag)
        return
    out=MODELS/(tag+'.glb')
    if '--clay' in ARGS: out=MODELS/(tag+'-clay.glb')
    else:
        save=HERE/('Su57.blend' if second else 'F22.blend')
        bpy.ops.wm.save_as_mainfile(filepath=str(save),compress=True)
    bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_cameras=False,
                              export_lights=False,export_materials='EXPORT',export_yup=True,
                              export_animations=False,export_texcoords=True,export_normals=True,
                              export_vertex_color='ACTIVE',export_all_vertex_colors=False,
                              export_image_format='AUTO',export_extras=True)
    if '--preview' in ARGS: preview(sc,tag)

def preview(sc,tag):
    (ROOT/'.tools/forge11').mkdir(exist_ok=True,parents=True)
    sc.render.engine='CYCLES'
    sc.cycles.samples=5
    sc.cycles.use_denoising=True
    sc.render.resolution_x=1080
    sc.render.resolution_y=734
    sc.render.resolution_percentage=100
    sc.world=bpy.data.worlds.new("Soft box")
    sc.world.color=(.405,.48,.595)
    data=bpy.data.cameras.new('Camera')
    data.lens=57
    data.type='ORTHO'
    sc.camera=bpy.data.objects.new('Cam',data)
    sc.collection.objects.link(sc.camera)
    for pos,energy,size in [((4,1,13),4400.,8.),((-7,-6,6),2900.,4.)]:
        light=bpy.data.lights.new('Strip','AREA')
        light.energy=energy
        light.shape='RECTANGLE'
        light.size=size
        light.size_y=2
        obj=bpy.data.objects.new('Box',light)
        sc.collection.objects.link(obj)
        obj.location=pos
        obj.rotation_euler=(-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    for label,direction,at,length in [('edge',(-1,-.08,.112),(0,-.28,0),21.),('low',(.705,1.,-.222),(0,0.,0),19.),('tail',(.212,-1.,.145),(0,-6.,0),6.7),('three',(.68,.83,.41),(0,0,0),21.),('cabin',(1,.12,.32),(0,6.59 if tag=='su57' else 5.52,1.),4.7),('aft',(-.38,-1.,.41),(0,-2,0),17.)]:
        loc=Vector(direction).normalized()*31
        sc.camera.location=Vector(at)+loc
        sc.camera.rotation_euler=(-loc).to_track_quat('-Z','Y').to_euler()
        data.ortho_scale=length
        sc.render.filepath=str(ROOT/'.tools/forge11'/(tag+label+'.png'))
        bpy.ops.render.render(write_still=True)

for key in ('f22','su57'):
    if not set(ARGS)&{'f22','su57'} or key in ARGS: setup(key)
