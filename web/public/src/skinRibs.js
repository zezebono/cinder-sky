// Each binding starts with an offset into two consecutive 19-value ribs.
// Neighbouring vertices usually share that pair. Reuse both transforms for
// the run, keeping the original order for welds, UV seams and later cuts.
export function drawRibs(data,table,a,b){
  let i=0,k=0
  while(i<data.length){
    const m=data[i]|0,h=m+19
    // Centre, two section axes, and the three normal-matrix columns.
    const cx=table[m],cy=table[m+1],cz=table[m+2]
    const ux=table[m+3],uy=table[m+4],uz=table[m+5]
    const wx=table[m+6],wy=table[m+7],wz=table[m+8]
    const xx=table[m+9],xy=table[m+10],xz=table[m+11]
    const yx=table[m+12],yy=table[m+13],yz=table[m+14]
    const zx=table[m+15],zy=table[m+16],zz=table[m+17]
    const dent0=table[m+18]

    const cx1=table[h],cy1=table[h+1],cz1=table[h+2]
    const ux1=table[h+3],uy1=table[h+4],uz1=table[h+5]
    const wx1=table[h+6],wy1=table[h+7],wz1=table[h+8]
    const xx1=table[h+9],xy1=table[h+10],xz1=table[h+11]
    const yx1=table[h+12],yy1=table[h+13],yz1=table[h+14]
    const zx1=table[h+15],zy1=table[h+16],zz1=table[h+17]
    const dent1=table[h+18]
    do{
      const t=data[i+1],r=1-t,u=data[i+2],w=data[i+3]
      const x=data[i+4],y=data[i+5],z=data[i+6]
      const dent=data[i+7]*(r*dent0+t*dent1)
      const dx=r*(xx*x+yx*y+zx*z)+t*(xx1*x+yx1*y+zx1*z)
      const dy=r*(xy*x+yy*y+zy*z)+t*(xy1*x+yy1*y+zy1*z)
      const dz=r*(xz*x+yz*y+zz*z)+t*(xz1*x+yz1*y+zz1*z)
      b[k]=dx
      b[k+1]=dy
      b[k+2]=dz
      // Apply dents using unrounded directions before the Float32 store.
      a[k]=r*(cx+u*ux+w*wx)+t*(cx1+u*ux1+w*wx1)+dent*dx
      a[k+1]=r*(cy+u*uy+w*wy)+t*(cy1+u*uy1+w*wy1)+dent*dy
      a[k+2]=r*(cz+u*uz+w*wz)+t*(cz1+u*uz1+w*wz1)+dent*dz
      i+=8
      k+=3
    }while(i<data.length&&data[i]===m)
  }
}
