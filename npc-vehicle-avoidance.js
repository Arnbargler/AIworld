// Wider local walker detours for vehicles (humans and active pets). Reuse the live car cell
// index and ordinary walking collision probes, never a global route search.
import { vehicleLength,vehicleWidth,carLocal,carPoint,carGap,carContains,carSegment } from './vehicle-footprint.js'
import { clearMove } from './npc-avoidance.js'
import { forwardRejoins } from './npc-route-recovery.js'

const notice=4.5,range=8
// Keep refuge centers clear of the driver's .48 m yielding envelope.
// A cat can fit in a smaller refuge; the longer dog needs room for
// its nose and body while turning. The shared movement guard remains.
const profiles={
  human:{pad:.4,margin:.8,clearance:.3,prefix:'pedestrian'},
  cat:{pad:.38,margin:.65,clearance:.34,prefix:'pet'},
  dog:{pad:.6,margin:.9,clearance:.5,prefix:'pet'}
}
const count=(traffic,profile,key,amount=1)=>{
  const field=profile.prefix+key
  traffic[field]=(traffic[field]??0)+amount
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

// If a live obstruction invalidated the last leg, favour genuinely
// different directions on this decision instead of immediately reusing it.
function repeatsHeading(p,aim,failed){
  if(!failed)return false
  const ax=aim.x-p.x,az=aim.z-p.z,bx=failed.x-p.x,bz=failed.z-p.z
  return ax*bx+az*bz>.866*Math.hypot(ax,az)*Math.hypot(bx,bz)
}

// Reuse the normal walk probe for both the bypass and the eventual refuge.
function clearLeg(island,car,from,point,clearance){
  if(!carContains(car,from,clearance)&&carSegment(car,from,point,clearance))return false
  return clearMove(island,from,point)
}
function plan(island,p,target,car,hit,{pad,margin,clearance},failed){
  const l=vehicleLength(car)/2+margin,w=vehicleWidth(car)/2+margin
  const corners=[[-l,-w],[-l,w],[l,w],[l,-w]].map(([a,b])=>carPoint(car,a,b))
  const length=dist(p,target)
  const inside=carContains(car,target,pad)
  const rejoin=along(p,target,Math.min(1,hit.exit+.9/Math.max(.01,length)))
  const options=[]
  if(!inside){
    // At most two successive corners are needed around a rectangle.
    // Cheap geometric pruning first, then verify normal walk surfaces.
    for(let i=0;i<4;i++){
      options.push([corners[i],rejoin])
      for(const d of [-1,1])options.push([corners[i],corners[(i+d+4)%4],rejoin])
    }
  }
  const check=(start,points)=>{
    let from=start
    for(const point of points){
      // Real car footprint rejects corner-cutting before the terrain probe.
      // A walker already touching the padded edge may step away from it.
      const reached=clearLeg(island,car,from,point,clearance)
      if(!reached)return false
      from=reached
    }
    return true
  }
  options.sort((a,b)=>Number(repeatsHeading(p,a[0],failed))-Number(repeatsHeading(p,b[0],failed))||pathCost(p,a)-pathCost(p,b))
  for(const points of options)if(check(p,points))return {points,refuge:false}
}

// The driver's existing .48 m yielding envelope plus a small allowance
// for the discrete pose samples. Larger animals keep their own clearance.
// Only the endpoint must clear the future path: a walker can exit that
// area while a yielding car is stopped, using ordinary live collisions.
const refugePad=profile=>Math.max(.62,profile.pad+.12,profile.clearance+.12)
const obstructsSweep=(sweep,p,profile)=>sweep?.some(pose=>carContains(pose,p,refugePad(profile)))??false

function refugePlan(island,p,car,profile,traffic,sweep,failed){
  const {margin,clearance}=profile,q=carLocal(car,p)
  const candidates=[],seen=new Set()
  const add=point=>{
    if(dist(p,point)>5||carContains(car,point,clearance))return
    const key=Math.round(point.x*100)+','+Math.round(point.z*100)
    if(seen.has(key))return
    seen.add(key)
    // Prefer the actual sidewalk, then other off-road ground; never
    // treat the painted stripes or overlapping pavement as the sidewalk.
    const road=traffic.roads
    const preference=road?.count?(road.onPavement(point)?1.5:road.at(point,1)?0:.35):0
    candidates.push({point,score:dist(p,point)+preference+(repeatsHeading(p,point,failed)?2:0),
      unsafe:obstructsSweep(sweep,point,profile)})
  }
  // Original six side/corner candidates, then farther clear directions.
  // All remain strictly local. The fan helps when both car sides lead
  // into turning traffic or the nearest sidewalk is behind the walker.
  for(const extra of [0,.9,1.8]){
    const l=vehicleLength(car)/2+margin+extra,w=vehicleWidth(car)/2+margin+extra,a=clamp(q.along,-l,l)
    for(const [along,side] of [[a,-w],[a,w],[-l,-w],[-l,w],[l,w],[l,-w]])add(carPoint(car,along,side))
  }
  for(let i=0;i<8;i++){
    const angle=car.yaw+i*Math.PI/4
    add({x:p.x+2.5*Math.cos(angle),y:p.y,z:p.z+2.5*Math.sin(angle)})
  }
  candidates.sort((a,b)=>Number(a.unsafe)-Number(b.unsafe)||a.score-b.score)
  // Reject unsafe endpoints geometrically before expensive movement probes.
  // Reserve a few probes for a physical escape when no safe refuge exists;
  // real deadlocks are still possible and visible.
  count(traffic,profile,'RefugeVetoes',candidates.filter(c=>c.unsafe).length)
  let safeProbes=0,fallbackProbes=0
  for(const {point,unsafe} of candidates){
    if(unsafe?fallbackProbes++>=4:safeProbes++>=12)continue
    if(!clearLeg(island,car,p,point,clearance))continue
    if(unsafe)count(traffic,profile,'RefugeFallbacks')
    return {points:[point],refuge:true,unsafe}
  }
}

// A bounded local visibility graph is only needed when the ordinary
// single-car bypass fails. First test rectangles cheaply, then use the
// same wall, terrain and vehicle walk probes as the real movement.
function queuePath(island,p,target,cars,budget,traffic,profile,failed){
  const {pad,clearance}=profile,segmentPad=Math.max(clearance,pad-.04)
  if(dist(p,target)>12||cars.some(c=>carContains(c,target,pad)))return
  const corners=[...cars].sort((a,b)=>Math.min(dist(a,p),dist(a,target))-Math.min(dist(b,p),dist(b,target))).slice(0,6)
    .flatMap(car=>{
      const margin=car.speed<.05?Math.max(pad+.12,clearance+.16,profile.margin-.24):profile.margin
      const l=vehicleLength(car)/2+margin,w=vehicleWidth(car)/2+margin
      return [[-l,-w],[-l,w],[l,w],[l,-w]].map(([a,b])=>carPoint(car,a,b))
    }).filter(q=>dist(p,q)+dist(q,target)<=18&&!cars.some(c=>carContains(c,q,pad)))
  const nodes=[p,target,...corners],cost=nodes.map(()=>Infinity),prev=[],done=new Set()
  cost[0]=0
  while(true){
    let i=-1,best=Infinity
    for(let j=0;j<nodes.length;j++)if(!done.has(j)&&cost[j]+dist(nodes[j],target)<best){
      i=j;best=cost[j]+dist(nodes[j],target)
    }
    if(i<0||best>18)return
    if(i===1){
      const points=[]
      for(let k=i;k!==0;k=prev[k])points.unshift(nodes[k])
      return points
    }
    if(!budget.left)return
    done.add(i)
    for(let j=1;j<nodes.length&&budget.left>0;j++){
      if(done.has(j))continue
      const a=nodes[i],b=nodes[j],next=cost[i]+dist(a,b)+(i===0&&repeatsHeading(a,b,failed)?2.5:0)
      if(next>=cost[j]||next+dist(b,target)>18)continue
      if(cars.some(c=>carSegment(c,a,b,segmentPad)&&
        !(carContains(c,a,segmentPad)&&!carSegment(c,a,b,clearance)&&carGap(c,b)>carGap(c,a))))continue
      budget.left--;count(traffic,profile,'QueueProbes')
      if(!clearMove(island,a,b))continue
      cost[j]=next;prev[j]=i
    }
  }
}

// Store the relevant neighbourhood rather than just the initial blocker.
// A stopped car might not move until the Sim clears a gap in the queue.
const nearbyPoses=cars=>cars.map(c=>({car:c,x:c.x,z:c.z,yaw:c.yaw,stopped:c.speed<.05}))
const sameNeighborhood=(poses,cars)=>poses?.length===cars.length&&poses.every(q=>
  cars.includes(q.car)&&dist(q,q.car)<.35&&Math.abs(q.yaw-q.car.yaw)<.15&&q.stopped===(q.car.speed<.05))
function extendedPlan(island,p,target,obstacle,profile,traffic,context,cars,failed,getSweep){
  const basic=plan(island,p,target,obstacle.car,obstacle.hit,profile,failed)
  if(basic)return basic
  const budget={left:32}
  // When a waypoint is buried in a stopped queue, do not insist on
  // visiting that exact spot if an ordinary later route anchor is reachable.
  const length=dist(p,target),shortTarget=along(p,target,Math.min(1,12/Math.max(.01,length)))
  const points=queuePath(island,p,shortTarget,cars,budget,traffic,profile,failed)
  if(points){count(traffic,profile,'QueuePlans');return {points,refuge:false,queue:true}}
  if(context){
    const {route,index,direction,limit}=context
    for(const anchor of forwardRejoins(route,index,direction,limit,p)){
      const points=queuePath(island,p,anchor.next,cars,budget,traffic,profile,failed)
      if(points){count(traffic,profile,'QueuePlans');return {points,refuge:false,rejoin:anchor.index,queue:true}}
    }
  }
  return refugePlan(island,p,obstacle.car,profile,traffic,getSweep(),failed)
}

// State is scoped to the current walking target and 10 Hz encounter
// revision. Only a nearby, genuinely obstructing car runs corner probes.
// Commit a safe moving detour until completion or a physically blocked step.
export function vehicleSteering(island,actor,target,{direct=false,allowVehicleAvoidance=!direct,dynamic=false,routeContext}={}){
  const grid=island.nearbyResidents,traffic=island.fleet?.traffic,p=actor.p
  const profile=profiles[actor.record?.species]
  if(!allowVehicleAvoidance||!profile||!grid?.revision||!traffic?.cars.length){
    actor.vehicleAvoidance=null;return null
  }
  let s=actor.vehicleAvoidance
  if(!s||s.grid!==grid||s.route!==routeContext?.route||s.routeIndex!==routeContext?.index||s.direction!==routeContext?.direction||s.limit!==routeContext?.limit||grid.tick-s.lastTick>1||(!dynamic&&!same(s.target,target))||(dynamic&&dist(s.target,target)>.5))
    s=actor.vehicleAvoidance={grid,target:copy(target),route:routeContext?.route,routeIndex:routeContext?.index,direction:routeContext?.direction,limit:routeContext?.limit,epoch:-1,lastTick:grid.tick}
  s.lastTick=grid.tick;s.progress=false;s.waiting=false;s.rejoinIndex=undefined
  if(s.epoch!==grid.revision){
    s.epoch=grid.revision
    const previous=s.plan
    // A clear line to the original target halfway around a bumper is
    // NOT a completed bypass. Finish the verified legs; ordinary movement
    // collision checks can invalidate them if the scene changes. This also
    // avoids querying the car index during every successful detour.
    if(!previous||previous.refuge||s.invalid){
      const cars=[...traffic.nearCars(p,range)]
      const obstacle=blocker(cars,p,target,profile)
      // Preview lazily: ordinary successful moving bypasses never need
      // a future footprint. Recheck existing refuges on grid revisions.
      const preview=()=>traffic.refugeSweep(obstacle.car)
      let sweep=obstacle&&(previous?.refuge||s.sweep)?preview():null
      // A stationary car may commit to a different turn/offset. A previously
      // clear refuge can become unsafe without a position or grid change.
      const refugeBlocked=previous?.refuge&&s.sweep!==sweep&&
        obstructsSweep(sweep,previous.points.at(-1),profile)
      const failed=s.invalid||refugeBlocked?previous?.points[previous.index]??previous?.points.at(-1):undefined
      const neighbors=obstacle?[...traffic.nearCars(p,12)]:cars
      const unchanged=s.car&&s.car===obstacle?.car&&dist(s.car,s.carPose)<.35&&
        Math.abs(s.car.yaw-s.carPose.yaw)<.15&&(previous||dist(p,s.attemptPose)<.25)&&
        sameNeighborhood(s.neighbors,neighbors)
      if(!obstacle){
        // A refuge whose blocker has left (or an invalid leg) can return
        // directly to the goal, but never pull the walker back to the
        // old approach line on the wrong side of the car.
        if(!previous||s.invalid||previous.index>=previous.points.length||clearMove(island,p,along(p,target,Math.min(1,notice/Math.max(.01,dist(p,target)))))){
          if(previous){count(traffic,profile,'Rejoins');s.resumeOrigin=copy(p)}
          s.plan=null;s.car=null;s.invalid=false
        }
      }else if(!unchanged||s.invalid||refugeBlocked||!previous&&s.sweep!==sweep){
        s.plan=extendedPlan(island,p,target,obstacle,profile,traffic,routeContext,neighbors,failed,()=>sweep??=preview())
        if(refugeBlocked&&s.plan&&(!s.plan.refuge||!same(s.plan.points.at(-1),previous.points.at(-1))))
          count(traffic,profile,'RefugeRelocations')
        s.neighbors=nearbyPoses(neighbors)
        s.attemptPose=copy(p)
        s.car=obstacle.car;s.carPose={...copy(s.car),yaw:s.car.yaw};s.invalid=false
        if(failed){
          s.resumeOrigin=copy(p)
          if(s.plan&&!repeatsHeading(p,s.plan.points[0],failed))count(traffic,profile,'DirectionChanges')
        }
        if(s.plan){s.plan.index=0;count(traffic,profile,'Detours')}
      }
      s.sweep=sweep
    }
  }
  const d=s.plan
  if(!d)return null
  while(d.index<d.points.length&&dist(p,d.points[d.index])<(d.rejoin!==undefined&&d.index===d.points.length-1?1e-5:.025))d.index++
  if(d.index===d.points.length){
    if(d.refuge){
      if(!d.waited){d.waited=true;count(traffic,profile,'Refuges')}
      s.waiting=true;return {waiting:true}
    }
    count(traffic,profile,'Rejoins');s.plan=null;s.car=null;s.resumeOrigin=copy(p)
    if(d.rejoin!==undefined){s.rejoinIndex=d.rejoin;count(traffic,profile,'ForwardRejoins');return {reached:true}}
    return null
  }
  return {point:d.points[d.index],scale:1}
}
