// Original Cinder Sky art in model space. The cut, movable trim, enamel
// boundaries and display props all take their positions from the same outline.
// 'inset' shortens the attached edge of a leaf at both ends.
// Rows store [x, y, offset from centre, width scale, length scale, paint].
const single = [
  {a:-2.34,b:2.34,w:1.055,inset:.365,y:-.92,outer:-.842,ceiling:-.405,arc:1.83,
    row:[[-.151,-.703,0,.807,1.19,'pearl'],[.151,-.703,0,.807,1.19,'pearl'],
         [-.453,-.695,0,.807,1.19,'pearl'],[.453,-.695,0,.807,1.19,'pearl'],
         [-.752,-.66,-.172,.705,.849,'ivory'],[.752,-.66,-.172,.705,.849,'ivory']]}
]
const twin = [
  {a:-3.84,b:-.125,w:.586,inset:0,y:-.343,outer:-.21,ceiling:.184,arc:1.75},
  {a:.125,b:3.84,w:.586,inset:0,y:-.288,outer:-.21,ceiling:.226,arc:1.75}
].map((cell,i)=>({...cell,row:[-1,1].map(s=>[s*.223,i?-.045:-.091,0,.965,.984,'frost'])}))
export const bellyLayout=second=>second?twin:single
