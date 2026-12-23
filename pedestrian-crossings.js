// Curb intent and right-of-way, not a stuck-actor watchdog. Only walkers
// approaching a road and cars near an occupied marked crossing do extra work.
import { crossingIndex,roadIndex,crossingLocal,crossingPoint,curb,waitingEdge } from './crosswalks.js'
import { carLength,carWidth } from './vehicle-footprint.js'
import { lanePose } from './traffic-network.js'
import { traitValue } from './npc-personality.js'

function carBox(c,car){
  if(Math.abs(c.y-car.y)>1.5)return null
  const q=crossingLocal(c,car),dx=-Math.sin(car.yaw),dz=-Math.cos(car.yaw)
  const h=Math.cos(c.angle),s=Math.sin(c.angle),along=dx*h+dz*s,across=-dx*s+dz*h
  return {...q,heading:along,
    length:Math.abs(along)*carLength/2+Math.abs(across)*carWidth/2,
    width:Math.abs(across)*carLength/2+Math.abs(along)*carWidth/2}
}
export function overlapsCrosswalk(c,car){
  const b=carBox(c,car)
  return b&&Math.abs(b.across)<curb+b.width+.15&&Math.abs(b.along)<c.depth/2+b.length+.2
}
// A car already in the box (even stopped in a queue) must clear it first.
// A fast approach too close to brake gets precedence over a new pedestrian.
function approaching(c,car,jaywalkMargin=0){
  const b=carBox(c,car)
  if(!b||Math.abs(b.across)>curb+b.width+.2)return false
  const gap=Math.abs(b.along)-c.depth/2-b.length
  if(gap<=.35)return true
  return car.speed>.05&&b.along*b.heading<0&&gap<car.speed**2/8+car.speed*.12+.8+jaywalkMargin
}

export class PedestrianCrossings {
  constructor(villages=[]){
    this.marked=crossingIndex(villages);this.roads=roadIndex(villages)
    this.entries=new Map();this.active=new Map()
    this.legal=0;this.jaywalks=0;this.deliberate=0;this.admitted=0;this.waitSeconds=0
  }
  release(actor,s){
    if(s.marked){
      const people=this.active.get(s.marked)
      people?.delete(actor);if(!people?.size)this.active.delete(s.marked)
    }
    this.entries.delete(actor);if(actor.crossingState===s)actor.crossingState=null
  }
  // Entries are released on an observed curb exit, cancellation or loss of
  // walking intent outside the road. Nobody is moved or unstuck by elapsed time.
  observe(actor,s){
    const p=actor.p,q=crossingLocal(s.zone,p),along=Math.abs(q.along)
    if(!p.grounded||p.seated||p.lying||p.vehicleId||Math.abs(p.y-s.zone.y)>.6){this.release(actor,s);return false}
    if(s.entered&&q.across*s.side<=-curb-.18){
      if(s.marked&&along<=s.zone.depth/2+.65)this.legal++
      else {this.jaywalks++;if(s.intentional)this.deliberate++}
      this.release(actor,s);return false
    }
    if(s.entered&&q.across*s.side>=curb+.18){this.release(actor,s);return false}
    if(Math.abs(q.across)<curb-.02)s.entered=true
    if(q.across*s.side>waitingEdge+.65||along>s.zone.depth/2+1){
      this.release(actor,s);return false
    }
    return true
  }
  refresh(){
    for(const [actor,s] of this.entries)this.observe(actor,s)
  }
  // Actual end of the actor's controller update, not a timed escape.
  // A canceled approach loses its claim; a person still in the stripe
  // retains right-of-way even when they stop to chat.
  beginWalkerTick(actor){if(actor.crossingState)actor.crossingState.called=false}
  endWalkerTick(actor){
    const s=actor.crossingState
    if(!s)return
    if(!this.observe(actor,s))return
    if(!s.called&&!s.entered)this.release(actor,s)
  }
  walk(actor,target,traffic){
    if(actor.record?.species!=='human'||!this.roads.count)return false
    const p=actor.p,steps=traffic.steps
    let s=actor.crossingState
    if(s&&this.entries.get(actor)!==s)s=actor.crossingState=null
    if(s){
      s.called=true
      if(!this.observe(actor,s))s=null
    }
    if(!s){
      // Query at most at 10 Hz for normal long legs (and immediately for
      // a new target). A walker travels <.2 m between those observations.
      const epoch=Math.floor(steps/2)
      if(actor.crossingProbeEpoch===epoch&&actor.crossingProbeTarget===target)return false
      actor.crossingProbeEpoch=epoch;actor.crossingProbeTarget=target
      const road=this.roads.at(p,true)
      if(!road)return false
      const entering=z=>{
        const q=crossingLocal(z,p),goal=crossingLocal(z,target),side=Math.sign(q.across)
        return side&&Math.abs(q.across)>=curb+.15&&Math.abs(q.across)<=waitingEdge+.15&&
          side*goal.across<curb-.05&&side*(goal.across-q.across)<-.12
      }
      const marked=this.marked.at(p,.25,entering)
      if(!marked&&!entering(road))return false
      const q=crossingLocal(road,p)
      const z=marked??{...crossingPoint(road,q.along,0),angle:road.angle,depth:2.8}
      const sign=Math.sign(crossingLocal(z,p).across)
      // A non-marked crossing uses the actual curb entry as its local
      // gap-check box. It does not reserve the road before stepping in.
      s={zone:z,marked,side:sign,entered:false,waiting:true,intentional:!!target.jaywalk,called:true,since:steps,checked:-1}
      actor.crossingState=s;this.entries.set(actor,s)
    }
    if(!s.waiting)return false
    const q=crossingLocal(s.zone,p),goal=crossingLocal(s.zone,target)
    if(s.side*(goal.across-q.across)>=-.04){this.release(actor,s);return false}
    if(Math.abs(q.across)<waitingEdge-.12)return {point:crossingPoint(s.zone,q.along,s.side*waitingEdge)}
    if(s.checked!==steps){
      s.checked=steps
      // Other walkers can share an already reserved stripe. For the first
      // pedestrian or a jaywalker, inspect only the local live car bucket.
      const clear=()=>{
        const margin=s.marked?0:1.4-.009*traitValue(actor.record,'scofflaw')
        for(const car of traffic.nearCars(s.zone,13))if(approaching(s.zone,car,margin)){s.blocker=car;return false}
        s.blocker=null;return true
      }
      if(clear()){
        s.waiting=false
        if(s.marked){
          if(!this.active.has(s.marked))this.active.set(s.marked,new Set())
          this.active.get(s.marked).add(actor)
        }
        this.admitted++;this.waitSeconds+=(steps-s.since)/20
      }
    }
    return s.waiting
  }
  stopMargin(run){
    const base=Math.min(3.2,run.length*.85)
    if(run.loop)return base
    const terminal=run.parts.at(-1).lane,marked=this.marked.junction(terminal.toKey)
    if(!marked.length)return base
    let margin=base
    // Walk backward over the last few metres of the actual continuous
    // lane, including any internal curved connectors. Find the earliest
    // front-bumper conflict and leave an additional clearance buffer.
    const limit=Math.min(14,run.length)
    for(let d=0;d<=limit;d+=.25){
      const s=run.length-d,part=run.parts.findLast(p=>p.offset<=s)
      const pose={...lanePose(part.turn??part.lane,s-part.offset),y:terminal.y}
      if(marked.some(c=>overlapsCrosswalk(c,pose)))margin=Math.max(margin,d+.65)
    }
    // Very short approaches may not have a full car-length of storage.
    // Preserve the existing bounded allowance; normal collision/priority
    // checks still apply, without reversing or forcing a vehicle away.
    return Math.min(run.length*.85,margin)
  }
  // Use the actual predicted car pose and the same live priority state
  // through straight lanes, curves, and existing junction reservations.
  clearance(driver,horizon){
    if(!this.active.size)return Infinity
    const car=driver.car,local=[]
    for(const c of this.marked.near(car.x,car.z,horizon+6)){
      const people=this.active.get(c)
      // A vehicle must be able to leave a box it already occupies.
      if(people?.size&&!overlapsCrosswalk(c,car))local.push(c)
    }
    if(!local.length)return Infinity
    for(let s=.25;s<=horizon+.5;s+=.25){
      const p=driver.ahead(s),c=local.find(c=>overlapsCrosswalk(c,p))
      if(c){driver.crosswalkBlocker=this.active.get(c).values().next().value;return s}
    }
    return Infinity
  }
  stats(){
    let waiting=0,crossing=0
    for(const s of this.entries.values()){waiting+=Number(s.waiting);crossing+=Number(!s.waiting)}
    return {crosswalkCount:this.marked.crossings.length,legalCrossings:this.legal,jaywalkCrossings:this.jaywalks,
      crossingWaiting:waiting,crossingActive:crossing,crossingReservations:this.active.size,deliberateJaywalks:this.deliberate,
      crossingAdmissions:this.admitted,crossingAvgWait:this.waitSeconds/Math.max(1,this.admitted)}
  }
}
