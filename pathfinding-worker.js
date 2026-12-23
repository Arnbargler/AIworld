import { parentPort,workerData } from 'node:worker_threads'
import { routeJobs } from './route-jobs.js'
import { prepareIsland } from './island-generation.js'
import { outdoorRouteStats } from './navigation.js'

const started=performance.now()
const task=workerData.generation
// In generation mode this thread builds its own static geometry and keeps
// it for later route requests rather than cloning the island back into a
// second worker. An uncaught generation error is handled by the main thread.
let prepared=task&&prepareIsland(task.seed,task.config,task.workplaceRoles,task.revision,
  stage=>parentPort.postMessage({stage}),task.manual)
const world=prepared?.world??workerData.world
const jobs=routeJobs(world,prepared?.residents??workerData.residents)
parentPort.on('message',({id,kind,data})=>{
  if(kind==='furnitureState'){jobs.furnitureState(data);return}
  const start=performance.now()
  try {
    if(!Object.hasOwn(jobs,kind)) throw new Error('Unknown route job: '+kind)
    const result=jobs[kind](data)??null
    parentPort.postMessage({id,result,ms:performance.now()-start,cache:outdoorRouteStats(world)})
  } catch(error) {
    parentPort.postMessage({id,error:String(error),ms:performance.now()-start})
  }
})
if(prepared) {
  parentPort.postMessage({prepared,workerMs:performance.now()-started})
  prepared=null // runtime jobs retain only the static maps they need
}
else parentPort.postMessage({ready:true})
