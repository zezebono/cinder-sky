// A single deformation field covers the Su-57's hood, mouldings, bedding
// and adjacent skin. Positions are in the unposed, Y-up GLB model frame.
const finished = new WeakSet()
const parts = new Set([
  'Monocoque','Crown glass','Crown • rear bedding -1','Crown • rear bedding 1',
  'Sill and arc • elastomer','Window surround • rolled lip','Sill • studs',
  'Tub • graphite','Undercut • satin trim','Crown • enamel','Crown • lapis'
])
function ease(a,b,x){
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}
function offset(x,y,z,out){
  const side=1-ease(.60,1.54,Math.abs(x))
  const lower=side*ease(-.19,.49,y)
  const nose=ease(-9.82,-8.14,z)
  const back=1-ease(-6.19,-4.93,z)
  const crown=ease(.54,1.024+.129*ease(.14,.54,Math.abs(x)),y)
  out[0]=-.164*lower*nose*back*(1-crown)
  // Rotate the painted hoop towards vertical with a soft longitudinal shear.
  // The glass under the frame moves with it. The highest part stays fixed.
  const arch=ease(-8.18,-7.52,z)*(1-ease(-7.025,-6.315,z))
  out[1]=lower*arch*(1-ease(1.104,1.31,y))*(.067-.145*ease(.54,1.014,y))
}

export function refineHood(root){
  const h=.0005,scale=.5/h
  const point=[0,0],lo=[0,0],hi=[0,0]
  root.traverse(o=>{
    if(!o.isMesh||!parts.has(o.userData.mesh_id||o.name.replaceAll('_',' ')))return
    const g=o.geometry
    if(finished.has(g))return
    const p=g.getAttribute('position'),n=g.getAttribute('normal')
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      if(z<=-9.82||z>=-4.93||y<=-.19||y>=1.31||Math.abs(x)>=1.54)continue
      offset(x,y,z,point)
      if(point[0]===0&&point[1]===0)continue
      // Transform the authored split normals by the cofactor of the local
      // Jacobian. Recomputing face normals here would expose the UV seams.
      offset(x-h,y,z,lo);offset(x+h,y,z,hi)
      const a=(hi[0]-lo[0])*scale,d=(hi[1]-lo[1])*scale
      offset(x,y-h,z,lo);offset(x,y+h,z,hi)
      const b=1+(hi[0]-lo[0])*scale,e=(hi[1]-lo[1])*scale
      offset(x,y,z-h,lo);offset(x,y,z+h,hi)
      const c=(hi[0]-lo[0])*scale,f=1+(hi[1]-lo[1])*scale
      const nx=n.getX(i),ny=n.getY(i),nz=n.getZ(i)
      const u=(b*f-c*e)*nx+(c*d-a*f)*ny+(a*e-b*d)*nz
      const v=f*ny-e*nz,w=b*nz-c*ny
      const length=Math.hypot(u,v,w)||1
      n.setXYZ(i,u/length,v/length,w/length)
      p.setXYZ(i,x,y+point[0],z+point[1])
    }
    n.needsUpdate=p.needsUpdate=true
    g.computeBoundingBox()
    g.computeBoundingSphere()
    finished.add(g)
  })
}
