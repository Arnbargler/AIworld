import { siteAt,localPoint,siteBlocked,siteInteractions,curtainSightBlocked } from '../../buildings.js'

const cache=new WeakMap()
function objects(site) {
  if(cache.get(site)?.version!==(site.furnitureVersion??0))cache.set(site,{version:site.furnitureVersion??0,objects:siteInteractions(site)})
  return cache.get(site).objects
}
export function clearApproach(site,point,openDoors) {
  const [x,y,z]=point, q=localPoint(site,x,z)
  return !siteBlocked(site,q.x,q.z,y-site.y,openDoors)
}
function availableApproaches(site,p,slot,openDoors) {
  return slot.approaches.filter(point=>{
    const [x,y,z]=point
    const distance=Math.hypot(x-p.x,z-p.z)
    if(Math.abs(y-p.y)>.25 || distance>.95 || !clearApproach(site,point,openDoors)) return false
    const n=Math.max(1,Math.ceil(distance/.1))
    for(let i=1;i<n;i++) {
      const t=i/n
      if(!clearApproach(site,[p.x+(x-p.x)*t,y,p.z+(z-p.z)*t],openDoors)) return false
    }
    return true
  }).sort((a,b)=>Math.hypot(a[0]-p.x,a[2]-p.z)-Math.hypot(b[0]-p.x,b[2]-p.z))
}
function* usableTargets(world,p,openDoors) {
  if(p.vehicleId || !p.grounded || p.seated || p.lying || p.working) return
  const site=siteAt(world,p.x,p.z)
  if(!site) return
  for(const object of objects(site)) for(const slot of object.slots) {
    if(!['lightSwitch','curtain','refrigerator','television','kitchenBin','outdoorBin'].includes(object.model) && !slot.actions.includes('sit') && !slot.actions.includes('exercise') && slot.pose!=='lying' && !slot.jobRole) continue
    if(slot.pose==='lying' && (!slot.exit || !clearApproach(site,slot.exit,openDoors))) continue
    const [x,,z]=slot.anchor
    const range=object.model==='lightSwitch'?1.25:object.model==='curtain'?3:1.8
    if(Math.hypot(p.x-x,p.z-z)>range) continue
    const approaches=availableApproaches(site,p,slot,openDoors)
    if(approaches.length) yield {site,object,slot,approaches}
  }
}

// This validated short-range query is shared by future NPC actions. It does
// not require a camera; player commands additionally check the aiming ray.
export function nearbyInteraction(world,p,target,slotId,openDoors) {
  for(const candidate of usableTargets(world,p,openDoors))
    if(candidate.object.id===target && candidate.slot.id===slotId) return candidate
}
export function aimedInteraction(world,p,openDoors) {
  const sin=Math.sin(p.yaw), cos=Math.cos(p.yaw), pitch=p.pitch
  const reach=.09+.15*Math.max(0,-pitch)
  const origin=[p.x-reach*sin,p.y+1.7,p.z-reach*cos]
  const direction=[-sin*Math.cos(pitch),Math.sin(pitch),-cos*Math.cos(pitch)]
  let best,nearest=Infinity
  for(const target of usableTargets(world,p,openDoors)) {
    const {object,slot,site}=target
    const delta=slot.anchor.map((v,i)=>v-origin[i])
    const depth=delta.reduce((sum,v,i)=>sum+v*direction[i],0)
    const radius=object.model==='lightSwitch'?.13:object.model==='curtain'?.55:slot.pose==='lying'?.48:slot.exercise?.55:.35
    if(depth<.05 || depth>(object.model==='curtain'?3.5:2.6) || delta.reduce((sum,v,i)=>sum+(v-depth*direction[i])**2,0)>radius*radius) continue
    // Reject intervening walls/obstacles. Do not intersect the target's own
    // solid furniture footprint at the very end of the ray.
    const horizontal=Math.hypot(delta[0],delta[2])
    const margin=object.model==='lightSwitch'?.12:object.model==='curtain'?.28:slot.pose==='lying'||slot.exercise?
      Math.max(.55,...target.approaches.map(([x,,z])=>
        ((x-slot.anchor[0])*(-delta[0])+(z-slot.anchor[2])*(-delta[2]))/Math.max(.001,horizontal)-.3)):.55
    const end=depth*Math.max(0,1-margin/Math.max(.001,horizontal))
    let blocked=object.model==='curtain'&&curtainSightBlocked(site,origin,slot.anchor,openDoors)
    for(let t=.12;object.model!=='curtain'&&t<end;t+=.12) {
      const q=localPoint(site,origin[0]+direction[0]*t,origin[2]+direction[2]*t)
      if(siteBlocked(site,q.x,q.z,p.y-site.y,openDoors,0)) {blocked=true;break}
    }
    if(!blocked && depth<nearest) {nearest=depth;best=target}
  }
  return best
}
