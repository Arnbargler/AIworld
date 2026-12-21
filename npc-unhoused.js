// Temporary sleep reservations, intentionally separate from residential beds.
// All destination searches use the existing bounded route worker.
import { siteInteractions } from './client/buildings.js'
import { buildingSites } from './addresses.js'
import { groundSpawn } from './ground-spawn.js'
import { worldPoint,workplaceStation,parkEntry } from './navigation.js'
import { npcRandom } from './npc-personality.js'
import { recurringWindow,scheduleClock } from './npc-schedule.js'
import { satisfyNeed } from './npc-needs.js'

const pose=({x,y,z})=>({x,y,z})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const id=b=>b.target+'/'+b.slot

export function shelterBeds(world) {
  return (world.homelessShelters??[]).flatMap(site=>siteInteractions(site).flatMap(object=>
    object.slots.filter(slot=>slot.actions.includes('sleep')&&slot.exit).map(slot=>({
      target:object.id,slot:slot.id,point:{x:slot.exit[0],y:slot.exit[1],z:slot.exit[2]},address:site.address
    }))))
}

export function unhousedPlans(world) {
  const shelters=world.homelessShelters??[]
  if(!shelters.length)return []
  const jobs=new Map(world.population.jobs.map(j=>[j.id,j]))
  const sites=new Map([...buildingSites(world)].map(({type,site})=>[type+':'+site.id,site]))
  const occupied=[],stationCache=new Map()
  return world.population.npcs.filter(n=>n.species==='human'&&!n.home).map((record,i)=>{
    const job=jobs.get(record.job?.id),work=job&&sites.get(job.building)
    const site=work?[...shelters].sort((a,b)=>distance(a,work)-distance(b,work))[0]:shelters[i%shelters.length]
    const angle=i*2.39996,reach=20+Math.sqrt(i)*1.3
    const start=groundSpawn(world,{origin:{x:site.x+Math.sin(angle)*reach,z:site.z+Math.cos(angle)*reach},occupied,separation:1})
    occupied.push(start)
    const index=record.job?.station??record.job?.slot
    const key=job&&job.id+':'+index
    if(job&&!stationCache.has(key))stationCache.set(key,workplaceStation(work,job.role,index)??null)
    return {id:record.id,activity:'unhoused',unhoused:true,route:[start,start],homeAddress:'Unhoused',
      destinationAddress:site.address,role:job?.role,station:stationCache.get(key)??null}
  })
}
export function unhousedDestinations(world) {
  return {beds:shelterBeds(world),parks:(world.pocketParks??[]).map(site=>{
    const entry=parkEntry(site)
    return entry&&{address:site.address,point:worldPoint(site,0,.0625,2.3),seat:entry.seat,seats:entry.seats}
  }).filter(Boolean)}
}
export function initializeUnhoused(actor,plan,now) {
  actor.unhoused={phase:'idle',count:0,next:now+2+45*npcRandom(actor.seed,actor.id,'shelter-start'),
    sleepAt:scheduleClock(now).absolute+Math.floor(180*npcRandom(actor.seed,actor.id,'first-shelter-sleep')),
    station:plan.station,bad:new Map()}
  actor.state='Unhoused · Outside'
}
const draw=(actor,key)=>npcRandom(actor.seed,actor.id,'unhoused:'+actor.unhoused.count+':'+key)
function release(island,actor) {
  const u=actor.unhoused
  if(u.job)island.pathfinding?.cancel(u.job)
  if(u.bed)island.releaseOverrideSlot(actor,u.bed)
  if(actor.work)island.releaseWork(actor)
  Object.assign(u,{job:null,bed:null,park:null,route:null,memory:{},blocked:null,kind:null})
  actor.next=null
}
export function interruptUnhoused(island,actor) {
  if(!actor.unhoused)return
  release(island,actor)
  actor.unhoused.phase='idle'
  actor.unhoused.next=island.worldTime()
}
function idle(island,actor,now,delay=5) {
  release(island,actor)
  Object.assign(actor.unhoused,{phase:'idle',next:now+delay+draw(actor,'retry')*12})
  actor.state='Unhoused · Outside';actor.activityId='unhoused';actor.activityLabel='Unhoused';actor.action=null
}
function failure(island,actor,now) {
  const u=actor.unhoused
  if(u.bed)u.bad.set(id(u.bed),now+90)
  if(u.kind==='work')u.workRetry=now+45
  idle(island,actor,now,12)
}
function request(island,actor,now,kind,destination,bed,park) {
  const u=actor.unhoused
  if(bed&&!island.reserveOverrideSlots(actor,[bed]))return false
  if(kind==='work'&&!island.reserveWork(actor,u.station))return false
  const params={residentId:actor.id,start:pose(actor.p),openDoors:[...island.openDoors]}
  const job=destination?island.pathfinding?.request('unhousedTrip',{...params,end:destination}):
    island.pathfinding?.request('unhousedWander',{...params,angle:draw(actor,'angle')*Math.PI*2,reach:12+draw(actor,'reach')*32})
  if(!job) {
    if(bed)island.releaseOverrideSlot(actor,bed)
    if(kind==='work')island.releaseWork(actor)
    u.queueRetryAt=now+3+draw(actor,'queue-retry')*5
    return false
  }
  Object.assign(u,{phase:'planning',job,kind,bed,park,requested:now,memory:{}})
  actor.activityId=kind==='bed'?'shelterSleep':kind==='work'?'workShift':kind==='park'?'visitPark':'goForWalk'
  actor.activityLabel=kind==='bed'?'Sleep at shelter':kind==='work'?'Attend assigned job':kind==='park'?'Visit park':'Go for a walk'
  actor.action='unhousedPlanning';actor.state='Calculating route'
  return true
}
export function advanceUnhoused(island,actor,actions) {
  const u=actor.unhoused,now=island.worldTime(),minute=scheduleClock(now).absolute
  const schedule=actor.record.schedule?.work
  const work=schedule&&u.station?recurringWindow(schedule,minute):null
  const due=work?.active&&u.completedWork!==work.day
  if(u.phase==='sleeping') {
    if(minute<u.wakeAt&&!due)return
    if(!island.standUp(actor))return
    satisfyNeed(actor,'comfort',45)
    u.sleepAt=minute+480+Math.floor(draw(actor,'awake')*420)
    idle(island,actor,now,1);return
  }
  if(u.phase==='working') {
    const result=actions.doWork.run({island,actor,step:{station:'station',until:'untilMinute'},
      bindings:{station:u.station,untilMinute:u.workEnd},memory:u.memory})
    if(result==='running')return
    if(actor.work&&!island.releaseWork(actor))return
    if(result==='done')u.completedWork=u.workDay
    else u.workRetry=now+45
    idle(island,actor,now);return
  }
  if(u.phase==='parkSeat') {
    // Use the same live seat-occupancy checks and collision-checked local
    // detour as housed visitors. A full park is still a valid visit.
    const result=due||now>=u.seatUntil+10||now>=u.seatUntil&&!u.memory.detour?'done':
      actions.sit.run({island,actor,step:{seat:'seat',seats:'seats',direct:true},
        bindings:{seat:u.park.seat,seats:u.park.seats},memory:u.memory})
    if(result==='running')return
    u.phase='resting';u.memory={};u.next=now+15+draw(actor,'rest')*45
    actor.next=null;actor.action=null
    actor.state=actor.p.seated?'Relaxing in park':'Relaxing in park · Standing'
  }
  if(u.phase==='resting') {
    if(now<u.next&&!due)return
    const seated=!!actor.p.seated
    if(seated&&!island.standUp(actor))return
    satisfyNeed(actor,'comfort',seated?18:8);idle(island,actor,now,1);return
  }
  if(u.phase==='planning') {
    if(u.job.state==='pending') {
      if(now-u.requested>90)failure(island,actor,now)
      return
    }
    const result=u.job.state==='ready'?u.job.result:null
    u.job=null
    if(!result?.length){failure(island,actor,now);return}
    u.route=result.length===1?[result[0],result[0]]:result
    u.phase='walking';u.memory={};actor.action='unhousedTravel'
  }
  if(u.phase==='walking') {
    const label={bed:'Walking to shelter',park:'Walking to park',wander:'Walking around town',work:'Walking to work'}[u.kind]
    const status=actions.walkRoute.run({island,actor,step:{route:'trip',direction:1,label},bindings:{trip:u.route},memory:u.memory})
    if(status==='running') {
      if(['Route blocked','Waiting for door'].includes(actor.state)) {
        u.blocked??=now;if(now-u.blocked>12)failure(island,actor,now)
      } else u.blocked=null
      return
    }
    if(status!=='done'){failure(island,actor,now);return}
    actor.next=null;u.route=null
    if(u.kind==='bed') {
      if(!island.performAction(actor.id,'sleep',u.bed.target,u.bed.slot)){failure(island,actor,now);return}
      u.phase='sleeping';u.wakeAt=minute+180+Math.floor(draw(actor,'sleep')*240)
      actor.action='shelterSleep';actor.state='Sleeping at shelter';return
    }
    if(u.kind==='work') {
      if(!due){idle(island,actor,now);return}
      u.phase='working';u.workEnd=work.end;u.workDay=work.day;u.memory={};actor.action='unhousedWork';return
    }
    if(u.kind==='park'&&u.park?.seats.length) {
      u.phase='parkSeat';u.seatUntil=now+10;u.memory={}
      actor.state='Finding park seat';actor.action='sit';return
    }
    u.phase='resting';u.next=now+15+draw(actor,'rest')*45
    actor.state=u.kind==='park'?'Relaxing in park · Standing':'Outside';actor.action=null
    return
  }
  if(now<u.next||now<(u.queueRetryAt??0))return
  u.count++
  if(due&&now>=(u.workRetry??0)&&request(island,actor,now,'work',u.station.point))return
  if(now<(u.queueRetryAt??0))return
  const catalog=island.unhousedDestinations
  if(!due&&(minute>=u.sleepAt||(actor.needs?.comfort??0)>=75)) {
    const beds=catalog.beds.filter(b=>(u.bad.get(id(b))??0)<=now)
      .sort((a,b)=>distance(actor.p,a.point)-distance(actor.p,b.point))
    // Closest available bed first. Reservation includes human occupants.
    const bed=beds.find(b=>!island.seatOccupied(b.target,b.slot,actor))
    if(bed&&request(island,actor,now,'bed',bed.point,bed))return
  }
  if(now<(u.queueRetryAt??0))return
  if(catalog.parks.length&&draw(actor,'park')<.6) {
    const parks=[...catalog.parks].sort((a,b)=>distance(actor.p,a.point)-distance(actor.p,b.point))
    const park=parks[Math.floor(draw(actor,'park-choice')*Math.min(3,parks.length))]
    if(request(island,actor,now,'park',park.point,undefined,park))return
    if(now<(u.queueRetryAt??0))return
  }
  if(!request(island,actor,now,'wander'))idle(island,actor,now,6)
}
