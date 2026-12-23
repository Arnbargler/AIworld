import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
import { dirtPathWidth, ruralLinkDistance } from './client/settings.js'
import { edge, ground } from './client/ground.js'

const clearance = dirtPathWidth/2+.15
const directions = [[0,1],[1,0],[0,-1],[-1,0]]
const legacyFootprints = {bungalow:[8,8.4,6],apartments1:[10.4,11.8,8.3],prison:[16,12,12]}

function obstacle(x,z,s,c,width,front,back) {
  const localBounds = [[-width-clearance,width+clearance],[-back-clearance,front+clearance]]
  const point = (u,v)=>[x+u*c+v*s,z-u*s+v*c]
  const corners = localBounds[0].flatMap(u=>localBounds[1].map(v=>point(u,v)))
  const bounds = [0,1].map(axis=>{
    const coordinates = corners.map(p=>p[axis])
    return [Math.min(...coordinates),Math.max(...coordinates)]
  })
  return {x,z,s,c,localBounds,bounds,corners,point}
}

function frontage(site) {
  const design = lowRiseSites[site.type]
  const [width,front,back] = design?.footprint ?? legacyFootprints[site.type??'bungalow']
  const [s,c] = site.yaw===undefined ? directions[site.turn??0] : [Math.sin(site.yaw),Math.cos(site.yaw)]
  const footprint = obstacle(site.x,site.z,s,c,width,front,back)
  const entryX = design?.entryX??0
  return {...footprint,entry:footprint.point(entryX,design?.doorZ??design?.front??front),
    lead:footprint.point(entryX,front+clearance)}
}

// Test the open interior of the expanded footprint. A segment may
// touch a corner or follow its edge while staying clear of the wall.
function crosses(a,b,{x,z,s,c,localBounds}) {
  const u = a[0]-x, v = a[1]-z, dx = b[0]-a[0], dz = b[1]-a[1]
  const position = [u*c-v*s,u*s+v*c], change = [dx*c-dz*s,dx*s+dz*c]
  let start = 0, end = 1
  for (const [axis,[lo,hi]] of localBounds.entries()) {
    const delta = change[axis], at = position[axis]
    const min = lo+1e-6, max = hi-1e-6
    if (Math.abs(delta)<1e-8) {
      if (at<=min || at>=max) return false
    } else {
      const u = (min-at)/delta, v = (max-at)/delta
      start = Math.max(start,Math.min(u,v))
      end = Math.min(end,Math.max(u,v))
      if (start>=end) return false
    }
  }
  return true
}

function route(a,b,footprints,villages,dry,center) {
  const {entry:start,lead:from} = a, {entry:end,lead:to} = b
  const obstacles = [...footprints,...villages].filter(({bounds})=>bounds.every(([lo,hi],axis)=>
    hi>=Math.min(start[axis],end[axis])-10 && lo<=Math.max(start[axis],end[axis])+10))
  if (obstacles.some(o=>o!==a && crosses(start,from,o) || o!==b && crosses(to,end,o)) ||
      !dry(start,from) || !dry(to,end)) return
  const clear = (u,v)=>!obstacles.some(o=>crosses(u,v,o)) && dry(u,v)
  if (center) {
    const middle = from.map((x,i)=>(x+to[i])/2)
    const bend = middle.map((x,i)=>x+(x-center[i])*.24)
    if (clear(from,bend) && clear(bend,to)) return [start,from,bend,to,end]
  }
  if (clear(from,to)) return [start,from,to,end]

  const corners = obstacles.flatMap(o=>o.corners)
  const dx = to[0]-from[0], dz = to[1]-from[1], length = Math.hypot(dx,dz)||1
  const bends = [-9,-4,4,9].map(offset=>[
    (from[0]+to[0])/2-dz*offset/length,(from[1]+to[1])/2+dx*offset/length
  ])
  const nodes = [from,to,...corners,...bends]
  // Find the shortest dry route around the nearby footprints.
  const costs = nodes.map((_,i)=>i===0 ? 0 : Infinity), previous = [], visited = new Set()
  while (visited.size<nodes.length) {
    let current = -1, best = Infinity
    for (let i=0;i<nodes.length;i++) if (costs[i]<best && !visited.has(i)) {
      current = i
      best = costs[i]
    }
    if (current<0) return
    if (current===1) {
      const points = [end,to]
      for (let i=previous[1];i!==undefined;i=previous[i]) points.push(nodes[i])
      return points.concat([start]).reverse()
    }
    visited.add(current)
    const u = nodes[current]
    for (const [i,v] of nodes.entries()) {
      if (visited.has(i)) continue
      const cost = best+Math.hypot(u[0]-v[0],u[1]-v[1])
      if (cost<costs[i] && clear(u,v)) {
        costs[i] = cost
        previous[i] = current
      }
    }
  }
}

export function connectStandaloneBuildings(buildings,villages,heights,levels) {
  function dry(a,b) {
    const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx,dz)
    const steps = Math.max(1,Math.ceil(length))
    for (let i=0;i<=steps;i++) for (const offset of [-dirtPathWidth/2,0,dirtPathWidth/2]) {
      const x = a[0]+dx*i/steps-dz*offset/(length||1)
      const z = a[1]+dz*i/steps+dx*offset/(length||1)
      if (Math.abs(x)>edge || Math.abs(z)>edge || ground(heights,x,z)<=ground(levels,x,z)) return false
    }
    return true
  }
  const sites = buildings.filter(site=>site.village===undefined).sort((a,b)=>a.x-b.x)
  const rings = new Map()
  for (const [i,{ruralCluster}] of sites.entries()) {
    if (ruralCluster===undefined) continue
    if (!rings.has(ruralCluster)) rings.set(ruralCluster,[])
    rings.get(ruralCluster).push(i)
  }
  const pairs = []
  for (const [i,a] of sites.entries()) for (let j=i+1;j<sites.length;j++) {
    const b = sites[j], dx = b.x-a.x
    if (dx>ruralLinkDistance) break
    const distance = Math.hypot(dx,b.z-a.z)
    if (distance<=ruralLinkDistance) pairs.push({i,j,distance})
  }
  if (!pairs.length) return []
  pairs.sort((a,b)=>a.distance-b.distance)
  const turns = sites.map(site=>site.turn??0)
  const facing = new Map()
  for (const {i,j} of pairs) {
    if (!facing.has(i)) facing.set(i,j)
    if (!facing.has(j)) facing.set(j,i)
  }
  for (const [i,j] of facing) {
    const a = sites[i], b = sites[j], dx = b.x-a.x, dz = b.z-a.z
    if (a.yaw!==undefined||a.fixedFrontage) continue
    const [s,c] = directions[turns[i]]
    const scores = directions.map(([s,c])=>dx*s+dz*c)
    const choices = [0,1,2,3].sort((a,b)=>scores[b]-scores[a])
    // Side-by-side buildings already facing the same way can share a
    // path across their fronts. Prefer whichever approach stays on land.
    if (turns[i]===turns[j] && Math.abs(dx*s+dz*c)<=Math.abs(dx*c-dz*s)*.35) choices.unshift(turns[i])
    const dryApproach = (turn,space)=>{
      const {entry,lead} = frontage({...a,turn})
      const [s,c] = directions[turn]
      return dry(entry,[lead[0]+s*space,lead[1]+c*space])
    }
    const turn = choices.find(turn=>dryApproach(turn,2)) ?? choices.find(turn=>dryApproach(turn,0))
    if (turn!==undefined) a.turn = turn
  }
  const footprints = sites.map(frontage)
  const villageBounds = villages.map(({x,z,hx,hz})=>obstacle(x,z,0,1,hx,hz,hz))
  const paths = [], parents = sites.map((_,i)=>i)
  function root(i) {
    while (parents[i]!==i) {
      parents[i] = parents[parents[i]]
      i = parents[i]
    }
    return i
  }
  const ref = i=>({type:sites[i].type??'bungalow',id:sites[i].id})
  function connect(i,j,center) {
    const routePoints = route(footprints[i],footprints[j],footprints,villageBounds,dry,center)
    if (!routePoints) return
    const points = routePoints.filter(([x,z],i)=>{
      if (!i || i===routePoints.length-1) return true
      const [u,v] = routePoints[i-1], [a,b] = routePoints[i+1]
      // Merge straight stretches while retaining bends in the trail.
      return Math.abs((x-u)*(b-z)-(z-v)*(a-x))>1e-6 || (x-u)*(a-x)+(z-v)*(b-z)<0
    })
    parents[root(j)] = root(i)
    paths.push({from:ref(i),to:ref(j),points})
  }
  // Follow the ring of entrances first. Short links can then connect the
  // loops to nearby lots or fill in where a ring is blocked by terrain.
  for (const ring of rings.values()) {
    const center = ['x','z'].map(axis=>ring.reduce((sum,i)=>sum+sites[i][axis],0)/ring.length)
    const bearing = i=>Math.atan2(sites[i].z-center[1],sites[i].x-center[0])
    ring.sort((a,b)=>bearing(a)-bearing(b))
    for (const [k,i] of ring.entries()) {
      const j = ring[(k+1)%ring.length]
      if (Math.hypot(sites[i].x-sites[j].x,sites[i].z-sites[j].z)<=ruralLinkDistance) connect(i,j,center)
    }
  }
  for (const {i,j} of pairs) if (root(i)!==root(j)) connect(i,j)
  return paths
}

export function pathClearance(paths) {
  if (!paths.length) return ()=>false
  const cells = new Map(), cell = x=>Math.floor(x/16), key = (x,z)=>x*128+z
  for (const {points} of paths) for (let i=1;i<points.length;i++) {
    const [x,z] = points[i-1], [u,v] = points[i]
    const segment = {x,z,dx:u-x,dz:v-z,length2:(u-x)**2+(v-z)**2}
    if (!segment.length2) continue
    for (let a=cell(Math.min(x,u));a<=cell(Math.max(x,u));a++) for (let b=cell(Math.min(z,v));b<=cell(Math.max(z,v));b++) {
      const id = key(a,b)
      if (!cells.has(id)) cells.set(id,[])
      cells.get(id).push(segment)
    }
  }
  return (x,z,radius=0)=>{
    const reach = radius+dirtPathWidth/2
    for (let i=cell(x-reach);i<=cell(x+reach);i++) for (let j=cell(z-reach);j<=cell(z+reach);j++) {
      for (const s of cells.get(key(i,j))??[]) {
        const u = x-s.x, v = z-s.z
        const t = Math.max(0,Math.min(1,(u*s.dx+v*s.dz)/s.length2))
        if ((u-t*s.dx)**2+(v-t*s.dz)**2<reach*reach) return true
      }
    }
    return false
  }
}
