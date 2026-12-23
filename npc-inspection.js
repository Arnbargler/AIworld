// Generic idle inspection: one bounded worker request, then ordinary movement
// and shared interaction actions. The resident's stable preference is only
// consulted when they reach an actual curtain, door or refrigerator.
import { runFurnitureMove } from './furniture-moves.js'
import { npcRandom,traitRange,traitValue,prefersClosedCurtains } from './npc-personality.js'
import { completeDoorPass,tidyDoors,shouldCloseUsedDoor,finishFridgeUse } from './npc-door-habits.js'
import { scheduleClock,secondsAtMinute } from './npc-schedule.js'
import { overrideReady } from './npc-overrides.js'
import { walkingSpeedFor } from './npc-mobility.js'
import { homeTasks } from './npc-home-tasks.js'
import { satisfyNeed } from './npc-needs.js'
import { siteAt,siteInteractions,nearbyDoor } from './client/buildings.js'
import { tick } from './client/movement.js'
import { npcStepTicks } from './npc-timing.js'

export const inspectionRadius=12, inspectionSeconds=120, inspectionLookSeconds=3
export function resetInspectionCooldown(actor,seconds) {
  const count=actor.inspectionCount??0
  actor.inspectionCount=count+1
  actor.inspectionNext=scheduleClock(seconds).absolute+60+Math.floor(npcRandom(actor.seed,actor.id,'inspection:'+count)*traitRange(actor.record,'curiosity',121,41))
}

export function chooseInspection(actor,seconds,deadline,catalogue,actions,validAction) {
  if(!overrideReady(actor)||actor.record.species!=='human'||actor.inspectionNext===undefined||
    scheduleClock(seconds).absolute<actor.inspectionNext) return null
  const end=Math.min(seconds+inspectionSeconds,secondsAtMinute(deadline)-5)
  if(end-seconds<20) return null
  const activity=catalogue.inspectSurroundings,bindings={deadline:end}
  if(!activity?.steps?.every(step=>validAction(step,bindings,actions))) return null
  return {option:{activity:'inspectSurroundings'},activity,bindings}
}

export function runInspection({island,actor,bindings,memory},actions) {
  if(bindings.task==='rearrange')return runFurnitureMove({island,actor,bindings,memory},actions)
  const now=island.worldTime()
  if(!memory.phase) {
    memory.handle=island.pathfinding?.request('inspectionTour',{
      residentId:actor.id,start:{x:actor.p.x,y:actor.p.y,z:actor.p.z},
      speed:walkingSpeedFor(actor),seconds:bindings.deadline-now,task:bindings.task,minutes:bindings.minutes,
      openDoors:[...island.openDoors]
    })
    if(!memory.handle) return 'done'
    memory.phase='planning'
    actor.state='Looking around'
  }
  if(memory.phase==='planning') {
    if(now>=bindings.deadline-15) {island.pathfinding.cancel(memory.handle);return 'done'}
    if(memory.handle.state==='pending') return 'running'
    memory.stops=memory.handle.result?.stops
    if(!memory.stops?.length) return 'done'
    memory.index=0;memory.phase='walk';memory.walk={}
  }
  const stop=memory.stops[memory.index]
  const walk=route=>route.length<2?'done':actions.walkRoute.run({island,actor,
    step:{route:'route',direction:1,speedScale:bindings.task==='sweep'&&memory.phase!=='return'?.4:1,label:memory.phase==='return'?'Finishing inspection':bindings.task==='sweep'?'Sweeping floor':'Inspecting surroundings'},
    bindings:{route},memory:memory.walk})
  if(memory.phase==='walk') {
    // If worker latency consumed the time budget, don't start another leg.
    if(!Object.hasOwn(memory.walk,'index')&&now+stop.seconds>bindings.deadline) {
      if(memory.index===0) return 'done'
      memory.phase='return';memory.returnRoute=memory.stops[memory.index-1].back;memory.walk={}
    } else {
      if(stop.task==='sweep')actor.p.workPose='sweep'
      const result=walk(stop.route)
      if(result!=='done') return result
      memory.phase='look';memory.lookTicks=Math.ceil(inspectionLookSeconds/tick)
      const [x,y,z]=stop.anchor
      actor.p.yaw=Math.atan2(actor.p.x-x,actor.p.z-z)
      actor.p.pitch=Math.atan2(y-actor.p.y-1.6,Math.max(.01,Math.hypot(actor.p.x-x,actor.p.z-z)))
      actor.state='Inspecting '+stop.label
      actor.next=null
      // Idempotent action: a matching state needs no change or gesture.
      if(stop.task) {
        actor.state=homeTasks[stop.task].label
        memory.untilMinute=scheduleClock(now).absolute+bindings.minutes
        if(stop.task==='refrigerator') {
          if(island.reserveOverrideSlots(actor,[stop])) {
            memory.fridgeWasOpen=island.openFridges.has(stop.target)
            if(island.performAction(actor.id,'open',stop.target,stop.slot)) memory.fridge=stop
            else island.releaseOverrideSlot(actor,stop)
          }
          if(!memory.fridge)memory.untilMinute=scheduleClock(now).absolute
        }
        if(stop.task==='television') {
          if(island.reserveOverrideSlots(actor,[stop])) {
            const wasOn=island.televisions.has(stop.target)
            if(island.performAction(actor.id,'turnOn',stop.target,stop.slot))memory.television={...stop,wasOn}
            else island.releaseOverrideSlot(actor,stop)
          }
          if(!memory.television)memory.untilMinute=scheduleClock(now).absolute
        }
        if(stop.task==='straighten')actor.p.workPose='straighten'
        if(stop.task==='window') {
          const site=siteAt(island.world,actor.p.x,actor.p.z)
          const object=site&&siteInteractions(site).find(o=>o.id===stop.target)
          if(object&&island.curtainClosed(object)&&island.performAction(actor.id,'open',stop.target,stop.slot))
            memory.window=stop
        }
      } else if(stop.curtain) island.performAction(actor.id,prefersClosedCurtains(actor.record)?'close':'open',stop.target,stop.slot)
      else if(stop.door!==undefined&&tidyDoors(actor)&&island.openDoors.has(stop.door))completeDoorPass(island,actor,nearbyDoor(island.world,actor.p,stop.door),false)
      else if(stop.refrigerator&&tidyDoors(actor)&&island.openFridges.has(stop.target)&&!island.seatOccupied(stop.target,stop.slot,actor)&&
        shouldCloseUsedDoor(actor,false))island.performAction(actor.id,'close',stop.target,stop.slot)
    }
  }
  if(memory.phase==='look') {
    if(stop.task) {
      if(scheduleClock(now).absolute<memory.untilMinute&&now<bindings.deadline-4) return 'running'
      if(memory.fridge) {
        finishFridgeUse(island,actor,memory)
        satisfyNeed(actor,'hunger',25)
        island.litter?.waste(island,actor)
      }
      if(memory.television) {
        finishTelevision(island,actor,memory,true)
        satisfyNeed(actor,'comfort',18)
      }
      if(stop.task==='sweep')island.litter?.encounter(island,actor,true)
      if(memory.window) {
        if(prefersClosedCurtains(actor.record))island.performAction(actor.id,'close',stop.target,stop.slot)
        memory.window=null
      }
      delete actor.p.workPose
    } else if((memory.lookTicks-=npcStepTicks(island))>0) return 'running'
    actor.p.pitch=0
    if(memory.index+1===memory.stops.length) {
      memory.phase='return';memory.returnRoute=stop.back;memory.walk={}
    } else {memory.index++;memory.phase='walk';memory.walk={};return 'running'}
  }
  if(memory.phase==='return') return walk(memory.returnRoute)
  return 'running'
}

export function finishTelevision(island,actor,memory,completed=false) {
  const tv=memory.television
  if(!tv)return
  const lazy=traitValue(actor.record,'laziness')>90&&npcRandom(actor.seed,actor.id,'tv-left:'+actor.homeTaskCount)<.1
  if(!tv.wasOn&&(!completed||!lazy)||completed&&traitValue(actor.record,'frugality')>90)island.setTelevision(tv.target,false)
  island.releaseOverrideSlot(actor,tv);memory.television=null
}
