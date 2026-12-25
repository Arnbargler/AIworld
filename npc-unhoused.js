import { profileNpcDecision } from './npc-decisions.js'
import { armRest } from './npc-resting.js'
// Temporary sleep reservations, intentionally separate from residential beds.
// All destination searches use the existing bounded route worker.
import { siteInteractions,doorId } from './client/buildings.js'
import { buildingSites } from './addresses.js'
import { groundSpawn } from './ground-spawn.js'
import { worldPoint,workplaceStation,parkEntry,leisureDestinationProviders,destinationEntries,destinationId } from './navigation.js'
import { npcRandom,traitRange } from './npc-personality.js'
import { recurringWindow,scheduleClock } from './npc-schedule.js'
import { satisfyNeed } from './npc-needs.js'
import { leisureRequest,leisureOutcome,rememberUnavailableVenue,unavailableVenueIds } from './npc-leisure.js'
import { npcActivities } from './npc-activities.js'
import { clearRecovery } from './npc-route-recovery.js'
import { clearRouteTrace } from './npc-route-trace.js'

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
  const parks=(world.pocketParks??[]).map(site=>{
    const entry=parkEntry(site)
    return entry&&{activity:'visitPark',venueId:destinationId(site),address:site.address,point:worldPoint(site,0,.0625,2.3),seat:entry.seat,seats:entry.seats}
  }).filter(Boolean)
  const entryFor=destinationEntries()
  const venues=leisureDestinationProviders.filter(provider=>provider.preference!=='visitPark').flatMap(provider=>
    (world[provider.key]??[]).flatMap(site=>{
      const entry=entryFor({site,provider})
      if(!entry?.route?.length||!entry.seats?.length)return []
      return [{activity:provider.preference,venueId:destinationId(site),door:doorId(site,0),address:site.address,point:entry.route[0],entry:entry.route.slice(1),
        seat:entry.seat,seats:entry.seats}]
    }))
  return {beds:shelterBeds(world),parks,venues:[...parks,...venues]}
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
  Object.assign(u,{job:null,bed:null,park:null,venue:null,entryIndex:null,route:null,memory:{},blocked:null,kind:null})
  actor.next=null
  clearRecovery(island,actor);clearRouteTrace(actor)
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
  actor.state='Unhoused · Free time';actor.activityId='unhoused';actor.activityLabel='Unhoused';actor.action=null
}
function failure(island,actor,now,reason='blocked') {
  const u=actor.unhoused
  if(u.bed)u.bad.set(id(u.bed),now+90)
  if(u.kind==='work')u.workRetry=now+45
  const venue=u.venue??u.park
  if(venue&&['closed','full','noRoute','blocked'].includes(reason))
    rememberUnavailableVenue(actor,venue.venueId,now,reason)
  // A genuine unsuccessful trip can prompt one short walk from the
  // current position before the next choice. No stationary-time monitor.
  // Rejected/cancelled jobs are queue pressure, not proof of a bad route.
  const reposition=u.kind!=='reposition'&&['noRoute','blocked'].includes(reason)
  idle(island,actor,now,reason==='closed'||reason==='full'?1:12)
  if(!reposition||actor.p.seated||actor.p.lying||actor.p.vehicleId||!actor.p.grounded)return
  const start=pose(actor.p),visited=u.repositionOrigins??=[]
  visited.push(start)
  if(visited.length>4)visited.shift()
  const fleet=island.fleet
  const nearby=fleet?.traffic?.nearCars?[fleet.vehicles[0],...fleet.traffic.nearCars(start,9)]:(fleet?.vehicles??[])
  const vehicles=nearby.filter(v=>v&&distance(v,start)<9&&Math.abs(v.y-start.y)<2)
    .map(v=>({...pose(v),type:v.type,yaw:v.yaw}))
  const job=island.pathfinding?.request('unhousedReposition',{start,angle:draw(actor,'reposition')*Math.PI*2,vehicles,visited})
  if(!job)return
  Object.assign(u,{phase:'planning',job,kind:'reposition',requested:now,memory:{}})
  actor.action='unhousedPlanning';actor.state='Looking for another way'
}
function request(island,actor,now,kind,destination,bed,park,venue) {
  const u=actor.unhoused
  if(bed&&!island.reserveOverrideSlots(actor,[bed]))return false
  if(kind==='work'&&!island.reserveWork(actor,u.station))return false
  const params={residentId:actor.id,start:pose(actor.p),openDoors:[...island.openDoors]}
  const job=destination?island.pathfinding?.request('unhousedTrip',{...params,end:destination}):
    island.pathfinding?.request('unhousedWander',{...params,angle:draw(actor,'angle')*Math.PI*2,reach:30+draw(actor,'reach')*120})
  if(!job) {
    if(bed)island.releaseOverrideSlot(actor,bed)
    if(kind==='work')island.releaseWork(actor)
    u.queueRetryAt=now+3+draw(actor,'queue-retry')*5
    return false
  }
  Object.assign(u,{phase:'planning',job,kind,bed,park,venue,requested:now,memory:{}})
  actor.activityId=kind==='bed'?'shelterSleep':kind==='work'?'workShift':kind==='park'?'visitPark':kind==='venue'?venue.activity:'goForWalk'
  actor.activityLabel=kind==='bed'?'Sleep at shelter':kind==='work'?'Attend assigned job':kind==='park'?'Visit park':kind==='venue'?npcActivities[venue.activity].label:'Go for a walk'
  actor.action='unhousedPlanning';actor.state='Calculating route'
  return true
}
export function advanceUnhoused(island,actor,actions) {
  const u=actor.unhoused,now=island.worldTime(),minute=scheduleClock(now).absolute
  const schedule=actor.record.schedule?.work
  const work=schedule&&u.station?recurringWindow(schedule,minute):null
  const due=work?.active&&u.completedWork!==work.day
  if(u.phase==='sleeping') {
    if(minute<u.wakeAt&&!due){armRest(island,actor,Math.min(u.wakeAt,work?.next??Infinity));return}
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
  if(u.phase==='parkSeat'||u.phase==='venueSeat') {
    const park=u.kind==='park',venue=park?u.park:u.venue
    const policy=npcActivities[venue.activity??'visitPark'].leisure
    // Use the same live seat occupancy and local movement checks as housed
    // visitors. Indoor venues need a real activation slot, while a full
    // park can still be enjoyed standing.
    const result=due||now>=u.seatUntil+10||now>=u.seatUntil&&!u.memory.detour?'done':
      actions.sit.run({island,actor,step:{seat:'seat',seats:'seats',direct:park,range:policy.seatRequired?20:undefined,verb:policy.verb},
        bindings:{seat:venue.seat,seats:venue.seats},memory:u.memory})
    if(result==='running')return
    if(!actor.p.seated&&policy.seatRequired){
      if(due)idle(island,actor,now,1)
      else failure(island,actor,now,'full')
      return
    }
    u.phase='resting';u.memory={};u.next=now+(park?15+draw(actor,'rest')*45:
      Math.round((45+draw(actor,'rest')*30)*traitRange(actor.record,'restlessness',1.25,.75)))
    actor.next=null;actor.action=null
    actor.state=park?(actor.p.seated?'Relaxing in park':'Relaxing in park · Standing'):
      (policy.stayLabel??(policy.effect==='eat'?'Eating at ':policy.effect==='exercise'?'Working out at ':'Visiting '))+venue.address
  }
  if(u.phase==='resting') {
    if(now<u.next&&!due){armRest(island,actor,work?.next??Infinity,u.next);return}
    const seated=!!actor.p.seated
    if(seated&&!island.standUp(actor))return
    if(u.kind==='park'||u.kind==='wander')satisfyNeed(actor,'comfort',seated?18:8)
    else if(u.kind==='venue'&&seated&&now>=u.next) {
      const effect=npcActivities[u.venue.activity].leisure.effect
      if(effect==='eat')satisfyNeed(actor,'hunger')
      if(effect==='relax')satisfyNeed(actor,'comfort',18)
    }
    idle(island,actor,now,1);return
  }
  if(u.phase==='planning') {
    if(u.job.state==='pending') {
      if(now-u.requested>90)failure(island,actor,now,'unavailable')
      return
    }
    const completed=u.job.state==='ready',result=completed?u.job.result:null
    u.job=null
    if(!result?.length){
      if(['park','venue','wander'].includes(u.kind))leisureOutcome(actor,'noTrip')
      failure(island,actor,now,completed?'noRoute':'unavailable');return
    }
    if(['park','venue','wander'].includes(u.kind))leisureOutcome(actor,'planned')
    u.route=result.length===1?[result[0],result[0]]:result
    if(u.venue?.entry?.length) {
      u.entryIndex=u.route.length-1
      u.route=[...u.route,...u.venue.entry]
    }
    u.phase='walking';u.memory={};actor.action='unhousedTravel'
  }
  if(u.phase==='walking') {
    const label={bed:'Walking to shelter',park:'Walking to park',wander:'Walking around town',work:'Walking to work',venue:'Walking to '+(u.venue?.address??'venue'),reposition:'Trying another direction'}[u.kind]
    const status=actions.walkRoute.run({island,actor,step:{route:'trip',direction:1,label,failOnExhaustion:true,...(u.kind==='venue'?{allowClosed:true,closedAt:u.entryIndex}:{})},bindings:{trip:u.route},memory:u.memory})
    if(status==='running') {
      // Route exhaustion is now an explicit action failure, not a timer
      // based on the display label (which alternates during recovery).
      // Waiting for a door is separate from geometric route recovery.
      if(actor.state==='Waiting for door') {
        u.blocked??=now;if(now-u.blocked>12)failure(island,actor,now)
      } else u.blocked=null
      return
    }
    if(status!=='done'){failure(island,actor,now,status==='closed'?'closed':'blocked');return}
    actor.next=null;u.route=null
    if(u.kind==='reposition'){idle(island,actor,now,1);return}
    u.repositionOrigins=[]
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
    if(u.kind==='venue') {
      u.phase='venueSeat';u.seatUntil=now+10;u.memory={}
      actor.state='Finding a place at '+u.venue.address;actor.action='sit';return
    }
    u.phase='resting';u.next=now+(u.kind==='wander'?3+draw(actor,'rest')*12:15+draw(actor,'rest')*45)
    actor.state=u.kind==='park'?'Relaxing in park · Standing':'Enjoying the scenery';actor.action=null
    return
  }
  if(now<u.next||now<(u.queueRetryAt??0))return
  return profileNpcDecision(island,chooseUnhousedActivity,island,actor,now,minute,due)
}
function chooseUnhousedActivity(island,actor,now,minute,due) {
  const u=actor.unhoused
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
  // Same personality/need-weighted preferences as housed leisure, but
  // from the live position, without requiring a permanent home.
  const excluded=new Set(unavailableVenueIds(actor,now))
  // Known closed doors need no speculative trip or personal cache entry.
  // If a door closes during travel, the actual refused visit is remembered.
  const venues=(catalog.venues??catalog.parks).filter(v=>
    !excluded.has(v.venueId)&&!island.lockedEntrances?.has(v.door))
  const available=[...new Set([...venues.map(v=>v.activity??'visitPark'),'goForWalk'])]
  const preferences=leisureRequest(actor,{available})
  for(const activity of preferences.activities) {
    if(activity==='goForWalk')break
    const nearest=venues.filter(v=>(v.activity??'visitPark')===activity)
      .sort((a,b)=>distance(actor.p,a.point)-distance(actor.p,b.point)).slice(0,3)
    if(!nearest.length)continue
    const venue=nearest[Math.floor(draw(actor,'venue-choice')*nearest.length)]
    const park=activity==='visitPark'
    if(request(island,actor,now,park?'park':'venue',venue.point,undefined,park?venue:undefined,park?undefined:venue))return
    if(now<(u.queueRetryAt??0))return
  }
  if(!preferences.activities.includes('goForWalk')||!request(island,actor,now,'wander'))idle(island,actor,now,6)
}
