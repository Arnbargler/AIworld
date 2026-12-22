// Roster observation is a command to the player's own avatar, never the NPC.
// Only the first placement is a teleport. All subsequent travel is the
// same collision-checked movement and bounded route worker used by residents.
import { advanceFollowOnFoot,cancelRoute,clearSight } from './npc-commands.js'
import { standingPoint,navigationStep } from './navigation.js'
import { siteAt } from './client/buildings.js'
import { clearRouteTrace } from './npc-route-trace.js'

const pose=p=>({x:p.x,y:p.y,z:p.z})
const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const face=(p,q)=>{if(horizontal(p,q)>.1)p.yaw=Math.atan2(p.x-q.x,p.z-q.z)}
const walkingGoal=p=>{
  const approach=(p.seated??p.lying)?.approach
  return approach?{x:approach[0],y:approach[1],z:approach[2],grounded:true}:{...pose(p),grounded:p.grounded!==false}
}

export function observationTarget(island,id) {
  const actor=island.npcActors.get(id)??island.petActors.get(id)
  if(actor)return {actor,p:actor.p,name:actor.record.name}
  const p=island.world.spawnNpcs?.find(n=>n.npcId===id)
  if(p)return {p,name:p.name}
}

// Choose a free standing point on the target's actual level, reachable
// from its feet/seat exit. Never put a player inside a wall, bed, aircraft,
// another resident, water, or a different floor to the selected person.
export function observationSpawn(island,member,target) {
  const p=target.p,goal=walkingGoal(p)
  const support=standingPoint(island.world,goal.x,goal.z,goal.y,island.openDoors)
  if(!support)return
  const occupied=[...island.actors().filter(a=>a!==member).map(a=>a.p),
    ...island.petActors.values()].map(a=>a?.p??a).filter(Boolean)
  const home=siteAt(island.world,goal.x,goal.z)
  const candidates=[]
  for(const radius of [2.5,1.6,3.4,.85,0])for(let i=0;i<(radius?12:1);i++) {
    const angle=(p.yaw??0)+i*Math.PI/6
    const spot=standingPoint(island.world,goal.x+radius*Math.sin(angle),goal.z+radius*Math.cos(angle),goal.y,island.openDoors)
    if(!spot||home&&siteAt(island.world,spot.x,spot.z)!==home||
      horizontal(spot,p)<.75||island.fleet.overlaps(spot.x,spot.y,spot.z)||
      occupied.some(q=>Math.abs(q.y-spot.y)<.65&&horizontal(q,spot)<.65)||
      !clearSight(island,spot,goal))continue
    // Collision-sweep a short segment to the actual standing approach.
    const probe={...spot}
    let reached=horizontal(probe,goal)<.001
    for(let k=0;!reached&&k<Math.ceil(horizontal(spot,goal)/.08)+2;k++) {
      const x=probe.x,z=probe.z
      reached=navigationStep(island.world,probe,goal,.08,island.openDoors)
      if(!reached&&probe.x===x&&probe.z===z)break
    }
    if(reached)return spot
    // The target might be seated behind a substantial obstacle; still allow
    // a clear nearby position in the same room when sight is available.
    candidates.push(spot)
  }
  return candidates[0]
}
export function stopPlayerFollow(island,member) {
  if(!member?.following)return false
  cancelRoute(island,member.following)
  island.elevators?.cancelWaiting(member)
  delete member.following
  clearRouteTrace(member)
  member.keys.clear();member.jump=false
  return true
}
export function startPlayerFollow(island,member,id) {
  if(typeof id!=='string'||id.length>80)return 'Invalid resident'
  const target=observationTarget(island,id)
  if(!target)return 'Resident has no spawned position'
  const lift=member.elevatorTrip
  if(lift&&lift.phase!=='waiting'||island.elevators?.locate(island.world,member.p)?.c.phase==='travel')
    return 'Wait until your elevator reaches a landing'
  if(target.p.vehicleId&&!target.p.grounded||target.actor?.elevatorTrip&&target.actor.elevatorTrip.phase!=='waiting')
    return 'Resident is travelling in a vehicle or elevator; try at the landing'
  const spot=observationSpawn(island,member,target)
  if(!spot)return 'No safe standing space near '+target.name
  // Do not abandon a moving aircraft (or its passenger) in mid-air.
  if(member.p.vehicleId&&!island.fleet.detachForTeleport(member,island.members,island.npcActors))return 'Cannot leave aircraft safely'
  stopPlayerFollow(island,member)
  // An explicit sandbox teleport releases the old furniture/work claim
  // atomically, rather than attempting a walk out of the old seat.
  member.seat=null;member.work=null;member.manualWork=null;member.point=null
  delete member.p.workPose
  Object.assign(member.p,spot,{grounded:true,vy:0,supportY:spot.y,seated:null,lying:null,vehicleId:null,pitch:0})
  face(member.p,target.p)
  member.seed=island.world.seed
  member.teleport=(member.teleport??0)+1
  member.following={target:id,name:target.name,actor:target.actor,staticPose:target.actor?null:target.p,
    residentId:id,distance:2.3,retryAt:0,memory:{}}
  member.state='Following · Waiting nearby'
  member.keys.clear();member.jump=false
  return null
}
export function advancePlayerFollow(island,member) {
  const c=member.following
  if(!c)return false
  // The virtual elevator performs boarding/travel/exiting on its own clock.
  // Right-click cancels following, but a committed ride safely finishes.
  if(member.elevatorTrip&&!['waiting','complete'].includes(member.elevatorTrip.phase))return true
  const target=c.actor?.p??c.staticPose
  if(!target){stopPlayerFollow(island,member);return false}
  if(target.vehicleId&&!target.grounded) {
    cancelRoute(island,c);island.elevators?.cancelWaiting(member)
    member.state='Waiting for aircraft to land';return true
  }
  const q=walkingGoal(target)
  // A landed aircraft is solid; follow to a boarding-radius point on the
  // ground, not into either of its seats. No observation auto-boarding.
  if(target.vehicleId) {
    const d=horizontal(member.p,q)
    if(d<=4&&Math.abs(q.y-member.p.y)<1.5) {
      cancelRoute(island,c);member.state='Following · Waiting nearby';face(member.p,target);return true
    }
    const dx=member.p.x-q.x,dz=member.p.z-q.z
    const point=d>0&&standingPoint(island.world,q.x+dx/d*2.8,q.z+dz/d*2.8,q.y,island.openDoors)
    if(!point){member.state='Waiting for clear aircraft approach';return true}
    Object.assign(q,point)
  }
  const now=island.worldTime()
  advanceFollowOnFoot(island,member,c,q,now)
  if(member.state==='Following · Waiting nearby')face(member.p,target)
  return true
}
export function playerFollowSnapshot(member) {
  const c=member.following
  return c?{target:c.target,name:c.name,state:member.state}:undefined
}
