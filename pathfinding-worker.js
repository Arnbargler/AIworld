import { parentPort,workerData } from 'node:worker_threads'
import { routeJobs } from './route-jobs.js'

const jobs=routeJobs(workerData.world,workerData.residents)
parentPort.on('message',({id,kind,data})=>{
  const start=performance.now()
  try {
    if(!Object.hasOwn(jobs,kind)) throw new Error('Unknown route job: '+kind)
    const result=jobs[kind](data)??null
    parentPort.postMessage({id,result,ms:performance.now()-start})
  } catch(error) {
    parentPort.postMessage({id,error:String(error),ms:performance.now()-start})
  }
})
parentPort.postMessage({ready:true})
