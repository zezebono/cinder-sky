// The duel pilot sees the last sighting supplied by pursuit.js. Apart from
// the initial spawn it can only fly with the same controls as the player.
import {createFlight} from './flight.js'
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const stick=x=>clamp(x,-1,1)

export function spawnDuelRival(plane,player,ground){
  const sin=Math.sin(player.heading),cos=Math.cos(player.heading)
  const east=player.east-3000*sin+185*cos
  const south=player.south-3000*cos-185*sin
  const altitude=Math.min(10000,Math.max(ground(east,south)+450,player.altitude+68))
  return createFlight(plane,{east,south,altitude,heading:player.heading+Math.PI,speed:player.speed})
}

// Estimate the climb needed along the current turn. A last-second pull can
// still be too late, especially with a damaged wing.
function climb(self,ground){
  let slope=-Infinity
  const track=self.heading+self.slip
  for(let i=1;i<=15;i++){
    const time=i*.4,dist=self.speed*time
    const bearing=track+self.yawRate*time*.5
    const floor=Math.max(0,ground(self.east-dist*Math.sin(bearing),self.south-dist*Math.cos(bearing)))
    const lag=self.speed*Math.min(.95,time*.8)
    slope=Math.max(slope,(floor+155-self.altitude-lag*Math.sin(self.pathAngle))/(dist-lag))
  }
  return Math.atan(slope)
}

export function createDuelPilot(random=Math.random){
  const pose={}
  let direction,commit,evade,alert,rest,flareWait,flares,inbound,release,circle,extend,previous,reverse,returning
  function reset(){
    direction=1
    commit=evade=alert=rest=flareWait=release=circle=extend=0
    flares=6
    inbound=returning=false
    previous=null
    Object.assign(pose,{roll:0,pitch:0,brake:false,boost:false,move:'approach',flash:false})
  }
  reset()
  function step(dt,locked,playing,_near,target,self,ground,missileGap=Infinity,breakaway=null,boundary=null){
    pose.flash=false
    flareWait=Math.max(0,flareWait-dt)
    rest=Math.max(0,rest-dt)
    commit=Math.max(0,commit-dt)
    evade=Math.max(0,evade-dt)
    // Decide once per observed launch. The moving decoys themselves must
    // attract the missile. A late flare or an unlucky break may not work.
    const live=playing&&Number.isFinite(missileGap)
    if(live&&!inbound)release=random()<.55?320+240*random():0
    inbound=live
    if(live&&release&&missileGap<=release&&!flareWait&&flares){
      pose.flash=true
      flares--
      flareWait=2.8
      release=0
    }

    const x=target.east-self.east,z=target.south-self.south,y=target.altitude-self.altitude
    const d=Math.hypot(x,y,z)
    const yaw=wrap(Math.atan2(-x,-z)-self.heading)
    const path=target.pathAngle??target.pitch
    const aspect=Math.cos(target.heading-self.heading)*Math.cos(path)*Math.cos(self.pathAngle)
      +Math.sin(path)*Math.sin(self.pathAngle)
    const passing=aspect<-.66&&Math.abs(yaw)<.65
    // Matched rates can leave two pilots circling forever outside both
    // sights. Reverse the bank to gain separation, then turn back in.
    extend=Math.max(0,extend-dt)
    if(live||d>2800||breakaway)extend=0
    const turn=Math.abs(wrap(target.heading-(previous??target.heading)))>dt*.07
    previous=target.heading
    const orbit=turn&&d<2200&&Math.abs(yaw)>.34&&Math.abs(self.yawRate)>.068
    if(extend||locked||live||breakaway||!orbit)circle=Math.max(0,circle-.4*dt)
    else if((circle+=dt)>6){
      extend=7
      reverse=-Math.sign(self.yawRate)
      circle=commit=0
    }
    // Start the turn before the merge so the player is not left staring at
    // an empty sky during a long straight-line chase.
    if(!breakaway&&!commit&&passing&&d<1170){
      if(!evade)direction=Math.sign(yaw)||1
      commit=4.2
    }
    if(locked||live)alert+=dt
    else alert=0
    if(!rest&&(live||alert>(passing?2.5:1.45))){
      if(!commit)direction=Math.abs(yaw)>.45?Math.sign(yaw):random()<.5?-1:1
      evade=1.8+random()*1.1
      rest=evade+2.4
    }
    const lead=clamp(d/970,.24,2.4)
    const drift=lead*target.speed*Math.cos(path)
    const aim=wrap(Math.atan2(drift*Math.sin(target.heading)-x,drift*Math.cos(target.heading)-z)-self.heading)
    const turning=Math.abs(aim)>.87
    let roll=stick(4.6*(aim-self.yawRate*.56))
    if(commit||evade)roll=direction
    else if(Math.abs(aim)>2.76&&Math.abs(self.bank)>.42)roll=Math.sign(self.bank)
    const rise=y+lead*target.speed*Math.sin(path)
    let pitch=Math.atan2(rise,Math.max(480,d))
    let speed=clamp(target.speed+(d-540)*.18,148,335)
    // Set an attack speed from spacing. Do not slave the throttle to the
    // target when following it through a sudden manoeuvre.
    if(aspect>.64&&Math.abs(yaw)<.61)speed=clamp(219+(d-530)*.13,174,303)
    pose.move=d<520?'press':'pursue'
    if(passing){
      pose.move='approach'
      pitch=Math.max(pitch,0)
      speed=208
    }
    if(turning||commit||evade){
      pose.move=evade?'evade':'turn'
      speed=154
      pitch=clamp(pitch,-.1,.12)
      if(evade)pitch+=.12
    }
    if(extend&&!evade){
      pose.move='extend'
      roll=reverse
      pitch=.025
      speed=205
    }
    if(breakaway&&!evade){
      const {age,side,carry,course}=breakaway
      commit=circle=0
      // Blend a separation turn with steering along the last sight line.
      // The pilot has no updates on the opponent while searching.
      const offset=side*.041*Math.sin(Math.min(1,age/5)*Math.PI)
      const steer=stick(4.6*(wrap(course+offset-self.heading)-self.yawRate*.56))
      const bank=age<3.7?side*.96:0
      roll=bank+(steer-bank)*carry
      pitch=.09*(1-carry)+carry*.075*clamp(2.3-age,0,1)
      speed=185+(breakaway.speed-185)*carry
      pose.move=carry>.5?'flyby':'reposition'
    }
    // Start a bank before the edge. Keep the turn committed as braking
    // reduces the lead distance. Never steer the aircraft by editing its pose.
    if(boundary){
      const {outside,margin,turn}=boundary
      const error=Math.abs(turn)
      const thin=clamp((self.altitude-4500)/4500,0,1)
      const turnDistance=Math.max(800,self.speed*5)+800*thin
      if(outside||margin<turnDistance&&error>Math.PI/2)returning=true
      else if(margin>700&&error<1.05)returning=false
      if(returning){
        extend=circle=commit=evade=0
        roll=error>2.8&&Math.abs(self.bank)>.4?Math.sign(self.bank):stick(4.6*(turn-self.yawRate*.56))
        // Tighten an urgent reversal with pitch, then regain energy on
        // the inward leg. Terrain clearance and stall recovery win below.
        const urgency=clamp(1-margin/(2.5*self.speed),0,1)
        pitch=error>1.75?(.08+.5*urgency)*(1-thin):0
        speed=error>1.7?Math.max(156,self.stallSpeed*1.65):outside?310:210
        pose.move='return'
      }
    }else returning=false
    const floor=climb(self,ground)
    if(floor>pitch){
      pitch=floor
      if(floor>.08){
        roll*=clamp(1.16-2.3*floor,0,1)
        speed=Math.max(196,speed)
        pose.move='climb'
      }
    }
    const slow=self.stalled||self.speed<Math.max(126,self.stallSpeed*1.36)
    if(slow){
      pose.move='recover'
      roll=0
      pitch=Math.max(floor,0)
    }
    pose.roll=roll
    pose.pitch=stick(pitch/.58)
    pose.brake=!slow&&self.speed>Math.max(self.stallSpeed*1.55,speed)+(pose.brake?1:17)
    pose.boost=slow||!pose.brake&&self.speed<speed-(pose.boost?2:13)
    return pose
  }
  return {pose,step,reset}
}
