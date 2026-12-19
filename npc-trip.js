import { tick } from './client/movement.js'
import { nearbyDoor } from './client/buildings.js'
import { navigationStep,localWalkRoute,planNearbySeat } from './navigation.js'

export const npcSpeed=1.8
const pubWait=30/tick,homeWait=5/tick
export function tripActor(plan) {
  if(!plan) return null
  const {x,y,z}=plan.route[0],next=plan.route[1]
  return {id:plan.id,p:{x,y,z,yaw:Math.atan2(x-next.x,z-next.z),pitch:0,grounded:true,vy:0,supportY:y},
    keys:new Set(),jump:false,index:0,direction:1,state:'Walking to pub',wait:0,cycles:0,opened:null,
    seatRoute:null,seatReturning:false,seatRetry:0}
}

export function advanceTrip(island) {
  const actor=island.walker
  if(!actor||!island.members.size) return
  const {p}=actor,plan=island.world.npcDemo,route=plan.route
  if(actor.point&&--actor.point.ticks<=0) actor.point=null
  if(actor.wait>0) {actor.wait--;return}
  if(actor.index===route.length-1&&actor.direction===1) {
    visitPub(island,actor,plan)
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
  const result=walkPoint(island,p,target)
  const reached=result==='reached'
  if(reached) {
    actor.index=next
    if(door!==undefined&&actor.opened?.id===door) {
      island.setDoor(actor.opened,false)
      actor.opened=null
    }
  }
  if(result!=='blocked') actor.state=actor.direction===1?'Walking to pub':'Walking home'
  else actor.state='Route blocked'
}
// Every walk, including a seat detour, obeys the same terrain, wall and
// vehicle collision rules as the regular apartment-to-pub route.
function walkPoint(island,p,target) {
  const old={x:p.x,y:p.y,z:p.z,yaw:p.yaw,supportY:p.supportY}
  const reached=navigationStep(island.world,p,target,npcSpeed*tick,island.openDoors)
  if(island.fleet.overlaps(p.x,p.y,p.z)&&!island.fleet.overlaps(old.x,old.y,old.z)) {
    Object.assign(p,old)
    return 'blocked'
  }
  return reached?'reached':p.x!==old.x||p.z!==old.z?'moving':'blocked'
}
const retryTicks=Math.ceil(1/tick)
function delaySeat(actor,state) {
  actor.state=state
  actor.seatRoute=null
  actor.seatRetry=retryTicks
}
function trySeat(island,actor,seat) {
  if(!island.performAction(actor.id,'sit',seat.target,seat.slot)) return false
  actor.state='At the pub'
  actor.wait=pubWait
  actor.seatRoute=null
  return true
}
function visitPub(island,actor,plan) {
  const {p}=actor
  if(p.seated) {
    if(!island.standUp(actor)) {actor.state='Waiting to stand';return}
    actor.seatReturning=true
    actor.seatRoute=null
  }
  if(actor.seatRetry>0) {actor.seatRetry--;return}
  const endpoint=plan.route.at(-1)
  if(actor.seatReturning) {
    // The standing exit can differ from the planned original approach.
    // Walk back to the original waypoint before following the reversed route.
    if(!actor.seatRoute) {
      if(Math.hypot(p.x-endpoint.x,p.z-endpoint.z)<1e-5) {
        actor.seatReturning=false
        actor.direction=-1
        actor.state='Walking home'
        return
      }
      const route=localWalkRoute(island.world,p,endpoint,island.openDoors)
      if(!route) {delaySeat(actor,'Waiting for route home');return}
      actor.seatRoute={route,index:0}
    }
    actor.state='Returning to route'
  } else {
    // Reconsider if the intended alternative has been taken while walking.
    const seat=actor.seatRoute?.seat
    if(seat&&island.seatOccupied(seat.target,seat.slot)) actor.seatRoute=null
    if(!actor.seatRoute) {
      if(trySeat(island,actor,plan.seat)) return
      actor.seatRoute=planNearbySeat(island.world,p,island.openDoors,
        (target,slot)=>island.seatOccupied(target,slot))
      if(!actor.seatRoute) {delaySeat(actor,'Waiting for seat');return}
    }
    actor.state='Walking to another seat'
  }
  const detour=actor.seatRoute
  const result=walkPoint(island,p,detour.route[detour.index])
  if(result==='blocked') {
    delaySeat(actor,actor.seatReturning?'Waiting for route home':'Waiting for seat')
    return
  }
  if(result!=='reached'||++detour.index<detour.route.length) return
  actor.seatRoute=null
  if(actor.seatReturning) {
    actor.seatReturning=false
    actor.direction=-1
    actor.state='Walking home'
  } else if(!trySeat(island,actor,detour.seat)) {
    delaySeat(actor,'Waiting for seat')
  }
}
export function tripSnapshot(actor) {
  if(!actor) return []
  const {x,y,z,yaw,pitch,grounded,seated}=actor.p
  return [{id:actor.id,x,y,z,yaw,pitch,grounded,...(seated?{seated}:{}),
    index:actor.index,direction:actor.direction,state:actor.state,cycles:actor.cycles,
    ...(actor.seatRoute?{next:actor.seatRoute.route[actor.seatRoute.index]}:{}),
    ...(actor.state==='At the pub'?{remaining:Math.ceil(actor.wait*tick)}:{})}]
}
