// One dedicated worker per island revision. The queue is bounded, with at
// most one transferred request at a time. Callers poll handles at simulation
// boundaries; a worker response never changes authoritative state.
import { Worker } from 'node:worker_threads'
import { leisureDestinationProviders } from './navigation.js'
import { npcRandom } from './npc-personality.js'

export const routeQueueLimit=64

export class PathfindingQueue {
  constructor(world,residents,{limit=routeQueueLimit,worker,ready=false}={}) {
    this.limit=limit
    this.urgentReserve=Math.min(4,Math.floor(limit/16))
    this.kinds=new Map()
    this.cancelled=0
    this.queue=[]
    this.active=null
    this.nextId=1
    this.ready=ready
    this.closed=false
    this.completed=0
    this.failed=0
    this.noRoute=0
    this.rejected=0
    this.peakMs=0
    this.lastMs=0
    this.started=performance.now()
    this.busyMs=0;this.activeSince=null;this.searchMs=0;this.searches=0
    this.worker=worker??new Worker(new URL('./pathfinding-worker.js',import.meta.url),{workerData:{world,residents}})
    this.worker.on('message',message=>this.receive(message))
    this.worker.on('error',error=>this.stop(error))
    this.worker.on('exit',code=>this.stop(new Error('Route worker exited: '+code)))
    this.worker.unref()
  }

  kindStats(kind) {
    if(!this.kinds.has(kind))this.kinds.set(kind,{requests:0,rejected:0,searches:0,ms:0,noRoute:0,cancelled:0})
    return this.kinds.get(kind)
  }

  // Return null for backpressure or an unavailable worker. No synchronous
  // fallback: CPU-heavy searches must never block player/network updates.
  request(kind,data,{priority=false}={}) {
    const counters=this.kindStats(kind)
    counters.requests++
    const capacity=this.limit-(priority?0:this.urgentReserve)
    if(this.closed||this.queue.length+Number(!!this.active)>=capacity) {
      counters.rejected++;this.rejected++
      return null
    }
    // Capture the request at enqueue time (e.g. door states), not dispatch.
    data=structuredClone(data)
    const handle={id:this.nextId++,kind,state:'pending',result:null}
    const done=new Promise(resolve=>{handle.resolve=resolve})
    handle.done=done
    const job={handle,data,priority}
    this.queue.push(job)
    this.worker.ref()
    this.dispatch()
    return handle
  }

  furnitureState(data) {
    if(!this.closed) this.worker.postMessage({kind:'furnitureState',data})
  }

  dispatch() {
    if(this.closed||!this.ready||this.active) return
    if(!this.queue.length) {this.worker.unref();return}
    // Medical/urgent requests precede queued leisure requests, FIFO within
    // each group. The running search is never interrupted.
    const priority=this.queue.findIndex(job=>job.priority)
    this.active=this.queue.splice(Math.max(0,priority),1)[0]
    this.activeSince=performance.now()
    const {handle,data}=this.active
    try {this.worker.postMessage({id:handle.id,kind:handle.kind,data})}
    catch(error) {this.receive({id:handle.id,error:String(error),ms:0})}
  }

  settle(handle,state,result=null) {
    if(handle.state!=='pending') return
    handle.state=state
    handle.result=result
    handle.resolve(handle)
    delete handle.resolve
  }

  receive(message) {
    if(this.closed) return
    if(message.ready) {this.ready=true;this.dispatch();return}
    if(!this.active||message.id!==this.active.handle.id) return
    const {handle}=this.active
    this.active=null
    if(this.activeSince!==null)this.busyMs+=performance.now()-this.activeSince
    this.activeSince=null;this.searchMs+=message.ms;this.searches++
    const counters=this.kindStats(handle.kind)
    counters.searches++;counters.ms+=message.ms
    this.lastMs=message.ms;this.lastKind=handle.kind
    if(message.ms>=this.peakMs){this.peakMs=message.ms;this.peakKind=handle.kind}
    if(message.cache)this.cache=message.cache
    if(handle.state==='pending') {
      if(message.error) {this.failed++;this.settle(handle,'failed')}
      else {
        this.completed++
        if(message.result===null||message.result?.route===null) {this.noRoute++;counters.noRoute++}
        this.settle(handle,'ready',message.result)
      }
    }
    this.dispatch()
  }

  cancel(handle) {
    if(handle?.state!=='pending') return
    this.cancelled++;this.kindStats(handle.kind).cancelled++
    if(this.active?.handle===handle) this.settle(handle,'cancelled')
    else {
      const i=this.queue.findIndex(job=>job.handle===handle)
      if(i>=0) {this.queue.splice(i,1);this.settle(handle,'cancelled')}
    }
  }

  // Tests/maintenance can await completion; simulation callers never await.
  async idle() {
    while(this.active||this.queue.length) {
      const handle=this.queue.at(-1)?.handle??this.active.handle
      await handle.done
      // A cancelled running search still occupies the worker until it replies.
      if(this.active?.handle.state==='cancelled') await new Promise(resolve=>setTimeout(resolve,10))
    }
  }

  stats(detailed=false) {
    const now=detailed?performance.now():0
    return {...(detailed&&{ageMs:now-this.started,busyMs:this.busyMs+(this.activeSince===null?0:now-this.activeSince),
      searches:this.searches,searchMs:this.searchMs,requests:this.nextId-1+this.rejected,
      kinds:Object.fromEntries([...this.kinds].map(([kind,counters])=>[kind,{...counters}])),cache:this.cache,cancelled:this.cancelled,lastKind:this.lastKind,peakKind:this.peakKind}),state:this.closed?'offline':!this.ready?'starting':this.active?'busy':'idle',
      queued:this.queue.length,limit:this.limit,running:Number(!!this.active),completed:this.completed,failed:this.failed,
      noRoute:this.noRoute,rejected:this.rejected,lastMs:+this.lastMs.toFixed(1),peakMs:+this.peakMs.toFixed(1)}
  }

  stop(error) {
    if(this.closed) return
    this.closed=true
    if(this.activeSince!==null)this.busyMs+=performance.now()-this.activeSince
    this.activeSince=null
    if(error) console.error('Pathfinding worker unavailable:',error.message)
    const jobs=[...this.queue,...(this.active?[this.active]:[])]
    this.queue.length=0
    this.active=null
    for(const {handle} of jobs) {
      if(error&&handle.state==='pending') this.failed++
      this.settle(handle,error?'failed':'cancelled')
    }
    this.worker.terminate()
  }
}

// One outstanding leisure ticket per actor. A returned plan is consumed;
// subsequent choices make a fresh seeded draw. Geometry caching is in the worker.
export function queuedLeisurePlanner(pathfinding,world) {
  const activities=[...new Set([...leisureDestinationProviders.filter(p=>world[p.key]?.length).map(p=>p.preference),'goForWalk'])]
  const tickets=new Map(),backpressure=new Map()
  const plan=(actor,request,now=performance.now()/1000)=>{
    const key=JSON.stringify(request)
    let ticket=tickets.get(actor.id)
    if(ticket&&ticket.key!==key) {pathfinding.cancel(ticket.job);tickets.delete(actor.id);ticket=null}
    if(ticket) {
      if(ticket.job.state==='pending') return undefined
      tickets.delete(actor.id)
      return ticket.job.result??null
    }
    if(pathfinding.closed) return null
    // Poll accepted jobs normally, but don't re-submit a rejected optional
    // outing every civil minute while the queue is full. Stagger retries.
    if(now<(backpressure.get(actor.id)??0))return undefined
    const job=pathfinding.request('leisureTrip',{residentId:actor.id,...request})
    if(job) {
      tickets.set(actor.id,{key,job})
      backpressure.delete(actor.id)
    } else backpressure.set(actor.id,now+3+5*npcRandom(actor.seed,actor.id,'leisure-queue-retry'))
    return undefined
  }
  plan.activities=activities
  plan.cancel=actor=>{
    const ticket=tickets.get(actor.id)
    if(ticket) pathfinding.cancel(ticket.job)
    tickets.delete(actor.id)
    backpressure.delete(actor.id)
  }
  return plan
}
