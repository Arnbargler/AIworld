// Wider local walker detours for vehicles (humans and active pets). Reuse the live car cell
// index and ordinary walking collision probes, never a new route search.
import { carLength,carWidth,carLocal,carPoint,carGap,carContains,carSegment } from './vehicle-footprint.js'
import { clearMove } from './npc-avoidance.js'
import { crossingLocal,waitingEdge } from './crosswalks.js'
import { protectedEdge } from './npc-route-recovery.js'

const notice=4.5,range=8
// Keep refuge centers clear of the driver's .48 m yielding envelope.
// A cat can fit in a smaller refuge; the longer dog needs room for
// its nose and body while turning. The shared movement guard remains.
const profiles={
  human:{pad:.4,margin:.8,clearance:.3,prefix:'pedestrian'},
  cat:{pad:.38,margin:.65,clearance:.34,prefix:'pet'},
  dog:{pad:.6,margin:.9,clearance:.5,prefix:'pet'}
}
const count=(traffic,profile,key)=>{
  const field=profile.prefix+key
  traffic[field]=(traffic[field]??0)+1
}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const copy=p=>({x:p.x,y:p.y,z:p.z})
const same=(a,b)=>a&&b&&a.x===b.x&&a.y===b.y&&a.z===b.z
const along=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t})
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
const pathCost=(p,q)=>q.reduce((n,next,i)=>n+dist(i?q[i-1]:p,next),0)

// Do not steer away from a car already beside us as we walk away. A
// genuine crossing enters the actual clearance rectangle ahead of us.
function blocker(cars,p,target,{pad,clearance}){
  const length=dist(p,target)
  if(length<.001)return
  let best
  for(const car of cars){
    const hit=carSegment(car,p,target,pad)
    if(!hit||hit.enter*length>notice)continue
    if(hit.enter===0&&carGap(car,p)>clearance&&!carSegment(car,p,target,clearance)&&carGap(car,target)>carGap(car,p))continue
    if(!best||hit.enter<best.hit.enter)best={car,hit}
  }
  return best
}

function plan(island,p,target,car,hit,{pad,margin,clearance},complete=false){
  const l=carLength/2+margin,w=carWidth/2+margin
  const corners=[[-l,-w],[-l,w],[l,w],[l,-w]].map(([a,b])=>carPoint(car,a,b))
  const length=dist(p,target)
  const inside=carContains(car,target,pad)
  const rejoin=complete?target:along(p,target,Math.min(1,hit.exit+.9/Math.max(.01,length)))
  const options=[]
  if(!inside){
    // At most two successive corners are needed around a rectangle.
    // Cheap geometric pruning first, then verify normal walk surfaces.
    if(complete)options.push([rejoin])
    for(let i=0;i<4;i++){
      options.push([corners[i],rejoin])
      for(const d of [-1,1])options.push([corners[i],corners[(i+d+4)%4],rejoin])
    }
  }
  const q=carLocal(car,p),a=clamp(q.along,-l,l)
  // If the intended waypoint is underneath the car, move to a safe
  // lateral refuge instead. The driver can then leave and the original
  // waypoint becomes available again; do not mark it as reached early.
  const refuges=[carPoint(car,a,-w),carPoint(car,a,w),...corners]
  const check=(start,points)=>{
    let from=start
    for(const point of points){
      // Real car footprint rejects corner-cutting before the terrain probe.
      // A walker already touching the padded edge may step away from it.
      if(!carContains(car,from,clearance)&&carSegment(car,from,point,clearance))return false
      const reached=clearMove(island,from,point)
      if(!reached||complete&&Math.abs(reached.y-point.y)>.3)return false
      from=reached
    }
    return true
  }
  options.sort((a,b)=>pathCost(p,a)-pathCost(p,b))
  for(const points of options)if((!complete||pathCost(p,points)<=12)&&check(p,points))return {points,refuge:false}
  if(complete)return
  // A blocked rejoin or occupied waypoint can still have a clear side.
  // Prefer the closest side which is outside the driver's swept width.
  refuges.sort((a,b)=>dist(p,a)-dist(p,b))
  for(const point of refuges)if(check(p,[point]))return {points:[point],refuge:true}
}

// Only a marked crossing with an admitted walker and a covered ordinary
// outdoor intermediate waypoint may look ahead. A route often has a long
// next sidewalk segment: a point on that segment is a valid rejoin too.
// Never search beyond three edges, a nearby 8 m radius, or a protected
// transition. Try at most three anchors using the existing corner planner.
function crossingBypass(island,actor,target,obstacle,profile,leg){
  const s=actor.crossingState,p=actor.p,traffic=island.fleet.traffic
  if(!leg||!s?.marked||s.waiting||!target.outdoor||!carContains(obstacle.car,target,profile.pad))return
  const {route,index,direction,limit}=leg,next=index+direction
  if(route[next]!==target||next===limit||protectedEdge(route,index,next))return
  const q=crossingLocal(s.zone,target),origin=crossingLocal(s.zone,p)
  if(Math.abs(q.along)>s.zone.depth/2+1||Math.abs(q.across)>waitingEdge+.75)return
  const candidates=[]
  let travelled=dist(p,target)
  for(let i=next,n=0;i!==limit&&n<3;i+=direction,n++){
    const j=i+direction,a=route[i],b=route[j]
    if(!b?.outdoor||protectedEdge(route,i,j)||Math.abs(b.y-a.y)>.45)break
    const length=dist(a,b)
    for(const d of [...new Set([Math.min(length,1.25),Math.min(length,3),Math.min(length,5)])]){
      if(d<.01||travelled+d>9)continue
      const point=d===length?b:along(a,b,d/length),local=crossingLocal(s.zone,point)
      if(dist(p,point)>8||Math.abs(local.along)>s.zone.depth/2+3||
        Math.abs(local.across)>waitingEdge+1.5||Math.abs(point.y-s.zone.y)>.45||
        s.side*(local.across-q.across)>.15||s.side*(local.across-origin.across)>-.25||
        carContains(obstacle.car,point,profile.pad))continue
      candidates.push({point,index:d===length?j:i})
    }
    travelled+=length
    if(travelled>=9)break
  }
  if(!candidates.length)return
  traffic.crosswalkBypassAttempts=(traffic.crosswalkBypassAttempts??0)+1
  // Prefer a physically reachable point nearer the opposite curb.
  candidates.sort((a,b)=>s.side*(crossingLocal(s.zone,a.point).across-crossingLocal(s.zone,b.point).across))
  for(const bypass of candidates.slice(0,3)){
    const detour=plan(island,p,bypass.point,obstacle.car,null,profile,true)
    if(detour){
      traffic.crosswalkBypassPlans=(traffic.crosswalkBypassPlans??0)+1
      return {...detour,bypass}
    }
  }
}
// Report the actual local route rejoin only after navigation reaches it.
export function completeCrosswalkBypass(island,actor,bypass){
  const traffic=island.fleet.traffic
  traffic.crosswalkBypassRejoins=(traffic.crosswalkBypassRejoins??0)+1
  count(traffic,profiles.human,'Rejoins')
  actor.vehicleAvoidance=null
  return {result:'reached',index:bypass.index}
}

// During a validated bypass, continue aiming for its forward anchor rather
// than requesting curb admission toward the now-behind covered waypoint.
export function crossingAim(actor,target,leg,grid){
  const s=actor.vehicleAvoidance
  const bypass=s?.plan?.bypass
  return bypass&&leg&&s.leg===leg&&s.grid===grid&&grid.tick-s.lastTick<=1&&!s.invalid&&same(s.target,target)?bypass.point:target
}

// State is scoped to the current walking target and 10 Hz encounter
// revision. Only a nearby, genuinely obstructing car runs corner probes.
// Reuse the chosen side until the car moves or a live step is obstructed.
export function vehicleSteering(island,actor,target,{direct=false,allowVehicleAvoidance=!direct,dynamic=false,routeLeg}={}){
  const grid=island.nearbyResidents,traffic=island.fleet?.traffic,p=actor.p
  const profile=profiles[actor.record?.species]
  if(!allowVehicleAvoidance||!profile||!grid?.revision||!traffic?.cars.length){
    actor.vehicleAvoidance=null;return null
  }
  let s=actor.vehicleAvoidance
  if(!s||s.grid!==grid||s.leg!==routeLeg||grid.tick-s.lastTick>1||(!dynamic&&!same(s.target,target))||(dynamic&&dist(s.target,target)>.5))
    s=actor.vehicleAvoidance={grid,leg:routeLeg,target:copy(target),epoch:-1,lastTick:grid.tick}
  s.lastTick=grid.tick;s.progress=false;s.waiting=false
  if(s.epoch!==grid.revision){
    s.epoch=grid.revision
    // A complete crossing rejoin is already checked all the way to the
    // later anchor. Keep following it even if the old car is no longer
    // on the direct line. The live movement guard invalidates it if any
    // car or world obstruction moves into the chosen path.
    if(s.plan?.bypass&&s.invalid){s.plan=null;s.car=null}
    if(!s.plan?.bypass){
      const cars=[...traffic.nearCars(p,range)]
      const obstacle=blocker(cars,p,target,profile)
      const previous=s.plan
      // A walker can acquire marked-crossing intent after the first car
      // encounter. New admission is a real change to the available route
      // choices, even if the blocking vehicle has not moved.
      const crossing=routeLeg&&actor.crossingState?.marked&&!actor.crossingState.waiting?actor.crossingState:null
      const unchanged=(!crossing||crossing===s.crossing)&&s.car&&s.car===obstacle?.car&&dist(s.car,s.carPose)<.35&&
        Math.abs(s.car.yaw-s.carPose.yaw)<.15&&(previous||dist(p,s.attemptPose)<.25)
      if(!obstacle){
        // The car has gone. Only keep a previous leg if the short direct
        // return to the original target is obstructed by static geometry.
        if(!previous||previous.index>=previous.points.length||clearMove(island,p,along(p,target,Math.min(1,notice/Math.max(.01,dist(p,target)))))){
          if(previous)count(traffic,profile,'Rejoins')
          s.plan=null;s.car=null
        }
      }else if(!unchanged||s.invalid){
        s.plan=crossingBypass(island,actor,target,obstacle,profile,routeLeg)??plan(island,p,target,obstacle.car,obstacle.hit,profile)
        s.attemptPose=copy(p);s.crossing=crossing
        s.car=obstacle.car;s.carPose={...copy(s.car),yaw:s.car.yaw};s.invalid=false
        if(s.plan){s.plan.index=0;count(traffic,profile,'Detours')}
      }
    }
  }
  const d=s.plan
  if(!d)return null
  while(d.index<d.points.length-(d.bypass?1:0)&&dist(p,d.points[d.index])<.025)d.index++
  if(d.index===d.points.length){
    if(d.refuge){
      if(!d.waited){d.waited=true;count(traffic,profile,'Refuges')}
      s.waiting=true;return {waiting:true}
    }
    count(traffic,profile,'Rejoins');s.plan=null;s.car=null;return null
  }
  return {point:d.points[d.index],scale:1,bypass:d.index===d.points.length-1?d.bypass:undefined}
}
