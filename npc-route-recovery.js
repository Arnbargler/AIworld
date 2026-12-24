// Recovery is scoped to one immutable, authoritative route edge. It never
// advances an index until the actor physically reaches a rejoin waypoint.
import { npcStepTicks } from './npc-timing.js'
import { traceRoute } from './npc-route-trace.js'

const hz=120
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const pose=p=>({x:p.x,y:p.y,z:p.z})
const near=(a,b)=>distance(a,b)<.06&&Math.abs(a.y-b.y)<.2
const progressDistance=.06
const retryDelay=2*hz
const retryJitter=actor=>[...String(actor.id)].reduce((n,ch)=>(n*31+ch.charCodeAt(0))>>>0,0)%hz
const maxJobs=4
const maxEscapes=3

export function recoveryStats() {
  return {active:new Set(),pending:new Set(),recovered:0,failed:0,fan:0,grid:0,bridge:0,outdoor:0,escapes:0,
    snapshot(){return {stuck:this.active.size,pending:this.pending.size,recovered:this.recovered,failed:this.failed,fan:this.fan,grid:this.grid,bridge:this.bridge,outdoor:this.outdoor,escapes:this.escapes}}}
}

function counts(island) {return island.routeRecoveryStats??=recoveryStats()}
function cancelJob(island,r) {
  if(!r.job)return
  island.pathfinding?.cancel(r.job)
  counts(island).pending.delete(r)
  r.job=null
}
export function clearRecovery(island,actor,success=false) {
  const r=actor.routeRecovery
  if(!r)return
  cancelJob(island,r)
  const stats=counts(island)
  stats.active.delete(r)
  if(success)stats.recovered++
  actor.routeRecovery=null
  r.active=false;r.detour=null;r.holdForReplan=false;r.still=0;r.elapsed=0;r.stage=0;r.retry=0;r.failed=false
}
// Paused/interrupted actions must not retain pending worker jobs or inflate
// the stuck counter. An interrupted detour is never applied to its successor.
export function beginRecoveryTick(actor) {
  if(actor.routeRecovery)actor.routeRecovery.touched=false
}
export function endRecoveryTick(island,actor) {
  if(actor.routeRecovery&&!actor.routeRecovery.touched)clearRecovery(island,actor)
}

// Direction matters: the door marker describes the outbound edge. Never
// skip, replace or introduce a door/stair/elevator traversal.
export function protectedEdge(route,i,j) {
  const a=route[i],b=route[j]
  return !a||!b||route[Math.max(i,j)].door!==undefined||a.stair||b.stair||a.elevator||b.elevator
}

// A temporary bypass may rejoin farther along the same ordinary route, but
// must never skip an annotated traversal or the actual destination.
export function forwardRejoins(route,index,direction,limit,p,maxDistance=12) {
  const later=[]
  for(let i=index+direction;i!==limit&&later.length<3;i+=direction) {
    const j=i+direction
    if(protectedEdge(route,i,j)||Math.abs(route[j].y-p.y)>.65)break
    const a=route[i],b=route[j],length=distance(a,b)
    if(distance(p,b)<=maxDistance)later.push({index:j,next:pose(b)})
    else {
      // Long straight outgoing edge: a real point beyond the obstruction,
      // with the next actual waypoint still to be walked normally.
      if(length>5)for(const d of [3,6,9]) {
        if(d>=length||later.length>=3)break
        const t=d/length,q={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t}
        if(distance(p,q)<=maxDistance)later.push({index:i,next:q})
      }
      break
    }
  }
  return later
}

function targetsFor(route,index,direction,limit,p,stage) {
  const target=route[index+direction],targets=[]
  // For a long straight segment, reconnect a few metres ahead along the
  // original corridor instead of searching hundreds of metres to its end.
  const a=route[index],dx=target.x-a.x,dz=target.z-a.z,length=Math.hypot(dx,dz)
  if(length>8&&distance(p,target)>8) {
    const along=Math.max(0,Math.min(length,(p.x-a.x)*dx/length+(p.z-a.z)*dz/length))
    const t=Math.min(1,(along+5)/length)
    if(t<1)targets.push({index,next:pose({x:a.x+dx*t,y:a.y+(target.y-a.y)*t,z:a.z+dz*t})})
  }
  targets.push({index:index+direction,next:pose(target)})
  if(stage===0)targets.push(...forwardRejoins(route,index,direction,limit,p,18))
  if(stage>0) {
    // The last ordinary waypoint before an annotated edge is a safe
    // rejoin anchor; the normal executor still handles the protected edge.
    const later=[]
    for(let i=index+direction;i!==limit;i+=direction) {
      const j=i+direction
      if(protectedEdge(route,i,j))break
      if(stage===1&&later.length>=3)break
      if(stage===1&&distance(p,route[j])>18)break
      later.push({index:j,next:pose(route[j])})
    }
    if(later.length)targets.unshift(...(stage===2?[later.at(-1),...later.slice(0,2).reverse()]:later.reverse()))
  }
  return targets
}

function startRecovery(island,actor,r) {
  if(actor.routeRecovery!==r) {
    clearRecovery(island,actor)
    actor.routeRecovery=r;counts(island).active.add(r)
  }
  r.active=true;r.touched=true;r.hadRecovery=true
  actor.pedestrian=null
}
function request(island,actor,r,route,index,direction,limit) {
  const stats=counts(island)
  if(stats.pending.size>=maxJobs||!island.pathfinding||island.pathfinding.closed)return false
  const targets=targetsFor(route,index,direction,limit,actor.p,r.stage)
  const job=island.pathfinding.request('recoverRoute',{start:pose(actor.p),targets,
    openDoors:[...island.openDoors],vehicles:(island.fleet.vehicles??[]).map(v=>({...pose(v),type:v.type,yaw:v.yaw})),long:r.stage===2,
    allowEscape:r.stage===2&&(r.escapes??0)<maxEscapes,visited:r.visited??[],side:retryJitter(actor)%2?1:-1})
  if(!job)return false
  r.job=job;r.jobStart=pose(actor.p);r.jobWait=0;stats.pending.add(r)
  return true
}

const thresholds=[.75*hz,5*hz,10*hz]

// The normal hot path only tracks best distance and elapsed simulation
// ticks. A stall activates recovery after half a second (including tiny
// oscillations). Searches run on the existing bounded background worker.
export function recoverWalk(island,actor,route,index,direction,limit,memory,move,direct=false) {
  const next=index+direction,target=route[next],p=actor.p
  if(actor.record?.species!=='human')return {result:move(target,direct),index:next}
  let r=memory.routeProgress
  if(!r||r.route!==route||r.index!==index||r.direction!==direction) {
    clearRecovery(island,actor)
    r=memory.routeProgress={route,index,direction,best:distance(p,target),still:0,elapsed:0,stage:0,retry:0}
  }
  const dt=npcStepTicks(island),protectedMove=protectedEdge(route,index,next)
  let exhausted=false
  if(r.active) {
    startRecovery(island,actor,r)
    r.elapsed+=dt
    if(r.retry>0)r.retry=Math.max(0,r.retry-dt)
    if(r.job&&r.job.state!=='pending') {
      const result=r.job.state==='ready'?r.job.result:null
      cancelJob(island,r)
      // Worker results are proposals. Ignore stale starts and retain the
      // normal movement/vehicle collision checks for every detour step.
      if(result?.route?.length>1&&near(p,r.jobStart)) {
        r.detour={route:result.route,index:1,rejoin:result.index,kind:result.kind,still:0,best:distance(p,result.route[1])}
      } else r.stage=Math.min(3,r.stage+1)
    }
    if(r.detour) {
      const d=r.detour,goal=d.route[d.index]
      actor.next=goal
      traceRoute(actor,d.route,d.index)
      const result=move(goal,true)
      if(actor.waitingForSignal){r.elapsed-=dt;d.still=0;return {result:'moving',index:next}}
      if(result==='reached') {
        if(++d.index===d.route.length) {
          if(d.kind==='escape') {
            // This move did not reach the original route. Keep the action,
            // reservations and true next index intact, and plan anew.
            counts(island).escapes++
            r.escapes=(r.escapes??0)+1
            r.visited=[...(r.visited??[]),r.jobStart,pose(p)].slice(-8)
            r.detour=null;r.stage=0;r.elapsed=thresholds[0];r.retry=0;r.holdForReplan=true
            r.best=distance(p,target)
            return {result:'recovering',index:next}
          }
          const rejoin=d.rejoin
          if(['fan','grid','bridge','outdoor'].includes(d.kind))counts(island)[d.kind]++
          clearRecovery(island,actor,true)
          // A synthetic mid-edge anchor does not complete the waypoint.
          memory.routeProgress=null
          return {result:rejoin===index?'moving':'reached',index:rejoin}
        }
        d.best=distance(p,d.route[d.index]);d.still=0
      } else if(actor.vehicleAvoidance?.progress||actor.vehicleAvoidance?.waiting||distance(p,goal)<d.best-progressDistance) {
        d.best=distance(p,goal);d.still=0
      } else if((d.still+=dt)>=hz) {
        if(d.kind==='escape') {
          r.escapes=(r.escapes??0)+1
          r.visited=[...(r.visited??[]),r.jobStart,pose(p),goal].slice(-8)
        }
        r.detour=null;r.stage=Math.min(3,r.stage+1)
      }
      return {result:'recovering',index:next}
    }
    // Do not run more than one accepted request per stage. Move normally
    // while a worker is pending so transient obstacles can clear naturally.
    if(r.job&&((r.jobWait+=dt)>=10*hz||r.stage<2&&r.elapsed>=thresholds[r.stage+1])) {
      cancelJob(island,r);r.stage++
    }
    // Under queue pressure do not keep submitting the same early-stage
    // request forever. Escalate to the appropriate bounded search stage.
    if(!r.job&&r.stage<2&&r.elapsed>=thresholds[r.stage+1])r.stage++
    if(!r.job&&!protectedMove&&r.stage<3&&r.elapsed>=thresholds[r.stage]&&!r.retry) {
      if(!request(island,actor,r,route,index,direction,limit))r.retry=retryDelay+retryJitter(actor)
    }
    if(r.elapsed>=10*hz&&!r.job&&!r.detour&&(protectedMove||r.stage===3||r.elapsed>=20*hz||!island.pathfinding||island.pathfinding.closed)) {
      if(!r.failed){counts(island).failed++;r.failed=true;exhausted=true}
      // Keep the mandatory route and reservations intact. Periodically
      // retry geometry rather than abandon the actor at a mid-route point.
      if(!protectedMove&&r.elapsed>=20*hz) {r.stage=0;r.elapsed=0;r.failed=false;r.escapes=0;r.holdForReplan=false;r.retry=retryDelay+retryJitter(actor)}
    }
    // An escape is useful only if the next search starts from its new
    // position. Do not immediately walk back toward the blocked point
    // while awaiting that search; release the hold on exhaustion/backoff.
    if(r.holdForReplan) {
      if(r.stage<3&&!r.failed&&island.pathfinding&&!island.pathfinding.closed)return {result:'recovering',index:next}
      r.holdForReplan=false
    }
  }

  const result=move(target,direct||r.active,!direct&&!protectedMove?{route,index,direction,limit}:undefined)
  if(result==='reached') {
    if(r.active)clearRecovery(island,actor,true)
    else if(r.hadRecovery)counts(island).recovered++
    memory.routeProgress=null
    return {result,index:actor.vehicleAvoidance?.rejoinIndex??next}
  }
  const remaining=distance(p,target)
  if(actor.waitingForSignal||actor.vehicleAvoidance?.progress||actor.vehicleAvoidance?.waiting) {
    // A side step can temporarily increase distance to the original
    // waypoint. Actual vehicle bypass movement (or a verified refuge)
    // is not a stalled route. Cancel obsolete background recovery.
    if(r.active)clearRecovery(island,actor)
    r.best=remaining;r.still=0
    return {result,index:next}
  }
  if(remaining<r.best-progressDistance) {
    // Net forward progress (not noisy millimetre-scale movement) clears a
    // stall; cancel any now-stale search as soon as the actor can walk.
    if(r.active)clearRecovery(island,actor)
    r.best=remaining;r.still=0
    return {result,index:next}
  }
  r.still+=dt
  if(!r.active&&r.still>=hz/2) {
    startRecovery(island,actor,r);r.elapsed=r.still
  }
  // Report the exhaustion event only if the normal step still could not
  // make meaningful progress. Keep ordinary recovery and its retry cycle
  // unchanged for callers that must retain their authoritative route.
  const outcome=r.active&&!r.failed?'recovering':result
  return exhausted?{result:outcome,index:next,exhausted:true}:{result:outcome,index:next}
}
