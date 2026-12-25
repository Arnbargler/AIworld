// Conservative decision scheduling. The ordinary action runner remains the
// sole executor: never throttle a moving, interrupted or recovering actor.
import { npcStepTicks } from './npc-timing.js'

export const decisionPeriodTicks=12 // 10 Hz on the canonical 120 Hz clock
export function decisionPhase(id) {
  let hash=0
  for(const ch of String(id))hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0
  return hash%decisionPeriodTicks
}

function idleSafe(actor) {
  const p=actor.p
  return !actor.command&&!actor.conversation&&!actor.socialOuting&&!actor.elevatorTrip&&
    !actor.override&&!actor.point&&!actor.routeRecovery&&!actor.next&&
    !actor.routeTrace?.route&&!actor.routeTrace?.target&&p.grounded&&!p.vehicleId&&!p.seated&&!p.lying
}

// Explicit promise made by an initialized, standing, no-round work action.
// All changes to the pose, action, claim or deadline go back to the controller.
export function armDecisionWait(island,actor,untilMinute) {
  if(!island.separatedNpcDecisions||!idleSafe(actor)||!actor.work)return
  const p=actor.p
  actor.decisionWait={untilMinute,activity:actor.activity,step:actor.stepIndex,memory:actor.actionState,
    phase:actor.actionState.phase,action:actor.action,work:actor.work,workState:actor.work.state,
    state:actor.state,pose:p.workPose,x:p.x,y:p.y,z:p.z,yaw:p.yaw,pitch:p.pitch}
}

export function skipNpcDecision(island,actor,minute,seconds,clock) {
  if(!island.separatedNpcDecisions)return false
  const u=actor.unhoused,inspection=actor.action==='inspectSurroundings'&&actor.actionState?.phase==='planning'
  // Hot path: active movement/work never runs the full decision gate.
  if(!actor.decisionWait&&!inspection&&(u?u.phase!=='idle'&&u.phase!=='planning':actor.activity))return false
  if(!idleSafe(actor)) {
    actor.decisionWait=null;actor.decisionRetryMinute=undefined
    return false
  }
  const wait=actor.decisionWait,p=actor.p
  if(wait) {
    if(minute<wait.untilMinute&&actor.activity===wait.activity&&actor.stepIndex===wait.step&&
      actor.actionState===wait.memory&&actor.actionState.phase===wait.phase&&actor.action===wait.action&&
      actor.work===wait.work&&!actor.work.away&&actor.work.state===wait.workState&&actor.state===wait.state&&
      p.workPose===wait.pose&&p.x===wait.x&&p.y===wait.y&&p.z===wait.z&&p.yaw===wait.yaw&&p.pitch===wait.pitch)
      return 'deadline'
    actor.decisionWait=null
  }
  // The unhoused controller already has randomized idle deadlines. Poll a
  // pending route only when it resolves (or its existing expiry is reached).
  if(u) {
    if(u.phase==='idle'&&(seconds<u.next||seconds<(u.queueRetryAt??0)))return 'deadline'
    if(u.phase==='planning'&&u.job?.state==='pending'&&seconds-u.requested<=90)return 'pending'
    return false
  }
  if(inspection&&actor.actionState.handle?.state==='pending'&&
    actor.activity?.bindings.task!=='rearrange'&&seconds<actor.activity?.bindings.deadline-15)return 'pending'
  if(actor.activity||actor.work)return false
  if(actor.cooldown>0) {
    // Preserve the original tick countdown, including live NPC rate changes.
    actor.cooldown=Math.max(0,actor.cooldown-npcStepTicks(island))
    return 'deadline'
  }
  // Only stagger an ordinary *retry* after an unsuccessful selection.
  // First choices, completed actions, newly due civil minutes and pending
  // leisure results keep their original cadence. No extra random draws.
  if(actor.decisionRetryMinute===minute&&!actor.leisurePlanning&&
    !(actor.scheduleNext?.minute<=minute)) {
    const offset=(clock-actor.decisionPhase+decisionPeriodTicks)%decisionPeriodTicks
    if(offset>=npcStepTicks(island))return 'staggered'
  }
  actor.decisionRetryMinute=undefined
  return false
}

// Profiling is opt-in and measured inside the existing sampled actor phase.
// No timing calls on the normal unprofiled path.
export function profileNpcDecision(island,run,...args) {
  const p=island.npcProfile
  if(!p)return run(...args)
  const start=performance.now()
  try{return run(...args)}
  finally{p.decisionSelection=(p.decisionSelection??0)+performance.now()-start;p.decisionCalls=(p.decisionCalls??0)+1}
}
