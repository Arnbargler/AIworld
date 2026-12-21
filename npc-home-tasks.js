import { npcRandom } from './npc-personality.js'
import { scheduleClock,secondsAtMinute } from './npc-schedule.js'
import { overrideReady } from './npc-overrides.js'

// Durations in civil sim minutes, not renderer frames or the wall clock.
export const homeTasks=Object.freeze({
  refrigerator:{min:2,max:3,label:'Using refrigerator'},
  window:{min:4,max:6,label:'Looking out window'},
  sweep:{min:8,max:12,label:'Sweeping floor'}
})
export function resetHomeTask(actor,seconds) {
  const count=actor.homeTaskCount??0
  actor.homeTaskCount=count+1
  actor.homeTaskNext=scheduleClock(seconds).absolute+60+Math.floor(npcRandom(actor.seed,actor.id,'home-task-cooldown:'+count)*121)
}
export function chooseHomeTask(actor,seconds,deadline,catalogue,actions,validAction) {
  const minute=scheduleClock(seconds).absolute
  if(actor.record.species!=='human'||!overrideReady(actor)||actor.homeTaskNext===undefined||minute<actor.homeTaskNext) return null
  const count=actor.homeTaskCount,draw=npcRandom(actor.seed,actor.id,'home-task:'+count)
  const task=actor.needs?.hunger>=55?draw<.6?'refrigerator':draw<.8?'window':'sweep':Object.keys(homeTasks)[Math.floor(draw*3)]
  const {min,max}=homeTasks[task],minutes=min+Math.floor(npcRandom(actor.seed,actor.id,'home-task-duration:'+count)*(max-min+1))
  const end=Math.min(seconds+120,secondsAtMinute(deadline)-5)
  if(end-seconds<minutes*4+15) return null
  const activity=catalogue.homeTask,bindings={deadline:end,task,minutes}
  if(!activity?.steps.every(step=>validAction(step,bindings,actions))) return null
  return {option:{activity:'homeTask'},activity,bindings}
}
