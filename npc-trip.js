import { tick } from './client/movement.js'
import { nearbyDoor } from './client/buildings.js'
import { navigationStep } from './navigation.js'

export const npcSpeed=1.8
const pubWait=30/tick,homeWait=5/tick
export function tripActor(plan) {
  if(!plan) return null
  const {x,y,z}=plan.route[0],next=plan.route[1]
  return {id:plan.id,p:{x,y,z,yaw:Math.atan2(x-next.x,z-next.z),pitch:0,grounded:true,vy:0,supportY:y},
    keys:new Set(),jump:false,index:0,direction:1,state:'Walking to pub',wait:0,cycles:0,opened:null}
}

export function advanceTrip(island) {
  const actor=island.walker
  if(!actor||!island.members.size) return
  const {p}=actor,plan=island.world.npcDemo,route=plan.route
  if(actor.point&&--actor.point.ticks<=0) actor.point=null
  if(actor.wait>0) {actor.wait--;return}
  if(p.seated) {
    if(!island.standUp(actor)) {actor.state='Waiting to stand';return}
    actor.direction=-1
    actor.state='Walking home'
  }
  if(actor.index===route.length-1&&actor.direction===1) {
    if(island.performAction(actor.id,'sit',plan.seat.target,plan.seat.slot)) {
      actor.state='At the pub';actor.wait=pubWait
    } else actor.state='Waiting for booth'
    return
  }
  if(actor.index===0&&actor.direction===-1) {
    actor.cycles++
    actor.direction=1
    actor.state='At home';actor.wait=homeWait
    return
  }
  const next=actor.index+actor.direction,target=route[next]
  // Annotated edge belongs to the destination on the outbound route;
  // reuse precisely the same opening while travelling back.
  const door=actor.direction===1?target.door:route[actor.index].door
  if(door!==undefined&&!island.openDoors.has(door)) {
    const near=nearbyDoor(island.world,p)
    if(near?.id!==door||!island.setDoor(near,true)) {actor.state='Waiting for door';return}
    actor.opened=near
  }
  const old={x:p.x,y:p.y,z:p.z,yaw:p.yaw,supportY:p.supportY},oldX=p.x,oldZ=p.z
  let reached=navigationStep(island.world,p,target,npcSpeed*tick,island.openDoors)
  if(island.fleet.overlaps(p.x,p.y,p.z)&&!island.fleet.overlaps(old.x,old.y,old.z)) {
    Object.assign(p,old);reached=false
  }
  if(reached) {
    actor.index=next
    if(door!==undefined&&actor.opened?.id===door) {
      island.setDoor(actor.opened,false)
      actor.opened=null
    }
  }
  if(reached||p.x!==oldX||p.z!==oldZ) actor.state=actor.direction===1?'Walking to pub':'Walking home'
  else actor.state='Route blocked'
}
export function tripSnapshot(actor) {
  if(!actor) return []
  const {x,y,z,yaw,pitch,grounded,seated}=actor.p
  return [{id:actor.id,x,y,z,yaw,pitch,grounded,...(seated?{seated}:{}),
    index:actor.index,direction:actor.direction,state:actor.state,cycles:actor.cycles,
    ...(actor.state==='At the pub'?{remaining:Math.ceil(actor.wait*tick)}:{})}]
}
