// Server-authoritative virtual cars. Static cabins/slabs at each landing,
// one logical car per site; nothing moves vertically except its occupants.
import { lowRiseDesigns } from './client/assets/buildings/low-rise-designs.js'
import { localPoint,siteAt,doorId,doorHit } from './client/buildings.js'
import { worldPoint,navigationStep } from './navigation.js'
import { walkingSpeedFor } from './npc-mobility.js'
import { npcRandom,traitRange } from './npc-personality.js'
import { tick } from './client/movement.js'
import { enclosedOfficeKeys } from './client/assets/buildings/office-specs.js'

const dwell=3,doorDelay=.75,speed=2.5
const key=site=>site.type+'/'+site.id
const validFloor=(e,n)=>Number.isInteger(n)&&n>=0&&n<e.levels
const floorY=(e,n)=>e.lift+n*e.rise
const floorAt=(car,p)=>Math.round(((p.supportY??p.y)-car.site.y-car.e.lift)/car.e.rise)
const atFloor=(c,p,n)=>Math.abs((p.supportY??p.y)-c.site.y-floorY(c.e,n))<.45
const floorDoor=(c,n)=>c.doors[n]
const cabin=(c,p)=>{
  const q=localPoint(c.site,p.x,p.z),e=c.e
  return !p.vehicleId&&Math.abs(q.x-e.x)<e.halfWidth-.18&&q.z>e.z+.4&&q.z<e.back-.15
}
const landing=(c,p)=>{
  const q=localPoint(c.site,p.x,p.z),e=c.e
  return Math.abs(q.x-e.x)<e.halfWidth+.4&&q.z>=e.z-1.7&&q.z<=e.z+.4
}
const tripPoint=(c,n,x,z)=>worldPoint(c.site,x,floorY(c.e,n),z)
const slotPoint=(c,n,i)=>tripPoint(c,n,c.e.x+(i%3-1)*.85,c.e.insideZ+.8+Math.floor(i/3)*.9)
const activeTrip=r=>r.phase!=='waiting'&&r.phase!=='complete'

// The lobby is authored with the building, not discovered by pathfinding.
// Cache the transformed points and sort slots nearest-first, so the first
// arrivals needn't walk all the way across the floor before boarding.
function lobby(c,n) {
  c.lobbies??=new Map()
  if(!c.lobbies.has(n)) {
    const {entry,hub,spots}=c.e.waiting
    const point=([x,z])=>tripPoint(c,n,x,z)
    const door=tripPoint(c,n,c.e.x,c.e.z)
    const anchor=tripPoint(c,n,c.e.x,c.e.approachZ)
    const ordered=spots.map(point).sort((a,b)=>Math.hypot(a.x-anchor.x,a.z-anchor.z)-Math.hypot(b.x-anchor.x,b.z-anchor.z))
    // Roam along a single clear row or column, not diagonally across desks.
    const neighbors=ordered.map(p=>ordered.flatMap((q,i)=>{
      const a=localPoint(c.site,p.x,p.z),b=localPoint(c.site,q.x,q.z)
      const d=Math.hypot(a.x-b.x,a.z-b.z)
      return d>.6&&d<=3.1&&(Math.abs(a.x-b.x)<.001||Math.abs(a.z-b.z)<.001)?[i]:[]
    }))
    c.lobbies.set(n,{entry:point(entry),hub:point(hub),door,anchor,spots:ordered,neighbors})
  }
  return c.lobbies.get(n)
}
const waitingDraw=(r,salt)=>npcRandom(r.actor.seed,r.actor.id,'elevator-wait:'+r.wait.serial+':'+salt)
function occupancy(c,n,except) {
  const counts=new Map()
  for(const r of c.trips.values())if(r!==except&&r.phase==='waiting'&&r.from===n) {
    const i=r.wait.spot
    counts.set(i,(counts.get(i)??0)+1)
    // Moving residents still occupy their previous spot until they leave.
    if(r.wait.origin!==undefined)counts.set(r.wait.origin,(counts.get(r.wait.origin)??0)+1)
  }
  return counts
}
function beginWaiting(c,r,frame) {
  const area=lobby(c,r.from)
  const serial=r.actor.elevatorWaitCount=(r.actor.elevatorWaitCount??0)+1
  r.wait={serial,phase:'entering',index:0,round:0}
  const counts=occupancy(c,r.from,r)
  const min=Math.min(...area.spots.map((_,i)=>counts.get(i)??0))
  const options=area.spots.map((_,i)=>i).filter(i=>(counts.get(i)??0)===min)
  // Seeded choices among the nearest free positions; overflow spreads
  // among least-occupied positions instead of stacking at one endpoint.
  const choices=options.slice(0,4)
  const spot=choices[Math.floor(waitingDraw(r,'spot')*choices.length)]
  Object.assign(r.wait,{spot,path:[area.entry,area.hub,area.spots[spot]],
    roam:waitingDraw(r,'roam')<traitRange(r.actor.record,'restlessness',.24,.64),
    angle:(waitingDraw(r,'face')-.5)*.85,next:frame})
}
function restFacing(r,area) {
  const p=r.actor.p
  p.yaw=Math.atan2(p.x-area.door.x,p.z-area.door.z)+r.wait.angle
}
function walkWaiting(c,r,frame,move) {
  const w=r.wait,area=lobby(c,r.from)
  if(w.phase!=='resting') {
    if(!move(r,w.path[w.index],w.phase==='wandering'?.56:1))return
    if(++w.index<w.path.length)return
    w.phase='resting';delete w.origin
    w.next=frame+Math.ceil((2.5+waitingDraw(r,'pause:'+w.round)*5)/tick)
  }
  restFacing(r,area)
  if(!w.roam||frame<w.next||c.floor===r.from&&(c.phase==='opening'||c.phase==='open'))return
  const counts=occupancy(c,r.from,r)
  const options=area.neighbors[w.spot].filter(i=>!counts.get(i))
  w.round++
  w.next=frame+Math.ceil((3+waitingDraw(r,'pause:'+w.round)*4)/tick)
  if(!options.length)return
  const spot=options[Math.floor(waitingDraw(r,'wander:'+w.round)*options.length)]
  w.origin=w.spot;w.spot=spot;w.path=[area.spots[spot]];w.index=0;w.phase='wandering'
}
// A car may arrive during any waiting leg. Reverse only the known-clear
// part of that leg, then take the same two corners back to the landing.
function boardingPath(c,r) {
  const w=r.wait,area=lobby(c,r.from)
  if(w.phase==='entering')return [...w.path.slice(0,w.index).reverse(),area.anchor]
  return [...(w.phase==='wandering'?[area.spots[w.origin]]:[]),area.hub,area.entry,area.anchor]
}
const waitingLabel=r=>r.wait.phase==='wandering'?'Waiting for elevator · Walking around':'Waiting for elevator'


export class Elevators {
  cars=new Map()
  frame=0
  constructor(world) {
    for(const k of enclosedOfficeKeys) for(const site of world[k]??[]) {
      const design=lowRiseDesigns[site.type],e=design.elevator
      const doors=design.model.doors.flatMap((d,i)=>d.elevator?[{d,id:doorId(site,i)}]:[])
      this.cars.set(key(site),{site,e,doors,floor:0,phase:'idle',time:0,calls:new Set(),players:new Map(),trips:new Map()})
    }
  }
  locate(world,p) {
    if(!this.cars.size||!p||p.vehicleId)return
    const site=siteAt(world,p.x,p.z),c=site&&this.cars.get(key(site))
    if(!c)return
    const n=floorAt(c,p)
    if(validFloor(c.e,n)&&atFloor(c,p,n)&&(cabin(c,p)||landing(c,p)))return {c,n,inside:cabin(c,p)}
  }
  hint(world,p) {
    const h=this.locate(world,p)
    if(!h)return
    const {c,n,inside}=h
    if(inside) {
      if(c.phase==='travel')return 'Elevator · Travelling to floor '+(c.target+1)
      if(c.floor!==n)return 'Elevator · Waiting for car'
      return 'Elevator · Floor '+(n+1)+' · Press 1–9 to select floor'
    }
    return c.floor===n&&c.phase==='open'?'Elevator · Enter cabin · 1–9 inside':
      'Click · Call elevator · Floor '+(n+1)+(c.calls.has(n)?' · Requested':'')
  }
  call(island,member) {
    const h=this.locate(island.world,member.p)
    if(!h||!member.p.grounded)return false
    h.c.calls.add(h.n)
    return true
  }
  choose(island,member,n) {
    const h=this.locate(island.world,member.p)
    if(!h||!h.inside||!member.p.grounded||!validFloor(h.c.e,n)||h.c.floor!==h.n||h.c.phase==='travel'||h.c.phase==='opening')return false
    if(n===h.n)h.c.calls.add(n)
    else h.c.players.set(member.id,n)
    return true
  }
  // Only route edges explicitly tagged by the trusted route planner enter
  // this API. Their two identical X/Z landing anchors encode both directions.
  ride(actor,from,to,memory) {
    const c=this.cars.get(from.elevator)
    if(!c||to.elevator!==from.elevator)return 'failed'
    const a=floorAt(c,from),b=floorAt(c,to)
    if(!validFloor(c.e,a)||!validFloor(c.e,b)||a===b)return 'failed'
    let r=memory.elevatorTrip
    if(r?.phase==='complete') {
      delete memory.elevatorTrip
      if(actor.elevatorTrip===r)delete actor.elevatorTrip
      return 'reached'
    }
    if(!r) {
      if(!atFloor(c,actor.p,a)||Math.hypot(actor.p.x-from.x,actor.p.z-from.z)>.16)return 'failed'
      r={actor,from:a,to:b,phase:'waiting',seen:this.frame,approach:to}
      beginWaiting(c,r,this.frame)
      memory.elevatorTrip=r;actor.elevatorTrip=r;c.trips.set(actor.id,r)
    }
    r.seen=this.frame
    actor.state=r.phase==='waiting'?waitingLabel(r):'Riding elevator'
    return 'running'
  }
  cancelWaiting(actor) {
    if(actor.elevatorTrip?.phase!=='waiting')return
    for(const c of this.cars.values())if(c.trips.get(actor.id)===actor.elevatorTrip)c.trips.delete(actor.id)
    delete actor.elevatorTrip
  }
  advance(island,npcTicks=1) {
    if(!this.cars.size)return
    this.frame++
    for(const c of this.cars.values()) {
      if(c.phase==='idle'&&!c.calls.size&&!c.players.size&&!c.trips.size)continue
      this.advanceCar(island,c,npcTicks)
    }
  }
  advanceCar(island,c,npcTicks) {
    const {e,site}=c
    // A cancelled routine may abandon a call, but never an occupied ride.
    for(const [id,r] of c.trips) {
      if(!island.npcActors.has(id)&&!island.members.has(id)||r.phase==='waiting'&&this.frame-r.seen>3) {
        c.trips.delete(id)
        if(r.actor.elevatorTrip===r)delete r.actor.elevatorTrip
      }
    }
    for(const id of c.players.keys()) {
      const p=island.members.get(id)?.p
      if(!p||c.phase!=='travel'&&(!cabin(c,p)||!atFloor(c,p,c.floor)))c.players.delete(id)
    }
    const trips=()=>[...c.trips.values()]
    const wait=()=>trips().filter(r=>r.phase==='waiting')
    const move=(r,target,scale=1)=>navigationStep(island.world,r.actor.p,target,walkingSpeedFor(r.actor)*tick*npcTicks*scale,island.openDoors)
    // Separate logical queue order from the occupants' waiting poses.
    if(npcTicks)for(const r of wait()) {
      walkWaiting(c,r,this.frame,move)
      r.actor.state=waitingLabel(r)
    }
    const aboard=()=>trips().filter(r=>r.phase==='aboard')
    const occupants=()=>island.actors().filter(({p})=>p&&atFloor(c,p,c.floor)&&cabin(c,p))
    const blocked=()=>island.actors().some(({p})=>{
      if(!p||p.vehicleId||!atFloor(c,p,c.floor))return false
      const q=localPoint(site,p.x,p.z)
      return doorHit(q.x,q.z,false,.36,floorDoor(c,c.floor).d)
    })
    const open=()=>{
      island.openDoors.add(floorDoor(c,c.floor).id)
      c.phase='open';c.time=dwell;c.calls.delete(c.floor)
      for(const [id,n] of c.players)if(n===c.floor)c.players.delete(id)
      for(const r of aboard())if(r.to===c.floor){r.phase='exiting';r.stage=0}
    }
    const destination=()=>aboard()[0]?.to??c.players.values().next().value??
      wait()[0]?.from??c.calls.values().next().value
    const depart=n=>{
      c.target=n;c.phase='travel';c.time=doorDelay+Math.abs(c.floor-n)*e.rise/speed
      c.riders=occupants().map(a=>a.p)
    }
    if(c.phase==='travel') {
      if((c.time-=tick)>0)return
      // Every landing is still closed during this atomic transfer.
      for(const p of c.riders)if(cabin(c,p)&&atFloor(c,p,c.floor)) {
        p.y=site.y+floorY(e,c.target);p.supportY=p.y;p.vy=0;p.grounded=true
      }
      c.riders=[];c.floor=c.target;c.phase='opening';c.time=doorDelay
      return
    }
    if(c.phase==='opening') {
      if((c.time-=tick)<=0)open()
      return
    }
    if(c.phase==='idle') {
      const n=destination()
      if(n===undefined)return
      if(n===c.floor){c.phase='opening';c.time=doorDelay}
      else depart(n)
      return
    }
    // A car cannot close on a boarding or exiting agent. Seats are just
    // standing positions; NPCs walk through the real opening in both directions.
    if(npcTicks)for(const r of trips()) {
      if(r.phase==='exiting') {
        r.actor.state='Leaving elevator'
        if(!r.stage&&move(r,tripPoint(c,c.floor,e.x,e.insideZ)))r.stage=1
        if(r.stage&&move(r,r.approach)) {
          r.phase='complete';c.trips.delete(r.actor.id)
          delete r.actor.elevatorTrip
        }
      }
    }
    // A bounded queue; reserve a distinct standing position, not the jamb.
    const used=new Set(trips().filter(r=>activeTrip(r)).map(r=>r.slot))
    const waiting=wait().filter(r=>r.from===c.floor)
    const people=waiting.length&&used.size<e.capacity?occupants().filter(a=>!c.trips.has(a.id)).length:0
    if(npcTicks)for(const r of waiting) {
      if(r.from!==c.floor||used.size+people>=e.capacity)continue
      const slot=Array.from({length:e.capacity},(_,i)=>i).find(i=>!used.has(i))
      used.add(slot);r.slot=slot;r.boardPath=boardingPath(c,r);r.boardIndex=0;r.phase='boarding';r.stage=-1
    }
    if(npcTicks)for(const r of trips())if(r.phase==='boarding') {
      r.actor.state='Boarding elevator'
      if(r.stage===-1&&move(r,r.boardPath[r.boardIndex])&&++r.boardIndex===r.boardPath.length)r.stage=0
      if(r.stage===0&&move(r,tripPoint(c,c.floor,e.x,e.insideZ)))r.stage=1
      if(r.stage===1&&move(r,slotPoint(c,c.floor,r.slot))) {
        r.phase='aboard';r.actor.state='Riding elevator'
      }
    }
    if(trips().some(r=>r.phase==='boarding'||r.phase==='exiting')) {c.time=dwell;return}
    if(c.calls.delete(c.floor))c.time=dwell
    if((c.time-=tick)>0||blocked())return
    const n=destination()
    island.openDoors.delete(floorDoor(c,c.floor).id)
    if(n===undefined||n===c.floor){c.phase='idle';return}
    depart(n)
  }
}
