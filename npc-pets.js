import { clearRouteTrace,traceRoute } from './npc-route-trace.js'
// Independent, ownerless animals. Use the live NPC pose/snapshot shape and
// collision-checked walkPoint, without human schedule or reservation state.
import { walkPoint } from './npc-actions.js'
import { npcRandom } from './npc-personality.js'
import { protectedEdge } from './npc-route-recovery.js'

const retrySeconds=8
export const petSpeeds={dog:1.55,cat:1.05}
const draw=(actor,salt)=>npcRandom(actor.seed,actor.id,salt)
const napSeconds=actor=>{
  const n=draw(actor,'pet-nap:'+actor.cycles)
  return actor.record.species==='dog'?25+35*n:40+50*n
}
function nap(actor,now,initial=false) {
  actor.p.gesture='petNap'
  actor.state='Napping in park'
  actor.action='petNap'
  actor.next=null
  actor.route=null
  actor.vehicleAvoidance=null
  actor.until=now+(initial?5+15*draw(actor,'first-nap'):napSeconds(actor))
  actor.remaining=Math.ceil(actor.until-now)
  actor.excluded.clear()
}
export function createPetActor(record,plan,seed,now) {
  const {pose,parkId,spot}=plan
  const actor={id:record.id,record,seed,p:{...pose,pitch:0,grounded:true,vy:0,supportY:pose.y},
    walkingSpeed:petSpeeds[record.species]*(.9+.2*npcRandom(seed,record.id,'pet-speed')),
    at:{parkId,spot},previousPark:null,route:null,ticket:null,cycles:0,index:0,direction:1,
    excluded:new Set(),choice:0,activityId:'parkRoam',activityLabel:'Park naps',state:'Idle'}
  nap(actor,now,true)
  return actor
}
function chooseDestination(island,actor) {
  const {parkId,spot}=actor.at
  const origin=island.world.pocketParks.find(p=>p.id===parkId)
  const parks=island.world.pocketParks.filter(p=>p.id!==parkId&&!actor.excluded.has(p.id))
    .sort((a,b)=>Math.hypot(a.x-origin.x,a.z-origin.z)-Math.hypot(b.x-origin.x,b.z-origin.z))
  // Prefer a new park over immediately retracing the last journey. A
  // seeded draw among nearby parks makes the two animals independent.
  const fresh=parks.filter(p=>p.id!==actor.previousPark),choices=(fresh.length?fresh:parks).slice(0,3)
  if(choices.length) {
    const target=choices[Math.floor(draw(actor,'pet-park:'+actor.choice++)*choices.length)]
    return {parkId:target.id,spot:Math.floor(draw(actor,'pet-spot:'+actor.choice)*2)}
  }
  // A single park or isolated parks: stroll to another lawn spot rather
  // than try to walk through water or teleport when the planner fails.
  return actor.excluded.has(parkId)?null:{parkId,spot:1-spot}
}
export function advancePet(island,actor,now=island.worldTime()) {
  clearRouteTrace(actor)
  if(actor.action==='petNap') {
    actor.remaining=Math.max(0,Math.ceil(actor.until-now))
    if(now<actor.until)return
    delete actor.p.gesture
    delete actor.remaining
    actor.action='petPlan'
    actor.state='Looking for a park'
  }
  if(actor.action==='petPlan') {
    if(now<(actor.retryAt??0))return
    if(actor.ticket) {
      if(actor.ticket.state==='pending')return
      const route=actor.ticket.result
      actor.ticket=null
      if(Array.isArray(route)&&route.length>1&&Math.hypot(actor.p.x-route[0].x,actor.p.z-route[0].z)<.05) {
        actor.route=route;actor.index=0
        actor.action='petWalk'
        actor.state='Walking to park'
      } else {
        actor.excluded.add(actor.destination.parkId)
        actor.retryAt=now+retrySeconds
        actor.state='Looking for a reachable park'
        return
      }
    } else {
      actor.destination=chooseDestination(island,actor)
      if(!actor.destination) {
        actor.excluded.clear()
        actor.retryAt=now+retrySeconds
        return
      }
      actor.ticket=island.pathfinding?.request('petTrip',{species:actor.record.species,from:actor.at,to:actor.destination})
      if(!actor.ticket)actor.retryAt=now+retrySeconds
      return
    }
  }
  if(actor.action==='petWalk') {
    const target=actor.route[actor.index+1]
    if(!target)return
    traceRoute(actor,actor.route,actor.index+1)
    if(now<(actor.retryAt??0))return
    actor.next=target
    // Use the shared car planner with the actual park route. It may
    // rejoin a later ordinary waypoint, but never skip a protected edge
    // or claim arrival at the nap destination without walking there.
    const route=actor.route,index=actor.index,limit=route.length-1
    const routeContext=protectedEdge(route,index,index+1)?undefined:{route,index,direction:1,limit}
    const result=walkPoint(island,actor,target,1,{routeContext})
    if(result==='blocked') {
      // Keep a blocked car detour's state across ticks so the next
      // grid revision can choose another heading rather than restart
      // the same approach after the ordinary static-path retry delay.
      actor.state=actor.vehicleAvoidance?.car?'Waiting for car':'Waiting for clear path'
      if(!actor.vehicleAvoidance?.car)actor.retryAt=now+1
      return
    }
    actor.state=actor.vehicleAvoidance?.waiting?'Waiting for car':
      actor.vehicleAvoidance?.progress?'Walking around car':'Walking to park'
    if(result==='reached')actor.index=actor.vehicleAvoidance?.rejoinIndex??index+1
    if(result==='reached'&&actor.index===limit) {
      actor.previousPark=actor.at.parkId
      actor.at=actor.destination
      actor.cycles++
      nap(actor,now)
    }
  }
}
