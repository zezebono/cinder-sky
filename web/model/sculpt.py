"""Cosmetic close-up layers for the two original game models. Coordinates are in art space."""
import math
from math import sin,cos,pi,tau
from mathutils import Vector,Matrix
import numpy as np

def cabin(Batch, material, second):
    offset=Vector((0,-.187,-1.894)) if second else Vector((0,.119,-.902))
    def p(x,y,z): return offset+Vector((x,y,z))
    shell,seat,cap,suit,visor,mask,trim,belt,dial,foil,thread,bolt=(Batch() for _ in range(12))
    # Drawing cross-sections by hand lets the brow overhang the lens and the
    # shell wrap behind the ears while leaving the jaw uncovered.
    rot=Matrix.Rotation(-.128 if second else .115,3,'Y') @ Matrix.Rotation(.068,3,'X')
    def head(x,y,z):return p(.011,1.112,-4.753)+rot@Vector((x,y,z))
    def section(a,v):
        h,rx,rz,shift,fore=v
        return head(rx*cos(a),h+fore*(max(0.,-sin(a))**1.3),shift+rz*sin(a))
    slices=[(-.112,.119,.100,.046,.135),(-.102,.150,.152,.034,.137),(-.093,.161,.164,.031,.136),
            (-.06,.172,.180,.022,.134),(-.023,.176,.20,.008,.121),(.002,.179,.202,.003,.117),
            (.058,.175,.202,.002,.066),(.104,.163,.191,.0,.023),(.143,.146,.162,.01,.008),
            (.178,.093,.099,.005,.0),(.193,.044,.051,0.,.0),(.195,.001,.001,0.,.0)]
    arc=[i*tau/40 for i in range(40)]
    cap.rows([[section(a,v) for a in arc] for v in slices],reverse=True)
    for target,index,d in [(mask,0,.007),(shell,2,.004),(foil,5,.0025)]:
        target.tube([section(a,slices[index]) for a in arc+[0]],d,7)
    mask.orb(head(0,-.025,0),(.142,.149,.152),22,13,-.13,.91)
    # Convex single visor with a narrow gasket around a trapezoidal lens.
    def lens(t,u,bump=0):
        a=t*(1.51-.14*(u-.5)**2)
        bottom=-.039+.015*(1.-abs(t))**7+.034*abs(t)**3
        top=.11-.023*abs(t)**2
        return head((.18+bump)*sin(a),bottom+(top-bottom)*u,-.034-(.185+bump-.022*(2*u-1.)**2)*cos(a))
    ts=np.linspace(-1,1,35)
    visor.rows([[lens(t,u) for t in ts] for u in np.linspace(0,1,12)],False,True)
    mask.tube([lens(t,.035,.003) for t in ts],.008)
    shell.tube([lens(t,.989,.002) for t in ts],.011)
    trim.tube([lens(t,.87,.008) for t in ts],.0025,6)
    # Layered lower face pieces, sockets and a corrugated, softly bent hose.
    for depth,dy,r in [(-.149,-.063,.091),(-.188,-.064,.076),(-.208,-.076,.064)]:
        mask.orb(head(0,dy,depth),(r,.069,.046),16,9,.24,.75)
    trim.orb(head(0,-.084,-.246),(.048,.042,.019),12,7,-.25,.63)
    for i in range(5):
        mask.tube([head(x,-.101+.008*i,-.265) for x in (-.029,.029)],.0026,5)
    def hose(t):
        a=head(.024,-.098,-.249)
        return a+Vector((.135*t+.048*sin(t*5),-.292*t,-.086*sin(pi*t)))
    mask.tube([hose(t) for t in np.linspace(0.,1.,23)],.023,10)
    for t in np.linspace(.05,.95,25): shell.tube([hose(t),hose(t+.011)],.026,10)
    # Earcaps, clips, screw heads and a dark textile liner.
    for s in (-1,1):
        mask.orb(head(s*.15,-.024,.004),(.036,.067,.075),17,12,.065,.69)
        shell.orb(head(s*.175,-.017,.003),(.018,.053,.065),18,12,.029,.66)
        cap.orb(head(s*.188,-.012,.012),(.011,.036,.046),16,8,.08,.63)
        for z in (-.022,.04):
            bolt.orb(head(s*.199,-.018,z),(.003,.006,.006),7,5)
        mask.tube([head(.183*s,.018,-.044),head(.151*s,-.014,-.131),head(.056*s,-.066,-.216)],.012,7)
        trim.orb(head(.156*s,-.007,-.122),(.013,.022,.029),12,8,.3,.33)
        for y in (.038,.083):
            trim.orb(head(s*.177,y,-.028),(.012,.014,.019),12,8,.023,.48)
        for z in (.025,.076,.099):
            foil.tube([head(s*.169,.049,z-.015),head(s*.151,.104,z),head(s*.114,.145,z)],.0035,6)
    # Upright dark coaming and arched anti-glare hood.
    y0=.636 if second else .787
    z0=-5.495 if second else -5.407
    def hood(t,v):
        return p(.364*t*(1.-.267*v),y0+.129+.058*v-.161*abs(t)**3-.081*v*v,z0-.509*v+.121*t*t)
    shell.rows([[hood(t,v) for t in np.linspace(-1.,1.,27)] for v in np.linspace(0.,1.,9)],False)
    seat.orb(p(0,y0-.012,z0-.201),(.331,.146,.234),20,10,-.12,.46)
    mask.tube([hood(t,0) for t in np.linspace(-1.,1.,31)],.016)
    for x in (-.83,-.65,.65,.83):
        trim.tube([hood(x,v) for v in (0.,.21,.4,.68,.9)],.005,6)
    for s in (-1,1):
        shell.orb(p(.212*s,y0+.026,z0-.031),(.102,.081,.037),12,8,-.189,.36)
        dial.orb(p(.206*s,y0+.038,z0+.011),(.072,.035,.006),12,6,-.16,.25)
        for i in range(5):
            trim.orb(p(s*(.135+i*.035),y0+.089,z0+.012),(.008,.006,.008),6,4)
    # Instrument visor as a simple, framed, tinted pane visible from outside.
    def pane(s,v):return p(s*(.128-.02*v),y0+.125+v*.138,z0-.106-.057*v)
    for s in (-1,1):
        shell.tube([pane(s,v) for v in (-.19,.314,.88,1.)],.010)
        trim.tube([pane(s,v)+Vector((.008*s,.0,.0)) for v in (0.,.83)],.003,6)
        trim.orb(pane(s,.153),(.022,.022,.019),8,5)
    trim.tube([pane(t,1) for t in (-1.,1.)],.004,6)
    glass=Batch()
    glass.rows([[pane(t,v) for t in (-1.,1.)] for v in (0.,1.)],False)
    clear=material('Cowl glass',(.13,.338,.304),.195,.14,.32,coat=.285)
    clear.use_backface_culling=False
    glass.finish('Cowl • combiner','inside',clear)
    # Moulded headrest, ribbed cushions and stepped rear deck.
    shell.orb(p(0,.943,-4.327),(.287,.299,.131),18,11,.164,.32)
    seat.orb(p(0,1.121,-4.416),(.171,.127,.102),20,10,.123,.44)
    shell.orb(p(0,1.102,-4.28),(.211,.152,.095),18,10,.163,.28)
    shell.orb(p(0,1.047,-4.021),(.302,.118,.227),18,10,.13,.31)
    mask.orb(p(0,1.072,-3.842),(.248,.082,.224),16,9,.119,.33)
    for i in range(5):
        mask.tube([p(x,1.021+i*.043,-4.507+.004*i) for x in (-.138,.138)],.005)
    for i in range(8):
        mask.tube([p(x,1.159+.002*i,-4.193+.042*i) for x in (-.204,.204)],.007,7)
    for s in (-1,1):
        shell.orb(p(.214*s,1.081,-4.267),(.035,.153,.151),14,9,.244,.30)
        seat.orb(p(.261*s,.935,-4.372),(.054,.117,.109),18,10,.21,.58)
        trim.tube([p(.248*s,.932,-4.408),p(.243*s,1.178,-4.309),p(.221*s,1.214,-4.19)],.012)
        mask.tube([p(.278*s,.903,-4.39),p(.255*s,1.122,-4.223),p(.225*s,1.17,-3.939),p(.204*s,1.09,-3.809)],.017)
        for i in range(3):
            trim.orb(p(.251*s,1.062+.055*i,-4.245),(.007,.013,.015),10,6)
        for i in range(3):
            thread.tube([p(.253*s,1.079+.014*i,-4.378),p(.252*s,1.103+.014*i,-4.307)],.003,6)
    # Shoulders, webbing, collar, pleats and asymmetric embroidered patch.
    suit.orb(p(0,.796,-4.755),(.323,.202,.211),24,14,.027,.86)
    mask.orb(p(0,.972,-4.752),(.146,.091,.151),18,9)
    for s in (-1,1):
        suit.orb(p(.23*s,.816,-4.829),(.11,.113,.145),20,12,.21,.85)
        suit.tube([p(.217*s,.814,-4.849),p(.278*s,.744,-4.912),p(.249*s,.704,-5.138)],.085,12)
        shell.tube([p(.085*s,1.004,-4.619),p(.134*s,.99,-4.672),p(.14*s,.978,-4.819),p(.123*s,.947,-4.944)],.027)
        belt.tube([p(.108*s,1.009,-4.621),p(.16*s,.982,-4.699),p(.163*s,.959,-4.873),p(.121*s,.777,-4.984)],.025)
        for delta in (-.018,.018):
            trim.tube([p((.142+delta)*s,1.002,-4.57),p((.17+delta)*s,.979,-4.701),p((.179+delta)*s,.969,-4.864),p((.145+delta)*s,.784,-4.96)],.006)
        bolt.orb(p(.168*s,.939,-4.904),(.034,.028,.018),10,6,-.32,.36)
        mask.orb(p(.169*s,.941,-4.919),(.016,.011,.009),10,6,-.32,.34)
        for i in range(4):
            suit.tube([p(.242*s,.903,-4.757-.033*i),p(.302*s,.878,-4.796-.033*i),p(.336*s,.83,-4.827-.033*i)],.009)
        belt.orb(p(.332*s,.83,-4.835),(.011,.047,.053),14,9,-.11,.71)
        mask.orb(p(.342*s,.83,-4.835),(.006,.041,.046),14,9,-.11,.69)
        thread.tube([p(.349*s,.846,-4.866),p(.349*s,.815,-4.836),p(.349*s,.846,-4.802)],.004)
        bolt.tube([p(.349*s,.83,-4.86),p(.349*s,.806,-4.834),p(.349*s,.83,-4.808)],.003)
    for batch,name,mat in [
        (seat,'Tub • upholstery',material('Seat',(.045,.049,.052),.75,.02)),
        (cap,'Pilot • contoured helmet',material('Pearl',(.398,.419,.392),.47,.13,coat=.19)),
        (suit,'Pilot • pleated sleeves',material('Flight cloth',(.096,.119,.076),.852,.0)),
        (visor,'Pilot • visor',material('Visor',(.007,.019,.022),.108,.404,coat=.57)),
        (mask,'Pilot • ribbed trim',material('Black neoprene',(.011,.013,.016),.57,.12)),
        (bolt,'Pilot • folded clips',material('Buckles',(.32,.304,.271),.359,.62)),
        (belt,'Pilot • webbing',material('Khaki',(.24,.229,.137),.743,.042)),
        (dial,'Cowl • instrument glow',material('Mint',(.037,.28,.193),.36,.02,emissive=.33)),
        (shell,'Tub • recessed deck',material('Cockpit charcoal',(.035,.041,.044),.519,.224)),
        (foil,'Pilot • piping',material('Helmet satin',(.103,.112,.105),.39,.23)),
        (thread,'Details • embroidery',material('Amber cord',(.67,.369,.061),.63,.031)),
        (trim,'Cockpit • piping',material('Pewter',(.122,.133,.131),.445,.48))]:
        batch.finish(name,'inside',mat)

def soften(vertices,normals,second):
    # Equal-spaced side profiles before smoothing. Avoid smearing the front
    # deck and lift only the former sharp corner under the lower shoulder.
    rows=230 if second else 337
    size=rows*85
    P=vertices[size:2*size].reshape(rows,85,3)
    N=normals[size:2*size].reshape(rows,85,3)
    z=P[:,42,2][:,None]
    mask=np.minimum(np.clip((z+7.)/1.,0,1),np.clip((-z-2.7)/1.1,0,1))
    if not second:
        w=P[:,84,0][:,None]
        u=np.abs(P[:,:,0])/w
        edge=P[:,-1,1][:,None]
        base=P[:,42,1][:,None]
        t=np.clip((z+6.14)/2.23,0.,1.)
        t=t*t*(3.-2.*t)
        avail=np.clip((.79-.457*(z+5.18))/w,.22,1.)
        smooth=(1.-np.clip((u/avail)**2.3,0.,1.))**1.22
        smooth2=(1.-u**1.83)**1.24
        target=edge+(base-edge)*((1.-t)*smooth2+t*smooth)
        P[:,:,1]+=mask*(target-P[:,:,1])*.925
    # Smooth the highlight across strips while pinning the visible outer seam.
    for _ in range(10):
        P[1:-1,1:-1] += mask[1:-1,:,None]*(P[:-2,1:-1]+P[2:,1:-1]+P[1:-1,:-2]+P[1:-1,2:]-4*P[1:-1,1:-1])*.15
    new=np.cross(np.gradient(P,axis=1),np.gradient(P,axis=0))
    new/=np.maximum(1e-9,np.linalg.norm(new,axis=2,keepdims=True))
    N[:]=N*(1.-mask[:,:,None])+new*mask[:,:,None]
    N[:]/=np.maximum(1e-9,np.linalg.norm(N,axis=2,keepdims=True))

def support(Batch,material,second):
    # Thin dark surfaces under moving joints prevent slivers of open sky.
    folds=Batch()
    for s in (-1,1):
        for u in (.144,.903):
            start=3.28+u*2.46 if second else 3.27+u*1.498
            end=7.344-u*.676 if second else 7.552-u*1.424
            x=2.414+.939*u if second else 1.906+1.137*u
            y=.035+(2.17 if second else 3.027)*u
            for side in (-1,1):
                rows=[]
                for dist in (-.013,.012):
                    row=[]
                    for v in np.linspace(.722,.9999,15):
                        z=start*(1.-v)+end*v
                        t=(.109-.076*u)*sin(v*pi)**.63*(1.238-.743*v)*.45
                        row.append(Vector(((x+.36*dist+side*t)*s,y+dist,z)))
                    rows.append(row)
                folds.rows(rows,False,s*side>0)
    folds.finish('Panel • dark joint backing','detail',material('Warm grey',(.067,.074,.086),.616,.177))

def ambient(objects,folder,tag):
    """Bake short-range visibility on the actual assembled asset. On the
    mesh this softens contact at joints without spending another atlas."""
    import bpy
    from mathutils.bvhtree import BVHTree
    import hashlib
    allv=[]
    allf=[]
    for ob in objects:
        if ob.data.materials[0].name in ('Canopy','Cowl glass'): continue
        base=len(allv)
        allv.extend([v.co.copy() for v in ob.data.vertices])
        allf.extend([tuple(i+base for i in p.vertices) for p in ob.data.polygons])
    folder.mkdir(exist_ok=True,parents=True)
    token=hashlib.sha1(np.array(allv,dtype=np.float32).tobytes()).hexdigest()[:12]
    file=folder/(tag+'-'+token+'.npz')
    seen={}
    if file.exists():
        with np.load(file) as obj:
            seen={k:obj[k] for k in obj.files}
    else:
        tree=BVHTree.FromPolygons(allv,allf)
    rays=[Vector((cos(i*2.39996)*((i+.5)/15)**.5,sin(i*2.39996)*((i+.5)/15)**.5,(1.-(i+.5)/15)**.5)) for i in range(15)]
    def visibility(v):
        p=v.co+v.normal*.008
        basis=v.normal.to_track_quat('Z','Y')
        shade=0.
        for ray in rays:
            d=tree.ray_cast(p,basis@ray,.744)[3]
            if d: shade+=1.-d/.744
        return 1.-.69*shade/15.
    for obj in objects:
        data=obj.data
        mat=data.materials[0]
        if not mat.name.startswith('Skin.'): continue
        if obj.name not in seen:
            values=np.array([visibility(v) for v in data.vertices],np.float32)
            idx=np.array([e.vertices[:] for e in data.edges])
            i,j=idx.T
            count=np.bincount(idx.ravel(),minlength=len(values)).clip(1)
            for _ in range(3):
                avg=np.bincount(i,values[j],minlength=len(values))+np.bincount(j,values[i],minlength=len(values))
                values=values*.38+.62*avg/count
            seen[obj.name]=values
        rgba=np.repeat(seen[obj.name][:,None],4,axis=1)
        rgba[:,3]=1.
        attr=data.color_attributes.new(name='Baked contact',type='BYTE_COLOR',domain='POINT')
        attr.data.foreach_set('color',rgba.astype(np.float32).ravel())
        data.color_attributes.active_color=attr
        tree_nodes=mat.node_tree
        if not tree_nodes.nodes.get('Contact shade'):
            n=tree_nodes.nodes.new('ShaderNodeVertexColor')
            n.layer_name='Baked contact'
            n.name='Contact shade'
            n.location=(-630,630)
            mult=tree_nodes.nodes.new('ShaderNodeMixRGB')
            mult.blend_type='MULTIPLY'
            mult.inputs[0].default_value=1.
            mult.location=(-356,341)
            base=tree_nodes.nodes.get('Principled BSDF').inputs['Base Color']
            tree_nodes.links.new(base.links[0].from_socket,mult.inputs[1])
            tree_nodes.links.new(n.outputs['Color'],mult.inputs[2])
            tree_nodes.links.new(mult.outputs['Color'],base)
    if seen and not file.exists(): np.savez(file,**seen)

def fluting(Batch,material,v,f,second):
    """Layer shadow gaps, raised satin inserts and inlaid corner heads
    on the exposed trailing metal strips. Follow the existing painted mesh."""
    rim=Batch()
    border=Batch()
    stud=Batch()
    centers=v[f].mean(axis=1)
    widths=2.278 if second else 1.59
    selected=np.where((centers[:,2]>6.22)&(np.abs(centers[:,0])<widths))[0]
    for j in selected:
        if j%2 or j<5304:continue
        # The base trim was authored as paired triangles. Restore the
        # ordered quad from its shared diagonal even on swept edges.
        triangle,opposite=(v[f[k]].tolist() for k in (j,j+1))
        if triangle[0]!=opposite[0]: continue
        first=[x for x in triangle if x not in opposite]
        last=[x for x in opposite if x not in triangle]
        shared=[x for x in triangle[1:] if x in opposite]
        if len(first)!=1 or len(last)!=1 or len(shared)!=1: continue
        A,B,C,D=map(Vector,(triangle[0],first[0],last[0],shared[0]))
        if D.z<A.z: continue
        c=(A+B+C+D)*.25
        front=(A+B)*.5
        rear=(C+D)*.5
        length=(rear-front).length
        span=(A-B).length
        if not (.029<span<.157):continue
        if second:
            if length<.63 or length>1.17:continue
        else:
            if length<.112 or length>.341 or abs(c.y+.104)<.236:continue
        n=(B-A).cross(rear-front).normalized()
        normal=Vector((c.x-math.copysign(1.52 if second else .76,c.x),c.y+.115,0))
        flip=n.dot(normal)<0.
        if flip: n.negate()
        if abs(n.z)>.668:continue
        def point(u,t,h):
            return A.lerp(B,u).lerp(C.lerp(D,u),t)+n*h
        if second:
            # Three smoked plaques share a narrow relief and tiny set-in heads.
            ranges=[(.032,.122),(.132,.721),(.731,.948)]
        else:
            ranges=[(.08,.931)]
        for lo,hi in ranges:
            border.rows([[point(s,t,.0014) for s in (.018,.982)] for t in (lo,hi)],False,flip)
            rim.rows([[point(s,t,height*rise) for s,height in
                        [(.061,.0018),(.141,.0045),(.83,.0048),(.937,.0018)]]
                        for t,rise in [(lo+.012,.82),(.5*(lo+hi),1.25),(hi-.012,.89)]],False,flip)
        if length>.12:
            stud.orb(point(.49,.879,.006),(.006,.006,.006),6,3)
    rim.finish('Trailing edge • scalloped inserts','detail',material('Satin tungsten',(.129,.127,.128),.518,.712))
    border.finish('Trailing edge • shadow lines','detail',material('Inset steel',(.05,.047,.042),.562,.64))
    stud.finish('Trailing edge • burnished studs','detail',material('Inlaid metal',(.233,.212,.192),.43,.614))
