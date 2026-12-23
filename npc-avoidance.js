import { navigationStep } from './navigation.js'

export const personalSpace=1
export const closeSpace=.5
export const maxSideStep=.65
const arrivalSpace=.45
const horizontal=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z)
const samePoint=(a,b)=>a&&b&&a.x===b.x&&a.y===b.y&&a.z===b.z
const copy=p=>({x:p.x,y:p.y,z:p.z})
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))

// Test only short local steering segments, using the exact normal movement
// collision/surface checks. No graph search, route mutation or teleport.
// Include a clear return to the original path before accepting a side step.
export function clearMove(island,start,end) {
  let p={...start}
  const n=Math.ceil(horizontal(start,end)/.12)+1
  for(let i=0;i<n;i++) {
    const x=p.x,z=p.z
    const done=navigationStep(island.world,p,end,.12,island.openDoors)
    if(island.fleet.overlaps(p.x,p.y,p.z))return false
    if(done)return p
    if(p.x===x&&p.z===z)return false
  }
  return false
}

function line(origin,target,p) {
  const length=horizontal(origin,target)
  if(length<1e-6)return
  const dx=(target.x-origin.x)/length,dz=(target.z-origin.z)/length
  const along=clamp((p.x-origin.x)*dx+(p.z-origin.z)*dz,0,length)
  const at=(s,side=0)=>({x:origin.x+dx*s-dz*side,y:origin.y+(target.y-origin.y)*s/length,z:origin.z+dz*s+dx*side})
  return {length,dx,dz,along,at,offset:(p.x-origin.x)*-dz+(p.z-origin.z)*dx}
}

function blockerFor(neighbors,actor,path) {
  const p=actor.p
  let best,score=Infinity
  for(const other of neighbors) {
    const q=other.p
    if(!q.grounded||q.vehicleId||q.lying||Math.abs(q.y-p.y)>.6)continue
    const x=q.x-p.x,z=q.z-p.z,d=Math.hypot(x,z),front=x*path.dx+z*path.dz
    // A resident behind us or clearly off to the side is not an obstacle.
    if(d>personalSpace||front<-.12||Math.abs(-x*path.dz+z*path.dx)>.75)continue
    if(d<score) {score=d;best={other,d,lateral:-x*path.dz+z*path.dx}}
  }
  return best
}

function decision(island,actor,target,state,path) {
  const p=actor.p,remaining=path.length-path.along
  const blocker=remaining>arrivalSpace?blockerFor(state.neighbors,actor,path):null
  // No nearby obstacle: smoothly return to the centre of the validated
  // segment. Do not cut across a wall just to head directly to the goal.
  if(!blocker) {
    state.blocker=null
    if(Math.abs(path.offset)<.025)return null
    const ahead=path.at(Math.min(path.length,path.along+.4))
    const back=path.at(path.along)
    if(clearMove(island,p,ahead))return {point:ahead,scale:1,returnPoint:back}
    if(clearMove(island,p,back))return {point:back,scale:1,returnPoint:back}
    // If the direct return is temporarily obstructed, finish the last
    // verified short detour before returning to its centreline point.
    const previous=state.choice
    if(previous?.point&&previous.returnPoint&&clearMove(island,p,previous.point))
      return previous
    return null
  }
  const slow=blocker.d<closeSpace?.65:1
  if(state.blocker!==blocker.other) {
    state.blocker=blocker.other
    // Keep right in head-on encounters; otherwise choose the side away
    // from the other person. Retain that choice while passing them.
    state.side=Math.abs(blocker.lateral)>.15?-Math.sign(blocker.lateral):1
  }
  const forward=Math.min(path.length-arrivalSpace,path.along+.38)
  const center=path.at(forward)
  const offset=maxSideStep*clamp((remaining-arrivalSpace)/.55,0,1)
  // Prefer a safe passing side, but never enforce a solid pedestrian wall.
  // If both sides are obstructed by architecture, walk straight (slowly
  // when close). This makes narrow hallways and queues non-deadlocking.
  for(const side of [state.side,-state.side]) {
    const aim=path.at(forward,offset*side),probe=clearMove(island,p,aim)
    if(!probe||!clearMove(island,probe,center))continue
    state.side=side
    return {point:aim,scale:slow,returnPoint:center}
  }
  return {scale:slow}
}

// A cached local steering decision, refreshed at most at grid rate for
// moving residents. The original route target remains authoritative.
export function pedestrianSteering(island,actor,target,{from,direct=false,dynamic=false}={}) {
  const grid=island.nearbyResidents,p=actor.p
  // A previously steered actor must finish returning to its validated
  // centreline even when it gets close to the waypoint.
  const resuming=!dynamic&&samePoint(actor.pedestrian?.target,target)
  if(!grid?.revision||actor.record?.species!=='human'||direct||!resuming&&horizontal(p,target)<=arrivalSpace) {
    actor.pedestrian=null
    return null
  }
  let state=actor.pedestrian
  const changed=!state||state.grid!==grid||(!dynamic&&!samePoint(state.target,target))||
    grid.tick-state.lastTick>1
  if(changed) {
    state=actor.pedestrian={grid,target:copy(target),origin:copy(from??p),
      epoch:-1,lastTick:grid.tick,neighbors:[]}
  }
  state.lastTick=grid.tick
  if(state.epoch!==grid.revision) {
    // Query once per 100 ms; current actor positions are checked again by
    // the next steering decision. Dynamic follow targets use current aim.
    state.epoch=grid.revision
    state.neighbors=grid.query(actor,personalSpace)
    if(dynamic)state.origin=copy(p)
    const path=line(state.origin,target,p)
    state.choice=path?decision(island,actor,target,state,path):null
  }
  return state.choice
}
