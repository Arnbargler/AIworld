// Temporary routines supersede, but never rewrite, a resident's normal
// record or timetable. Providers own eligibility, destination and duration;
// the activity catalogue and controller own execution.
import { npcActivities } from './npc-activities.js'
import { npcActions,validAction } from './npc-actions.js'
import { scheduleClock } from './npc-schedule.js'

export function overrideReady(actor) {
  const point=actor.opportunities.find(o=>o.bindings?.homePoint)?.bindings.homePoint
  const p=actor.p
  return !!(point&&!actor.socialOuting&&!actor.command&&!actor.activity&&!actor.override&&p.grounded&&!p.seated&&!p.lying&&!p.vehicleId&&!actor.work&&
    Math.hypot(p.x-point.x,p.z-point.z)<1e-5&&Math.abs(p.y-point.y)<.2)
}

export function requestRoutineOverride(island,actor,request) {
  const {kind,status,destination,activity,bindings={},reservations=[],cooldownMinutes=0}=request
  const minute=scheduleClock(island.worldTime()).absolute
  if(!overrideReady(actor)||typeof kind!=='string'||!kind||typeof status!=='string'||!status||
    (actor.overrideHistory?.get(kind)?.availableAfter??0)>minute||
    !Number.isFinite(cooldownMinutes)||cooldownMinutes<0||!Object.hasOwn(npcActivities,activity)||
    !npcActivities[activity].temporary||!npcActivities[activity].steps?.length||
    !npcActivities[activity].steps.every(step=>validAction(step,bindings,npcActions))) return false
  if(!island.reserveOverrideSlots(actor,reservations)) return false
  actor.override={kind,status,destination,activity,bindings,cooldownMinutes,phase:'scheduled'}
  actor.cooldown=0
  actor.scheduleNext=null
  return true
}

export function selectRoutineOverride(actor) {
  const override=actor.override
  return override&&{option:{activity:override.activity},activity:npcActivities[override.activity],
    bindings:override.bindings,temporary:true}
}

export function completeRoutineOverride(island,actor) {
  const override=actor.override
  if(!override) return
  const minute=scheduleClock(island.worldTime()).absolute
  actor.overrideHistory??=new Map()
  const count=(actor.overrideHistory.get(override.kind)?.count??0)+1
  actor.overrideHistory.set(override.kind,{count,availableAfter:minute+override.cooldownMinutes})
  island.releaseOverrideSlots(actor)
  actor.override=null
}

export function overrideSnapshot(actor) {
  const {kind,status,destination,phase,untilMinute}=actor.override
  return {kind,status,destination,phase,...(untilMinute!==undefined?{untilMinute}:{})}
}
