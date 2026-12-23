import { npcRandom,traitRange } from './npc-personality.js'
import { scheduleClock,secondsAtMinute } from './npc-schedule.js'
import { overrideReady } from './npc-overrides.js'

// Durations in civil sim minutes, not renderer frames or the wall clock.
export const homeTasks=Object.freeze({
  refrigerator:{min:2,max:3,label:'Using refrigerator'},
  television:{min:8,max:15,label:'Watching television'},
  window:{min:4,max:6,label:'Looking out window'},
  sweep:{min:8,max:12,label:'Sweeping floor'},
  straighten:{min:3,max:5,label:'Straightening furniture'},
  rearrange:{min:2,max:3,label:'Rearranging furniture'}
})
export function resetHomeTask(actor,seconds) {
  const count=actor.homeTaskCount??0
  actor.homeTaskCount=count+1
  actor.homeTaskNext=scheduleClock(seconds).absolute+60+Math.floor(npcRandom(actor.seed,actor.id,'home-task-cooldown:'+count)*traitRange(actor.record,'industriousness',121,41))
}
// Hungry residents favour the refrigerator first. Otherwise cleanliness is
// a 5–45% cleaning choice, divided between the existing two chore poses.
export function homeTaskKind(actor,count=actor.homeTaskCount) {
  const draw=npcRandom(actor.seed,actor.id,'home-task:'+count)
  const hungry=actor.needs?.hunger>=55
  if(hungry&&draw<.6) return 'refrigerator'
  const choice=hungry?(draw-.6)/.4:draw
  if(actor.record.home?.television&&!hungry&&npcRandom(actor.seed,actor.id,'tv-choice:'+count)<traitRange(actor.record,'laziness',.12,.45))return 'television'
  if(!hungry&&actor.record.home?.movableFurniture&&npcRandom(actor.seed,actor.id,'rearrange:'+count)<
    traitRange(actor.record,'restlessness',.025,.21)*traitRange(actor.record,'laziness',1,.15))return 'rearrange'
  const clean=traitRange(actor.record,'cleanliness',.05,.45)
  if(choice<clean) return choice<clean/2?'sweep':'straighten'
  return hungry?'window':choice<clean+(1-clean)/2?'refrigerator':'window'
}
export function chooseHomeTask(actor,seconds,deadline,catalogue,actions,validAction) {
  const minute=scheduleClock(seconds).absolute
  if(actor.record.species!=='human'||!overrideReady(actor)||actor.homeTaskNext===undefined||minute<actor.homeTaskNext) return null
  const count=actor.homeTaskCount,task=homeTaskKind(actor,count)
  const {min,max}=homeTasks[task],minutes=min+Math.floor(npcRandom(actor.seed,actor.id,'home-task-duration:'+count)*(max-min+1))
  const end=Math.min(seconds+120,secondsAtMinute(deadline)-5)
  if(end-seconds<minutes*4+15) return null
  const activity=catalogue.homeTask,bindings={deadline:end,task,minutes}
  if(!activity?.steps.every(step=>validAction(step,bindings,actions))) return null
  return {option:{activity:'homeTask'},activity,bindings}
}
