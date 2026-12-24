// Bounded same-origin blueprint uploads are separate from the existing 2 KiB
// gameplay WebSocket. Only the current host connection/browser may use them.
import { Worker } from 'node:worker_threads'
import { playerIdentity } from './player-identity.js'
import { settings } from './client/settings.js'
import { designSize } from './manual-city.js'
import { blueprintVersion,cityLimits } from './client/city-blueprint.js'

const maxBody=1024*1024
const respond=(res,status,data)=>{if(!res.destroyed&&!res.writableEnded)res.writeHead(status,
  {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(data))}
function body(req) {
  return new Promise((resolve,reject)=>{
    let size=0,chunks=[],tooLarge=false
    req.on('data',chunk=>{
      size+=chunk.length
      if(size>maxBody){tooLarge=true;chunks=[];return}
      if(!tooLarge)chunks.push(chunk)
    })
    req.on('end',()=>{
      if(tooLarge)reject(Object.assign(new Error('City blueprint exceeds 1 MiB.'),{status:413}))
      else try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{reject(new Error('Invalid JSON.'))}
    })
    req.on('error',reject)
    req.on('aborted',()=>reject(new Error('Upload aborted.')))
  })
}
function hostAllowed(island,req,data) {
  return req.headers.origin==='http://'+req.headers.host&&Number.isInteger(data?.id)&&
    data.id===island.host&&data.revision===island.revision&&
    playerIdentity(req.headers.cookie).id===island.members.get(data.id)?.socialId
}
export function cityDesignRequests(island) {
  let preview
  return async function(req,res,path) {
    if(req.method!=='POST')return respond(res,405,{error:'POST required.'})
    if(req.headers.origin!=='http://'+req.headers.host)return respond(res,403,{error:'Same-origin host request required.'})
    if(Number(req.headers['content-length'])>maxBody)return respond(res,413,{error:'City blueprint exceeds 1 MiB.'})
    try {
      const data=await body(req)
      if(!hostAllowed(island,req,data))return respond(res,403,{error:'Only the current host can design an island.'})
      if(typeof data.seed!=='string'||!data.seed.trim()||data.seed.length>64)throw new RangeError('Invalid seed.')
      const seed=data.seed.trim(),config=settings(data.config),width=designSize(data.width)
      if(island.generationJob)return respond(res,409,{error:'Island generation already in progress.'})
      if(path==='/design-preview') {
        if(preview)return respond(res,409,{error:'Terrain preview already in progress.'})
        const worker=new Worker(new URL('./design-preview-worker.js',import.meta.url),{workerData:{seed,config,width}})
        preview=worker
        const finish=()=>{if(preview===worker){preview=undefined;worker.terminate()}}
        worker.once('message',result=>{
          if(hostAllowed(island,req,data))respond(res,200,result)
          else respond(res,403,{error:'Host or world revision changed.'})
          finish()
        })
        worker.once('error',error=>{respond(res,400,{error:error.message});finish()})
        worker.once('exit',code=>{respond(res,500,{error:'Terrain preview stopped.'});finish()})
        res.once('close',finish)
        return
      }
      if(path==='/design-start') {
        const blueprint=data.blueprint
        if(blueprint?.version!==blueprintVersion||['roads','buildings','lamps'].some(k=>!Array.isArray(blueprint[k])||blueprint[k].length>cityLimits[k]))
          throw new RangeError('Invalid city blueprint.')
        if(blueprint.trafficSignals!==undefined&&(!Array.isArray(blueprint.trafficSignals)||blueprint.trafficSignals.length>cityLimits.trafficSignals))throw new RangeError('Invalid traffic signals.')
        if(blueprint.busRoutes!==undefined&&(!Array.isArray(blueprint.busRoutes)||blueprint.busRoutes.length>cityLimits.busRoutes))throw new RangeError('Invalid bus routes.')
        // The worker independently fits the pad and validates ALL geometry
        // before atomically replacing the currently running revision.
        const pending=island.requestGeneration(seed,config,{width,blueprint})
        if(!pending)return respond(res,409,{error:'Generation already in progress.'})
        respond(res,202,{accepted:true})
        return
      }
      respond(res,404,{error:'Unknown design operation.'})
    } catch(error) {respond(res,error.status??400,{error:error.message})}
  }
}
