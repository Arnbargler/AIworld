// Home chores are event-driven. A single bounded worker job produces the
// complete outward/carry/return route before an item can leave its slot.
import { localWalkRoute,homeExit,worldPoint } from './navigation.js'
import { siteAt,siteInteractions,furnitureId,setFurnitureChoice,furnitureSlotHit,localPoint } from './client/buildings.js'
import { npcRandom } from './npc-personality.js'
import { walkingSpeedFor } from './npc-mobility.js'

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const length=route=>route.slice(1).reduce((sum,p,i)=>sum+distance(p,route[i]),0)
const wp=(site,[x,y,z])=>worldPoint(site,x,y,z)
function reverse(route) {
  return [...route].reverse().map((p,i)=>{
    const q={...p};delete q.door
    if(i&&route[route.length-i].door!==undefined)q.door=route[route.length-i].door
    return q
  })
}
export function furnitureMoveRoute(world,resident,{start,index,choice,openDoors=[],seconds,speed}) {
  const site=resident?.site,a=site?.amenities?.[index]
  if(a?.slots?.length!==2||a.carrier||(a.unit??null)!==(resident.home.unit??null)||!a.slots[choice]||choice===a.choice||
    siteAt(world,start.x,start.z)!==site||!(speed>0))return
  const source=wp(site,a.approach),destination=wp(site,a.slots[choice].approach)
  const doors=new Set([...openDoors,...siteInteractions(site).filter(o=>o.model==='door').map(o=>o.legacyDoorId)])
  const local=(p,q)=>distance(p,q)<1e-5?[p,q]:nullOrRoute(p,localWalkRoute(world,p,q,doors,true))
  const origins=[[start]]
  const exit=homeExit(resident)??[]
  if(exit.length&&distance(exit[0],start)<.15)for(let i=1;i<exit.length;i++){
    if(siteAt(world,exit[i].x,exit[i].z)!==site)break
    if(Math.abs(exit[i].y-source.y)<.16)origins.push([start,...exit.slice(1,i+1)])
  }
  const carry=distance(source,destination)<1e-5?[source,destination]:nullOrRoute(source,localWalkRoute(world,source,destination,doors,true,Math.max(.37,a.hx+.02,a.hz+.02)))
  if(!carry)return
  for(const origin of origins) {
    const leg=local(origin.at(-1),source)
    if(!leg)continue
    const out=[...origin,...leg.slice(1)]
    const back=[...reverse(carry),...reverse(out).slice(1)]
    if((length(out)+length(back))/speed+length(carry)/(speed*.65)+6<=seconds)
      return {out,carry,back,from:a.choice,choice}
  }
}
const nullOrRoute=(p,r)=>r?[p,...r]:null
const label=a=>a.kind.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
function publish(island,site,a,index,phase,actor,choice=a.choice) {
  const id=furnitureId(site,a)
  a.carrier=phase==='carry'||phase==='putDown'?actor.id:null
  site.furnitureVersion=(site.furnitureVersion??0)+1
  island.furnitureVersion++
  const previous=island.furnitureChanges.get(id)
  if(phase==='pickup')island.furnitureStats.active++
  if(phase==='placed'&&previous&&previous.phase!=='placed'){
    island.furnitureStats.active=Math.max(0,island.furnitureStats.active-1)
    if(previous.choice===choice)island.furnitureStats.rolledBack++
    else island.furnitureStats.completed++
  }
  island.furnitureChanges.set(id,{id,choice,phase,actor:phase==='placed'?null:actor.id,
    started:island.worldTime()})
  island.furnitureSnapshot=[...island.furnitureChanges.values()]
  island.pathfinding?.furnitureState?.({building:(site.type??'bungalow')+':'+site.id,index,choice,carrier:a.carrier})
  if(a.kind==='kitchenBin')island.litter?.updateBin(id,a.carrier?[]:siteInteractions(site).find(o=>o.id===id)?.slots[0].approaches)
}
function vacant(island,site,a,choice,actor) {
  const slot=a.slots[choice]
  return !island.actors().some(other=>{
    if(other===actor||!other.p||other.p.vehicleId)return false
    const q=localPoint(site,other.p.x,other.p.z)
    return furnitureSlotHit(slot,q.x,q.z,other.p.y-site.y,.38)
  })
}
function face(actor,site,slot) {
  const p=worldPoint(site,slot.x,slot.y,slot.z)
  actor.p.yaw=Math.atan2(actor.p.x-p.x,actor.p.z-p.z)
  actor.next=null
}
export function finishFurnitureMove(island,actor,memory) {
  const move=memory?.furniture
  if(!move)return
  if(['pickup','carry','putDown','undo'].includes(move.phase))publish(island,move.site,move.a,move.index,'placed',actor)
  if(memory.handle?.state==='pending')island.pathfinding?.cancel(memory.handle)
  island.releaseOverrideSlot(actor,move.reservation)
  delete actor.p.workPose
  memory.furniture=null
}
export function runFurnitureMove({island,actor,bindings,memory},actions) {
  const now=island.worldTime()
  if(!memory.furniture) {
    const site=siteAt(island.world,actor.p.x,actor.p.z)
    const unit=actor.record.home?.id
    if(!site||!unit)return 'done'
    const candidates=(site.amenities??[]).map((a,index)=>({a,index})).filter(({a})=>a.slots?.length>1&&
      unit===(site.type??'bungalow')+':'+site.id+(a.unit==null?'':':'+a.unit)&&!a.carrier)
    if(!candidates.length)return 'done'
    const offset=Math.floor(npcRandom(actor.seed,actor.id,'move-object:'+actor.homeTaskCount)*candidates.length)
    for(let i=0;i<candidates.length;i++){
      const {a,index}=candidates[(offset+i)%candidates.length],target=furnitureId(site,a)
      const object=siteInteractions(site).find(o=>o.id===target)
      const reservation={target,slot:object?.slots[0].id}
      if(!reservation.slot||island.televisions.has(target)||!island.reserveOverrideSlots(actor,[reservation]))continue
      const choice=1-(a.choice??0)
      const handle=island.pathfinding?.request('furnitureMove',{residentId:actor.id,start:{x:actor.p.x,y:actor.p.y,z:actor.p.z},index,choice,openDoors:[...island.openDoors],seconds:bindings.deadline-now,speed:walkingSpeedFor(actor)})
      if(!handle){island.releaseOverrideSlot(actor,reservation);return 'done'}
      memory.handle=handle;memory.furniture={site,a,index,choice,reservation,phase:'planning',walk:{}}
      actor.state='Planning furniture move';return 'running'
    }
    return 'done'
  }
  const m=memory.furniture,{site,a,index,choice}=m
  const finish=()=>{finishFurnitureMove(island,actor,memory);return 'done'}
  // Only decide whether to start the chore while time remains. Once it
  // starts, ordinary walking/recovery runs to completion; no watchdog.
  if(m.phase==='planning'&&now>=bindings.deadline-5)return finish()
  if(m.phase==='planning') {
    if(memory.handle.state==='pending')return 'running'
    m.plan=memory.handle.result
    if(!m.plan||m.plan.from!==a.choice||now+(length(m.plan.out)+length(m.plan.back)+length(m.plan.carry)/.65)/walkingSpeedFor(actor)+4>bindings.deadline||!vacant(island,site,a,choice,actor))return finish()
    m.phase='out'
  }
  const walk=(route,phase,speedScale=1)=>actions.walkRoute.run({island,actor,step:{route:'route',direction:1,speedScale,label:phase},bindings:{route},memory:m.walk})
  if(m.phase==='out') {
    const result=walk(m.plan.out,'Walking to '+label(a))
    if(result==='failed')return finish()
    if(result!=='done')return result
    if(!vacant(island,site,a,choice,actor))return finish()
    face(actor,site,a);m.phase='pickup';m.until=now+1.2
    actor.state='Picking up '+label(a);actor.p.workPose='pickupFurniture'
    publish(island,site,a,index,'pickup',actor)
    return 'running'
  }
  if(m.phase==='pickup') {
    if(now<m.until)return 'running'
    m.phase='carry';m.walk={};actor.p.workPose='carryFurniture'
    publish(island,site,a,index,'carry',actor)
  }
  if(m.phase==='carry') {
    const result=walk(m.plan.carry,'Carrying '+label(a),.65)
    if(result==='failed')return finish()
    if(result!=='done')return result
    if(!vacant(island,site,a,choice,actor)) {
      // Walk back with the object, rather than place it through someone.
      m.phase='undo';m.walk={};return 'running'
    }
    face(actor,site,a.slots[choice]);m.phase='putDown';m.until=now+1.2
    actor.state='Putting down '+label(a);actor.p.workPose='putDownFurniture'
    publish(island,site,a,index,'putDown',actor)
    return 'running'
  }
  if(m.phase==='undo') {
    const result=walk(reverse(m.plan.carry),'Returning '+label(a),.65)
    if(result==='failed')return finish()
    if(result!=='done')return result
    publish(island,site,a,index,'placed',actor)
    m.phase='return';m.plan.back=reverse(m.plan.out);m.walk={};delete actor.p.workPose
  }
  if(m.phase==='putDown') {
    if(now<m.until)return 'running'
    if(!vacant(island,site,a,choice,actor)){m.phase='undo';m.walk={};actor.p.workPose='carryFurniture';publish(island,site,a,index,'carry',actor);return 'running'}
    setFurnitureChoice(site,a,choice)
    publish(island,site,a,index,'placed',actor)
    m.phase='return';m.walk={};delete actor.p.workPose
  }
  if(m.phase==='return') {
    const result=walk(m.plan.back,'Finishing furniture move')
    return result==='running'?result:finish()
  }
  return 'running'
}
