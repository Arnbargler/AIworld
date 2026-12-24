import { armRest } from './npc-resting.js'
// Shared free-time visits. Preferences select the activity, the route worker
// selects a real nearby venue, and authoritative actions handle occupancy.
import { npcRandom,traitRange,activityWeight } from './npc-personality.js'
import { scheduleClock,secondsAtMinute } from './npc-schedule.js'
import { walkingSpeedFor } from './npc-mobility.js'
import { npcActivities } from './npc-activities.js'

const seatWaitSeconds=10
const maxRedirects=2
const minDwell=45
const routeAllowance=15

// A small personal memory of unavailable venues, not a global ban or
// timer-driven activity. Consult/prune only when choosing another outing.
export function rememberUnavailableVenue(actor,venueId,now,reason) {
  if(!venueId)return
  const memory=actor.unavailableVenues??=new Map()
  memory.delete(venueId)
  const jitter=15*npcRandom(actor.seed,actor.id,'venue-retry:'+venueId)
  memory.set(venueId,{until:now+(reason==='noRoute'?60:90)+jitter,reason})
  if(memory.size>16)memory.delete(memory.keys().next().value)
}
export function unavailableVenueIds(actor,now) {
  const memory=actor.unavailableVenues
  if(!memory)return []
  for(const [id,entry] of memory)if(entry.until<=now)memory.delete(id)
  return [...memory.keys()]
}

// Weighted activity order, without multiplying an activity's weight by
// the number of buildings. The worker uses a separate draw for the venue.
export function leisureRequest(actor,{from,fromEntrance=false,exclude=[],now,available=actor.leisureOpportunity?.activities??[]}={}) {
  const visit=actor.leisureChoices??0
  actor.leisureChoices=visit+1
  const options=available.map(activity=>({
    activity,weight:activityWeight(actor.record,activity)*
      (npcActivities[activity]?.leisure?.effect==='relax'&&actor.needs?.comfort>=65?2:1)*
      (npcActivities[activity]?.leisure?.effect==='eat'&&actor.needs?.hunger>=65?2:1)
  })).filter(o=>o.weight>0)
  const activities=[]
  while(options.length) {
    const total=options.reduce((n,o)=>n+o.weight,0)
    let draw=npcRandom(actor.seed,actor.id,'leisure-activity:'+visit+':'+activities.length)*total
    let i=options.findIndex(o=>(draw-=o.weight)<0)
    if(i<0) i=options.length-1
    activities.push(options.splice(i,1)[0].activity)
  }
  return {activities,familiar:actor.leisureFamiliar??{},familiarWeight:traitRange(actor.record,'adventurousness',4,.35),draw:npcRandom(actor.seed,actor.id,'leisure-venue:'+visit),from,fromEntrance,exclude:[...new Set([...exclude,...(Number.isFinite(now)?unavailableVenueIds(actor,now):[])])]}
}

function walkTime(actor,length) {return length/walkingSpeedFor(actor)+routeAllowance}
function walkingBudget(actor,now,deadline) {
  return Math.max(0,(deadline-now-2*routeAllowance-seatWaitSeconds-minDwell)*walkingSpeedFor(actor))
}
function fits(actor,trip,now,deadline) {
  return now+walkTime(actor,trip.length)+walkTime(actor,trip.homeLength)+seatWaitSeconds+minDwell<=deadline
}

export function cancelLeisurePlanning(actor) {
  if(actor.leisureRequest) actor.leisureOpportunity?.cancel?.(actor)
  actor.leisureRequest=null
  actor.leisurePlanning=false
}

// More sociable people go out more often; introverts get longer home gaps.
// Bounds remain generous enough to prevent a busy-loop of route requests.
export const jobless=actor=>!actor.record.job&&!actor.record.schedule?.work
// Diagnostics only: a failed choice is not a watchdog or a forced activity.
export function leisureOutcome(actor,outcome) {
  actor.leisureOutcome=outcome
  if(outcome==='noTrip')actor.leisureNoTrips=(actor.leisureNoTrips??0)+1
}
export function leisureRestMinutes(actor) {
  const draw=npcRandom(actor.seed,actor.id,'leisure-rest:'+actor.leisureChoices)
  const base=jobless(actor)?12+Math.floor(draw*29):30+Math.floor(draw*61)
  return Math.max(jobless(actor)?12:30,Math.round(base*traitRange(actor.record,'sociability',1.6,.7)))
}

// No fixed pub/park timetable. Check gaps in either kind of work schedule,
// stagger first requests, and leave time for the next mandatory activity.
export function chooseLeisure(actor,seconds,deadline,catalogue,actions,validAction) {
  if(!actor.leisureOpportunity) return null
  const {absolute}=scheduleClock(seconds)
  const end=secondsAtMinute(deadline)
  actor.leisureNextCheck??=absolute+Math.floor(npcRandom(actor.seed,actor.id,'leisure-check')*traitRange(actor.record,'sociability',jobless(actor)?65:180,jobless(actor)?20:60))
  if(end-seconds<minDwell+2*routeAllowance+seatWaitSeconds) {
    cancelLeisurePlanning(actor)
    return null
  }
  if(absolute<actor.leisureNextCheck) return null
  actor.leisureRequest??={...leisureRequest(actor,{now:seconds}),maxDistance:walkingBudget(actor,seconds,end)}
  if(!actor.leisureRequest.activities.length) {cancelLeisurePlanning(actor);actor.leisureNextCheck=absolute+60;return null}
  const trip=actor.leisureOpportunity(actor,actor.leisureRequest,seconds)
  actor.leisurePlanning=trip===undefined
  actor.leisureNextCheck=absolute+(trip===undefined?1:jobless(actor)?12:30)
  if(trip===undefined) return null
  actor.leisureRequest=null
  if(!trip||!fits(actor,trip,seconds,end)) {leisureOutcome(actor,'noTrip');return null}
  leisureOutcome(actor,'planned')
  const activity=catalogue[trip.activity],bindings={visit:trip,deadline:end}
  if(!activity?.steps?.every(step=>validAction(step,bindings,actions))) return null
  actor.scheduleNext=null
  // The next check is set again at completion so ordinary visits do not
  // monopolize the entire resident's free time.
  return {option:{activity:trip.activity},activity,bindings}
}

// Run the same visit for any registered leisure destination. If an indoor venue is
// full or closed, walk directly to another venue with a validated return
// route. Never reserve seats before arrival or teleport to reroute.
export function runLeisure(context,actions) {
  const {actor,island,bindings,memory}=context,p=actor.p,now=island.worldTime()
  if(!memory.phase) Object.assign(memory,{phase:'outbound',trip:bindings.visit,visited:[],action:{}})
  const trip=memory.trip,policy=npcActivities[trip.activity].leisure
  const phase=next=>{memory.phase=next;memory.action={};actor.next=null}
  const invoke=(action,step={},bindings={})=>actions[action].run({...context,step,bindings,memory:memory.action})
  const returnAt=bindings.deadline-walkTime(actor,trip.homeLength)
  const redirect=(origin,deadline)=>{
    if(memory.visited.length>=maxRedirects||now+minDwell+seatWaitSeconds>=deadline||!actor.leisureOpportunity) return false
    memory.visited.push(trip.venueId)
    memory.request={...leisureRequest(actor,{...origin,now,exclude:[...memory.visited]}),
      maxDistance:walkingBudget(actor,now,bindings.deadline)}
    memory.retryUntil=Math.min(now+5,deadline)
    memory.pollAt=0
    phase('redirect')
    return true
  }
  if(memory.phase==='outbound'||memory.phase==='home') {
    const going=memory.phase==='outbound'
    const result=invoke('walkRoute',{route:'trip',direction:going?1:-1,allowClosed:going,closedAt:trip.entryIndex,label:going?(policy.effect==='wander'?'Walking around town':'Walking to '+trip.address):'Walking home'},
      {trip:going?trip.route:trip.homeRoute})
    if(result==='closed') {
      rememberUnavailableVenue(actor,trip.venueId,now,'closed')
      if(Number.isInteger(trip.entryIndex)&&memory.action.index===trip.entryIndex&&
         Number.isInteger(trip.homeEntryIndex)) {
        // Rolled back to this venue's outdoor entrance. A redirect starts
        // here, not at the indoor seat that the locked door prevented reaching.
        memory.trip={...trip,homeRoute:trip.homeRoute.slice(0,trip.homeEntryIndex+1),
          homeLength:trip.entryHomeLength,atEntrance:true}
        if(!redirect({from:trip.venueId,fromEntrance:true},
          bindings.deadline-walkTime(actor,trip.entryHomeLength))) phase('home')
        return 'running'
      }
      // Older/custom trips without exterior metadata retain the safe
      // original rollback behavior, but may still choose a new destination.
      if(memory.previousTrip) {
        memory.trip=memory.previousTrip
        if(!redirect({from:memory.trip.venueId,fromEntrance:memory.trip.atEntrance},
          bindings.deadline-walkTime(actor,memory.trip.homeLength))) phase('home')
        return 'running'
      }
      memory.atHome=true
      return redirect({},bindings.deadline)?'running':'done'
    }
    if(result!=='done') return result
    if(!going) return 'done'
    if(policy.effect==='wander') {
      memory.until=Math.min(now+3+Math.round(12*traitRange(actor.record,'restlessness',1,.2)),returnAt)
      phase('scenery')
      return 'running'
    }
    memory.seatUntil=Math.min(now+seatWaitSeconds,returnAt)
    phase('seat')
    return 'running'
  }
  if(memory.phase==='scenery') {
    actor.state='Enjoying the scenery';actor.next=null
    if(now>=memory.until){island.litter?.waste(island,actor);phase('home')}
    return 'running'
  }
  if(memory.phase==='seat') {
    const result=now>=returnAt||now>=memory.seatUntil&&!memory.action.detour?'done':invoke('sit',{seat:'seat',seats:'seats',range:policy.seatRequired?20:undefined,verb:policy.verb},
      {seat:trip.seat,seats:trip.seats})
    if(result==='running') return result
    // Outdoor visits can relax standing; indoor venues require an activation slot.
    if(!p.seated&&policy.seatRequired) {
      if(now<returnAt)rememberUnavailableVenue(actor,trip.venueId,now,'full')
      memory.full=true
      phase('align')
      return 'running'
    }
    // Only remember venues actually visited, not rejected/full destinations.
    ;(actor.leisureFamiliar??={})[trip.activity]=trip.venueId
    const dwell=minDwell+Math.floor(npcRandom(actor.seed,actor.id,'leisure-duration:'+actor.leisureChoices)*31)
    memory.dwell=Math.max(0,Math.min(Math.round(dwell*traitRange(actor.record,'restlessness',1.25,.75)),returnAt-now))
    memory.until=Math.min(now+memory.dwell,returnAt)
    phase('stay')
    return 'running'
  }
  if(memory.phase==='stay') {
    actor.state=(policy.stayLabel??(policy.effect==='relax'?'Relaxing at ':policy.effect==='eat'?'Eating at ':policy.effect==='exercise'?'Working out at ':'Visiting '))+trip.address
    const result=policy.effect==='relax'?
      invoke('relax',{until:'until'},{until:scheduleClock(memory.until).absolute}):
      policy.effect==='eat'&&memory.dwell>0?invoke('eat',{seconds:Math.max(minDwell,memory.dwell),deadline:'until'},{until:memory.until}):
      now>=memory.until?'done':'running'
    if(result!=='done') {
      if(result==='running'&&actor.action==='leisureVisit'&&policy.effect!=='exercise') {
        if(policy.effect==='relax')armRest(island,actor,scheduleClock(memory.until).absolute)
        else if(policy.effect==='eat'&&memory.dwell>0) {
          const start=memory.action.start
          armRest(island,actor,Infinity,start+Math.max(0,Math.min(Math.max(minDwell,memory.dwell),memory.until-start)))
        } else armRest(island,actor,Infinity,memory.until)
      }
      return result
    }
    if(policy.effect==='relax')island.litter?.waste(island,actor)
    phase('stand')
    return 'running'
  }
  if(memory.phase==='stand') {
    const result=invoke('standUp')
    if(result!=='done') return result
    phase('align')
    return 'running'
  }
  if(memory.phase==='align') {
    const result=invoke('walkTo',{point:'point',label:'Returning to route'},{point:trip.homeRoute.at(-1)})
    if(result!=='done') return result
    if(!memory.full||!redirect({from:trip.venueId},returnAt)) phase('home')
    return 'running'
  }
  if(memory.phase==='redirect') {
    actor.state='Choosing another leisure destination'
    if(now>=memory.retryUntil||!memory.request.activities.length) {
      actor.leisureOpportunity.cancel?.(actor)
      if(memory.atHome) return 'done'
      phase('home')
      return 'running'
    }
    // Poll at most once per real second, even when the queue is full.
    if(now<(memory.pollAt??0)) return 'running'
    memory.pollAt=now+1
    const next=actor.leisureOpportunity(actor,memory.request,now)
    if(next===undefined) return 'running'
    if(next&&fits(actor,next,now,bindings.deadline)) {
      memory.previousTrip=memory.atHome?undefined:memory.trip
      memory.atHome=false
      memory.trip=next
      memory.full=false
      memory.pollAt=0
      actor.activityId=next.activity
      actor.activityLabel=npcActivities[next.activity]?.label??next.activity
      actor.activity.option={activity:next.activity}
      actor.activity.activity=npcActivities[next.activity]
      phase('outbound')
    } else if(memory.atHome) return 'done'
    else phase('home')
    return 'running'
  }
  return 'failed'
}
