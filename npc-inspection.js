// Generic idle inspection: one bounded worker request, then ordinary movement
// and shared interaction actions. The resident's stable preference is only
// consulted at the moment they reach a curtain.
import { npcRandom } from './npc-personality.js'
import { scheduleClock,secondsAtMinute } from './npc-schedule.js'
import { overrideReady } from './npc-overrides.js'
import { walkingSpeedFor } from './npc-mobility.js'
import { tick } from './client/movement.js'

export const inspectionRadius=12, inspectionSeconds=120, inspectionLookSeconds=3
export function resetInspectionCooldown(actor,seconds) {
  const count=actor.inspectionCount??0
  actor.inspectionCount=count+1
  actor.inspectionNext=scheduleClock(seconds).absolute+60+Math.floor(npcRandom(actor.seed,actor.id,'inspection:'+count)*121)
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
  const now=island.worldTime()
  if(!memory.phase) {
    memory.handle=island.pathfinding?.request('inspectionTour',{
      residentId:actor.id,start:{x:actor.p.x,y:actor.p.y,z:actor.p.z},
      speed:walkingSpeedFor(actor),seconds:bindings.deadline-now,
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
    step:{route:'route',direction:1,label:memory.phase==='return'?'Finishing inspection':'Inspecting surroundings'},
    bindings:{route},memory:memory.walk})
  if(memory.phase==='walk') {
    // If worker latency consumed the time budget, don't start another leg.
    if(!Object.hasOwn(memory.walk,'index')&&now+stop.seconds>bindings.deadline) {
      if(memory.index===0) return 'done'
      memory.phase='return';memory.returnRoute=memory.stops[memory.index-1].back;memory.walk={}
    } else {
      const result=walk(stop.route)
      if(result!=='done') return result
      memory.phase='look';memory.lookTicks=Math.ceil(inspectionLookSeconds/tick)
      const [x,y,z]=stop.anchor
      actor.p.yaw=Math.atan2(actor.p.x-x,actor.p.z-z)
      actor.p.pitch=Math.atan2(y-actor.p.y-1.6,Math.max(.01,Math.hypot(actor.p.x-x,actor.p.z-z)))
      actor.state='Inspecting '+stop.label
      actor.next=null
      // Idempotent action: a matching state needs no change or gesture.
      if(stop.curtain) island.performAction(actor.id,actor.record.curtainsClosed?'close':'open',stop.target,stop.slot)
    }
  }
  if(memory.phase==='look') {
    if(--memory.lookTicks>0) return 'running'
    actor.p.pitch=0
    if(memory.index+1===memory.stops.length) {
      memory.phase='return';memory.returnRoute=stop.back;memory.walk={}
    } else {memory.index++;memory.phase='walk';memory.walk={};return 'running'}
  }
  if(memory.phase==='return') return walk(memory.returnRoute)
  return 'running'
}
