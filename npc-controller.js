import { selectRoutineOverride,completeRoutineOverride,overrideSnapshot,overrideReady } from './npc-overrides.js'
import { initialNeeds,needsSnapshot } from './npc-needs.js'
import { tick } from './client/movement.js'
import { npcActivities } from './npc-activities.js'
import { npcActions,validAction,retryTicks } from './npc-actions.js'
import { npcRandom } from './npc-personality.js'
import { npcSpeed,walkingSpeedFor } from './npc-mobility.js'
import { scheduleClock,scheduleWindow,recurringWindow,secondsAtMinute } from './npc-schedule.js'

// The persistent resident record (including preferences) is never mutated by
// the controller. Opportunities are supplied by world-specific providers.
export function createNpcActor(record,pose,opportunities,seed) {
  const {x,y,z,yaw=0}=pose
  return {id:record.id,record,seed,opportunities,
    walkingSpeed:npcSpeed*(record.walkingSpeedPercent??100)/100,
    ...(record.species==='human'?{needs:initialNeeds(seed,record.id)}:{}),
    p:{x,y,z,yaw,pitch:0,grounded:true,vy:0,supportY:y},keys:new Set(),jump:false,
    activity:null,stepIndex:0,actionState:{},state:'Idle',cycles:0,index:0,direction:1,
    choiceCount:0,cooldown:0,activityId:null,activityLabel:null,action:null,next:null,scheduledDays:{}}
}

// Weighted choice over ready opportunities only. Future interests without
// mechanics, unavailable destinations and malformed steps are never selected.
export function chooseActivity(actor,catalogue=npcActivities,actions=npcActions,options=actor.opportunities) {
  const eligible=new Map()
  for(const option of options) {
    if(!Object.hasOwn(catalogue,option.activity)) continue
    const activity=catalogue[option.activity],bindings=option.bindings??{}
    const weight=actor.record.preferences?.[option.activity]??0
    if(activity.temporary||!Array.isArray(activity.steps)||!activity.steps.length||
      !Number.isFinite(weight)||weight<=0||!activity.steps.every(step=>validAction(step,bindings,actions))) continue
    if(!eligible.has(option.activity)) eligible.set(option.activity,{weight,options:[]})
    eligible.get(option.activity).options.push({option,activity,bindings})
  }
  if(!eligible.size) return null
  // Weight each activity once, not once per location (ten pubs shouldn't
  // automatically outweigh a favourite activity with only one destination).
  const groups=[...eligible.values()],choice=actor.choiceCount++
  const total=groups.reduce((sum,entry)=>sum+entry.weight,0)
  let draw=npcRandom(actor.seed,actor.id,'activity-choice:'+choice)*total
  const select=group=>group.options[Math.floor(npcRandom(actor.seed,actor.id,'opportunity-choice:'+choice)*group.options.length)]
  for(const group of groups) {
    draw-=group.weight
    if(draw<0) return select(group)
  }
  return select(groups.at(-1))
}

// Optional visits start only from home. The next obligation bounds the
// entire round trip, including time to find a seat and return from it.
function choosePark(actor,seconds,deadline,catalogue,actions) {
  if(!actor.parkOpportunity||!overrideReady(actor)) return null
  const {day,absolute}=scheduleClock(seconds)
  if(actor.scheduledDays.visitPark===day) return null
  actor.parkNextCheck??=absolute+Math.floor(npcRandom(actor.seed,actor.id,'park-check')*120)
  if(absolute<actor.parkNextCheck||secondsAtMinute(deadline)-seconds<70) return null
  const trip=actor.parkOpportunity(actor,absolute)
  // A pending worker ticket is polled at the next idle schedule check.
  // Completed plans (including no route) keep the normal leisure interval.
  actor.parkNextCheck=absolute+(trip===undefined?1:30)
  actor.parkPlanning=trip===undefined
  if(!trip) return null
  const walk=trip.length/walkingSpeedFor(actor)+15
  const dwell=45+Math.floor(npcRandom(actor.seed,actor.id,'park-duration:'+day)*31)
  if(seconds+2*walk+dwell+15>secondsAtMinute(deadline)) return null
  const untilMinute=scheduleClock(seconds+walk+dwell).absolute
  const activity=catalogue.visitPark,bindings={trip:trip.route,parkSeat:trip.seat,parkSeats:trip.seats,
    parkAddress:trip.address,returnPoint:trip.route.at(-1),untilMinute}
  if(!activity?.steps?.every(step=>validAction(step,bindings,actions))) return null
  actor.scheduledDays.visitPark=day
  actor.scheduleNext=null
  return {option:{activity:'visitPark'},activity,bindings}
}

// Fill genuine gaps in the timetable, after obligations and outings. Rest
// sessions are bounded so idle residents remain available for admissions,
// park opportunities and future temporary activities.
function chooseHomeRest(actor,seconds,deadline,catalogue,actions) {
  if(!overrideReady(actor)||actor.parkPlanning||seconds<(actor.homeRestNext??0)) return null
  const option=actor.opportunities.find(o=>o.activity==='stayHome'),activity=catalogue.stayHome
  const seats=option?.bindings.homeSeats,weight=actor.record.preferences?.stayHome??0
  if(!seats?.length||weight<=0) return null
  const now=scheduleClock(seconds).absolute
  const travel=Math.max(...seats.map(s=>s.length))/walkingSpeedFor(actor)+3
  // Leave time to walk back to the home-route origin before the next event.
  const untilMinute=Math.min(now+30+Math.floor(weight*.6),
    scheduleClock(Math.max(seconds,secondsAtMinute(deadline)-travel)).absolute)
  if(secondsAtMinute(untilMinute)-seconds<2*travel+10) return null
  const bindings={...option.bindings,untilMinute}
  if(!activity?.steps?.every(step=>validAction(step,bindings,actions))) return null
  actor.scheduleNext=null
  return {option,activity,bindings}
}

// Scheduled opportunities are separate from the generic weighted selector.
// Once an outing starts, its deadline is absolute and cannot drift on midnight,
// disconnects, late arrivals or a new day. Missed windows are not replayed.
export function chooseScheduledActivity(actor,seconds,catalogue=npcActivities,actions=npcActions) {
  const schedule=actor.record.schedule,{day,local,base}=scheduleClock(seconds)
  const due=[],future=[]
  if(schedule.shift) {
    // Assigned shifts use repeating civil windows rather than the ordinary
    // dawn-based daytime timetable. A night shift crosses midnight and dawn.
    const {absolute}=scheduleClock(seconds)
    const work=recurringWindow(schedule.work,absolute)
    const sleep=recurringWindow({depart:schedule.bed,end:schedule.wake+1440},absolute)
    const outing=actor.opportunities.find(option=>option.activity==='workShift')
    const bed=actor.opportunities.find(option=>option.activity==='sleepAtHome')
    let option,until
    if(work.active&&actor.scheduledDays.workShift!==work.day&&outing) {option=outing;until=work.end}
    else if(sleep.active&&bed) {option=bed;until=sleep.end}
    if(option) {
      const activity=catalogue[option.activity],bindings={...option.bindings,untilMinute:until}
      if(activity?.steps?.every(step=>validAction(step,bindings,actions))) {
        if(option.activity==='workShift') actor.scheduledDays.workShift=work.day
        actor.scheduleNext=null
        return {option,activity,bindings}
      }
    }
    actor.scheduleNext=[{minute:work.next,label:'Attend assigned job'},{minute:sleep.next,label:'Bedtime'}]
      .sort((a,b)=>a.minute-b.minute)[0]
    if(!work.active&&!sleep.active)
      return choosePark(actor,seconds,Math.min(work.next,sleep.next),catalogue,actions)??
        chooseHomeRest(actor,seconds,Math.min(work.next,sleep.next),catalogue,actions)
    return null
  }
  const sleeping=local<schedule.wake||local>=schedule.bed
  const sleep=actor.opportunities.find(option=>option.activity==='sleepAtHome')
  const bind=(option,untilMinute)=>({...option,bindings:{...option.bindings,untilMinute}})
  if(sleeping&&sleep) {
    const wake=base+schedule.wake+(local>=schedule.bed?1440:0)
    due.push(bind(sleep,wake))
  } else {
    if(sleep) future.push({minute:base+schedule.bed,label:'Bedtime'})
    for(const option of actor.opportunities) {
      if(option.activity==='sleepAtHome') continue
      const window=scheduleWindow(schedule,option.activity)
      if(!window) continue
      const completed=actor.scheduledDays[option.activity]===day
      if(!completed&&local>=window.depart&&local<Math.min(window.end,schedule.bed))
        due.push(bind(option,base+window.end))
      else if(!completed&&local<window.depart)
        future.push({minute:base+window.depart,label:catalogue[option.activity]?.label??option.activity})
    }
  }
  // Sleep and work are obligations, not optional preferences. Voluntary
  // activities still use the weighted eligible-activity selector.
  const mandatory=due.find(option=>['sleepAtHome','workShift'].includes(option.activity)&&
    catalogue[option.activity]?.steps?.every(step=>validAction(step,option.bindings,actions)))
  const obligation=Math.min(base+schedule.bed,...future.filter(o=>o.label==='Attend assigned job'||o.label==='Bedtime').map(o=>o.minute))
  const park=()=>!sleeping&&choosePark(actor,seconds,Math.min(obligation,...future.map(o=>o.minute)),catalogue,actions)
  const chosen=mandatory?{option:mandatory,activity:catalogue[mandatory.activity],bindings:mandatory.bindings}:
    (actor.needs?.comfort>=65?park():null) || chooseActivity(actor,catalogue,actions,due) || park()
  if(chosen) {
    if(chosen.option.activity!=='sleepAtHome') actor.scheduledDays[chosen.option.activity]=day
    actor.scheduleNext=null
    return chosen
  }
  actor.scheduleNext=future.sort((a,b)=>a.minute-b.minute)[0]??null
  return !sleeping?chooseHomeRest(actor,seconds,Math.min(obligation,...future.map(o=>o.minute)),catalogue,actions):null
}

function beginStep(actor) {
  const step=actor.activity.activity.steps[actor.stepIndex]
  actor.action=step.action
  actor.actionState={}
  actor.state=step.label??step.action
  if(actor.override&&step.phase) actor.override.phase=step.phase
  actor.next=null
  actor.remaining=step.action==='wait'&&step.countdown?Math.ceil(step.seconds):undefined
}
function finish(island,actor,success) {
  const definition=actor.activity.activity
  if(success) actor.cycles++
  // Leave a short idle window without delaying a due shift/outing, so
  // temporary routine providers can select a resident at the route origin.
  if(actor.activityId==='stayHome') actor.homeRestNext=island.worldTime()+8
  actor.state=success?(definition.completionLabel??'Idle'):'Activity blocked'
  actor.cooldown=success?Math.ceil(Math.max(0,definition.cooldownSeconds??0)/tick):retryTicks
  if(actor.activity.temporary) {
    completeRoutineOverride(island,actor)
    actor.activityId=null
    actor.activityLabel=null
  }
  actor.activity=null
  actor.action=null
  actor.actionState={}
  actor.next=null
  actor.remaining=undefined
}

// Only at world generation: seed currently on-duty shift workers at
// their actual station, with the normal controller already at its work step.
export function beginOnDuty(island,actor,seconds) {
  const schedule=actor.record.schedule
  if(!schedule?.shift||!recurringWindow(schedule.work,scheduleClock(seconds).absolute).active) return false
  const selected=chooseScheduledActivity(actor,seconds)
  const station=selected?.bindings.station
  if(selected?.option.activity!=='workShift'||!station) return false
  if(!island.reserveWork(actor,station)) {
    // An overlapping shift can already own this station; allow this worker
    // to commute normally when the simulation starts.
    delete actor.scheduledDays.workShift
    return false
  }
  const p=station.entry.at(-1)
  Object.assign(actor.p,{x:p.x,y:p.y,z:p.z,supportY:p.y,
    yaw:Math.atan2(p.x-station.anchor[0],p.z-station.anchor[2])})
  actor.activity=selected
  actor.activityId=selected.option.activity
  actor.activityLabel=selected.activity.label
  actor.stepIndex=selected.activity.steps.findIndex(step=>step.action==='doWork')
  beginStep(actor)
  actor.work.state='At assigned workplace'
  return true
}

export function advanceNpc(island,actor,catalogue=npcActivities,actions=npcActions) {
  if(actor.point&&--actor.point.ticks<=0) actor.point=null
  if(actor.cooldown>0) {actor.cooldown--;return}
  if(!actor.activity) {
    const scheduled=actor.record.schedule&&actor.opportunities.some(option=>option.scheduled)
    actor.activity=selectRoutineOverride(actor)??(scheduled?chooseScheduledActivity(actor,island.worldTime(),catalogue,actions):
      chooseActivity(actor,catalogue,actions))
    if(!actor.activity) {actor.state=scheduled?'At home':'Idle';actor.activityId=null;actor.activityLabel=null;actor.cooldown=retryTicks;return}
    actor.activityId=actor.activity.option.activity
    actor.activityLabel=actor.activity.activity.label??actor.activityId
    actor.stepIndex=0
    beginStep(actor)
  }
  const {activity,bindings}=actor.activity,step=activity.steps[actor.stepIndex]
  const result=actions[step.action].run({island,actor,step,bindings,memory:actor.actionState})
  if(result==='running') return
  if(result!=='done') {if(actor.work) island.releaseWork(actor);finish(island,actor,false);return}
  if(actor.activity.temporary&&step.releaseSlot) island.releaseOverrideSlot(actor,bindings[step.releaseSlot])
  if(actor.activity.temporary&&step.releaseReservations) island.releaseOverrideSlots(actor)
  if(++actor.stepIndex===activity.steps.length) finish(island,actor,true)
  else beginStep(actor)
}

export function npcSnapshots(actors) {
  return [...actors.values()].map(actor=>{
    const {x,y,z,yaw,pitch,grounded,seated,lying}=actor.p
    return {id:actor.id,x,y,z,yaw,pitch,grounded,...(seated?{seated}:{}),...(lying?{lying}:{}),
      index:actor.index,direction:actor.direction,state:actor.state,cycles:actor.cycles,
      activity:actor.activityId,activityLabel:actor.activityLabel,action:actor.action,
      ...(actor.next?{next:{x:actor.next.x,y:actor.next.y,z:actor.next.z}}:{}),...(actor.remaining!==undefined?{remaining:actor.remaining}:{}),
      ...(actor.scheduleNext?{scheduleNext:actor.scheduleNext}:{}),
      ...(actor.work?{work:actor.work}:{}),
      ...(actor.needs?{needs:needsSnapshot(actor)}:{}),
      ...(actor.lunch?{lunch:actor.lunch}:{}),
      ...(actor.activity?.bindings.parkAddress?{parkAddress:actor.activity.bindings.parkAddress}:{}),
      ...(actor.override?{override:overrideSnapshot(actor)}:{}),
      ...(['waitUntil','doWork','relax','restAtSeat'].includes(actor.action)?{untilMinute:actor.activity.bindings[actor.activity.activity.steps[actor.stepIndex].until]}:{}),
      ...(actor.point?{point:{target:actor.point.target,weight:Math.min(1,(84-actor.point.ticks)/12,actor.point.ticks/18)}}:{})}
  })
}
