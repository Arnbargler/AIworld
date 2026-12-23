// Local, camera-distance pose sampling only. Root motion is still updated
// every rendered frame. Distances are 3D so aircraft views benefit as well.
export function npcPoseRate(p,eye) {
  if(!eye) return 0 // full-rate, including the original A/B path
  const dx=p.x-eye.x,dy=p.y+1-eye.y,dz=p.z-eye.z
  const d2=dx*dx+dy*dy+dz*dz
  return d2<15**2?0:d2<40**2?30:d2<80**2?15:8
}

// Spread pose evaluations across frames instead of evaluating all distant
// residents together. The sampling buckets use absolute render time, so
// missed buckets never trigger a catch-up burst or slow the gait itself.
export function npcPoseSampler(id) {
  let hash=2166136261
  for(const c of String(id)) hash=Math.imul(hash^c.charCodeAt(0),16777619)
  // Avalanche the ID hash so adjacent numeric IDs do not share a bucket.
  hash=Math.imul(hash^(hash>>>16),0x85ebca6b)
  hash=Math.imul(hash^(hash>>>13),0xc2b2ae35)
  const offset=((hash^(hash>>>16))>>>0)/4294967296
  let rate,bucket,mode,height,yaw,pointed
  return {
    reset() {rate=undefined},
    due(p,eye,time) {
      const nextRate=npcPoseRate(p,eye)
      if(!nextRate) {rate=0;return true}
      const rest=p.lying??p.seated
      const nextMode=p.pickup?'pickup':p.look?'look':p.chat?'chat':p.gesture??(p.lying?'lying':p.workPose?p.workPose:p.seated?(p.seated.exercise??'seated'):((p.forward??0)**2+(p.side??0)**2>.15**2||(p.air??0)>.1)?'moving':'idle')
      const nextBucket=Math.floor(time*nextRate+offset)
      const point=!!p.point?.weight
      const due=rate!==nextRate||bucket!==nextBucket||mode!==nextMode||
        height!==rest?.height||yaw!==rest?.yaw||point||pointed
      if(due) {
        rate=nextRate
        bucket=nextBucket
      }
      mode=nextMode
      height=rest?.height
      yaw=rest?.yaw
      pointed=point
      return due
    }
  }
}
