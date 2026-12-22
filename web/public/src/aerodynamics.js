// SI units, per unit mass. The coefficients describe game handling profiles,
// not measured airframe polars. The map stays in the troposphere (0–10 km).
// NASA Glenn metric atmosphere, lift equation and induced drag coefficient:
// https://www.grc.nasa.gov/www/k-12/airplane/atmosmet.html
// https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/
// https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/induced-drag-coefficient/
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
export const gravity=9.81
export const profiles=[
  {loading:346,slope:5.42,clMax:1.53,cd0:.047,k:.097,spool:3.25,thrust:20.25,roll:6.9,bank:1.284},
  {loading:362,slope:5.68,clMax:1.62,cd0:.045,k:.103,spool:2.92,thrust:18.95,roll:7.34,bank:1.291}
]

export function sampleAir(s){
  const temp=288.14-.00649*clamp(s.altitude,0,10000)
  const rho=101.29*(temp/288.08)**5.256/(.2869*temp)
  s.airDensity=rho
  s.soundSpeed=Math.sqrt(1.4*287.05*temp)
  s.mach=s.speed/s.soundSpeed
  s.dynamicPressure=.5*rho*s.speed*s.speed
  return s
}

// Rounded limiter is linear near trim. A tanh applied to total CL would
// bleed altitude even in perfectly trimmed 1 g flight.
function limit(x,cap){
  const a=Math.abs(x)
  return a<.75*cap?x:Math.sign(x)*cap*(.75+.25*Math.tanh(4*a/cap-3))
}

export function forces(s,p,nose,bank,h,pitchLoss,rollLoss){
  const g=gravity,v=s.speed,q=s.dynamicPressure/p.loading
  const alpha=nose-s.pathAngle,incidence=Math.sin(alpha)
  const wing=1-.43*rollLoss-.2*pitchLoss
  const high=smooth((s.mach-.82)/.29)
  const slope=p.slope*(1-.19*high)
  const maximum=p.clMax*wing*(1-.13*high)
  const up=Math.cos(bank),side=Math.sin(bank)
  const gravityNormal=g*Math.cos(s.pathAngle)
  const coordinated=gravityNormal/Math.max(.27,Math.cos(s.bank))
  s.trimLift+=(coordinated-s.trimLift)*(-Math.expm1(-4*h))
  const trim=Math.min(s.trimLift/Math.max(.01,q),.94*maximum)
  const angle=alpha+trim/slope
  // Flow separation has memory. Recover progressively after unloading.
  const stall=s.stallAmount??0
  const separated=Math.max(stall,smooth((Math.abs(angle)-.29)/.32))
  s.separation+=(separated-s.separation)*(-Math.expm1((separated>s.separation?-6:-3.5)*h))
  s.aoa=angle
  const upright=smooth((up+.12)/.82)
  // Elevator feed-forward gives a prompt response while pitch inertia
  // builds. Leading-edge devices retain control at high incidence.
  const elevator=.114*s.pitchRate+.61*incidence
  const cl=limit(trim+slope*(incidence+elevator)*(.1+.9*upright),maximum)*(1-.48*s.separation)
  const raw=q*cl
  const lift=limit(raw,(raw<0?5.2:9)*g)
  // The airframe and path still diverge during the assisted high-alpha
  // maneuver. Keep its extra pitch authority out of ordinary flight.
  const assist=smooth((s.maneuver?.alpha??0)/.06)
  const maxNormal=(s.maneuver?.recover?103:116)*(1-.46*pitchLoss)
  const pull=s.trimLift+maxNormal*Math.tanh(6.15*v*incidence/maxNormal)
  const spin=s.maneuver?.kind==='roll'?s.maneuver:null
  const preload=spin?g*.89*smooth(Math.abs(spin.rate)/2.2)*(1-smooth(Math.abs(spin.roll)/1.28)):0
  // Pull through knife-edge and ease off as the wings pass inverted.
  // Equal opposite banks unwind the turn while retaining the side step.
  const bankPull=spin?Math.min(41,q*.76*wing)*smooth(Math.abs(spin.rate)/2.2)*side*side*(1-.35*up):0
  const combined=lift+(pull-lift)*assist+preload+bankPull
  const normal=(spin?Math.min(combined,9*g):combined)*(1-.8*stall)
  s.normalG=normal/g
  s.upForce=normal*up-gravityNormal
  // The pedal assist coordinates an arcade descending turn even when
  // pushing forward unloads the wings. It stays out of axial rolls.
  s.turnForce=side*(1-.84*stall)*(spin?normal:Math.max(s.trimLift*.93,normal)*1.13)
  // Parasite, wave, lift-induced, separated-flow and airbrake drag.
  const wave=.038*smooth((s.mach-.82)/.24)*(1-.44*smooth((s.mach-1.04)/.27))
  const induced=p.k*(lift/Math.max(.01,q))**2
  const form=.43*incidence*incidence+.13*s.separation
  const rolling=spin ? .0025*spin.rate**2 : 0
  s.dragAccel=q*(p.cd0+wave+induced+form+rolling+.37*s.brake)+assist*.00084*(pull-s.trimLift)**2
  const density=s.airDensity/1.225
  const cruiseQ=.5*s.airDensity*211**2/p.loading
  const trimDrag=p.cd0*cruiseQ+p.k*g*g/cruiseQ
  const cruise=Math.max(.48,trimDrag+clamp((211-v)*.085,-4.5,6.7))
  const full=(p.thrust+10*(1-smooth((v-245)/132)))*density**.64
  s.thrustAccel=(cruise*(1-.84*stall)*(1-s.power)+full*s.power)*(1-.77*s.brake)
  // The arcade climb retains its short engine surge, with a spool-down.
  s.thrustAccel+=assist*s.power*15*density**.35
}
