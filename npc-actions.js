import { armDecisionWait,profileNpcDecision } from './npc-decisions.js'
import { armRest } from './npc-resting.js'
import { recoverWalk,clearRecovery } from './npc-route-recovery.js'
import { clearRouteTrace,traceRoute,tracePoint } from './npc-route-trace.js'
import { lunchDue,beginLunch,runLunch } from './npc-lunch.js'
import { runInspection } from './npc-inspection.js'
import { runLeisure } from './npc-leisure.js'
import { traitRange } from './npc-personality.js'
import { completeDoorPass,tidyDoors } from './npc-door-habits.js'
import { satisfyNeed,needDefinitions } from './npc-needs.js'
import { tick } from './client/movement.js'
import { npcStepTicks,npcStepSeconds } from './npc-timing.js'
import { scheduleClock } from './npc-schedule.js'
import { nearbyDoor,siteAt,furnitureId } from './client/buildings.js'
import { navigationStep,localWalkRoute,planNearbySeat } from './navigation.js'

import { walkingSpeedFor } from './npc-mobility.js'
import { pedestrianSteering } from './npc-avoidance.js'
import { vehicleSteering } from './npc-vehicle-avoidance.js'
import { profileLocalSearch } from './server-profile.js'
import { socialSeatOrder } from './npc-seats.js'
export { npcSpeed } from './npc-mobility.js'
export const retryTicks=Math.ceil(1/tick)
const secondsToTicks=seconds=>Math.ceil(seconds/tick)
const point=value=>value&&['x','y','z'].every(key=>Number.isFinite(value[key]))
const slot=value=>value&&typeof value.target==='string'&&typeof value.slot==='string'
const close=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z)<1e-5&&Math.abs(p.y-q.y)<.2
const bound=(bindings,name)=>typeof name==='string'&&Object.hasOwn(bindings,name)?bindings[name]:undefined

// Every walk, including seat detours, uses the same terrain, wall and vehicle
// collision rules. No action is allowed to teleport a standing actor.
export function walkPoint(island,actor,target,speedScale=1,options) {
  const profile=island.npcProfile
  if(!profile)return walkPointImpl(island,actor,target,speedScale,options)
  const start=performance.now()
  try {return walkPointImpl(island,actor,target,speedScale,options,profile)}
  finally {profile.movement+=performance.now()-start}
}
function walkPointImpl(island,actor,target,speedScale,options,profile) {
  const p=actor.p,wasWaiting=actor.waitingForSignal
  actor.waitingForSignal=false
  if(p.seated||p.lying||p.vehicleId||!p.grounded) return 'blocked'
  tracePoint(actor,target)
  const old={x:p.x,y:p.y,z:p.z,yaw:p.yaw,supportY:p.supportY}
  const amount=walkingSpeedFor(actor)*speedScale*npcStepSeconds(island)
  const move=(goal,scale=1)=>{
    const reached=navigationStep(island.world,p,goal,amount*scale,island.openDoors)
    if(island.fleet.overlaps(p.x,p.y,p.z)&&!island.fleet.overlaps(old.x,old.y,old.z)) {
      Object.assign(p,old)
      return 'blocked'
    }
    const lights=island.fleet.traffic?.pedestrianSignals
    if(lights&&!lights.admit(actor,old,p,goal,npcStepSeconds(island),wasWaiting)){
      Object.assign(p,old);actor.waitingForSignal=true;actor.state='Waiting for traffic light'
      return 'signal'
    }
    return reached?'reached':p.x!==old.x||p.z!==old.z?'moving':'blocked'
  }
  const steerStart=profile?performance.now():0
  const carSteering=vehicleSteering(island,actor,target,options)
  if(carSteering){
    if(profile)profile.steering+=performance.now()-steerStart
    actor.pedestrian=null
    if(carSteering.reached)return 'reached'
    if(carSteering.waiting)return 'moving'
    const result=move(carSteering.point,carSteering.scale)
    if(result==='signal')return 'moving'
    if(result!=='blocked'&&(p.x!==old.x||p.z!==old.z)){
      actor.vehicleAvoidance.progress=true
      return 'moving'
    }
    actor.vehicleAvoidance.invalid=true
    return 'blocked'
  }
  // A completed car detour starts a new local approach to the SAME
  // waypoint. Pulling back toward the pre-detour line can put the walker
  // back at the bumper and cause the exact same avoidance loop.
  const resume=actor.vehicleAvoidance?.resumeOrigin
  const steering=pedestrianSteering(island,actor,target,resume?{...options,from:resume}:options)
  if(profile)profile.steering+=performance.now()-steerStart
  if(steering?.point&&steering.point!==target) {
    const result=move(steering.point,steering.scale)
    if(result==='signal')return 'moving'
    // Reaching a temporary local point is not reaching a route waypoint.
    if(result!=='blocked'&&(p.x!==old.x||p.z!==old.z))return 'moving'
    // Doors and cars may move after the probe. Fall back safely rather
    // than wait on a temporary point that is no longer traversable.
    if(steering.returnPoint){
      const fallback=move(steering.returnPoint)
      if(fallback==='signal'||fallback!=='blocked'&&(p.x!==old.x||p.z!==old.z))return 'moving'
    }
  }
  const result=move(target,steering?.scale??1)
  return result==='signal'?'moving':result
}

// Dynamic seat/point detours use the same follower and recovery logic as
// authored commutes and rounds. Their own destination/occupancy retry is
// still available once recovery exhausts the route.
function walkDetour(island,actor,detour,direct=false) {
  const p=actor.p,route=detour.fullRoute??=[{x:p.x,y:p.y,z:p.z},...detour.route]
  const target=route[detour.index+1]
  actor.next=target
  traceRoute(actor,route,detour.index+1)
  const recovery=recoverWalk(island,actor,route,detour.index,1,route.length-1,detour,
    (goal,forceDirect,routeContext)=>walkPoint(island,actor,goal,1,{from:route[detour.index],direct:forceDirect,allowVehicleAvoidance:!direct,routeContext}),direct)
  if(actor.waitingForSignal) {actor.state='Waiting for traffic light';return 'running'}
  if(recovery.result==='recovering') {actor.state='Recovering route';return 'running'}
  if(recovery.result==='blocked') {
    if(actor.record?.species==='human'&&!actor.routeRecovery?.failed)return 'running'
    clearRecovery(island,actor)
    return 'blocked'
  }
  if(recovery.result==='reached') {
    detour.index=recovery.index
    if(detour.index===route.length-1)return 'done'
  }
  return 'running'
}

function doorNear(island,actor,id) {
  return nearbyDoor(island.world,actor.p,id)
}
function delay(actor,memory,state) {
  clearRouteTrace(actor)
  actor.state=state
  actor.next=null
  memory.detour=null
  memory.retry=retryTicks
  return 'running'
}
function delayed(memory,island) {
  if(!(memory.retry>0)) return false
  memory.retry=Math.max(0,memory.retry-npcStepTicks(island))
  return true
}
// A ward stop always begins and ends at the cart waypoint, so regular
// rounds, lunch returns and shift departures keep their validated routes.
function clinicalVisit(context,stop,face,status) {
  const {island,actor,memory}=context
  const inBed=m=>m&&m!==actor&&m.p?.lying?.target===stop.bed&&m.p.lying.slot===stop.slot
  const patient=()=>island.actors().find(inBed)
  const visit=memory.clinical??=(stop.patientRoute&&patient()?
    {phase:'out',walk:{}}:{phase:'cart',pause:secondsToTicks(5)})
  if(visit.phase==='out'||visit.phase==='back') {
    delete actor.p.workPose
    const outbound=visit.phase==='out',label=outbound?'Walking to patient':'Returning to crash cart'
    status(label)
    const result=npcActions.walkRoute.run({...context,step:{route:'clinical',direction:outbound?1:-1,label},
      bindings:{clinical:stop.patientRoute},memory:visit.walk})
    if(result!=='done')return result
    actor.next=null
    if(!outbound) {
      face(stop.cartAnchor)
      if(!visit.fallback) return 'done'
      visit.phase='cart';visit.pause=secondsToTicks(5)
    } else {
      face(stop.patientAnchor)
      // A reservation or a patient still walking to the bed is not an
      // occupant. If they left during the short walk, check the cart instead.
      visit.patientId=patient()?.id
      visit.fallback=visit.patientId===undefined
      visit.phase=visit.fallback?'back':'patient';visit.pause=secondsToTicks(5)
      visit.walk={}
    }
    return 'running'
  }
  const examining=visit.phase==='patient'
  if(examining&&!inBed(island.npcActors.get(visit.patientId)??island.members.get(visit.patientId))) {
    visit.fallback=true;visit.phase='back';visit.walk={}
    delete actor.p.workPose
    status('Returning to crash cart')
    return 'running'
  }
  face(examining?stop.patientAnchor:stop.cartAnchor)
  actor.p.workPose=examining?'examinePatient':'computer'
  status(examining?'Examining patient':'Checking crash cart')
  actor.next=null
  if((visit.pause-=npcStepTicks(island))>0)return 'running'
  if(examining) {visit.phase='back';visit.walk={};return 'running'}
  return 'done'
}

// Each action gets private per-step memory. Return running, done, or failed.
// The controller executes at most one action per actor per simulation tick.
export const npcActions = {
  inspectSurroundings:{ready:(step,bindings)=>Number.isFinite(bindings.deadline),run:context=>runInspection(context,npcActions)},
  leisureVisit:{
    ready:(step,bindings)=>Number.isFinite(bindings.deadline)&&
      [bindings.visit?.route,bindings.visit?.homeRoute].every(route=>Array.isArray(route)&&route.length>=2&&route.every(point))&&
      (bindings.visit?.activity==='goForWalk'||slot(bindings.visit?.seat)&&Array.isArray(bindings.visit?.seats)),
    run:context=>runLeisure(context,npcActions)
  },
  walkRoute:{
    ready:(step,bindings)=>{
      const route=step.workArrival&&bindings.workArrival||bound(bindings,step.route)
      return Array.isArray(route)&&route.length>=2&&route.every(point)&&[1,-1].includes(step.direction)
    },
    run({island,actor,step,bindings,memory}) {
      const route=step.workArrival&&bindings.workArrival||bound(bindings,step.route),direction=memory.retreat?-step.direction:step.direction,p=actor.p
      if(p.seated||p.lying||p.vehicleId||!p.grounded) {clearRecovery(island,actor);return 'failed'}
      if(memory.index===undefined) {
        memory.index=direction===1?0:route.length-1
        if(!close(p,route[memory.index])) return 'failed'
      }
      actor.index=memory.index
      actor.direction=direction
      if(memory.retreat&&memory.index===memory.retreatTo) return 'closed'
      const next=memory.index+direction,target=route[next]
      if(!target)return memory.retreat?'closed':'done'
      actor.next=target
      traceRoute(actor,route,next,direction,memory.retreat?memory.retreatTo:direction===1?route.length-1:0)
      if(target.elevator&&target.elevator===route[memory.index].elevator&&Math.abs(target.y-route[memory.index].y)>1) {
        clearRecovery(island,actor)
        const result=island.elevators?.ride(actor,route[memory.index],target,memory)
        if(result==='failed'||!result)return 'failed'
        if(result!=='reached')return 'running'
        memory.index=actor.index=next
        return next===(direction===1?route.length-1:0)?'done':'running'
      }
      // Door annotation belongs to the outbound edge's destination, even
      // when following the edge backwards.
      const door=direction===1?target.door:route[memory.index].door
      if(door!==undefined&&(!island.openDoors.has(door)||step.allowClosed&&island.lockedEntrances?.has(door))) {
        const near=doorNear(island,actor,door)
        const rollbackPass=memory.retreat&&memory.crossedDoors?.has(door)
        if(near&&step.allowClosed&&!rollbackPass&&island.canOpenDoor&&!island.canOpenDoor(near,actor)) {
          memory.retreat=true
          // Leisure trips can retreat to a validated exterior entrance
          // instead of retracing the whole commute home.
          memory.retreatTo=step.direction===1&&Number.isInteger(step.closedAt)&&
            step.closedAt>=0&&step.closedAt<=memory.index?step.closedAt:step.direction===1?0:route.length-1
          actor.state='Business closed · Returning'
          return 'running'
        }
        if(!island.openDoors.has(door)) {
          if(!near||!island.setDoor(near,true,actor,rollbackPass)) {actor.state='Waiting for door';return 'running'}
          memory.opened=near
        }
      }
      const direct=step.direct||door!==undefined||target.stair||route[memory.index].stair||!!target.elevator||!!route[memory.index].elevator
      const recovery=recoverWalk(island,actor,route,memory.index,direction,
        memory.retreat?memory.retreatTo:direction===1?route.length-1:0,memory,
        (goal,forceDirect,routeContext)=>walkPoint(island,actor,goal,step.speedScale??1,{from:route[memory.index],direct:forceDirect,allowVehicleAvoidance:!direct,routeContext}),direct)
      // Live-position trips can safely choose a new destination. Do not
      // apply this to fixed commutes, protected routines or other callers.
      if(actor.waitingForSignal) {actor.state='Waiting for traffic light';return 'running'}
      if(step.failOnExhaustion&&recovery.exhausted) {
        clearRecovery(island,actor);actor.state='Route blocked';return 'failed'
      }
      const {result}=recovery
      if(result==='recovering') {actor.state='Recovering route';return 'running'}
      if(result==='blocked') {actor.state='Route blocked';return 'running'}
      actor.state=actor.vehicleAvoidance?.waiting?'Waiting for car':actor.vehicleAvoidance?.progress?'Walking around car':
        memory.retreat?'Business closed · Returning':step.label??step.action
      if(result!=='reached') return 'running'
      const reached=recovery.index
      memory.index=actor.index=reached
      island.litter?.encounter(island,actor)
      if(step.allowClosed&&door!==undefined&&!memory.retreat)(memory.crossedDoors??=new Set()).add(door)
      if(door!==undefined) {
        const opened=memory.opened?.id===door
        if(opened||tidyDoors(actor)&&island.openDoors.has(door))
          completeDoorPass(island,actor,opened?memory.opened:doorNear(island,actor,door),opened)
        if(opened)memory.opened=null
      }
      return memory.retreat&&reached===memory.retreatTo?'closed':reached===(direction===1?route.length-1:0)?(memory.retreat?'closed':'done'):'running'
    }
  },
  sit:{
    ready:(step,bindings)=>slot(bound(bindings,step.seat))&&(!step.until||Number.isFinite(bound(bindings,step.until))),
    run({island,actor,step,bindings,memory}) {
      // If closing time arrives while looking for a seat, return to the
      // route normally instead of waiting through the night.
      if(step.until&&scheduleClock(island.worldTime()).absolute>=bound(bindings,step.until)) return 'done'
      memory.started??=island.worldTime()
      if(step.maxWaitSeconds&&island.worldTime()-memory.started>=step.maxWaitSeconds) return 'done'
      if(delayed(memory,island)) return 'running'
      const preferred=bound(bindings,step.seat),allowed=bound(bindings,step.seats)
      const verb=step.verb??'sit',station=verb==='exercise'?'workout station':'seat'
      const sit=seat=>island.performAction(actor.id,verb,seat.target,seat.slot)
      if(actor.p.seated||actor.p.lying) return 'failed'
      // Reconsider the alternative if someone arrived before us.
      const seat=memory.detour?.seat,now=island.worldTime()
      if(seat&&now>=(memory.seatCheckAt??0)) {
        memory.seatCheckAt=now+.5
        if(island.seatOccupied(seat.target,seat.slot)) {clearRecovery(island,actor);memory.detour=null}
      }
      if(!memory.detour) {
        // The route endpoint is merely an arrival anchor, not everybody's
        // first choice. Randomize the actual venue seats on arrival.
        if(!allowed?.length&&sit(preferred)) return 'done'
        if(allowed?.length&&!memory.seatOrder) memory.seatOrder=socialSeatOrder(island,actor,allowed)
        memory.detour=profileLocalSearch(island,()=>planNearbySeat(island.world,actor.p,island.openDoors,
          (target,id)=>!!allowed&&!allowed.some(s=>s.target===target&&s.slot===id)||island.seatOccupied(target,id),
          step.range??(allowed?.length?Infinity:undefined),verb,memory.seatOrder))
        if(!memory.detour) return delay(actor,memory,'Waiting for '+station)
        memory.seatCheckAt=now+.5
      }
      actor.state='Walking to another '+station
      const route=memory.detour,result=walkDetour(island,actor,route,step.direct)
      if(result==='blocked') return delay(actor,memory,'Waiting for '+station)
      if(result!=='done') return 'running'
      return sit(route.seat)?'done':delay(actor,memory,'Waiting for '+station)
    }
  },
  wait:{
    ready:step=>Number.isFinite(step.seconds)&&step.seconds>=0,
    run({island,actor,step,memory}) {
      memory.ticks??=secondsToTicks(step.seconds)
      if(memory.ticks>0) memory.ticks=Math.max(0,memory.ticks-npcStepTicks(island))
      if(step.countdown) actor.remaining=Math.ceil(memory.ticks*tick)
      return memory.ticks===0?'done':'running'
    }
  },
  waitUntil:{
    ready:(step,bindings)=>Number.isFinite(bound(bindings,step.until)),
    run({island,actor,step,bindings}) {
      const until=bound(bindings,step.until)
      if(scheduleClock(island.worldTime()).absolute>=until)return 'done'
      if(actor?.action==='waitUntil')armRest(island,actor,until)
      return 'running'
    }
  },
  relax:{
    ready:(step,bindings)=>Number.isFinite(bound(bindings,step.until)),
    run({island,actor,step,bindings,memory}) {
      const now=island.worldTime()
      memory.start??=now
      if(scheduleClock(now).absolute<bound(bindings,step.until)) return 'running'
      if(!memory.relaxed) {
        satisfyNeed(actor,'comfort',(actor.p.seated?45:25)*Math.min(1,(now-memory.start)/30))
        memory.relaxed=true
      }
      return 'done'
    }
  },
  restAtSeat:{
    ready:(step,bindings)=>{
      const seats=bound(bindings,step.seats)
      return Array.isArray(seats)&&seats.length>0&&seats.every(s=>slot(s)&&
        Number.isFinite(s.length)&&s.route?.length>=2&&s.route.every(point))&&
        Number.isFinite(bound(bindings,step.until))
    },
    run(context) {
      const {island,actor,step,bindings,memory}=context
      const until=bound(bindings,step.until),expired=scheduleClock(island.worldTime()).absolute>=until
      if(!memory.phase) {
        if(expired) return 'done'
        // Select the live placement of a prevalidated private seat. A
        // short reservation prevents a housemate moving it en route.
        const site=siteAt(island.world,actor.p.x,actor.p.z)
        const seats=bound(bindings,step.seats).filter(s=>{
          if(s.choice===undefined)return true
          const a=site?.amenities?.find(a=>furnitureId(site,a)===s.target)
          return a&&!a.carrier&&a.choice===s.choice
        })
        memory.seat=socialSeatOrder(island,actor,seats).find(s=>island.reserveOverrideSlots(actor,[s]))
        if(!memory.seat) return 'done'
        memory.phase='out';memory.walk={}
      }
      const seat=memory.seat
      const walk=(direction,label)=>npcActions.walkRoute.run({...context,
        step:{route:'seatRoute',direction,label},bindings:{seatRoute:seat.route},memory:memory.walk})
      if(memory.phase==='out') {
        const result=walk(1,'Walking to home seat')
        if(result!=='done') return result
        if(!expired&&island.performAction(actor.id,'sit',seat.target,seat.slot)) {
          memory.phase='seated';memory.rest={start:island.worldTime()}
          actor.state='Relaxing at home';actor.next=null
        } else {
          // Someone got there first, or the deadline elapsed in transit.
          // Return to the route origin, then the scheduler may try again.
          memory.phase='back';memory.walk={}
        }
        return 'running'
      }
      if(memory.phase==='seated') {
        const result=npcActions.relax.run({...context,memory:memory.rest})
        if(result!=='done') {
          if(result==='running'&&actor.action==='restAtSeat')armRest(island,actor,until)
          return result
        }
        if(npcActions.standUp.run(context)!=='done') return 'running'
        memory.phase='back';memory.walk={}
      }
      const result=walk(-1,'Leaving home seat')
      if(result==='done')island.releaseOverrideSlot(actor,seat)
      return result
    }
  },
  // Assignment is supplied by an authoritative opportunity provider only
  // after it has reserved the slot and obtained a worker-validated route.
  awaitAssignment:{
    ready:(step,bindings)=>!!bound(bindings,step.assignment)&&typeof bound(bindings,step.assignment)==='object',
    run({island,actor,step,bindings}) {
      if(actor.override) delete actor.override.untilMinute
      if(step.satisfyHunger&&actor.needs?.hunger>=70) satisfyNeed(actor,'hunger')
      const assignment=bound(bindings,step.assignment)
      if(slot(assignment.slot)&&npcActions.walkRoute.ready({route:'route',direction:1},assignment))return 'done'
      if(actor.action==='awaitAssignment'&&!assignment.slot)armRest(island,actor,Infinity,Infinity,!!step.satisfyHunger,assignment)
      return 'running'
    }
  },
  walkAssignedRoute:{
    ready:(step,bindings)=>npcActions.awaitAssignment.ready(step,bindings)&&[1,-1].includes(step.direction),
    run(context) {
      const {step,bindings}=context,assignment=bound(bindings,step.assignment)
      if(!npcActions.walkRoute.ready({route:'route',direction:step.direction},assignment)) return 'failed'
      return npcActions.walkRoute.run({...context,step:{...step,route:'route'},bindings:assignment})
    }
  },
  useAssignedSlot:{
    ready:(step,bindings)=>npcActions.awaitAssignment.ready(step,bindings)&&['lieDown','sit'].includes(step.verb),
    run(context) {
      const {step,bindings}=context,assignment=bound(bindings,step.assignment)
      if(!slot(assignment.slot)) return 'failed'
      return npcActions.useObject.run({...context,step:{...step,target:'slot'},bindings:assignment})
    }
  },
  stayForMinutes:{
    ready:(step,bindings)=>Number.isFinite(bound(bindings,step.duration))&&bound(bindings,step.duration)>0,
    run({island,actor,step,bindings,memory}) {
      const now=scheduleClock(island.worldTime()).absolute
      memory.until??=now+bound(bindings,step.duration)
      if(actor.override) actor.override.untilMinute=memory.until
      // Abstract meals for long stays, without resetting the hunger clock.
      if(step.satisfyHunger&&actor.needs?.hunger>=70) satisfyNeed(actor,'hunger')
      if(now>=memory.until)return 'done'
      if(actor.action==='stayForMinutes')armRest(island,actor,memory.until,Infinity,!!step.satisfyHunger)
      return 'running'
    }
  },
  eat:{
    ready:(step,bindings)=>Number.isFinite(step.seconds)&&step.seconds>0&&
      (!step.deadline||Number.isFinite(bound(bindings,step.deadline))),
    run({island,actor,step,bindings,memory}) {
      const now=island.worldTime()
      memory.start??=now
      const duration=Math.max(0,Math.min(step.seconds,(bound(bindings,step.deadline)??Infinity)-memory.start))
      if(now-memory.start<duration) return 'running'
      // Consume a meal once, when it finishes; a truncated break still
      // satisfies hunger proportionally to time available.
      if(!memory.fed) {
        satisfyNeed(actor,'hunger',needDefinitions.hunger.mealRelief*Math.min(1,duration/step.seconds))
        memory.fed=true
        island.litter?.waste(island,actor)
      }
      return 'done'
    }
  },
  standUp:{
    ready:()=>true,
    run({island,actor}) {
      if(!actor.p.seated||island.performAction(actor.id,'standUp')) return 'done'
      actor.state='Waiting to stand'
      return 'running'
    }
  },
  getUp:{
    ready:()=>true,
    run({island,actor}) {
      if(!actor.p.lying||island.performAction(actor.id,'getUp')) return 'done'
      actor.state='Waiting to get up'
      return 'running'
    }
  },
  walkTo:{
    // Point-to-point movement is currently local, on one storey. Whole-world
    // travel still requires a previously validated walkRoute binding.
    ready:(step,bindings)=>point(bound(bindings,step.point)),
    run({island,actor,step,bindings,memory}) {
      if(delayed(memory,island)) return 'running'
      const end=bound(bindings,step.point),p=actor.p
      if(p.seated||p.lying||p.vehicleId||!p.grounded) return 'failed'
      if(close(p,end)) return 'done'
      if(!memory.detour) {
        const route=profileLocalSearch(island,()=>localWalkRoute(island.world,p,end,island.openDoors))
        if(!route) return delay(actor,memory,'Waiting for route')
        memory.detour={route,index:0}
      }
      actor.state=step.label??step.action
      const result=walkDetour(island,actor,memory.detour)
      if(result==='blocked') return delay(actor,memory,'Waiting for route')
      return result
    }
  },
  useObject:{
    // Only actions actually executable by Island.performAction are exposed.
    // New mechanics belong in the shared executor, not in a character script.
    ready:(step,bindings)=>slot(bound(bindings,step.target))&&['turnOn','turnOff','sit','lieDown','sleep'].includes(step.verb)&&
      (!step.until||Number.isFinite(bound(bindings,step.until))),
    run({island,actor,step,bindings,memory}) {
      if(delayed(memory,island)) return 'running'
      if(step.until&&scheduleClock(island.worldTime()).absolute>=bound(bindings,step.until)) return 'done'
      const target=bound(bindings,step.target)
      if(island.performAction(actor.id,step.verb,target.target,target.slot)) return 'done'
      return step.retry?delay(actor,memory,step.verb==='sit'?'Waiting for seat':'Waiting for bed'):'failed'
    }
  },
  homeLight:{
    // Optional if no validated route to a switch exists. Walk to the
    // installed switch, use it, and return to the bed-foot route origin.
    ready:(step,bindings)=>['turnOn','turnOff'].includes(step.verb)&&point(bindings.homePoint),
    run(context) {
      const {actor,step,bindings,memory,island}=context
      if(!bindings.light) return 'done'
      const route=memory.walk??={}
      const dest=memory.switched?bindings.homePoint:bindings.light.point
      const result=bindings.light.route?
        npcActions.walkRoute.run({...context,step:{route:'lightRoute',direction:memory.switched?-1:1,label:step.label},
          bindings:{lightRoute:bindings.light.route},memory:route}):
        npcActions.walkTo.run({...context,step:{point:'dest',label:step.label},bindings:{dest},memory:route})
      if(result!=='done') return result
      if(memory.switched) return 'done'
      const {target,slot}=bindings.light
      if((step.verb!=='turnOff'||island.canSwitchOffHome(actor))&&
        !island.performAction(actor.id,step.verb,target,slot)) return 'failed'
      memory.switched=true
      memory.walk={}
      return 'running'
    }
  },
  claimWork:{
    ready:(step,bindings)=>slot(bound(bindings,step.station))&&Number.isFinite(bound(bindings,step.until)),
    run({island,actor,step,bindings,memory}) {
      if(scheduleClock(island.worldTime()).absolute>=bound(bindings,step.until)) return 'failed'
      const station=bound(bindings,step.station)
      // Shared shifts commute first, otherwise the retiring shift would
      // retain the station while the successor was still waiting at home.
      if(station.shared) return 'done'
      if(delayed(memory,island)) return 'running'
      return island.reserveWork(actor,station)?'done':delay(actor,memory,'Work station occupied')
    }
  },
  arriveWork:{
    ready:(step,bindings)=>slot(bound(bindings,step.station))&&
      (!bindings.handover||bindings.handover.length>=2&&bindings.handover.every(point)),
    run(context) {
      const {island,actor,step,bindings,memory}=context,station=bound(bindings,step.station)
      if(!station.shared||!bindings.handover)return 'done'
      if(!actor.work) {
        // The work deadline still bounds a delayed or blocked handover.
        // Return from the waiting point, never walk into an occupied post.
        if(scheduleClock(island.worldTime()).absolute>=bound(bindings,step.until)) {
          bindings.trip=bindings.workArrival
          return 'done'
        }
        // The outgoing worker may have released their seat/claim but still
        // be standing in the approach. Wait until they physically clear it.
        // Recheck at 10 Hz while waiting, rather than scanning the whole
        // population 120 times per second for each waiting worker.
        if(!(memory.retry>0)) {
          const blockers=island.actors().filter(other=>other!==actor&&other.p&&!other.p.vehicleId)
          memory.incumbent=blockers.find(other=>other.work?.target===station.target&&other.work.slot===station.slot||
            other.seat?.id===station.target&&other.seat.slot===station.slot)
          memory.blocker=memory.incumbent??blockers.find(other=>Math.abs(other.p.y-station.point.y)<.6&&
            Math.hypot(other.p.x-station.point.x,other.p.z-station.point.z)<.75)
          if(!memory.blocker&&island.reserveWork(actor,station)) {
            memory.handoverReady=true
          } else memory.retry=Math.ceil(.1/tick)
        } else memory.retry=Math.max(0,memory.retry-npcStepTicks(island))
        if(!actor.work) {
          memory.handoverReady=true
          actor.state='Waiting for shift relief';actor.next=null
          const other=memory.blocker?.p
          if(other&&Math.abs(other.y-actor.p.y)<.6&&Math.hypot(other.x-actor.p.x,other.z-actor.p.z)<5)
            actor.p.yaw=Math.atan2(actor.p.x-other.x,actor.p.z-other.z)
          else actor.p.yaw=Math.atan2(actor.p.x-station.point.x,actor.p.z-station.point.z)
          actor.p.pitch=0
          return 'running'
        }
      }
      return npcActions.walkRoute.run({...context,step:{route:'handover',direction:1,label:'Taking over shift',direct:true},
        memory:memory.walk??={}})
    }
  },
  doWork:{
    // This same routine drives an NPC shift and a player's voluntary job.
    // The NPC has an absolute clock deadline; the player works until cancel.
    ready:(step,bindings)=>slot(bound(bindings,step.station))&&point(bound(bindings,step.station)?.point)&&
      (!step.until||Number.isFinite(bound(bindings,step.until))),
    run(context) {
      const {island,actor,step,bindings,memory}=context,station=bound(bindings,step.station)
      const until=bound(bindings,step.until),minute=scheduleClock(island.worldTime()).absolute
      if(!actor.work) {
        if(!station.shared) return 'failed'
        // A shared station might still be occupied by relief or a player.
        // At deadline just take the normal reverse route home.
        if(step.until&&minute>=until) return 'done'
        if(delayed(memory,island)) return 'running'
        if(!island.reserveWork(actor,station)) return delay(actor,memory,'Waiting for work station')
      }
      if(memory.phase==='break') {
        delete actor.p.workPose
        const result=runLunch(context,npcActions)
        if(result==='running') return result
        delete actor.work.away
        actor.lunch=null
        memory.break=null;memory.lunchDone=true;memory.phase=null
        // On-site seated/lying breaks never stand up. Keep the existing
        // pose rather than trying to reserve or sit in the same seat again.
        if(actor.p.seated||actor.p.lying) {memory.phase='base';memory.pause=secondsToTicks(5);memory.leg=0}
        return result==='failed'?'failed':'running'
      }
      // A short handover grace period covers a delayed relief commute. Don't
      // keep a sole employee on duty forever if the other shift is unfilled.
      const expired=step.until&&minute>=until&&!island.waitForShiftRelief?.(actor,minute,until)
      const face=anchor=>{
        actor.p.yaw=Math.atan2(actor.p.x-anchor[0],actor.p.z-anchor[2])
        actor.p.pitch=0
      }
      const status=value=>{actor.state=value;actor.work.state=value}
      if(!memory.phase) {
        if(expired) return island.releaseWork(actor)?'done':'running'
        if(delayed(memory,island)) return 'running'
        if(station.pose!=='standing') {
          if(!island.performAction(actor.id,station.pose==='seated'?'sit':'lieDown',station.target,station.slot))
            return delay(actor,memory,'Waiting for work position')
        } else face(station.anchor)
        memory.phase='base'
        memory.clinical=null;memory.clinicalDone=false
        memory.pause=secondsToTicks(5)
        memory.leg=0
      }
      // At each authored cleaning stop, one bounded local detour can collect
      // nearby real rubbish, then rejoin the exact patrol checkpoint.
      if(memory.cleaning) {
        const c=memory.cleaning
        status(c.returning?'Resuming cleaning round':'Picking up litter')
        const result=npcActions.walkRoute.run({...context,step:{route:'cleanup',direction:1,speedScale:.4,label:actor.state},
          bindings:{cleanup:c.returning?c.back:c.route},memory:c.walk})
        if(result==='running')return result
        if(result!=='done') {memory.cleaning=null;return result}
        if(!c.returning) {
          island.litter?.encounter(island,actor)
          c.returning=true;c.walk={};return 'running'
        }
        memory.cleaning=null
        face(memory.phase==='base'?station.anchor:station.rounds[memory.leg].anchor)
        actor.next=null
      }
      const checkLitter=()=>{
        if(station.workPose!=='sweep'||!island.litter)return
        island.litter.encounter(island,actor)
        const item=island.litter.target(island,actor)
        if(!item)return
        const start={x:actor.p.x,y:actor.p.y,z:actor.p.z}
        const end={x:item.x,y:start.y,z:item.z}
        if(Math.hypot(start.x-end.x,start.z-end.z)<1.25)return
        const route=profileLocalSearch(island,()=>localWalkRoute(island.world,start,end,island.openDoors))
        if(route?.length)memory.cleaning={route:[start,...route],back:[...route].reverse().concat(start),walk:{}}
      }
      if(station.workPose) actor.p.workPose=station.workPose
      else delete actor.p.workPose
      // Only an in-progress bedside detour must finish its return before
      // a shift/break can interrupt the round. Cart checks are interruptible.
      const clinical=memory.phase==='base'?station.clinical:
        memory.phase==='ward'?station.rounds[memory.leg].clinical:null
      if(clinical&&!memory.clinicalDone) {
        const leaving=expired||step.until&&lunchDue(actor,memory,until,minute)
        if(!leaving||memory.clinical&&memory.clinical.phase!=='cart') {
          const result=clinicalVisit(context,clinical,face,status)
          if(result!=='done')return result
          memory.clinicalDone=true;memory.pause=0
        }
      }
      if(memory.phase==='base') {
        if(!memory.baseLitterChecked){memory.baseLitterChecked=true;checkLitter();if(memory.cleaning)return 'running'}
        status(station.roundLabels?.base??'At assigned workplace')
        actor.next=null
        if(expired) return island.releaseWork(actor)?'done':'running'
        if(step.until&&lunchDue(actor,memory,until,minute)&&profileNpcDecision(island,beginLunch,context,until,minute)) {delete actor.p.workPose;return 'running'}
        if(!station.rounds?.length) {
          // A settled desk position has no round, cleaning or clinical
          // work to advance. Lunch/relief decisions remain authoritative.
          if(actor.action==='doWork'&&station.pose==='seated'&&!station.clinical&&
            station.workPose!=='sweep'&&!memory.cleaning&&!actor.work.away&&
            Number.isFinite(until)&&minute<until&&memory.lunchWindow!==undefined) {
            const next=Math.min(until,memory.lunchDone?Infinity:memory.lunchWindow?.depart??Infinity)
            if(minute<next)armRest(island,actor,next)
          }
          // Standing, settled posts have the same lunch/shift deadlines.
          // Leave clinical, cleaning, rounds, seated work and breaks alone.
          if(actor.action==='doWork'&&station.pose==='standing'&&!station.clinical&&
            station.workPose!=='sweep'&&!memory.cleaning&&!actor.work.away&&
            Number.isFinite(until)&&minute<until&&memory.lunchWindow!==undefined) {
            const next=Math.min(until,memory.lunchDone?Infinity:memory.lunchWindow?.depart??Infinity)
            if(minute<next)armDecisionWait(island,actor,next)
          }
          return 'running'
        }
        if((memory.pause-=npcStepTicks(island))>0)return 'running'
        memory.phase='round';memory.walk={}
      }
      if(memory.phase==='round'||memory.phase==='return') {
        const leg=station.rounds[memory.leg],returning=memory.phase==='return'
        status(station.roundLabels?.walk??'Making rounds')
        const result=npcActions.walkRoute.run({...context,step:{route:'round',direction:1,speedScale:station.roundSpeed??1,label:station.roundLabels?.walk??'Making rounds'},
          bindings:{round:returning?leg.back:leg.route},memory:memory.walk})
        if(result!=='done') return result
        face(returning?station.anchor:leg.anchor)
        actor.next=null
        if(returning||leg.base) {
          memory.phase='base';memory.leg=0;memory.baseLitterChecked=false
        } else memory.phase='ward'
        memory.clinical=null;memory.clinicalDone=false
        // Optional chore gestures dwell longer for tidy/curious workers.
        // A mandatory patrol retains its original stop duration.
        const trait=leg.pose==='wipe'||leg.pose==='straighten'?'cleanliness':
          leg.pose==='inspectShelf'?'curiosity':leg.pose==='stock'?'industriousness':null
        memory.pause=secondsToTicks(!returning&&!leg.base&&trait?traitRange(actor.record,trait,2,8):5)
        if(memory.phase==='ward')checkLitter()
        return 'running'
      }
      if(memory.phase==='ward') {
        const leg=station.rounds[memory.leg]
        if(leg.pose) actor.p.workPose=leg.pose
        status(leg.label??station.roundLabels?.stop??'Checking ward')
        if(expired||step.until&&lunchDue(actor,memory,until,minute)) {memory.phase='return';memory.walk={}}
        else if((memory.pause-=npcStepTicks(island))<=0) {memory.phase='round';memory.leg++;memory.walk={}}
      }
      return 'running'
    }
  },
  setDoor:{
    ready:(step,bindings)=>['string','number'].includes(typeof bound(bindings,step.door))&&typeof step.open==='boolean',
    run({island,actor,step,bindings}) {
      const near=doorNear(island,actor,bound(bindings,step.door))
      if(!near||actor.p.seated||actor.p.lying||actor.p.vehicleId) return 'failed'
      if(island.setDoor(near,step.open,actor)) return 'done'
      actor.state='Waiting for door'
      return 'running'
    }
  }
}

export function validAction(step,bindings,actions=npcActions) {
  return !!(step&&typeof step.action==='string'&&Object.hasOwn(actions,step.action)&&
    actions[step.action].ready(step,bindings))
}
