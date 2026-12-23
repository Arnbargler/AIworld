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
  return {...q,heading:along,transverse:across,
    length:Math.abs(along)*carLength/2+Math.abs(across)*carWidth/2,
    width:Math.abs(across)*carLength/2+Math.abs(along)*carWidth/2}
}
export function overlapsCrosswalk(c,car){
  const b=carBox(c,car)
  return b&&Math.abs(b.across)<curb+b.width+.15&&Math.abs(b.along)<c.depth/2+b.length+.2
}
// Real occupancy, not the padded braking box above. Check all four
// separating axes for a car at an angle to the stripe. A bumper that
// merely touches the stripe (or its safety buffer) is not committed.
export function occupiesCrosswalk(c,car){
  return occupiesBox(c,carBox(c,car))
}
function occupiesBox(c,b){
  if(!b)return false
  const h=c.depth/2,a=b.heading,t=b.transverse
  return Math.abs(b.along)<h+b.length&&Math.abs(b.across)<curb+b.width&&
    Math.abs(b.along*a+b.across*t)<carLength/2+Math.abs(a)*h+Math.abs(t)*curb&&
    Math.abs(-b.along*t+b.across*a)<carWidth/2+Math.abs(t)*h+Math.abs(a)*curb
}
// At a marked stripe, a car has priority over a curbside walker only
// when physically committed, or closing too fast to brake short of it.
// A stationary car near the line must yield, even inside the brake buffer.
function committedCar(c,car){
  const b=carBox(c,car)
  if(occupiesBox(c,b))return true
  if(!b||car.speed<=.05)return false
  // Only a real intersection along the current forward heading counts
  // as an unavoidable approach. A nearby angled/parallel car whose
  // braking envelope misses the stripe is not entitled to priority.
  const h=c.depth/2,a=b.heading,t=b.transverse
  let start=0,end=car.speed**2/8+car.speed*.12+.55
  const axis=(offset,velocity,extent)=>{
    if(Math.abs(velocity)<1e-8)return Math.abs(offset)<extent
    const u=(-extent-offset)/velocity,v=(extent-offset)/velocity
    start=Math.max(start,Math.min(u,v));end=Math.min(end,Math.max(u,v))
    return start<end
  }
  return axis(b.along,a,h+b.length)&&axis(b.across,t,curb+b.width)&&
    axis(b.along*a+b.across*t,1,carLength/2+Math.abs(a)*h+Math.abs(t)*curb)&&
    axis(-b.along*t+b.across*a,0,carWidth/2+Math.abs(t)*h+Math.abs(a)*curb)
}
// Unmarked crossings retain their existing gap policy.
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
  unreserve(actor,s){
    if(s.marked){
      const people=this.active.get(s.marked)
      people?.delete(actor);if(!people?.size)this.active.delete(s.marked)
    }
  }
  release(actor,s){
    this.unreserve(actor,s)
    this.entries.delete(actor);if(actor.crossingState===s)actor.crossingState=null
  }
  admit(actor,s,steps){
    s.waiting=false;s.blocker=null
    if(s.marked){
      if(!this.active.has(s.marked))this.active.set(s.marked,new Set())
      this.active.get(s.marked).add(actor)
    }
    this.admitted++;this.waitSeconds+=(steps-s.since)/20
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
      const entering=(z,marked=false)=>{
        const q=crossingLocal(z,p),goal=crossingLocal(z,target),side=Math.sign(q.across)
        return side&&Math.abs(q.across)>=(marked?curb-.02:curb+.15)&&Math.abs(q.across)<=waitingEdge+.15&&
          side*goal.across<curb-.05&&side*(goal.across-q.across)<-.12
      }
      // A route starting or rejoining inside a marked stripe already
      // has a pedestrian in the roadway. It need not return to a curb
      // to acquire priority. Do not claim a stripe for walking along it.
      const inside=z=>{
        const q=crossingLocal(z,p),goal=crossingLocal(z,target)
        return Math.abs(q.across)<curb-.02&&Math.abs(q.along)<=z.depth/2&&Math.abs(goal.across-q.across)>.12
      }
      const marked=this.marked.at(p,.25,z=>entering(z,true)||inside(z))
      if(!marked&&!entering(road))return false
      const q=crossingLocal(road,p)
      const z=marked??{...crossingPoint(road,q.along,0),angle:road.angle,depth:2.8}
      const entered=!!marked&&inside(marked)
      const sign=entered?-Math.sign(crossingLocal(z,target).across-crossingLocal(z,p).across):Math.sign(crossingLocal(z,p).across)
      // A non-marked crossing uses the actual curb entry as its local
      // gap-check box. It does not reserve the road before stepping in.
      s={zone:z,marked,side:sign,entered,waiting:true,intentional:!!target.jaywalk,called:true,since:steps,checked:-1}
      actor.crossingState=s;this.entries.set(actor,s)
    }
    if(s.marked&&s.entered){
      // Once actually crossing, do not hand priority back to a waiting
      // vehicle. The usual walker/car collision checks still apply.
      if(s.waiting)this.admit(actor,s,steps)
      return false
    }
    const q=crossingLocal(s.zone,p),goal=crossingLocal(s.zone,target)
    if(s.marked&&!s.entered&&s.side*(goal.across-q.across)>=-.04){this.release(actor,s);return false}
    if(!s.waiting){
      // An admission at the curb is not physical commitment. A turning
      // car already on the stripe may have cleared another corner into
      // this one before the pedestrian stepped off. Yield to the real
      // occupancy, not a wait timer or an uncommitted approaching car.
      if(s.marked&&s.checked!==steps){
        s.checked=steps
        for(const car of traffic.nearCars(s.zone,6))if(occupiesCrosswalk(s.zone,car)){
          this.unreserve(actor,s);s.waiting=true;s.blocker=car;s.since=steps;break
        }
      }
      if(!s.waiting)return false
    }
    // Marked crossings can grant priority right at the curb. Retreat
    // only when the committed car actually needs the stripe. Leave
    // unmarked gap-check timing and waiting geometry unchanged.
    if(!s.marked){
      if(s.side*(goal.across-q.across)>=-.04){this.release(actor,s);return false}
      if(Math.abs(q.across)<waitingEdge-.12)return {point:crossingPoint(s.zone,q.along,s.side*waitingEdge)}
    }
    if(s.checked!==steps){
      s.checked=steps
      // Existing admissions keep other approaching cars waiting, but do
      // not invite a new walker into a car already occupying the stripe.
      // Check the same live local car bucket as before.
      const margin=s.marked?0:1.4-.009*traitValue(actor.record,'scofflaw')
      s.blocker=null
      for(const car of traffic.nearCars(s.zone,13)){
        if(s.marked?committedCar(s.zone,car):approaching(s.zone,car,margin)){
          s.blocker=car;break
        }
      }
      if(!s.blocker)this.admit(actor,s,steps)
    }
    if(s.waiting&&s.marked&&Math.abs(q.across)<waitingEdge-.12)
      return {point:crossingPoint(s.zone,q.along,s.side*waitingEdge)}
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
      // Only a physically committed car may clear the crossing, and
      // ordinary person clearance still prevents driving into a walker.
      // A bumper in the padded lookahead box alone must yield.
      if(people?.size&&!occupiesCrosswalk(c,car))local.push(c)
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
