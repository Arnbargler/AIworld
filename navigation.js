// Server-only route planner. Fine, design-local indoor grids; coarse
// outdoor search biased toward the generated paths and sidewalks.
import { ground,edge } from './client/ground.js'
import { localPoint,siteAt,siteBlocked,walkingHeight,doorId,siteInteractions } from './client/buildings.js'
import { apartmentUnits,apartmentResidenceId,apartmentDoors,stairs,slab,rise,core,halfWidth,halfDepth } from './client/assets/buildings/apartments.js'
import { pub,pubPlan } from './client/assets/buildings/pub.js'
import { lowRiseDesigns } from './client/assets/buildings/low-rise-designs.js'
import { roadWidth,sidewalkWidth,dirtPathWidth } from './client/settings.js'
import { buildingSites } from './addresses.js'
import { nearbyInteraction } from './client/assets/buildings/interaction-runtime.js'

const radius=.3
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const offsets=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]
function heap() {
  const a=[]
  return {
    push(item) {
      let i=a.length;a.push(item)
      while(i) {const p=(i-1)>>1;if(a[p][0]<=item[0]) break;a[i]=a[p];i=p}
      a[i]=item
    },
    pop() {
      const top=a[0],last=a.pop()
      if(a.length) {
        let i=0
        while(2*i+1<a.length) {
          let child=2*i+1
          if(child+1<a.length&&a[child+1][0]<a[child][0]) child++
          if(last[0]<=a[child][0]) break
          a[i]=a[child];i=child
        }
        a[i]=last
      }
      return top
    },
    get length(){return a.length}
  }
}
function segment(a,b,check,spacing=.12) {
  const n=Math.max(1,Math.ceil(distance(a,b)/spacing))
  let last
  for(let i=0;i<=n;i++) {
    const t=i/n,point=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
    const y=check(point)
    if(y===null || last!==undefined&&Math.abs(y-last)>spacing*.9+.06) return false
    last=y
  }
  return true
}

// Exact endpoints connect to nearby walkable grid centres. Diagonals
// require the entire swept segment to be clear, not just its endpoints.
export function gridRoute(start,end,{bounds,spacing,check,cost=()=>1,minimum=1,straight=false,maxVisited=90000}) {
  if(check(start)===null||check(end)===null) return
  const clear=(a,b)=>segment(a,b,check)
  if(straight&&clear(start,end)) return [start,end]
  const [x0,z0,x1,z1]=bounds, nx=Math.floor((x1-x0)/spacing)+1,nz=Math.floor((z1-z0)/spacing)+1
  const n=nx*nz,source=n,target=n+1
  const position=id=>id===source?start:id===target?end:[x0+(id%nx)*spacing,z0+Math.floor(id/nx)*spacing]
  const valid=new Map()
  function ok(id) {
    if(!valid.has(id)) valid.set(id,check(position(id))!==null)
    return valid.get(id)
  }
  function anchors(p) {
    const gx=Math.round((p[0]-x0)/spacing),gz=Math.round((p[1]-z0)/spacing),ids=[]
    for(let dz=-2;dz<=2;dz++) for(let dx=-2;dx<=2;dx++) {
      const x=gx+dx,z=gz+dz,id=z*nx+x
      if(x>=0&&x<nx&&z>=0&&z<nz&&ok(id)&&clear(p,position(id))) ids.push(id)
    }
    return ids
  }
  const goals=new Set(anchors(end)),starts=anchors(start)
  if(!starts.length||!goals.size) return
  const queue=heap(),scores=new Map([[source,0]]),prev=new Map(),closed=new Set()
  queue.push([distance(start,end)*minimum,source])
  while(queue.length&&closed.size<maxVisited) {
    const [,id]=queue.pop()
    if(closed.has(id)) continue
    if(id===target) {
      const points=[]
      for(let k=id;k!==undefined;k=prev.get(k)) points.push(position(k))
      return points.reverse().filter((p,i,a)=>!i||distance(p,a[i-1])>1e-6)
    }
    closed.add(id)
    const p=position(id),next=[]
    if(id===source) next.push(...starts)
    else {
      const x=id%nx,z=Math.floor(id/nx)
      if(goals.has(id)) next.push(target)
      for(const [dx,dz] of offsets) {
        const u=x+dx,v=z+dz
        if(u>=0&&u<nx&&v>=0&&v<nz) next.push(v*nx+u)
      }
    }
    for(const k of next) {
      if(closed.has(k)||!ok(k)) continue
      const q=position(k)
      if(!clear(p,q)) continue
      const value=scores.get(id)+distance(p,q)*(cost(p)+cost(q))/2
      if(value>=(scores.get(k)??Infinity)) continue
      scores.set(k,value);prev.set(k,id)
      queue.push([value+distance(q,end)*minimum,k])
    }
  }
}
const localCache=new Map()
function indoor(type,level,start,end) {
  const key=JSON.stringify([type,level,...start.map(v=>Math.round(v*1e6)),...end.map(v=>Math.round(v*1e6))])
  if(localCache.has(key)) return localCache.get(key)
  const apt=type==='apartments1',site={type,id:0,x:0,y:0,z:0,turn:0}
  const y=apt?slab+level*rise:.0625
  const open=new Set((apt?apartmentDoors:pub.doors).map((_,i)=>doorId(site,i)))
  const X=apt?halfWidth:pubPlan.width/2,Z=apt?halfDepth:pubPlan.depth/2
  const check=([x,z])=>{
    if(Math.abs(x)>X-.02||Math.abs(z)>Z+1.2) return null
    if(z>Z&&Math.abs(x)>.65) return null
    if(apt&&Math.abs(x)<core&&z<0) return null
    return siteBlocked(site,x,z,y,open,radius+.1)||siteBlocked(site,x,z,y,undefined,radius+.1)?null:y
  }
  let points=gridRoute(start,end,{bounds:[-X,-Z,X,Z+1.2],spacing:.35,check,straight:true})
  // Shortcut only within the same storey; never across door actions or stairs.
  if(points) {
    const result=[points[0]]
    for(let i=0;i<points.length-1;) {
      let j=points.length-1
      while(j>i+1&&!segment(points[i],points[j],check)) j--
      result.push(points[j]);i=j
    }
    points=result
  }
  localCache.set(key,points)
  return points
}

export function worldPoint(site,x,y,z) {
  const a=site.yaw??(site.turn??0)*Math.PI/2,c=Math.cos(a),s=Math.sin(a)
  return {x:site.x+x*c+z*s,y:site.y+y,z:site.z-x*s+z*c}
}
const xz=p=>[p.x,p.z]
function appendPath(route,site,points,y) {
  if(!points) return false
  for(const [x,z] of points) {
    const p=worldPoint(site,x,y,z),last=route.at(-1)
    if(!last||Math.hypot(last.x-p.x,last.y-p.y,last.z-p.z)>1e-5) route.push(p)
  }
  return true
}
function throughDoor(route,site,index,x,afterZ,y) {
  const before=localPoint(site,route.at(-1).x,route.at(-1).z)
  const hinges=site.type==='apartments1'?apartmentDoors:pub.doors
  const open=new Set(hinges.map((_,i)=>doorId(site,i)))
  if(!segment([before.x,before.z],[x,afterZ],([u,v])=>
    siteBlocked(site,u,v,y,open,radius+.05)?null:y)) return false
  route.push({...worldPoint(site,x,y,afterZ),door:doorId(site,index)})
  return true
}

function apartmentExit(site,unit) {
  const route=[],y=level=>slab+level*rise,side=unit.side
  const unitDoor=apartmentDoors.findIndex(d=>d.level===unit.level&&!d.slide&&Math.sign(d.x+d.width/2)===side)
  const opening=apartmentDoors[unitDoor],center=opening.x+opening.width/2
  const start=[side*6.85,1.8],inside=[center,opening.z-.85],outside=[center,opening.z+.85]
  if(!appendPath(route,site,indoor('apartments1',unit.level,start,inside),y(unit.level))) return
  if(!throughDoor(route,site,unitDoor,inside[0],outside[1],y(unit.level))) return
  let at=outside
  // Descend each authored switchback route in reverse, connecting the
  // landing to the next staircase through the real lobby grid.
  for(let floor=unit.level;floor>0;floor--) {
    const flight=stairs.routes[floor-1],top=flight.at(-1)
    if(!appendPath(route,site,indoor('apartments1',floor,at,[top[0],top[2]]),y(floor))) return
    for(const [x,h,z] of [...flight].reverse().slice(1))
      route.push({...worldPoint(site,x,slab+h,z),stair:true})
    at=[flight[0][0],flight[0][2]]
  }
  const entrance=apartmentDoors[0],entryX=entrance.x+entrance.width/2
  if(!appendPath(route,site,indoor('apartments1',0,at,[entryX,entrance.z-.85]),y(0))) return
  if(!throughDoor(route,site,0,entryX,entrance.z+.85,y(0))) return
  route.push(worldPoint(site,entryX,0,entrance.z+1.2))
  return route
}
function pubEntry(site) {
  const entrance=pub.doors[0],x=entrance.x+entrance.width/2,z=entrance.z
  const route=[worldPoint(site,x,0,z+.95),worldPoint(site,x,.0625,z+.85)]
  if(!throughDoor(route,site,0,x,z-.85,.0625)) return
  for(const object of siteInteractions(site)) for(const slot of object.slots) {
    if(object.model!=='diningBooth'||!slot.actions.includes('sit')) continue
    for(const approach of slot.approaches) {
      const q=localPoint(site,approach[0],approach[2])
      const points=indoor('pub',0,[x,z-.85],[q.x,q.z])
      if(!points) continue
      appendPath(route,site,points,.0625)
      return {route,seat:{target:object.id,slot:slot.id}}
    }
  }
}

function spatialIndex(items,bounds,width=12) {
  const cells=new Map(),key=(x,z)=>x*10000+z
  for(const item of items) {
    const [x0,z0,x1,z1]=bounds(item)
    for(let x=Math.floor(x0/width);x<=Math.floor(x1/width);x++)
      for(let z=Math.floor(z0/width);z<=Math.floor(z1/width);z++) {
        const k=key(x,z)
        if(!cells.has(k)) cells.set(k,[])
        cells.get(k).push(item)
      }
  }
  return (x,z)=>cells.get(key(Math.floor(x/width),Math.floor(z/width)))??[]
}
const worldCache=new WeakMap()
function outdoorQueries(world) {
  if(worldCache.has(world)) return worldCache.get(world)
  const sites=[...buildingSites(world)].map(({type,site})=>{
    const plan=lowRiseDesigns[type]?.plan
    const [X,Z]=type==='apartments1'?[10,8]:type==='bungalow'?[8,6]:type==='prison'?[16,12]:[plan.width/2,plan.depth/2]
    return {site,X:X+.14,Z:Z+.14}
  })
  const getSites=spatialIndex(sites,({site,X,Z})=>{
    const r=Math.hypot(X+radius+.1,Z+radius+.1)
    return [site.x-r,site.z-r,site.x+r,site.z+r]
  })
  const getProps=spatialIndex(world.props.filter(p=>p.radius),p=>{
    const r=p.radius+radius+.1,h=p.halfLength??0
    return [p.x-r-h,p.z-r,p.x+r+h,p.z+r]
  })
  function propClear(x,z,margin=0) {
    return getProps(x,z).every(p=>Math.hypot(x-Math.max(p.x-(p.halfLength??0),Math.min(p.x+(p.halfLength??0),x)),z-p.z)>=p.radius+radius+margin)
  }
  const strips=[]
  function strip({x,z,length,angle=0},width,weight,offset=0) {
    const c=Math.cos(angle),s=Math.sin(angle)
    strips.push({x:x-s*offset,z:z+c*offset,c,s,half:length/2,width:width/2,weight})
  }
  for(const v of world.villages) {
    for(const r of v.roads) {
      strip(r,roadWidth,1.2)
      for(const side of [-1,1]) strip(r,sidewalkWidth,.65,side*(roadWidth+sidewalkWidth)/2)
    }
    for(const path of v.paths) strip(path,path.width??1.55,.65)
  }
  for(const {points} of world.dirtPaths) for(let i=1;i<points.length;i++) {
    const [x,z]=points[i-1],[u,v]=points[i]
    strip({x:(x+u)/2,z:(z+v)/2,length:distance([x,z],[u,v]),angle:Math.atan2(v-z,u-x)},dirtPathWidth,.65)
  }
  const getStrips=spatialIndex(strips,r=>{
    const x=Math.abs(r.c)*r.half+Math.abs(r.s)*r.width+1,z=Math.abs(r.s)*r.half+Math.abs(r.c)*r.width+1
    return [r.x-x,r.z-z,r.x+x,r.z+z]
  })
  function check([x,z]) {
    if(Math.max(Math.abs(x),Math.abs(z))>edge-1||!propClear(x,z,.08)) return null
    for(const {site,X,Z} of getSites(x,z)) {
      const p=localPoint(site,x,z)
      if(Math.abs(p.x)<X+radius+.08&&Math.abs(p.z)<Z+radius+.08) return null
      if(siteBlocked(site,p.x,p.z,.0625,undefined,radius+.08)) return null
    }
    const y=ground(world.heights,x,z)
    if(y<=ground(world.levels,x,z)+.025) return null
    return y
  }
  function cost([x,z]) {
    let min=3.5
    for(const r of getStrips(x,z)) {
      const dx=x-r.x,dz=z-r.z
      if(Math.abs(dx*r.c+dz*r.s)<=r.half+.3&&Math.abs(-dx*r.s+dz*r.c)<=r.width+.15)
        min=Math.min(min,r.weight)
    }
    return min
  }
  const result={check,cost,propClear}
  worldCache.set(world,result)
  return result
}

function outdoorRoute(world,start,end,sameVillage) {
  const {check,cost}=outdoorQueries(world)
  const a=xz(start),b=xz(end),d=distance(a,b)
  // Keep an economical grid local to the trip, widening only when the
  // first corridor is blocked. No 0.35m grid over the entire island.
  for(const [spacing,margin] of sameVillage?[[.75,16],[1.2,30]]:d<100?[[1,22],[1.6,55]]:[[2,45],[2.5,90]]) {
    const bounds=[Math.max(-edge+1,Math.min(a[0],b[0])-margin),Math.max(-edge+1,Math.min(a[1],b[1])-margin),
      Math.min(edge-1,Math.max(a[0],b[0])+margin),Math.min(edge-1,Math.max(a[1],b[1])+margin)]
    const points=gridRoute(a,b,{bounds,spacing,check,cost,minimum:.65})
    if(points) {
      // Keep bends (including sidewalk crossings) and exact connectors.
      return points.filter((p,i)=>!i||i===points.length-1||Math.abs(
        (p[0]-points[i-1][0])*(points[i+1][1]-p[1])-(p[1]-points[i-1][1])*(points[i+1][0]-p[0]))>1e-6)
        .map(([x,z])=>({x,y:ground(world.heights,x,z),z,outdoor:true}))
    }
  }
}

export function planPubTrip(world) {
  const pairs=world.apartments.flatMap(home=>world.pubs.map(pub=>({home,pub,
    same:home.village!==undefined&&home.village===pub.village,d:Math.hypot(home.x-pub.x,home.z-pub.z)})))
    .sort((a,b)=>Number(b.same)-Number(a.same)||a.d-b.d)
  for(const {home,pub,same} of pairs.slice(0,8)) {
    const unit=apartmentUnits.at(-1)
    const homeId=apartmentResidenceId(home,unit.index)
    const resident=world.population.npcs.find(n=>n.home?.id===homeId)
      ?? world.population.npcs.find(n=>n.species==='human'&&n.gender==='male'&&!n.job)
      ?? world.population.npcs.find(n=>n.species==='human'&&!n.job)
      ?? world.population.npcs.find(n=>n.species==='human'&&n.gender==='male')
      ?? world.population.npcs.find(n=>n.species==='human')
    if(!resident) return
    const exit=apartmentExit(home,unit),entry=pubEntry(pub)
    if(!exit||!entry) continue
    const outside=outdoorRoute(world,exit.at(-1),entry.route[0],same)
    if(!outside) continue
    const route=[...exit,...outside.slice(1),...entry.route.slice(1)]
    const homeAddress=home.address+' · Unit '+unit.number
    // Assign only this demonstration resident to the chosen free unit;
    // preserve stable identity, capacity and all other population records.
    if(resident.job && world.population.jobs.find(j=>j.id===resident.job.id)?.village!==(home.village??null)) resident.job=null
    resident.home={id:homeId,slot:0}
    return {id:resident.id,name:resident.name,model:resident.model,homeId,homeAddress,pubAddress:pub.address,
      homeSite:{x:home.x,y:home.y,z:home.z,id:home.id},pubSite:{x:pub.x,y:pub.y,z:pub.z,id:pub.id},
      route,seat:entry.seat}
  }
}

// Short, same-storey detours for interaction targets. Use the current door
// poses, not the static demo route's assumed door configuration. This
// intentionally does not plan across floors or through neighbouring buildings.
export function localWalkRoute(world,p,end,openDoors) {
  const site=siteAt(world,p.x,p.z)
  if(!site||siteAt(world,end.x,end.z)!==site||Math.abs(end.y-p.y)>.2) return
  const floor=p.y-site.y,start=localPoint(site,p.x,p.z),goal=localPoint(site,end.x,end.z)
  const a=xz(start),b=xz(goal),plan=lowRiseDesigns[site.type]?.plan
  const check=([x,z])=>{
    if(plan&&(Math.abs(x)>=plan.width/2||Math.abs(z)>=plan.depth/2)) return null
    const pos=worldPoint(site,x,floor,z)
    if(siteAt(world,pos.x,pos.z)!==site) return null
    const y=walkingHeight(site,x,z,floor)
    return Math.abs(y-floor)>.08||siteBlocked(site,x,z,y,openDoors,radius+.025)?null:y
  }
  const margin=3
  const points=gridRoute(a,b,{bounds:[Math.min(a[0],b[0])-margin,Math.min(a[1],b[1])-margin,
    Math.max(a[0],b[0])+margin,Math.max(a[1],b[1])+margin],spacing:.35,check,straight:true})
  if(!points) return
  const route=[]
  for(let i=0;i<points.length-1;) {
    let j=points.length-1
    while(j>i+1&&!segment(points[i],points[j],check)) j--
    const [x,z]=points[j]
    route.push(worldPoint(site,x,check(points[j]),z));i=j
  }
  return route.length?route:[end]
}

// Choose the nearest unoccupied seat with a reachable standing approach.
// Occupancy is checked again by the authoritative action on arrival.
export const seatSearchRadius=8
export function planNearbySeat(world,p,openDoors,occupied,range=seatSearchRadius) {
  const site=siteAt(world,p.x,p.z)
  if(!site) return
  const candidates=[]
  for(const object of siteInteractions(site)) for(const slot of object.slots) {
    if(!slot.actions.includes('sit')||occupied(object.id,slot.id)) continue
    const d=Math.hypot(slot.anchor[0]-p.x,slot.anchor[2]-p.z)
    if(d>range||!slot.approaches.some(a=>Math.abs(a[1]-p.y)<=.2)) continue
    candidates.push({object,slot,d})
  }
  candidates.sort((a,b)=>a.d-b.d)
  for(const {object,slot} of candidates) {
    let best,length=Infinity
    for(const [x,y,z] of slot.approaches) {
      if(!nearbyInteraction(world,{...p,x,y,z},object.id,slot.id,openDoors)) continue
      const route=localWalkRoute(world,p,{x,y,z},openDoors)
      if(!route) continue
      const cost=route.reduce((sum,q,i)=>{
        const last=i?route[i-1]:p
        return sum+Math.hypot(q.x-last.x,q.z-last.z)
      },0)
      if(cost<length) {best=route;length=cost}
    }
    if(best) return {seat:{target:object.id,slot:slot.id},route:best,index:0}
  }
}

// Advance only along the validated route, referencing the same collision,
// terrain and stair elevation as players. A moving door can block movement.
export function navigationStep(world,p,target,amount,openDoors) {
  const dx=target.x-p.x,dz=target.z-p.z,length=Math.hypot(dx,dz)
  if(length<1e-6) return true
  const t=Math.min(1,amount/length),x=p.x+dx*t,z=p.z+dz*t,expected=p.y+(target.y-p.y)*t
  let y=ground(world.heights,x,z)
  const site=siteAt(world,x,z)
  if(site) {
    const q=localPoint(site,x,z)
    if(siteBlocked(site,q.x,q.z,expected-site.y,openDoors,radius)) return false
    y+=walkingHeight(site,q.x,q.z,expected-site.y)
  }
  if(!outdoorQueries(world).propClear(x,z)||ground(world.heights,x,z)<ground(world.levels,x,z)-.01||Math.abs(y-p.y)>.45) return false
  Object.assign(p,{x,y,z,yaw:Math.atan2(-dx,-dz),grounded:true,vy:0,supportY:y})
  return t===1
}
