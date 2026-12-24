import { advanceGaitPhase } from './walking-gait.js'

// Keep all root motion exact at the original render rate. Only far-away
// ordinary NPC gait velocity sampling may run at a reduced cadence.
export const distantGaitHz=15
export function distantGaitFilter(camera,observer,selectedId) {
  const distant=p=>Math.hypot(p.x-camera.position.x,p.y-camera.position.y,p.z-camera.position.z)>=80&&
    (!observer||Math.hypot(p.x-observer.x,p.y-observer.y,p.z-observer.z)>=80)
  return (p,previous,held)=>{
    // Never delay interactions, explicit poses/gestures, passengers,
    // selected actors or vertical transitions. Root pose stays full rate
    // even for eligible residents.
    if(!held||p.id===selectedId||p.vehicleId!=null||previous.vehicleId!=null||
      !p.grounded||!previous.grounded||Math.abs(p.y-previous.y)>.1||
      p.look||previous.look||p.pickup||previous.pickup||p.chat||previous.chat||p.point||previous.point||p.gesture||previous.gesture||
      p.workPose||previous.workPose||p.seated||previous.seated||p.lying||previous.lying)return false
    return distant(p)&&distant(previous)&&distant(held)
  }
}
// Preview the same distance-based gait phase between actual samples. The
// velocity smoothing state stays untouched until the next real evaluation.
export function previewGait(last,point,elapsed,legacy=false) {
  const distance=Math.hypot(point.x-last.x,point.z-last.z)
  const speed=elapsed?Math.min(10,distance/elapsed):0
  const forward=distance?(-(point.x-last.x)*Math.sin(point.yaw)-(point.z-last.z)*Math.cos(point.yaw))*speed/distance:0
  const phase=advanceGaitPhase(last.phase,distance,speed,forward,legacy)
  return {...point,phase,forward:last.forward,side:last.side,air:last.air}
}
