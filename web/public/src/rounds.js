// A second gamepad, with no access to the scene or the flight integrator.
// Only the initial placement belongs to the round. Every later move is input.
import {createFlight} from './flight.js'
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const stick=x=>Math.max(-1,Math.min(1,x))

export function spawnRival(plane,player,d,ground,drill=false){
  const yaw=player.heading+(drill?-.006:.063)
  const elevation=Math.max(-.48,Math.min(.52,player.pitch+(drill?.018:.064)))
  const ahead=d*Math.cos(elevation)
  const east=player.east-ahead*Math.sin(yaw)
  const south=player.south-ahead*Math.cos(yaw)
  const altitude=Math.min(10000,Math.max(ground(east,south)+93,player.altitude+d*Math.sin(elevation)))
  return createFlight(plane,{east,south,altitude,heading:player.heading,pitch:player.pitch,
    speed:player.speed})
}

export function createRival(random=Math.random){
  const pose={roll:0,pitch:0,brake:false,boost:false,move:'cruise',flash:false}
  let wait,elapsed,direction,span,pause,rest,clock
  function reset(){
    wait=null
    elapsed=span=rest=clock=0
    pause=false
    pose.roll=pose.pitch=0
    pose.brake=pose.boost=pose.flash=false
    pose.move='cruise'
  }
  function choose(dt,locked,playing,near,gap){
    if(!locked&&!playing)wait=null
    if(wait===null&&locked&&!rest)wait=1.47+random()*2.52
    if(wait===null)return
    wait-=dt
    if(wait>0)return
    if(!pause&&random()<.16){
      pause=true
      wait=.55+random()*.85
      return
    }
    pause=false
    wait=null
    const roll=random()
    pose.flash=near&&playing&&roll<.41
    pose.move=pose.flash?'fan':roll>.72?'dash':'turn'
    direction=random()>.5?1:-1
    span=1.9+.00145*Math.min(1500,gap)+random()*.35
    elapsed=0
  }
  function step(dt,locked,playing,near,player,self,spacing){
    pose.flash=false
    rest=Math.max(0,rest-dt)
    clock+=dt
    const x=self.east-player.east,z=self.south-player.south
    const gap=Math.hypot(x,z)
    if(pose.move==='cruise')choose(dt,locked,playing,near,gap)
    if(pose.move!=='cruise'){
      elapsed+=dt
      if(elapsed<span){
        pose.roll=direction*(pose.move==='dash'?.97:1)
        pose.pitch=pose.move==='dash'?.24:-.14
        pose.boost=pose.move==='dash'
        pose.brake=false
        return pose
      }
      pose.move='cruise'
      rest=.8
    }

    // Fly back towards the moving formation with the same sticks and
    // throttle buttons as the player. A missed turn can leave us behind.
    const sin=Math.sin(player.heading),cos=Math.cos(player.heading)
    const ahead=-sin*x-cos*z,across=cos*x-sin*z
    const target=Math.min(1500,spacing)
    const drift=Math.min(32,target*.065)*Math.cos(clock*.46)
    const aim=player.heading+Math.atan2(across+drift,Math.max(650,target-ahead+250))
    pose.roll=stick(4.2*wrap(aim-self.heading)-1.8*self.yawRate)
    const level=player.altitude+Math.min(88,target*.064)+12*Math.sin(clock*.78)
    pose.pitch=stick((level-self.altitude)/220-self.pathAngle*.62+player.pitch)
    const error=target-ahead+3.5*(player.speed-self.speed)
    const aligned=Math.cos(self.heading-player.heading)>.64
    pose.boost=aligned&&error>(pose.boost?10:57)
    pose.brake=aligned&&error<(pose.brake?-12:-65)
    return pose
  }
  reset()
  return {pose,step,reset}
}
