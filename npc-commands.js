import { finishFurnitureMove } from './furniture-moves.js'
import { interruptUnhoused } from './npc-unhoused.js'
import { clearRouteTrace } from './npc-route-trace.js'
// Commands are an authoritative priority layer, not a second movement engine.
// Human input and a future AI controller both use issueNpcCommand.
import { npcActions,walkPoint } from './npc-actions.js'
import { cancelLeisurePlanning } from './npc-leisure.js'
import { completeRoutineOverride } from './npc-overrides.js'
import { npcRandom } from './npc-personality.js'
import { finishTelevision } from './npc-inspection.js'
import { finishFridgeUse } from './npc-door-habits.js'
import { siteAt,curtainSightBlocked,nearbyDoor } from './client/buildings.js'
import { walkingSpeedFor } from './npc-mobility.js'
import { navigationStep } from './navigation.js'

import { residentCommandRange } from './client/interaction-ranges.js'
export const commandRange=residentCommandRange
export const followDistanceRange=[1.5,3.5]
export const commandWaitRange=[30,90] // running-world seconds
const pose=p=>({x:p.x,y:p.y,z:p.z})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export function clearSight(island,p,q) {
  const a=siteAt(island.world,p.x,p.z),b=siteAt(island.world,q.x,q.z)
  const from=[p.x,p.y+1.3,p.z],to=[q.x,q.y+1.3,q.z]
  return ![...new Set([a,b])].some(site=>site&&curtainSightBlocked(site,from,to,island.openDoors))
}
// Eye-height visibility is enough to issue a command, but a low bench can
// leave the follower visually close while physically on the wrong side.
// Probe the swept walk in small steps only when about to settle, at most
// once per 100 ms unless either endpoint has moved substantially.
function clearFollowGap(island,c,p,q,now) {
  const cached=c.gapProbe
  if(cached&&now<cached.until&&distance(p,cached.start)<.15&&distance(q,cached.end)<.15&&
    cached.doors===island.openDoors.size)return cached.clear
  const probe=pose(p)
  const d=horizontal(p,q)
  const goal=pose(q)
  let clear=false
  for(let i=0;i<=Math.ceil(d/.06);i++) {
    const x=probe.x,z=probe.z
    if(navigationStep(island.world,probe,goal,.06,island.openDoors)){clear=true;break}
    if(probe.x===x&&probe.z===z)break
  }
  c.gapProbe={start:pose(p),end:pose(q),until:now+.1,doors:island.openDoors.size,clear}
  return clear
}
export function cancelRoute(island,c) {
  if(c.job) island.pathfinding?.cancel(c.job)
  c.job=null;c.route=null;c.memory={};c.goal=null
}
// Interrupt only after a real clear seat exit is available. Preserve identity,
// needs and timetable; release every abandoned exclusive claim.
function interrupt(island,actor) {
  if(actor.seat&&!island.standUp(actor)) return false
  if(actor.work&&!island.releaseWork(actor)) return false
  interruptUnhoused(island,actor)
  if(actor.activityId==='workShift') delete actor.scheduledDays.workShift
  finishFurnitureMove(island,actor,actor.actionState)
  if(actor.actionState?.fridge) finishFridgeUse(island,actor,actor.actionState,false)
  if(actor.actionState?.television)finishTelevision(island,actor,actor.actionState)
  if(actor.override) completeRoutineOverride(island,actor)
  else island.releaseOverrideSlots(actor)
  cancelLeisurePlanning(actor)
  if(actor.actionState?.handle)island.pathfinding?.cancel(actor.actionState.handle)
  clearRouteTrace(actor)
  actor.activity=null;actor.action=null;actor.activityId=null;actor.activityLabel=null
  actor.actionState={};actor.next=null;actor.remaining=undefined;actor.scheduleNext=null
  actor.cooldown=0;actor.lunch=null;actor.point=null
  delete actor.p.workPose;delete actor.p.gesture
  actor.p.pitch=0
  return true
}
function stop(island,actor,c) {
  clearRouteTrace(actor)
  cancelRoute(island,c)
  c.phase='stopping';c.retryAt=0;c.failure=null
  actor.state='Stopping following'
}
export function issueNpcCommand(island,issuer,actor,kind) {
  if(!issuer?.p||!actor?.p||actor.record.species!=='human')return 'Resident unavailable'
  if(actor.elevatorTrip&&actor.elevatorTrip.phase!=='waiting')return 'Resident is boarding or riding the elevator; try again at the landing'
  const p=actor.p,q=issuer.p
  const sameRide=p.vehicleId&&p.vehicleId===q.vehicleId
  if(!sameRide&&(distance(p,q)>commandRange||!clearSight(island,p,q)))return 'Resident is out of reach'
  if(kind==='stopFollowing') {
    if(!actor.command||actor.command.phase!=='following')return 'Resident is not following'
    stop(island,actor,actor.command)
    return null
  }
  if(kind!=='follow')return 'Unknown command'
  if(actor===issuer)return 'Cannot follow yourself'
  if(p.vehicleId&&!sameRide)return 'Resident is aboard another vehicle'
  island.conversations?.interrupt(actor)
  if(!interrupt(island,actor))return 'Resident cannot safely leave their seat'
  island.conversations?.outings?.interrupt(island,actor)
  if(actor.command)cancelRoute(island,actor.command)
  const count=actor.commandCount=(actor.commandCount??0)+1
  const draw=key=>npcRandom(actor.seed,actor.id,'command:'+count+':'+key)
  actor.command={kind:'follow',leader:issuer.id,phase:'following',
    distance:Math.round((followDistanceRange[0]+draw('distance')*(followDistanceRange[1]-followDistanceRange[0]))*10)/10,
    wait:Math.round(commandWaitRange[0]+draw('wait')*(commandWaitRange[1]-commandWaitRange[0])),
    retryAt:0,memory:{}}
  actor.state='Following'
  return null
}
function wait(island,actor,c,now) {
  clearRouteTrace(actor)
  cancelRoute(island,c)
  c.phase='waiting';c.until=now+c.wait
  actor.state='Waiting after command';actor.next=null
}
// Worker results are polled at simulation boundaries. A replacement command
// cancels its predecessor; stale paths never move the resident.
function routeFailure(island,actor,c,goal,now) {
  const prior=c.failure,unchanged=prior&&distance(prior.start,actor.p)<.5&&distance(prior.goal,goal)<1
  const count=unchanged?prior.count+1:1
  const door=nearbyDoor(island.world,actor.p)?.id
  c.failure={start:pose(actor.p),goal:pose(goal),count,door,open:door!==undefined&&island.openDoors.has(door)}
  c.retryAt=now+Math.min(16,2**Math.min(count,4))
}
export function routeTo(island,actor,c,goal,now,label,scale=1,priority=true) {
  if(c.failure&&(distance(c.failure.start,actor.p)>=.5||distance(c.failure.goal,goal)>=1||
    c.failure.door!==undefined&&island.openDoors.has(c.failure.door)!==c.failure.open)) {
    c.failure=null;c.retryAt=now
  }
  if(c.job&&c.job.state!=='pending') {
    const state=c.job.state,result=state==='ready'?c.job.result:null
    c.job=null
    if(result?.length>1&&distance(result[0],actor.p)<.2) {
      // A geometric path is only a proposal: a prison gate or a
      // blocked portal can still prevent walking it. Keep prior failures
      // until meaningful progress or successful arrival.
      c.route=result;c.memory={};c.blockedAt=null
    } else if(state!=='cancelled')routeFailure(island,actor,c,c.goal??goal,now)
  }
  if(c.route) {
    const result=npcActions.walkRoute.run({island,actor,step:{route:'trip',direction:1,label,speedScale:scale},
      bindings:{trip:c.route},memory:c.memory})
    if(actor.state==='Route blocked'||actor.state==='Waiting for door') {
      c.blockedAt??=now
      if(now-c.blockedAt>3){cancelRoute(island,c);routeFailure(island,actor,c,goal,now)}
    } else c.blockedAt=null
    if(result==='done'){cancelRoute(island,c);c.failure=null;return true}
    if(result==='failed'||result==='closed'){cancelRoute(island,c);routeFailure(island,actor,c,goal,now)}
    return false
  }
  if(!c.job&&now>=c.retryAt) {
    c.goal=pose(goal)
    c.job=island.pathfinding?.request('commandTrip',{residentId:c.residentId??actor.id,start:pose(actor.p),end:c.goal,
      openDoors:[...island.openDoors]},{priority})
    c.retryAt=now+2
  }
  clearRouteTrace(actor)
  actor.state=c.job?'Calculating route':'Waiting for route'
  actor.next=null
  return false
}
// Shared collision-checked trailing movement. Roster observation uses this
// with a player member and never boards or issues commands to its target.
export function advanceFollowOnFoot(island,actor,c,q,now,ride) {
  const p=actor.p
  const d=horizontal(p,q)
  if(!ride&&d<=c.distance+.15&&Math.abs(q.y-p.y)<.6&&clearSight(island,p,q)&&clearFollowGap(island,c,p,q,now)) {
    cancelRoute(island,c);c.failure=null;c.retryAt=0;actor.state='Following · Waiting nearby';actor.next=null;return true
  }
  // Walk normally near the leader, catch up at a jog if they get ahead.
  const scale=Math.min(5.5/walkingSpeedFor(actor),1+Math.max(0,d-c.distance-.3)*.9)
  // Finish a short corner detour rather than restarting at the jamb
  // every time the leader gets a few metres ahead. Refresh longer trips.
  if(c.goal&&distance(c.goal,q)>4&&now>=c.retryAt&&
    (!c.route||horizontal(c.route[0],c.goal)>8))cancelRoute(island,c)
  if(c.route||c.job) {routeTo(island,actor,c,q,now,'Following',scale);return true}
  if(q.grounded&&Math.abs(q.y-p.y)<.65&&clearSight(island,p,q)) {
    // Target the edge of the personal following radius, not the leader's feet.
    const gap=ride?2.5:c.distance
    if(d>gap+.05) {
      const t=(d-gap)/d,target={x:p.x+(q.x-p.x)*t,y:q.y,z:p.z+(q.z-p.z)*t}
      const result=walkPoint(island,actor,target,scale,{dynamic:true})
      if(result!=='blocked'){c.failure=null;c.retryAt=0;actor.state=actor.waitingForSignal?'Waiting for traffic light':'Following';actor.next=target;return true}
    }
  }
  if(q.grounded)routeTo(island,actor,c,q,now,'Following',scale)
  else actor.state='Waiting for leader'
  return true
}
export function advanceNpcCommand(island,actor) {
  const c=actor.command
  if(!c)return false
  const p=actor.p,now=island.worldTime(),leader=island.members.get(c.leader)??island.npcActors.get(c.leader)
  if(c.phase==='following'&&!leader)stop(island,actor,c)
  if(c.phase==='following') {
    const q=leader.p,ride=island.fleet.vehicles.find(v=>v.id===q.vehicleId)
    if(p.vehicleId) {
      if(p.vehicleId===q.vehicleId){actor.state='Following · Passenger';return true}
      if(!island.fleet.exit(actor.id,actor)){actor.state='Waiting to land';return true}
      cancelRoute(island,c)
    }
    if(ride&&!ride.grounded){cancelRoute(island,c);actor.state='Waiting for aircraft to land';return true}
    if(ride&&clearSight(island,p,q)&&island.fleet.boardPassenger(actor.id,actor,ride)) {
      cancelRoute(island,c);actor.state='Following · Passenger';return true
    }
    if(ride?.passenger&&ride.passenger!==actor.id&&horizontal(p,q)<=5) {
      cancelRoute(island,c);actor.state='Waiting for passenger seat';return true
    }
    return advanceFollowOnFoot(island,actor,c,q,now,ride)
  }
  if(c.phase==='stopping') {
    if(p.vehicleId&&!island.fleet.exit(actor.id,actor)){actor.state='Waiting to land · Stop following';return true}
    wait(island,actor,c,now)
    return true
  }
  if(c.phase==='waiting') {
    if(now<c.until)return true
    // Post-command waiting can overlap a social encounter, but never
    // prolong the original wait or carry a bubble into a return route.
    island.conversations?.interrupt(actor)
    c.phase='returning';c.retryAt=0
  }
  const home=actor.opportunities.find(o=>o.bindings?.homePoint)?.bindings.homePoint
  if(!home||distance(p,home)<.15) {
    cancelRoute(island,c);actor.command=null;actor.state=actor.unhoused?'Unhoused · Outside':'At home';actor.next=null
    return true
  }
  if(routeTo(island,actor,c,home,now,'Returning to routine')) {
    actor.command=null;actor.state=actor.unhoused?'Unhoused · Outside':'At home';actor.next=null
  }
  return true
}
export function commandSnapshot(actor) {
  const {kind,leader,phase,distance}=actor.command
  return {kind,leader,phase,distance}
}
