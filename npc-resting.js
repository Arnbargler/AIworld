// Dormancy is an optimization of proven, initialized waiting actions, not a
// new routine or an inactivity watchdog. The action itself supplies its next
// deadline; no routes, poses, needs or reservations are changed here.
function interruptible(actor) {
  return actor.command||actor.conversation||actor.socialOuting||actor.elevatorTrip||
    actor.point||actor.cooldown>0||actor.routeRecovery||actor.next
}

export function armRest(island,actor,untilMinute=Infinity,untilSeconds=Infinity,checkHunger=false,assignment=null) {
  if(!island?.restingNpcEvents||interruptible(actor))return
  const p=actor.p
  if(!p.grounded||p.vehicleId||p.seated?.exercise||(!p.seated&&!p.lying))return
  actor.restWait={untilMinute,untilSeconds,checkHunger,assignment,
    activity:actor.activity,stepIndex:actor.stepIndex,memory:actor.actionState,action:actor.action,
    phase:actor.actionState?.phase,unhousedPhase:actor.unhoused?.phase,
    override:actor.override,work:actor.work,seat:actor.seat,seated:p.seated,lying:p.lying,
    state:actor.state,workPose:p.workPose,x:p.x,y:p.y,z:p.z}
}

// The normal actor iteration already exists (lighting, gestures, profiling).
// A cheap deadline/identity gate avoids the controller and its clock/action
// dispatch on resting ticks. All actual transitions run through advanceNpc.
export function skipRest(island,actor,minute,seconds) {
  const r=actor.restWait
  if(!r)return false
  const p=actor.p
  if(island.restingNpcEvents&&minute<r.untilMinute&&seconds<r.untilSeconds&&
    (!r.checkHunger||!(actor.needs?.hunger>=70))&&!r.assignment?.slot&&!interruptible(actor)&&p.grounded&&!p.vehicleId&&!p.seated?.exercise&&
    actor.activity===r.activity&&actor.stepIndex===r.stepIndex&&actor.actionState===r.memory&&
    actor.action===r.action&&actor.actionState?.phase===r.phase&&actor.unhoused?.phase===r.unhousedPhase&&
    actor.override===r.override&&actor.work===r.work&&actor.seat===r.seat&&actor.state===r.state&&
    p.seated===r.seated&&p.lying===r.lying&&p.workPose===r.workPose&&
    p.x===r.x&&p.y===r.y&&p.z===r.z)return true
  actor.restWait=null
  return false
}

// Preserve every scheduled gesture and nearby encounter check. Only omit
// calls that could do nothing: sleeping/non-idle poses with cleared overlays,
// or a seated idle actor between its existing wave/head/gesture events.
export function skipRestGestures(actor,minute,seconds) {
  const p=actor.p
  if(p.pickup||p.look||p.gesture||actor.gestureQueue?.length)return false
  if(p.lying||p.workPose||actor.work)return actor.waveNearbyId===undefined
  return !!p.seated&&actor.nextWaveCheck>seconds&&actor.gestureOffset!==undefined&&
    actor.gestureHour===Math.floor((minute-actor.gestureOffset)/60)
}
