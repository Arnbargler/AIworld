import { decisionPhase,profileNpcDecision } from './npc-decisions.js'
import { finishFurnitureMove } from './furniture-moves.js'
import { conversationActivity } from './npc-conversations.js'
import { advanceUnhoused } from './npc-unhoused.js'
import { clearRouteTrace } from './npc-route-trace.js'
import { advanceNpcCommand,commandSnapshot } from './npc-commands.js'
import { gestures } from './npc-idle-gestures.js'
import { selectRoutineOverride,completeRoutineOverride,overrideSnapshot,overrideReady } from './npc-overrides.js'
import { initialNeeds,needsSnapshot } from './npc-needs.js'
import { tick } from './client/movement.js'
import { npcStepTicks } from './npc-timing.js'
import { npcActivities } from './npc-activities.js'
import { npcActions,validAction,retryTicks } from './npc-actions.js'
import { npcRandom,activityWeight,traitRange } from './npc-personality.js'
import { npcSpeed,walkingSpeedFor } from './npc-mobility.js'
import { finishFridgeUse } from './npc-door-habits.js'
import { chooseHomeTask,resetHomeTask } from './npc-home-tasks.js'
import { chooseInspection,resetInspectionCooldown,finishTelevision } from './npc-inspection.js'
import { chooseLeisure,cancelLeisurePlanning,leisureRestMinutes,jobless } from './npc-leisure.js'
import { scheduleClock,scheduleWindow,recurringWindow,secondsAtMinute } from './npc-schedule.js'

// The persistent resident record (including preferences) is never mutated by
// the controller. Opportunities are supplied by world-specific providers.
export function createNpcActor(record,pose,opportunities,seed) {
  const {x,y,z,yaw=0}=pose
  return {id:record.id,record,seed,opportunities,decisionPhase:decisionPhase(record.id),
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
    const weight=activityWeight(actor.record,option.activity,catalogue)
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

// The same free-time provider is available to regular and explicit shifts.
function freeTime(actor,seconds,deadline,catalogue,actions) {
  if(!overrideReady(actor)) return null
  return chooseInspection(actor,seconds,deadline,catalogue,actions,validAction)??
    chooseHomeTask(actor,seconds,deadline,catalogue,actions,validAction)??
    chooseLeisure(actor,seconds,deadline,catalogue,actions,validAction)??
    chooseHomeRest(actor,seconds,deadline,catalogue,actions)
}

// Fill genuine gaps in the timetable, after obligations and outings. Rest
// sessions are bounded so idle residents remain available for admissions,
// park opportunities and future temporary activities.
function chooseHomeRest(actor,seconds,deadline,catalogue,actions) {
  if(!overrideReady(actor)||actor.leisurePlanning||seconds<(actor.homeRestNext??0)) return null
  const option=actor.opportunities.find(o=>o.activity==='stayHome'),activity=catalogue.stayHome
  const seats=option?.bindings.homeSeats,weight=activityWeight(actor.record,'stayHome',catalogue)
  if(!seats?.length||weight<=0) return null
  const now=scheduleClock(seconds).absolute
  const travel=Math.max(...seats.map(s=>s.length))/walkingSpeedFor(actor)+3
  // Leave time to walk back to the home-route origin before the next event.
  const untilMinute=Math.min(now+Math.round(Math.max(20,Math.min(jobless(actor)?45:90,(30+Math.min(100,weight)*.6)*traitRange(actor.record,'restlessness',1.33,.67)))),
    scheduleClock(Math.max(seconds,secondsAtMinute(deadline)-travel)).absolute,
    actor.leisureNextCheck>now?actor.leisureNextCheck:Infinity)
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
  if(schedule.shift||schedule.work?.end>1440) {
    // Explicit shifts and overnight ordinary jobs (e.g. bartenders) use
    // recurring civil windows, without adding relief posts or changing jobs.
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
      return freeTime(actor,seconds,Math.min(work.next,sleep.next),catalogue,actions)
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
  const chosen=mandatory?{option:mandatory,activity:catalogue[mandatory.activity],bindings:mandatory.bindings}:
    chooseActivity(actor,catalogue,actions,due)
  if(chosen) {
    if(chosen.option.activity!=='sleepAtHome') actor.scheduledDays[chosen.option.activity]=day
    actor.scheduleNext=null
    return chosen
  }
  actor.scheduleNext=future.sort((a,b)=>a.minute-b.minute)[0]??null
  return !sleeping?freeTime(actor,seconds,Math.min(base+schedule.bed,...future.map(o=>o.minute)),catalogue,actions):null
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
  if(actor.activityId==='inspectSurroundings') {
    resetInspectionCooldown(actor,island.worldTime())
    actor.p.pitch=0
  }
  if(actor.activityId==='homeTask') {
    finishFurnitureMove(island,actor,actor.actionState)
    finishFridgeUse(island,actor,actor.actionState,false)
    finishTelevision(island,actor,actor.actionState)
    resetHomeTask(actor,island.worldTime())
    delete actor.p.workPose
    actor.p.pitch=0
  }
  if(actor.activityId==='stayHome') {
    if(actor.actionState.seat)island.releaseOverrideSlot(actor,actor.actionState.seat)
    actor.homeRestNext=island.worldTime()+8
  }
  actor.state=success?(definition.completionLabel??'Idle'):'Activity blocked'
  actor.cooldown=success?Math.ceil(Math.max(0,definition.cooldownSeconds??0)/tick):retryTicks
  if(definition.leisure) {
    actor.leisureNextCheck=scheduleClock(island.worldTime()).absolute+leisureRestMinutes(actor)
  }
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

function selectNextActivity(island,actor,catalogue,actions,scheduled) {
  return selectRoutineOverride(actor)??(scheduled?chooseScheduledActivity(actor,island.worldTime(),catalogue,actions):
    chooseActivity(actor,catalogue,actions))
}

export function advanceNpc(island,actor,catalogue=npcActivities,actions=npcActions) {
  if(actor.elevatorTrip&&!['waiting','complete'].includes(actor.elevatorTrip.phase))return
  clearRouteTrace(actor)
  if(advanceNpcCommand(island,actor)) return
  if(actor.conversation||island.conversations?.outings?.advanceActor(island,actor))return
  if(actor.unhoused) {advanceUnhoused(island,actor,actions);return}
  if(actor.point&&(actor.point.ticks-=npcStepTicks(island))<=0) actor.point=null
  if(actor.cooldown>0) {actor.cooldown=Math.max(0,actor.cooldown-npcStepTicks(island));return}
  if(!actor.activity) {
    const scheduled=actor.record.schedule&&actor.opportunities.some(option=>option.scheduled)
    actor.activity=profileNpcDecision(island,selectNextActivity,island,actor,catalogue,actions,scheduled)
    if(!actor.activity) {
      actor.state=scheduled?'At home':'Idle';actor.activityId=null;actor.activityLabel=null;actor.cooldown=retryTicks
      if(island.separatedNpcDecisions)actor.decisionRetryMinute=scheduleClock(island.worldTime()).absolute
      return
    }
    actor.decisionRetryMinute=undefined
    cancelLeisurePlanning(actor)
    actor.activityId=actor.activity.option.activity
    actor.activityLabel=actor.activity.activity.label??actor.activityId
    actor.stepIndex=0
    beginStep(actor)
  }
  const {activity,bindings}=actor.activity,step=activity.steps[actor.stepIndex]
  const result=actions[step.action].run({island,actor,step,bindings,memory:actor.actionState})
  if(result==='running') return
  clearRouteTrace(actor)
  if(result!=='done') {if(actor.work) island.releaseWork(actor);finish(island,actor,false);return}
  if(actor.activity.temporary&&step.releaseSlot) island.releaseOverrideSlot(actor,bindings[step.releaseSlot])
  if(actor.activity.temporary&&step.releaseReservations) island.releaseOverrideSlots(actor)
  if(++actor.stepIndex===activity.steps.length) finish(island,actor,true)
  else beginStep(actor)
}

export function npcSnapshots(actors) {
  return [...actors.values()].map(actor=>{
    const {x,y,z,yaw,pitch,grounded,seated,lying,workPose,gesture,chat,look,pickup}=actor.p
    return {id:actor.id,x,y,z,yaw,pitch,grounded,...(workPose?{workPose}:{}),...(gesture?{gesture}:{}),...(chat?{chat}:{}),...(look?{look}:{}),...(pickup?{pickup}:{}),...(seated?{seated}:{}),...(lying?{lying}:{}),
      index:actor.index,direction:actor.direction,state:conversationActivity(actor)??(gesture?gestures[gesture]?.label??actor.state:actor.state),cycles:actor.cycles,
      activity:actor.activityId,activityLabel:actor.activityLabel,action:actor.action,
      ...(actor.next?{next:{x:actor.next.x,y:actor.next.y,z:actor.next.z}}:{}),...(actor.remaining!==undefined?{remaining:actor.remaining}:{}),
      ...(actor.scheduleNext?{scheduleNext:actor.scheduleNext}:{}),
      ...(actor.work?{work:actor.work}:{}),
      ...(actor.needs?{needs:needsSnapshot(actor)}:{}),
      ...(actor.lunch?{lunch:actor.lunch}:{}),
      ...(actor.activity?.activity.leisure?{leisureAddress:actor.actionState.trip?.address??actor.activity.bindings.visit.address}:actor.unhoused?.venue?{leisureAddress:actor.unhoused.venue.address}:{}),
      ...(actor.override?{override:overrideSnapshot(actor)}:{}),
      ...(actor.command?{command:commandSnapshot(actor)}:{}),...(actor.p.vehicleId?{vehicleId:actor.p.vehicleId}:{}),
      ...(['waitUntil','doWork','relax','restAtSeat'].includes(actor.action)?{untilMinute:actor.activity.bindings[actor.activity.activity.steps[actor.stepIndex].until]}:{}),
      ...(actor.point?{point:{target:actor.point.target,weight:Math.min(1,(84-actor.point.ticks)/12,actor.point.ticks/18)}}:{})}
  })
}
