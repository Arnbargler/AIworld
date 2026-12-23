// A temporary displacement from the existing route, parameterized by forward
// distance, not elapsed time. Stopping freezes the steering exactly where it
// is; no timers move a stopped car or release its junction.
export const steeringOffsets=[.25,.5,.75,1]
export const steeringLimit=1
export const steeringSpeed=2.5

export function steeringState(plan,travelled){
  if(!plan)return {offset:0,rate:0}
  const t=Math.max(0,Math.min(1,(travelled-plan.start)/plan.span))
  if(t===1)return {offset:plan.to,rate:0}
  // Hermite ramp preserves position AND tangent when replacing a stopped
  // maneuver, and finishes with the wheels parallel to the original path.
  const delta=plan.to-plan.from,m=plan.rate*plan.span
  return {offset:plan.from+delta*t*t*(3-2*t)+m*t*(1-t)**2,
    rate:(6*delta*t*(1-t)+m*(1-t)*(1-3*t))/plan.span}
}

export function steeringPlan(previous,travelled,yaw,target){
  const {offset,rate}=steeringState(previous,travelled)
  // A fixed local normal makes the displaced position continuous even
  // across very short polyline chords. Actual heading follows its tangent.
  return {start:travelled,from:offset,rate,to:target,
    span:Math.max(2,Math.abs(target-offset)*2.5),
    x:previous?.x??Math.cos(yaw),z:previous?.z??-Math.sin(yaw)}
}

export function steerPose(p,plan,travelled){
  if(!plan)return p
  const {offset,rate}=steeringState(plan,travelled)
  return {...p,x:p.x+plan.x*offset,z:p.z+plan.z*offset,
    yaw:Math.atan2(Math.sin(p.yaw)-plan.x*rate,Math.cos(p.yaw)-plan.z*rate)}
}
