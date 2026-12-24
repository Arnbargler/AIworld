import { diningRestaurantTypes } from './client/assets/buildings/restaurant-specs.js'
import { apartmentVariantTypes } from './client/assets/buildings/apartment-specs.js'
// Server-only route planner. Fine, design-local indoor grids; coarse
// outdoor search biased toward the generated paths and sidewalks.
import { ground,edge } from './client/ground.js'
import { localPoint,siteAt,siteRouteBlocked as siteBlocked,walkingHeight,doorId,siteInteractions,furnitureId,insideBuilding } from './client/buildings.js'
import { apartmentUnits,apartmentResidenceId,apartmentDoors,stairs,slab,rise,core,halfWidth,halfDepth } from './client/assets/buildings/apartments.js'
import { residentHomes } from './resident-homes.js'
import { npcRandom,crossingPolicy } from './npc-personality.js'
import { bungalow,bungalowPlan } from './client/assets/buildings/bungalow.js'
import { apartments2Units,apartments2StairRoutes } from './client/assets/buildings/apartments2.js'
import { hospitalStairRoutes } from './client/assets/buildings/hospital.js'
import { prison,prisonLift } from './client/assets/buildings/prison.js'
import { mediumHouse1StairRoute } from './client/assets/buildings/medium-house1.js'
import { pub } from './client/assets/buildings/pub.js'
import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
import { lowRiseDesigns } from './client/assets/buildings/low-rise-designs.js'
import { roadWidth,sidewalkWidth,dirtPathWidth } from './client/settings.js'
import { inRoadPolygon } from './client/road-corners.js'
import { buildingSites } from './addresses.js'
import { nearbyInteraction } from './client/assets/buildings/interaction-runtime.js'
import { removeStraightPoints,smoothOutdoorPath } from './route-smoothing.js'
import { vehicleContains } from './vehicle-footprint.js'
import { waitingEdge } from './crosswalks.js'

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
function segment(a,b,check,spacing=.06) {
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
  const valid=new Map(),weights=new Map()
  const weight=id=>{
    if(!weights.has(id))weights.set(id,cost(position(id)))
    return weights.get(id)
  }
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
      // A losing relaxation cannot alter the result. Do the inexpensive
      // score comparison before the costly swept collision test.
      const value=scores.get(id)+distance(p,q)*(weight(id)+weight(k))/2
      if(value>=(scores.get(k)??Infinity)||!clear(p,q)) continue
      scores.set(k,value);prev.set(k,id)
      queue.push([value+distance(q,end)*minimum,k])
    }
  }
}
const localCache=new Map()
function indoor(type,level,start,end,building) {
  const apt=type==='apartments1',site={type,id:0,x:0,y:0,z:0,turn:0}
  const jail=type==='prison',design=lowRiseDesigns[type],plan=jail?{width:32,depth:24}:design?.plan??bungalowPlan
  const y=jail?prisonLift:apt?slab+level*rise:design?.storeys?.floorY(level*plan.height+.0625)??.0625
  const reservations=(building?.amenities??[]).filter(a=>a.slots&&Math.abs(a.y-y)<.22).map(a=>a.slots)
  const key=JSON.stringify([type,level,reservations,...start.map(v=>Math.round(v*1e6)),...end.map(v=>Math.round(v*1e6))])
  if(localCache.has(key)) return localCache.get(key)
  site.amenities=reservations.map(slots=>({slots,y:slots[0].y}))
  const hinges=jail?prison.doors:apt?apartmentDoors:design?.model.doors??bungalow.doors
  const open=new Set(hinges.map((_,i)=>doorId(site,i)))
  const X=apt?halfWidth:plan.width/2,Z=apt?halfDepth:plan.depth/2
  const check=([x,z])=>{
    if(Math.abs(x)>X-.02||Math.abs(z)>Z+1.2) return null
    if((jail&&Math.abs(z)>Z)||design?.storeys?.contains?.(x,z,y)===false) return null
    if(z>Z&&Math.abs(x-(hinges[0].x+hinges[0].width/2))>.65) return null
    if(apt&&Math.abs(x)<core&&z<0 || design?.storeys?.isStair?.(x,z)) return null
    return siteBlocked(site,x,z,y,open,radius+.025)||siteBlocked(site,x,z,y,undefined,radius+.025)?null:jail?walkingHeight(site,x,z,y):y
  }
  let points=gridRoute(start,end,{bounds:[-X,-Z,X,Z+1.2],spacing:.25,check,straight:true})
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
  return throughDoorAt(route,site,index,[x,afterZ],y)
}
function throughDoorAt(route,site,index,[x,afterZ],y) {
  const before=localPoint(site,route.at(-1).x,route.at(-1).z)
  const hinges=site.type==='apartments1'?apartmentDoors:lowRiseDesigns[site.type]?.model.doors??bungalow.doors
  const open=new Set(hinges.map((_,i)=>doorId(site,i)))
  if(!segment([before.x,before.z],[x,afterZ],([u,v])=>
    siteBlocked(site,u,v,y,open,radius+.05)?null:y)) return false
  route.push({...worldPoint(site,x,y,afterZ),door:doorId(site,index)})
  return true
}

function apartmentExit(site,unit,start=[unit.side*6.85,1.8]) {
  const route=[],y=level=>slab+level*rise,side=unit.side
  const unitDoor=apartmentDoors.findIndex(d=>d.level===unit.level&&!d.slide&&Math.sign(d.x+d.width/2)===side)
  const opening=apartmentDoors[unitDoor],center=opening.x+opening.width/2
  const inside=[center,opening.z-.85],outside=[center,opening.z+.85]
  if(!appendPath(route,site,indoor('apartments1',unit.level,start,inside,site),y(unit.level))) return
  if(!throughDoor(route,site,unitDoor,inside[0],outside[1],y(unit.level))) return
  let at=outside
  // Descend each authored switchback route in reverse, connecting the
  // landing to the next staircase through the real lobby grid.
  for(let floor=unit.level;floor>0;floor--) {
    const flight=stairs.routes[floor-1],top=flight.at(-1)
    if(!appendPath(route,site,indoor('apartments1',floor,at,[top[0],top[2]],site),y(floor))) return
    for(const [x,h,z] of [...flight].reverse().slice(1))
      route.push({...worldPoint(site,x,slab+h,z),stair:true})
    at=[flight[0][0],flight[0][2]]
  }
  const entrance=apartmentDoors[0],entryX=entrance.x+entrance.width/2
  if(!appendPath(route,site,indoor('apartments1',0,at,[entryX,entrance.z-.85],site),y(0))) return
  if(!throughDoor(route,site,0,entryX,entrance.z+.85,y(0))) return
  route.push(worldPoint(site,entryX,0,entrance.z+1.2))
  return route
}
function apartment2Exit(site,unit,start) {
  if(!unit) return
  const type=site.type,design=lowRiseDesigns[type],model=design.model,route=[],y=level=>design.storeys.floorY(level*design.plan.height+.0625)
  const flights=design.stairRoutes??apartments2StairRoutes
  const index=model.doors.findIndex((d,i)=>i>0&&d.level===unit.level)
  const opening=model.doors[index],center=opening.z+opening.width/2
  const inside=[opening.x+.85,center],outside=[opening.x-.85,center]
  if(!appendPath(route,site,indoor(type,unit.level,start,inside,site),y(unit.level)) ||
    !throughDoorAt(route,site,index,outside,y(unit.level))) return
  let at=outside
  for(let floor=unit.level;floor>0;floor--) {
    const flight=flights[floor-1],top=flight.at(-1)
    if(!appendPath(route,site,indoor(type,floor,at,[top[0],top[2]],site),y(floor))) return
    for(const [x,h,z] of [...flight].reverse().slice(1)) route.push({...worldPoint(site,x,h,z),stair:true})
    at=[flight[0][0],flight[0][2]]
  }
  const entry=model.doors[0],x=entry.x+entry.width/2,z=entry.z
  if(!appendPath(route,site,indoor(type,0,at,[x,z-.85],site),y(0)) ||
    !throughDoor(route,site,0,x,z+.85,y(0))) return
  route.push(worldPoint(site,x,0,z+1.2))
  return route
}
const diningSeatModels=new Set(['diningBooth','diningChair'])
function diningEntry(site) {
  const entrance=lowRiseDesigns[site.type]?.model.doors[0]??pub.doors[0],x=entrance.x+entrance.width/2,z=entrance.z
  const route=[worldPoint(site,x,0,z+.95),worldPoint(site,x,.0625,z+.85)]
  if(!throughDoor(route,site,0,x,z-.85,.0625)) return
  for(const object of siteInteractions(site)) for(const slot of object.slots) {
    if(!diningSeatModels.has(object.model)||!slot.actions.includes('sit')) continue
    for(const approach of slot.approaches) {
      const q=localPoint(site,approach[0],approach[2])
      const points=indoor(site.type??'pub',0,[x,z-.85],[q.x,q.z],site)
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
  function strip({x,z,length,angle=0,startMiter=0,endMiter=0},width,weight,offset=0,crossing=false) {
    const c=Math.cos(angle),s=Math.sin(angle)
    strips.push({x:x-s*offset,z:z+c*offset,c,s,half:length/2,width:width/2,weight,offset,startMiter,endMiter,crossing})
  }
  for(const v of world.villages) {
    for(const r of v.roads) {
      strip(r,roadWidth,1.2)
      for(const side of [-1,1]) strip(r,sidewalkWidth,.65,side*(roadWidth+sidewalkWidth)/2)
    }
    for(const path of v.paths) strip(path,path.width??1.55,.65)
    for(const c of v.crosswalks??[])strip({...c,angle:c.angle+Math.PI/2,length:2*waitingEdge},c.depth,.65,0,true)
  }
  for(const {points} of world.dirtPaths) for(let i=1;i<points.length;i++) {
    const [x,z]=points[i-1],[u,v]=points[i]
    strip({x:(x+u)/2,z:(z+v)/2,length:distance([x,z],[u,v]),angle:Math.atan2(v-z,u-x)},dirtPathWidth,.65)
  }
  const getStrips=spatialIndex(strips,r=>{
    const half=r.half+Math.max(Math.abs(r.startMiter),Math.abs(r.endMiter))*(Math.abs(r.offset)+r.width)
    const x=Math.abs(r.c)*half+Math.abs(r.s)*r.width+1,z=Math.abs(r.s)*half+Math.abs(r.c)*r.width+1
    return [r.x-x,r.z-z,r.x+x,r.z+z]
  })
  const getJoins=spatialIndex(world.villages.flatMap(v=>v.roadJoins??[]),j=>[
    Math.min(...j.outer.map(p=>p[0])),Math.min(...j.outer.map(p=>p[1])),
    Math.max(...j.outer.map(p=>p[0])),Math.max(...j.outer.map(p=>p[1]))])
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
  // A* still uses its tolerant grid weights. Smoothing compares exposure
  // using actual strip widths, so the shortcut cannot turn a sidewalk
  // route into a lawn or road crossing.
  const marked=world.villages.some(v=>v.crosswalks?.length)
  function surfaceCost([x,z],lengthPad,widthPad,jaywalk=false) {
    let min=3.5,asphalt=false,crossing=false
    for(const r of getStrips(x,z)) {
      const dx=x-r.x,dz=z-r.z
      const along=dx*r.c+dz*r.s,across=-dx*r.s+dz*r.c,side=across+r.offset
      if(along>=-r.half+side*r.startMiter-lengthPad&&along<=r.half+side*r.endMiter+lengthPad&&
        Math.abs(across)<=r.width+widthPad) {
        min=Math.min(min,r.weight)
        if(r.crossing)crossing=true
        if(r.weight===1.2&&Math.abs(across)<=r.width&&along>=-r.half+side*r.startMiter&&along<=r.half+side*r.endMiter)asphalt=true
      }
    }
    for(const j of getJoins(x,z)){
      if(inRoadPolygon([x,z],j.asphalt)){
        asphalt=true
        if(!crossing)return marked&&!jaywalk?5:1.2
      }else if(inRoadPolygon([x,z],j.outer))min=Math.min(min,.65)
    }
    // When markings exist, asphalt wins over nominal sidewalk strips at
    // junctions (the renderer clips those sidewalk strips). Unmarked
    // pavement is traversable, but the law-abiding search prefers stripes.
    if(marked&&asphalt&&!crossing)return jaywalk?1.2:5
    return min
  }
  const cost=(p,jaywalk)=>surfaceCost(p,.3,.15,jaywalk)
  const surface=p=>{const weight=surfaceCost(p,0,0,true);return weight===.65?0:weight===1.2?1:2}
  const result={check,cost,surface,propClear}
  worldCache.set(world,result)
  return result
}

// The outdoor geometry is static for an island revision. Reuse exact
// ordered endpoint pairs across generation, leisure, admissions, commands
// and pets, including genuine no-path results. Never cache live door poses
// or approximate endpoints; keep the shared cache bounded by route count.
const outdoorCaches=new WeakMap(),outdoorCacheLimit=2048
function outdoorCache(world) {
  if(!outdoorCaches.has(world))outdoorCaches.set(world,{routes:new Map(),hits:0,misses:0,noRouteHits:0})
  return outdoorCaches.get(world)
}
export function outdoorRouteStats(world) {
  const {routes,hits,misses,noRouteHits}=outdoorCache(world)
  return {entries:routes.size,hits,misses,noRouteHits}
}
export function outdoorRoute(world,start,end,sameVillage,{smooth=true,jaywalk=false}={}) {
  const cache=outdoorCache(world),key=JSON.stringify([start.x,start.z,end.x,end.z,!!sameVillage,!!smooth,!!jaywalk])
  if(cache.routes.has(key)) {
    const route=cache.routes.get(key)
    cache.routes.delete(key);cache.routes.set(key,route)
    cache.hits++
    if(!route)cache.noRouteHits++
    return route
  }
  cache.misses++
  const route=searchOutdoorRoute(world,start,end,sameVillage,smooth,jaywalk)
  cache.routes.set(key,route)
  if(cache.routes.size>outdoorCacheLimit)cache.routes.delete(cache.routes.keys().next().value)
  return route
}
function searchOutdoorRoute(world,start,end,sameVillage,smooth,jaywalk) {
  const {check,cost,surface}=outdoorQueries(world)
  const a=xz(start),b=xz(end),d=distance(a,b)
  // Keep an economical grid local to the trip, widening only when the
  // first corridor is blocked. No 0.35m grid over the entire island.
  // A single city can now span most of the island, with long routes
  // around open blocks. If its fine-grid search exhausts the budget,
  // reuse the wider/coarser long-distance search rather than fail.
  const longSearch=[[2,45],[2.5,90]]
  const attempts=sameVillage?[[.75,16],[1.2,30],...(d>=200?longSearch:[])]:d<100?[[1,22],[1.6,55]]:longSearch
  for(const [spacing,margin] of attempts) {
    const bounds=[Math.max(-edge+1,Math.min(a[0],b[0])-margin),Math.max(-edge+1,Math.min(a[1],b[1])-margin),
      Math.min(edge-1,Math.max(a[0],b[0])+margin),Math.min(edge-1,Math.max(a[1],b[1])+margin)]
    const points=gridRoute(a,b,{bounds,spacing,check,cost:p=>cost(p,jaywalk),minimum:.65})
    if(points) {
      // Simplify only the outdoor span. Door, stairs, furniture endpoints
      // and the separately smoothed same-storey indoor paths are untouched.
      const path=smooth?smoothOutdoorPath(points,{clear:(a,b)=>segment(a,b,check),
        surface,maxDeviation:Math.max(.9,spacing*.9)}):removeStraightPoints(points)
      return path.map(([x,z])=>({x,y:ground(world.heights,x,z),z,outdoor:true,...(jaywalk&&{jaywalk:true})}))
    }
  }
}

// New free-time walks choose a real sidewalk or path near a fresh seeded
// direction. On rural terrain, use a legal dry point instead. The worker
// tries a small bounded list, never an arbitrary per-tick search.
export function wanderCandidates(world,start,angle,reach) {
  const {check}=outdoorQueries(world),points=[]
  if(reach<30)return points
  const limit=Math.min(150,reach)
  for(let i=0;i<3;i++) {
    const a=angle+i*2.39996,target={x:start.x+Math.cos(a)*limit,z:start.z+Math.sin(a)*limit}
    let best,bestDistance=Infinity
    for(const v of world.villages)for(const r of v.roads) {
      const c=Math.cos(r.angle),s=Math.sin(r.angle)
      const along=Math.max(-r.length/2+.2,Math.min(r.length/2-.2,(target.x-r.x)*c+(target.z-r.z)*s))
      for(const side of [-1,1]) {
        const x=r.x+c*along-s*side*(roadWidth+sidewalkWidth)/2,z=r.z+s*along+c*side*(roadWidth+sidewalkWidth)/2
        const d=Math.hypot(x-start.x,z-start.z),score=Math.hypot(x-target.x,z-target.z)
        if(d<30||d>limit+.001||score>Math.max(16,limit*.5)||score>=bestDistance)continue
        const y=check([x,z])
        if(y!==null){best={x,y,z};bestDistance=score}
      }
    }
    if(best)points.push(best)
    else {
      const y=check([target.x,target.z])
      if(y!==null)points.push({...target,y})
    }
  }
  return points
}

// Every outbound route starts at the assigned bed's foot. No resident is
// moved to a different house just to create a demonstration route.
export function homeExit({site,home,foot}) {
  const q=localPoint(site,foot.x,foot.z),start=[q.x,q.z].map(v=>Math.round(v*1e6)/1e6)
  if(site.type==='apartments2'||apartmentVariantTypes.includes(site.type)) return apartment2Exit(site,(lowRiseDesigns[site.type].units??apartments2Units).find(u=>u.number===home.unit),start)
  if(site.type==='apartments1') return apartmentExit(site,apartmentUnits.find(u=>u.number===home.unit),start)
  const type=site.type??'bungalow',route=[],hinges=lowRiseDesigns[type]?.model.doors??bungalow.doors
  let at=start
  if(type==='mediumHouse1') {
    // Each upper bedroom has its own door; choose it from the assigned
    // bed's local foot position rather than assuming the west bedroom.
    const bedroom=hinges.findIndex(d=>d.floorY>0&&Math.sign(d.x+d.width/2)===Math.sign(at[0]))
    if(bedroom<0) return
    const door=hinges[bedroom],x=door.x+door.width/2,y=door.floorY
    if(!appendPath(route,site,indoor(type,1,at,[x,door.z-.85],site),y) ||
        !throughDoor(route,site,bedroom,x,door.z+.85,y)) return
    const flight=mediumHouse1StairRoute,top=flight.at(-1)
    if(!appendPath(route,site,indoor(type,1,[x,door.z+.85],[top[0],top[2]],site),y)) return
    for(const [x,h,z] of [...flight].reverse().slice(1)) route.push({...worldPoint(site,x,h,z),stair:true})
    at=[flight[0][0],flight[0][2]]
  }
  const design=lowRiseDesigns[type]
  if(design?.stairRoutes && home.unit==null) {
    const level=design.storeys.levelAt(foot.y-site.y)
    for(let floor=level;floor>0;floor--) {
      const flight=design.stairRoutes[floor-1],top=flight.at(-1)
      if(!appendPath(route,site,indoor(type,floor,at,[top[0],top[2]],site),top[1])) return
      for(const [x,h,z] of [...flight].reverse().slice(1)) route.push({...worldPoint(site,x,h,z),stair:true})
      at=[flight[0][0],flight[0][2]]
    }
  }
  const door=hinges[0],x=door.x+door.width/2,z=door.z
  if(!appendPath(route,site,indoor(type,0,at,[x,z-.85],site),.0625) ||
      !throughDoor(route,site,0,x,z+.85,.0625)) return
  const p=worldPoint(site,x,0,z+1.2)
  route.push(p)
  return route
}

function planInfo(resident,route,destination,activity,extra={}) {
  const {record,home,site}=resident
  return {id:record.id,name:record.name,model:record.model,homeId:home.id,homeAddress:home.address,
    homeSite:{x:site.x,y:site.y,z:site.z,id:site.id},destinationAddress:destination.address,
    destinationSite:{x:destination.x,y:destination.y,z:destination.z,id:destination.id},
    activity,bed:record.home.bed,route,...extra}
}
// Indoor workplace routes use a small graph of real door approaches and
// authored stair flights, with collision-checked same-floor A* connectors.
// Closed doors are never treated as empty space in a connector.
const workFloor=(site,y)=>lowRiseDesigns[site.type]?.storeys?.levelAt(y-site.y)??0
const workY=(site,x,z,level)=>site.type==='prison'?walkingHeight(site,x,z,prisonLift):
  lowRiseDesigns[site.type]?.storeys?.floorY(level*lowRiseDesigns[site.type].plan.height+.0625)??.0625
const workPoint=(site,point)=>({x:point[0],y:point[1],z:point[2]})
const reverseRoute=route=>[...route].reverse().map((p,i)=>{
  const q={...p};delete q.door
  if(i&&route[route.length-i].door!==undefined) q.door=route[route.length-i].door
  return q
})
const lengthOf=route=>route.slice(1).reduce((n,p,i)=>n+Math.hypot(p.x-route[i].x,p.y-route[i].y,p.z-route[i].z),0)

export function workplaceRoute(site,start,end,{stairsOnly=false}={}) {
  if(lowRiseDesigns[site.type]?.plan.outdoor) return parkRoute(site,start,end)
  const type=site.type,design=lowRiseDesigns[type],doors=design?.model.doors??(type==='prison'?prison.doors:[])
  // A virtual cabin is an explicit reversible edge, not a walking
  // segment. Only the elevator controller may execute that vertical leg.
  if(design?.elevator&&!stairsOnly) {
    const from=workFloor(site,start.y),to=workFloor(site,end.y),lift=design.elevator
    if(from!==to) {
      const a=localPoint(site,start.x,start.z),b=localPoint(site,end.x,end.z)
      const approach=[lift.x,lift.approachZ],first=indoor(type,from,[a.x,a.z],approach,site),
        last=indoor(type,to,approach,[b.x,b.z],site)
      if(first&&last) {
        const points=(path,level)=>path.map(([x,z])=>worldPoint(site,x,workY(site,x,z,level),z))
        const before=points(first,from),after=points(last,to),id=type+'/'+site.id
        before[before.length-1].elevator=id;after[0].elevator=id
        return [...before,...after]
      }
    }
  }
  const nodes=[start,end],edges=new Map()
  const link=(i,j,route)=>{edges.set(i+':'+j,route);edges.set(j+':'+i,reverseRoute(route))}
  // Only interior doors; exterior openings are handled by the entry provider.
  const indices=type==='hospital'?[1,2,4,5,6,7,8,9]:type==='policeStation'?[1]:[]
  for(const i of indices) {
    const d=doors[i],y=d.floorY??.0625
    const c=Math.cos((d.turn??0)*Math.PI/2),s=Math.sin((d.turn??0)*Math.PI/2)
    const portal=side=>worldPoint(site,d.x+c*d.width/2+s*side*.85,y,d.z-s*d.width/2+c*side*.85)
    const p=portal(-1),q=portal(1),a=localPoint(site,p.x,p.z),b=localPoint(site,q.x,q.z)
    if(!segment([a.x,a.z],[b.x,b.z],([x,z])=>siteBlocked(site,x,z,y,new Set([doorId(site,i)]),radius+.035)?null:y)) continue
    const n=nodes.length;nodes.push(p,q);link(n,n+1,[p,{...q,door:doorId(site,i)}])
  }
  for(const flight of (type==='hospital'?hospitalStairRoutes:design?.stairRoutes??[])) {
    const path=flight.map(([x,y,z])=>({...worldPoint(site,x,y,z),stair:true}))
    const n=nodes.length;nodes.push(path[0],path.at(-1));link(n,n+1,path)
  }
  const connector=(a,b)=>{
    const p=nodes[a],q=nodes[b],level=workFloor(site,p.y)
    if(level!==workFloor(site,q.y)) return
    const u=localPoint(site,p.x,p.z),v=localPoint(site,q.x,q.z)
    const points=indoor(type,level,[u.x,u.z],[v.x,v.z],site)
    if(points) return points.map(([x,z])=>worldPoint(site,x,workY(site,x,z,level),z))
  }
  // Try direct path first; most shops/classrooms need no portal graph.
  const direct=connector(0,1)
  if(direct) return direct
  const cost=new Map([[0,0]]),previous=new Map(),visited=new Set()
  while(true) {
    const candidate=[...cost].filter(([n])=>!visited.has(n)).sort((a,b)=>a[1]-b[1])[0]
    if(!candidate) return
    const [i,d]=candidate
    if(i===1) {
      const chunks=[]
      for(let n=1;n!==0;) {const step=previous.get(n);chunks.unshift(step.route);n=step.from}
      return chunks.flatMap((route,j)=>j?route.slice(1):route)
    }
    visited.add(i)
    for(let j=0;j<nodes.length;j++) {
      if(i===j||visited.has(j)) continue
      const id=i+':'+j
      if(!edges.has(id)) {const path=connector(i,j);if(path)link(i,j,path);else edges.set(id,null)}
      const route=edges.get(id)
      if(!route) continue
      const distance=d+lengthOf(route)
      if(distance>=(cost.get(j)??Infinity)) continue
      cost.set(j,distance);previous.set(j,{from:i,route})
    }
  }
}

// Route from the exterior front approach to an installed interaction point.
// Preserves door and stair markers for any facility, not just employees.
export function buildingEntry(site,point) {
  const plan=lowRiseDesigns[site.type]?.plan
  if(plan?.outdoor) {
    const front=plan.depth/2
    const path=parkRoute(site,worldPoint(site,0,.0625,front-.1),point)
    if(path) return [site.type==='busStop'&&site.boarding?{x:site.boarding.x,y:site.boarding.y,z:site.boarding.z}:worldPoint(site,0,0,front+1.2),...path]
    return
  }
  const door=site.type==='prison'?prison.doors[0]:lowRiseDesigns[site.type]?.model.doors[0]
  if(!door||door.turn) return
  const x=door.x+door.width/2,z=door.z,y=site.type==='prison'?prisonLift:.0625
  const outside=worldPoint(site,x,0,z+1.2),inside=worldPoint(site,x,y,z-.85)
  const before=worldPoint(site,x,site.type==='prison'?0:y,z+.85)
  const open=new Set([doorId(site,0)])
  if(!segment([x,z+.85],[x,z-.85],([u,v])=>siteBlocked(site,u,v,y,open,radius+.05)?null:y)) return
  const path=workplaceRoute(site,inside,point)
  if(path) return [outside,before,{...inside,door:doorId(site,0)},...path.slice(1)]
}

// Clinical stops share the existing static indoor planner; no pathfinding
// is triggered by a patient arriving in (or leaving) a ward at runtime.
function clinicalStop(site,objects,rule,cart,bedId,point) {
  if(!rule||!bedId)return
  const bed=objects.find(o=>o.id===site.type+'/'+site.id+'/'+bedId),slot=bed?.slots[0]
  if(!slot)return
  const stop={cart:cart.id,bed:bed.id,slot:slot.id,cartAnchor:cart.slots[0].anchor}
  if(rule.examinePatients) {
    // Prefer a bedside approach over the foot of the bed.
    const [x,,z]=slot.anchor,[fx,,fz]=slot.facing
    const approaches=[...slot.approaches].sort((a,b)=>
      Math.abs((a[0]-x)*fx+(a[2]-z)*fz)-Math.abs((b[0]-x)*fx+(b[2]-z)*fz))
    for(const p of approaches) {
      const route=workplaceRoute(site,point,workPoint(site,p))
      if(route?.length>1) return {...stop,patientAnchor:slot.anchor,patientRoute:route}
    }
  }
  return stop
}

const workPlans=new WeakMap()
export function workplaceStation(site,role,index) {
  if(!workPlans.has(site)) workPlans.set(site,new Map())
  const cache=workPlans.get(site),key=role+':'+index
  if(cache.has(key)) return cache.get(key)
  const objects=siteInteractions(site),object=objects.find(o=>o.slots.some(s=>s.jobRole===role&&s.jobIndex===index))
  const slot=object?.slots.find(s=>s.jobRole===role&&s.jobIndex===index)
  if(!slot) return
  for(const approach of slot.approaches) {
    const point=workPoint(site,approach),entry=buildingEntry(site,point)
    if(!entry) continue
    let rounds
    if(slot.roundTo||slot.roundPoints?.length) {
      const stops=slot.roundPoints??(Array.isArray(slot.roundTo)?slot.roundTo:[slot.roundTo])
      rounds=[]
      let at=point
      for(const raw of [...stops,...(slot.roundExtras??[])]) {
        const extra=raw?.id?raw:null,stop=extra?.id??raw
        const target=typeof stop==='string'?objects.find(o=>o.id===site.type+'/'+site.id+'/'+stop):null
        const contact=Array.isArray(stop)?{approaches:[stop],anchor:[stop[0],stop[1]+1.1,stop[2]-.4]}:target?.slots[0]
        // Prefer the more distant cart approach for visiting staff, leaving the
        // primary contact for whoever owns that workstation.
        const approaches=contact?[...contact.approaches]:[]
        if(target?.model==='medicalCart') approaches.reverse()
        if(slot.roundApproachOffset&&approaches.length) {
          const offset=slot.roundApproachOffset%approaches.length
          approaches.push(...approaches.splice(0,offset))
        }
        let leg
        for(const p of approaches) {
          const dest=workPoint(site,p),route=workplaceRoute(site,at,dest)
          if(!route||route.length<2) continue
          const back=workplaceRoute(site,dest,point)
          if(back?.length>1) {
            const clinical=clinicalStop(site,objects,slot.clinical,target,slot.clinical?.roundBeds[stop],dest)
            leg={route,anchor:contact.anchor,back,...(clinical?{clinical}:{}),...(extra?{pose:extra.pose,label:extra.label}:{})};at=dest;break
          }
        }
        if(!leg) {if(extra)continue;break}
        rounds.push(leg)
      }
      if(rounds.filter(leg=>!leg.pose).length!==stops.length) continue
      rounds.push({route:rounds.at(-1).back,anchor:slot.anchor,base:true})
    }
    const clinical=clinicalStop(site,objects,slot.clinical,object,slot.clinical?.bed,point)
    const station={target:object.id,slot:slot.id,role,index,pose:slot.pose,point,...(clinical?{clinical}:{}),
      anchor:slot.anchor,facing:slot.facing,entry,...(slot.workPose?{workPose:slot.workPose}:{}),...(slot.roundSpeed?{roundSpeed:slot.roundSpeed}:{}),...(rounds?{rounds,...(slot.roundLabels?{roundLabels:slot.roundLabels}:{})}:{})}
    cache.set(key,station);return station
  }
  cache.set(key,null)
}
// Open air parks use their actual paved rectangles, not the indoor grid
// (no door to open). Cache each design-local route across all instances.
const parkPathCache=new Map(),parkTypes=Object.keys(lowRiseDesigns).filter(type=>lowRiseDesigns[type].plan.outdoor&&type!=='busStop')
const parkSeats=new WeakMap()
const onParkPath=(plan,x,z)=>plan.paths.some(([u,v,w,d])=>Math.abs(x-u)<=w/2+1e-6&&Math.abs(z-v)<=d/2+1e-6)
function parkRoute(site,start,end) {
  const {plan}=lowRiseDesigns[site.type]
  const a=localPoint(site,start.x,start.z),b=localPoint(site,end.x,end.z)
  const u=[a.x,a.z],v=[b.x,b.z],front=plan.depth/2
  const key=site.type+':'+[...u,...v].map(n=>Math.round(n*1e6)).join(',')
  if(!parkPathCache.has(key)) {
    const check=([x,z])=>onParkPath(plan,x,z)&&!siteBlocked(site,x,z,.0625,undefined,radius+.025)? .0625:null
    let points=gridRoute(u,v,{bounds:[-plan.width/2,-front,plan.width/2,front],spacing:.35,check,straight:true})
    if(points) {
      const smooth=[points[0]]
      for(let j=0;j<points.length-1;) {
        let k=points.length-1
        while(k>j+1&&!segment(points[j],points[k],check)) k--
        smooth.push(points[k]);j=k
      }
      points=smooth
    }
    parkPathCache.set(key,points)
  }
  return parkPathCache.get(key)?.map(([x,z])=>worldPoint(site,x,.0625,z))
}
export function parkEntry(site,index=0) {
  if(!lowRiseDesigns[site.type]?.plan.outdoor) return
  if(!parkSeats.has(site)) parkSeats.set(site,siteInteractions(site).flatMap(o=>o.slots.filter(s=>s.actions.includes('sit')&&s.approaches.length)
    .map(s=>({target:o.id,slot:s.id,approach:s.approaches[0]}))))
  const seats=parkSeats.get(site)
  if(!seats.length) return
  const seat=seats[index%seats.length],route=buildingEntry(site,workPoint(site,seat.approach))
  if(route) return {route,seat:{target:seat.target,slot:seat.slot},seats:seats.map(({target,slot})=>({target,slot}))}
}

// All public destinations share a provider catalogue. Adding a venue needs
// an entry route and its real activation-slot metadata; occupancy is evaluated only
// by the simulation on arrival.
export const mealDestinationProviders=[
  {key:'burgerWorlds',kind:'restaurant',preference:'visitRestaurant',entry:diningEntry},
  ...diningRestaurantTypes.map(key=>({key,kind:'restaurant',preference:'visitRestaurant',entry:diningEntry})),
  {key:'pubs',kind:'pub',preference:'visitPub',entry:diningEntry},
  ...parkTypes.map(type=>({key:lowRiseSites[type].key,kind:'park',preference:'visitPark',entry:parkEntry}))
]
// Exercise stations use the same installed interaction approaches as all
// furniture, with an entry route to a station and alternatives on arrival.
function activitySeatEntry(site,verb,model) {
  const stations=siteInteractions(site).filter(object=>!model||object.model===model).flatMap(object=>object.slots.filter(s=>s.actions.includes(verb)&&s.approaches.length)
    .map(slot=>({object,slot})))
  const seats=stations.map(({object,slot})=>({target:object.id,slot:slot.id}))
  for(const {object,slot} of stations) for(const approach of slot.approaches) {
    const route=buildingEntry(site,{x:approach[0],y:approach[1],z:approach[2]})
    if(route) return {route,seat:{target:object.id,slot:slot.id},seats}
  }
}
export const gymEntry=site=>activitySeatEntry(site,'exercise')
export const churchEntry=site=>activitySeatEntry(site,'sit','pew')
export const leisureDestinationProviders=[
  ...mealDestinationProviders,{key:'gyms',kind:'gym',preference:'visitGym',entry:gymEntry},
  {key:'churches',kind:'church',preference:'visitChurch',entry:churchEntry}
]
export const destinationId=site=>site.type+':'+site.id
// Positive familiarity weights keep every one of the three candidates
// eligible, even for the most habitual or adventurous resident.
export function familiarDestinationIndex(ids,draw,familiar,weight=1) {
  if(!ids.length) return -1
  const weights=ids.map(id=>id===familiar?weight:1)
  let sample=draw*weights.reduce((a,b)=>a+b,0)
  const index=weights.findIndex(w=>(sample-=w)<0)
  return index<0?ids.length-1:index
}
export function nearestDestinations(venues,origin) {
  return [...venues].sort((a,b)=>
    Math.hypot(a.site.x-origin.x,a.site.z-origin.z)-Math.hypot(b.site.x-origin.x,b.site.z-origin.z)).slice(0,3)
}
export function destinationEntries() {
  const entries=new Map()
  return venue=>{
    if(!entries.has(venue)) {
      const entry=venue.provider.entry(venue.site)
      const seats=entry?.seats??siteInteractions(venue.site).filter(o=>diningSeatModels.has(o.model))
        .flatMap(o=>o.slots.filter(s=>s.actions.includes('sit')).map(s=>({target:o.id,slot:s.id})))
      entries.set(venue,entry&&{...entry,seats})
    }
    return entries.get(venue)
  }
}

// This function lives in the route worker. Route geometry is cached by
// entrance pair, never by a resident's preference or last chosen venue.
export function leisurePlanner(world,residents,providers=leisureDestinationProviders) {
  const venues=providers.flatMap(provider=>(world[provider.key]??[]).map(site=>({site,provider})))
  const people=new Map(residents.map(r=>[r.record.id,r])),byVenue=new Map(venues.map(v=>[destinationId(v.site),v]))
  const entryFor=destinationEntries(),exits=new Map()
  function connect(start,origin,end,destination,record,draw) {
    const same=origin.village!==undefined&&origin.village===destination.village
    if(!same&&Math.hypot(origin.x-destination.x,origin.z-destination.z)>=160) return
    return outdoorRoute(world,start,end,same,crossingPolicy(world.seed,record,start,end,draw))
  }
  return ({residentId,activities,draw=0,from,fromEntrance=false,exclude=[],maxDistance=Infinity,familiar={},familiarWeight=1})=>{
    const resident=people.get(residentId),origin=from&&byVenue.get(from)
    if(!resident||(from&&!origin)) return null
    if(!exits.has(residentId)) exits.set(residentId,homeExit(resident)??null)
    const exit=exits.get(residentId),originEntry=origin&&entryFor(origin)
    if(!exit||(origin&&!originEntry)) return null
    const source=origin?.site??resident.site
    for(const activity of activities) {
      if(activity==='goForWalk') {
        // A stroll starts at home, not at a rejected indoor destination.
        if(origin)continue
        const start=exit.at(-1),reach=Math.min(30+draw*120,maxDistance/2-lengthOf(exit))
        for(const end of wanderCandidates(world,start,draw*Math.PI*2,reach)) {
          const outside=outdoorRoute(world,start,end,true,crossingPolicy(world.seed,resident.record,start,end,draw))
          if(!outside?.length||outside.length<2)continue
          const route=[...exit,...outside.slice(1)],length=lengthOf(route)
          if(length*2>maxDistance)continue
          return {activity,kind:'wander',address:'Around town',route,homeRoute:route,length,homeLength:length}
        }
        continue
      }
      const candidates=nearestDestinations(venues.filter(v=>v.provider.preference===activity&&
        destinationId(v.site)!==from&&!exclude.includes(destinationId(v.site))),source)
      if(!candidates.length) continue
      // Seeded weighted draw within the three closest. If geometry rejects
      // one candidate, try the other two without expanding the search.
      const first=familiarDestinationIndex(candidates.map(v=>destinationId(v.site)),draw,familiar[activity],familiarWeight)
      for(let i=0;i<candidates.length;i++) {
        const venue=candidates[(first+i)%candidates.length],entry=entryFor(venue)
        if(!entry?.route?.length) continue
        // Reject obviously over-budget trips without performing A*.
        const start=originEntry?.route[0]??exit.at(-1),end=entry.route[0],home=exit.at(-1)
        if(Math.hypot(start.x-end.x,start.z-end.z)+
           Math.hypot(home.x-end.x,home.z-end.z)>maxDistance) continue
        const outside=connect(exit.at(-1),resident.site,entry.route[0],venue.site,resident.record,draw)
        if(!outside) continue
        const homeEntryIndex=exit.length+outside.length-2
        const homeRoute=[...exit,...outside.slice(1),...entry.route.slice(1)]
        let route=homeRoute,entryIndex=homeEntryIndex
        if(origin) {
          const leg=connect(originEntry.route[0],origin.site,entry.route[0],venue.site,resident.record,draw)
          if(!leg) continue
          const departure=fromEntrance?[originEntry.route[0]]:reverseRoute(originEntry.route)
          entryIndex=departure.length+leg.length-2
          route=[...departure,...leg.slice(1),...entry.route.slice(1)]
        }
        const length=lengthOf(route),homeLength=lengthOf(homeRoute)
        if(length+homeLength>maxDistance) continue
        return {activity,kind:venue.provider.kind,venueId:destinationId(venue.site),address:venue.site.address,
          route,homeRoute,length,homeLength,entryIndex,homeEntryIndex,
          entryHomeLength:lengthOf(homeRoute.slice(0,homeEntryIndex+1)),seat:entry.seat,seats:entry.seats}
      }
    }
    return null
  }
}
export function mealPlanner(world,providers=mealDestinationProviders) {
  const venues=providers.flatMap(provider=>(world[provider.key]??[]).map(site=>({site,provider})))
  const entryFor=destinationEntries(),stations=new WeakMap()
  function connection(work,entry,venue,destination) {
    return outdoorRoute(world,entry[0],destination.route[0],work.village!==undefined&&work.village===venue.site.village)
  }
  return (work,station)=>{
    if(stations.has(station)) return stations.get(station)
    const options=[]
    const nearby=venues.filter(v=>Math.hypot(v.site.x-work.x,v.site.z-work.z)<=100)
    const groups=Map.groupBy(nearby,v=>v.provider.kind)
    for(const group of groups.values()) for(const venue of nearestDestinations(group,work)) {
      const destination=entryFor(venue),same=venue.site===work
      if(!destination?.route?.length) continue
      const outside=same?null:connection(work,station.entry,venue,destination)
      if(!same&&!outside) continue
      const route=same?workplaceRoute(work,station.point,destination.route.at(-1)):
        [...reverseRoute(station.entry),...outside.slice(1),...destination.route.slice(1)]
      if(!route||route.length<2) continue
      const length=lengthOf(route)
      if(length>150) continue
      options.push({address:venue.site.address,venueId:destinationId(venue.site),kind:venue.provider.kind,preference:venue.provider.preference,
        route,seat:destination.seat,seats:destination.seats,onsite:same,length})
    }
    stations.set(station,options)
    return options
  }
}
// Stage incoming shared-shift staff before the occupied post. This is
// planned with the commute in the generation worker, rather than running
// pathfinding each simulation tick. A side position keeps the departure aisle
// clear where the layout permits; narrow posts use the validated approach.
export function shiftHandover(world,route,station,id) {
  const gap=1.05+npcRandom(world.seed,id,'shift-wait-distance')*.35
  const goal=route.at(-1),site=siteAt(world,goal.x,goal.z)
  if(!site)return
  let remaining=gap+.15,index=route.length-2,stage
  for(;index>=0;index--) {
    const a=route[index],b=route[index+1]
    const dx=a.x-b.x,dz=a.z-b.z,length=Math.hypot(dx,dz)
    if(b.door!==undefined||b.stair||a.stair||Math.abs(a.y-b.y)>.2) {
      index++;stage=route[index];break
    }
    if(length>=remaining) {
      const t=remaining/length
      stage={x:b.x+dx*t,y:b.y+(a.y-b.y)*t,z:b.z+dz*t};break
    }
    remaining-=length
  }
  if(!stage||index<0||Math.hypot(stage.x-goal.x,stage.z-goal.z)<.7)return
  const suffix=[stage,...route.slice(index+1)]
  const prefix=route.slice(0,index+1)
  if(prefix.at(-1)!==stage)prefix.push(stage)
  const center=station.pose==='standing'?goal:{x:station.anchor[0],z:station.anchor[2]}
  const angle=Math.atan2(stage.z-center.z,stage.x-center.x)
  const side=npcRandom(world.seed,id,'shift-wait-side')<.5?1:-1
  const closed=new Set()
  const direct=(a,b)=>localWalkRoute(world,a,b,closed)?.length===1
  for(const turn of [60,-60,90,-90,45,-45,120,-120]) {
    const a=angle+turn*side*Math.PI/180
    const p={x:center.x+Math.cos(a)*gap,y:goal.y,z:center.z+Math.sin(a)*gap}
    if(siteAt(world,p.x,p.z)!==site||Math.hypot(p.x-goal.x,p.z-goal.z)<.8)continue
    const q=localPoint(site,p.x,p.z)
    p.y=site.y+walkingHeight(site,q.x,q.z,goal.y-site.y)
    if(!direct(stage,p)||!direct(p,goal))continue
    // Don't select a position directly in the departure line.
    if(suffix.slice(1).some((b,i)=>{
      const a=suffix[i],dx=b.x-a.x,dz=b.z-a.z,l=dx*dx+dz*dz
      const t=l?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/l)):0
      return Math.hypot(p.x-a.x-t*dx,p.z-a.z-t*dz)<.55
    }))continue
    return {arrival:[...prefix,p],approach:[p,goal]}
  }
  // Narrow posts can have their seat anchor offset from the route goal.
  // Measure the fallback against the occupied chair as well as the goal;
  // a bend can put an otherwise long approach right beside the incumbent.
  if(Math.hypot(stage.x-center.x,stage.z-center.z)<.9) {
    for(let i=prefix.length-1;i>0;i--) {
      const b=prefix[i],a=prefix[i-1],length=Math.hypot(b.x-a.x,b.z-a.z)
      if(b.door!==undefined||a.stair||b.stair||Math.abs(a.y-b.y)>.2)break
      for(let d=.1;d<=length+.1;d+=.1) {
        const t=Math.min(1,d/length)
        if(!Number.isFinite(t))break
        const p={x:b.x+(a.x-b.x)*t,y:b.y+(a.y-b.y)*t,z:b.z+(a.z-b.z)*t}
        if(Math.hypot(p.x-center.x,p.z-center.z)<.9||Math.hypot(p.x-goal.x,p.z-goal.z)<.8)continue
        return {arrival:[...prefix.slice(0,i),p],approach:[p,...prefix.slice(i),...suffix.slice(1)]}
      }
    }
  }
  return {arrival:prefix,approach:suffix}
}

export const activeResidentLimit=1000
export function planResidentRoutines(world,residents=residentHomes(world)) {
  const plans=[],homes=new Set()
  const add=(plan,resident)=>{if(plan&&plans.length<activeResidentLimit){
    plans.push(plan);homes.add(resident.home.id)
  }}
  const jobs=new Map(world.population.jobs.map(job=>[job.id,job]))
  const meals=mealPlanner(world)
  const sites=new Map([...buildingSites(world)].map(({type,site})=>[type+':'+site.id,site]))
  const assignment=resident=>jobs.get(resident.record.job?.id)
  function commute(resident,exit) {
    const job=assignment(resident),work=job&&sites.get(job.building)
    if(!work) return
    const same=resident.site.village!==undefined&&resident.site.village===work.village
    // One reachability policy for every workplace, including large villages.
    if(!same&&Math.hypot(work.x-resident.site.x,work.z-resident.site.z)>=160) return
    const employment=resident.record.job
    const base=workplaceStation(work,job.role,employment.station??employment.slot),entry=base?.entry
    const station=base&&employment.sharedStation?{...base,shared:true}:base
    const outside=entry&&outdoorRoute(world,exit.at(-1),entry[0],same,crossingPolicy(world.seed,resident.record,exit.at(-1),entry[0]))
    if(outside) {
      const route=[...exit,...outside.slice(1),...entry.slice(1)]
      const handover=station.shared?shiftHandover(world,route,station,resident.record.id):null
      return planInfo(resident,route,work,'workShift',
        {role:job.role,station,meals:meals(work,base),...(handover?{handover}:{}),...(employment.shift?{shift:employment.shift}:{})})
    }
  }
  const candidates=[...residents].sort((a,b)=>
    Number(!!b.record.job)-Number(!!a.record.job))
  function ordinaryPlan(resident) {
    const exit=homeExit(resident)
    if(!exit) return
    const work=commute(resident,exit)
    if(work) return work
    // A housed resident needs a valid home exit/bed binding, not a
    // precomputed daily destination. Free-time trips are chosen live.
    return planInfo(resident,exit,{...exit.at(-1),address:'Free time near '+resident.home.address},'goForWalk')
  }
  // Prefer distinct households within each job-priority group. Apartments
  // are distinct residences, and housemates can fill the remaining places.
  // Failed routes are attempted only once; never stop after an arbitrary
  // number of candidates when reachable housed residents remain.
  const attempted=new Set()
  for(const employed of [true,false]) for(const distinct of [true,false]) {
    for(const resident of candidates) {
      if(plans.length>=activeResidentLimit) break
      if(!!resident.record.job!==employed||attempted.has(resident.record.id)||
        (distinct&&homes.has(resident.home.id))) continue
      attempted.add(resident.record.id)
      add(ordinaryPlan(resident),resident)
    }
  }
  // Prepare private home seating and switch routes in the generation worker.
  // No per-tick local path search is needed when resting at home.
  const byId=new Map(residents.map(r=>[r.record.id,r])),objectsBySite=new Map()
  for(const plan of plans) {
    const resident=byId.get(plan.id)
    if(!objectsBySite.has(resident.site)) objectsBySite.set(resident.site,siteInteractions(resident.site))
    const objects=objectsBySite.get(resident.site)
    const options=objects.filter(o=>o.model==='lightSwitch'&&
      (!o.residenceId||o.residenceId===resident.home.id))
    const start=plan.route[0]
    plan.homeSeats=homeSeatRoutes(world,resident,start,objects)
    for(const object of options) for(const slot of object.slots) for(const [x,y,z] of slot.approaches) {
      const p={x,y,z,grounded:true}
      if(plan.light||!nearbyInteraction(world,p,object.id,slot.id,new Set())) continue
      // Use the same reversible connector policy as domestic layout
      // validation. This also handles a switch reached from an upper floor.
      const exits=homeExit(resident)??[start]
      const open=new Set(objects.filter(o=>o.model==='door').map(o=>o.legacyDoorId))
      for(let i=0;i<exits.length;i++){
        const origin=i===0?start:exits[i]
        if(Math.abs(origin.y-y)>.16)continue
        const path=localWalkRoute(world,origin,p,open,true)
        if(!path)continue
        plan.light={target:object.id,slot:slot.id,point:{x,y,z},
          route:[start,...exits.slice(1,i+1),...path]}
        break
      }
    }
  }
  return plans
}

// Private seating can have two reserved placements. Precompute both
// routes at generation; select the currently installed one at activity start.
// The ordinary home exit provides annotated bedroom doors and stair links.
export function homeSeatRoutes(world,resident,start,objects=siteInteractions(resident.site)) {
  const closed=new Set(),open=new Set(objects.filter(o=>o.model==='door').map(o=>o.legacyDoorId)),seats=[],site=resident.site
  const exit=homeExit(resident)??[start]
  const origins=[start,...exit.slice(1)]
  const add=(object,slot,end,choice)=>{
    for(let i=0;i<origins.length;i++){
      const origin=origins[i]
      if(Math.abs(end.y-origin.y)>.16)continue
      const path=localWalkRoute(world,origin,end,open,true)
      if(!path)continue
      const route=[...origins.slice(0,i+1),...path]
      seats.push({target:object.id,slot:slot.id,route,length:lengthOf(route),...(choice===undefined?{}:{choice})})
      return true
    }
  }
  for(const object of objects) {
    if(object.residenceId?object.residenceId!==resident.home.id:resident.home.unit!=null) continue
    const amenity=site.amenities?.find(a=>furnitureId(site,a)===object.id)
    for(const slot of object.slots) {
      if(slot.jobRole||!slot.actions.includes('sit')) continue
      if(amenity?.slots?.length){
        for(const [choice,p] of amenity.slots.entries())add(object,slot,worldPoint(site,...p.approach),amenity.slots.length>1?choice:undefined)
      }else for(const [x,y,z] of slot.approaches){
        const end={x,y,z,grounded:true}
        if(nearbyInteraction(world,end,object.id,slot.id,closed)&&add(object,slot,end))break
      }
    }
  }
  return seats.sort((a,b)=>a.length-b.length)
}

// Short, same-storey detours for interaction targets. Use the current door
// poses, not the static demo route's assumed door configuration. This
// intentionally does not plan across floors or through neighbouring buildings.
export function localWalkRoute(world,p,end,openDoors,alsoClosed=false,clearance=radius+.07) {
  const site=siteAt(world,p.x,p.z)
  if(!site||siteAt(world,end.x,end.z)!==site||Math.abs(end.y-p.y)>.2) return
  const snap=v=>Math.round(v*1e6)/1e6
  const floor=snap(p.y-site.y),start=localPoint(site,p.x,p.z),goal=localPoint(site,end.x,end.z)
  const a=xz(start).map(snap),b=xz(goal).map(snap),plan=lowRiseDesigns[site.type]?.plan??(site.type==='apartments1'?{width:20,depth:16}:site.type===undefined||site.type==='bungalow'?bungalowPlan:undefined)
  const check=([x,z])=>{
    if(plan?.outdoor&&!onParkPath(plan,x,z)) return null
    if(plan&&(Math.abs(x)>=plan.width/2||Math.abs(z)>=plan.depth/2)) return null
    const pos=worldPoint(site,x,floor,z)
    if(siteAt(world,pos.x,pos.z)!==site) return null
    const y=walkingHeight(site,x,z,floor)
    return Math.abs(y-floor)>.08||siteBlocked(site,snap(x),snap(z),y,openDoors,clearance)||(alsoClosed&&siteBlocked(site,snap(x),snap(z),y,undefined,clearance))?null:y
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

// Recovery probes use the actual resident radius, but treat all doors as
// closed: the annotated route executor alone may authorize a crossing.
function recoveryClear(world,x,z,expected,doors,vehicles) {
  if(Math.max(Math.abs(x),Math.abs(z))>edge-1)return null
  const y=walkableHeight(world,x,z,expected,doors)
  if(y===null||Math.abs(y-expected)>.45)return null
  const site=siteAt(world,x,z)
  if(site) {
    const q=localPoint(site,x,z)
    if(siteBlocked(site,q.x,q.z,expected-site.y,undefined,radius))return null
  }
  if(vehicles.some(v=>vehicleContains(v,{x,y,z})))return null
  return y
}

// Unlike a point-only test, sweep the entire proposed leg. Keep the same
// .06m spacing and slope test as the existing grid planner.
function recoveryLeg(world,a,b,doors,vehicles) {
  const dx=b.x-a.x,dz=b.z-a.z,length2=dx*dx+dz*dz
  const ay=recoveryClear(world,a.x,a.z,a.y,doors,vehicles),by=recoveryClear(world,b.x,b.z,b.y,doors,vehicles)
  if(ay===null||by===null||Math.abs(ay-a.y)>.2||Math.abs(by-b.y)>.2)return false
  return segment(xz(a),xz(b),([x,z])=>{
    const t=length2?Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/length2)):0
    return recoveryClear(world,x,z,a.y+(b.y-a.y)*t,doors,vehicles)
  })
}
function recoveryFan(world,start,target,doors,vehicles,side=1) {
  const heading=Math.atan2(target.z-start.z,target.x-start.x),points=[]
  for(const length of [1,2,3])for(const offset of [0,45,-45,90,-90,135,-135,180]) {
    const angle=heading+side*offset*Math.PI/180,x=start.x+length*Math.cos(angle),z=start.z+length*Math.sin(angle)
    const y=recoveryClear(world,x,z,start.y,doors,vehicles)
    if(y===null)continue
    const next={x,y,z}
    if(recoveryLeg(world,start,next,doors,vehicles))points.push(next)
  }
  return points
}
const routeLength=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
// A following NPC can stop against a jamb or on the grass beside a park
// bench. Unlike authored routines it has no prevalidated clearance margin
// or path-only start/end anchor. Search a small fine grid using exactly the
// actual movement collision radius and current door poses.
function commandLocalRoute(world,start,end,openDoors,site,recoveryVehicles=null) {
  if(Math.hypot(start.x-end.x,start.z-end.z)>18||Math.abs(start.y-end.y)>.65)return
  // Align the grid with narrow doorways even in rotated buildings.
  const local=p=>site?localPoint(site,p.x,p.z):p
  const position=([x,z])=>site?worldPoint(site,x,0,z):{x,z}
  const a=xz(local(start)),b=xz(local(end))
  const minY=Math.min(start.y,end.y)-.45,maxY=Math.max(start.y,end.y)+.45
  const dx=b[0]-a[0],dz=b[1]-a[1],length2=dx*dx+dz*dz
  const check=point=>{
    const {x,z}=position(point)
    if(Math.max(Math.abs(x),Math.abs(z))>edge-1)return null
    const t=length2?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dz)/length2)):0
    const expected=start.y+(end.y-start.y)*t
    const y=walkableHeight(world,x,z,expected,openDoors)
    if(y===null||y<minY||y>maxY)return null
    if(recoveryVehicles) {
      // Recovery may not invent door crossings, even through a currently
      // open door. Authoritative route edges retain door permissions.
      const nearby=siteAt(world,x,z)
      if(nearby) {
        const q=localPoint(nearby,x,z)
        if(siteBlocked(nearby,q.x,q.z,expected-nearby.y,undefined,radius))return null
      }
      if(recoveryVehicles.some(v=>vehicleContains(v,{x,y,z},1.4)))return null
    }
    return y
  }
  const ay=check(a),by=check(b)
  if(ay===null||by===null||Math.abs(ay-start.y)>.2||Math.abs(by-end.y)>.2)return
  const margin=3.5
  const points=gridRoute(a,b,{bounds:[Math.min(a[0],b[0])-margin,Math.min(a[1],b[1])-margin,
    Math.max(a[0],b[0])+margin,Math.max(a[1],b[1])+margin],
    spacing:.18,check,straight:true,maxVisited:16000})
  if(!points||points.length<2)return
  const route=[start]
  for(let i=0;i<points.length-1;) {
    let j=points.length-1
    while(j>i+1&&!segment(points[i],points[j],check))j--
    route.push({...position(points[j]),y:check(points[j])});i=j
  }
  // Preserve exact endpoints instead of introducing rounding at a wall.
  route[route.length-1]={...end,y:by}
  return route
}

// Bounded, worker-only recovery between ordinary route waypoints. Use the
// actual movement radius for residents already near a wall; never create a
// door, stair or elevator action. Vehicles are a captured obstacle snapshot.
export function recoveryRoute(world,{start,targets,openDoors=[],vehicles=[],long=false,allowEscape=false,visited=[],side=1}) {
  const doors=new Set(openDoors),a=siteAt(world,start.x,start.z)
  const onGround=p=>Math.abs(p.y-ground(world.heights,p.x,p.z))<.3&&
    outdoorQueries(world).check([p.x,p.z])!==null
  // Generate the bounded fan lazily, once for this request. Different
  // residents try opposing sides first, reducing identical escape choices.
  let fan
  const probes=()=>fan??=recoveryFan(world,start,targets[0]?.next??start,doors,vehicles,side)
  let outdoorAttempts=0
  for(const {index,next} of targets.slice(0,5)) {
    if(routeLength(start,next)<=18&&Math.abs(start.y-next.y)<=.65) {
      if(recoveryLeg(world,start,next,doors,vehicles))return {route:[start,next],index,kind:'fan'}
      const candidates=probes().slice().sort((p,q)=>routeLength(start,p)+routeLength(p,next)-routeLength(start,q)-routeLength(q,next))
      for(const p of candidates)if(recoveryLeg(world,p,next,doors,vehicles))return {route:[start,p,next],index,kind:'fan'}
    }
    const local=commandLocalRoute(world,start,next,doors,a===siteAt(world,next.x,next.z)?a:undefined,vehicles)
    if(local?.length>1)return {route:local,index,kind:'grid'}
    if(long&&onGround(next)&&Math.abs(start.y-ground(world.heights,start.x,start.z))<.3&&outdoorAttempts<2) {
      // A legal walking position can be inside the outdoor A* clearance
      // margin. Physically walk to a stricter anchor before using the
      // long-distance planner; never snap the resident to that point.
      const anchors=(onGround(start)?[start]:probes().filter(onGround))
        .filter(p=>!vehicles.some(v=>Math.abs(v.y-p.y)<2&&routeLength(v,p)<4))
        .sort((p,q)=>routeLength(start,p)+routeLength(p,next)-routeLength(start,q)-routeLength(q,next))
      for(const anchor of anchors) {
        if(outdoorAttempts++>=2)break
        const route=outdoorRoute(world,anchor,next,false)
        if(route?.length>1)return {route:anchor===start?route:[start,...route],index,kind:anchor===start?'outdoor':'bridge'}
      }
    }
  }
  // If no full detour is possible, try an actual temporary step into free
  // space, even sideways or backwards. The caller preserves the original
  // waypoint and limits repeated escapes. Avoid returning to recent origins.
  if(allowEscape) {
    const target=targets[0]?.next??start
    const candidates=probes().filter(p=>visited.every(q=>routeLength(p,q)>.75))
    const scored=candidates.map(p=>{
      // Prefer room to keep walking, not another dead-end against a wall.
      let exits=0
      for(let i=0;i<8;i++) {
        const angle=i*Math.PI/4,x=p.x+Math.cos(angle),z=p.z+Math.sin(angle)
        const y=recoveryClear(world,x,z,p.y,doors,vehicles)
        if(y!==null&&recoveryLeg(world,p,{x,y,z},doors,vehicles))exits++
      }
      return {p,exits,score:exits*2-routeLength(p,target)*.25}
    }).filter(v=>v.exits>=2).sort((a,b)=>b.score-a.score)
    if(scored.length)return {route:[start,scored[0].p],kind:'escape'}
  }
}

// A physically walkable doorstep may be inside the deliberately wider
// outdoor search envelope. Bridge only that local clearance difference,
// using the ordinary movement radius and *closed* doors. The main A*
// clearance, doorway authorization and authored indoor routes are unchanged.
function strictlyOutdoor(world,p) {
  return Math.abs(p.y-ground(world.heights,p.x,p.z))<.3&&outdoorQueries(world).check(xz(p))!==null
}
function doorstepBridge(world,start,site) {
  if(strictlyOutdoor(world,start))return [start]
  if(insideBuilding(world,start)||Math.abs(start.y-ground(world.heights,start.x,start.z))>.3)return
  const doors=new Set(),vehicles=[]
  const angle=site?Math.atan2(start.z-site.z,start.x-site.x):0
  for(const reach of [.75,1.5,3])for(const offset of [0,45,-45,90,-90,135,-135,180]) {
    const a=angle+offset*Math.PI/180,x=start.x+reach*Math.cos(a),z=start.z+reach*Math.sin(a)
    const y=outdoorQueries(world).check([x,z])
    if(y===null)continue
    const target={x,y,z}
    if(recoveryLeg(world,start,target,doors,vehicles))return [start,target]
  }
}

// One short real walk after an unsuccessful trip, not a global replan.
// Prefer an outdoor anchor and avoid recently abandoned origins. Keep
// the search bounded and do not create unannotated door/stair traversals.
export function shortReposition(world,{start,angle=0,vehicles=[],visited=[]}) {
  const doors=new Set(),inside=insideBuilding(world,start)
  let fallback
  for(const reach of [3,2,1])for(const offset of [0,45,-45,90,-90,135,-135,180]) {
    const a=angle+offset*Math.PI/180,x=start.x+reach*Math.cos(a),z=start.z+reach*Math.sin(a)
    const y=recoveryClear(world,x,z,start.y,doors,vehicles)
    if(y===null)continue
    const target={x,y,z}
    if(insideBuilding(world,target)!==inside||visited.some(p=>routeLength(p,target)<1)||
      !recoveryLeg(world,start,target,doors,vehicles))continue
    if(inside||strictlyOutdoor(world,target))return [start,target]
    fallback??=[start,target]
  }
  return fallback
}

// A commanded resident can begin anywhere, rather than only at their bed.
// Reuse the validated local, outdoor and authored entrance/stair routes.
export function commandRoute(world,resident,start,end,openDoors=new Set()) {
  const a=siteAt(world,start.x,start.z),b=siteAt(world,end.x,end.z)
  const detour=commandLocalRoute(world,start,end,openDoors,a===b?a:undefined)
  if(detour)return detour
  if(a&&a===b) {
    const local=localWalkRoute(world,start,end,openDoors)
    if(local) return [start,...local]
    if(a!==resident?.site&&(['hospital','policeStation','prison'].includes(a.type)||lowRiseDesigns[a.type]?.elevator)) {
      const indoor=workplaceRoute(a,start,end)
      if(indoor?.length>1&&Math.abs(indoor[0].y-start.y)<.2&&Math.abs(indoor.at(-1).y-end.y)<.2) return indoor
    }
  }
  function exit(site,point) {
    const bridge=doorstepBridge(world,point,site)
    if(bridge)return bridge
    if(!site) return
    const entry=site!==resident?.site&&buildingEntry(site,point)
    const route=site===resident?.site?homeExit({...resident,foot:point}):entry&&reverseRoute(entry)
    if(!route?.length)return
    const outside=doorstepBridge(world,route.at(-1),site)
    if(outside)return [...route,...outside.slice(1)]
  }
  const from=exit(a,start),to=exit(b,end)
  if(!from?.length||!to?.length||Math.abs(from[0].y-start.y)>.2||Math.abs(to[0].y-end.y)>.2)return
  const middle=outdoorRoute(world,from.at(-1),to.at(-1),a?.village!==undefined&&a.village===b?.village,crossingPolicy(world.seed,resident?.record,from.at(-1),to.at(-1)))
  if(!middle)return
  return [...from,...middle.slice(1),...reverseRoute(to).slice(1)]
}

// Choose an unoccupied seat with a reachable standing approach. An explicit
// preference order overrides nearest-first for NPC leisure seating.
// Occupancy is checked again by the authoritative action on arrival.
export const seatSearchRadius=8
export function planNearbySeat(world,p,openDoors,occupied,range=seatSearchRadius,verb='sit',order) {
  const site=siteAt(world,p.x,p.z)
  if(!site) return
  const candidates=[]
  for(const object of siteInteractions(site)) for(const slot of object.slots) {
    if(!slot.actions.includes(verb)) continue
    const d=Math.hypot(slot.anchor[0]-p.x,slot.anchor[2]-p.z)
    if(d>range||!slot.approaches.some(a=>Math.abs(a[1]-p.y)<=.2)) continue
    candidates.push({object,slot,d})
  }
  if(order) {
    const ranks=new Map(order.map((seat,i)=>[seat.target+'/'+seat.slot,i]))
    candidates.sort((a,b)=>(ranks.get(a.object.id+'/'+a.slot.id)??Infinity)-(ranks.get(b.object.id+'/'+b.slot.id)??Infinity)||a.d-b.d)
  } else candidates.sort((a,b)=>a.d-b.d)
  for(const {object,slot} of candidates) {
    // Only inspect occupancy and pathfind as far down the preference list
    // as required; the first usable seat ends the search.
    if(occupied(object.id,slot.id)) continue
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
  const y=walkableHeight(world,x,z,expected,openDoors)
  if(y===null||Math.abs(y-p.y)>.45) return false
  Object.assign(p,{x,y,z,yaw:Math.atan2(-dx,-dz),grounded:true,vy:0,supportY:y})
  return t===1
}


// One-off sandbox teleport probe: use the same supported surface as normal
// navigation, rather than guessing a room's floor or spawning inside furniture.
export function standingPoint(world,x,z,expected,openDoors) {
  if(![x,z,expected].every(Number.isFinite)||Math.max(Math.abs(x),Math.abs(z))>edge-1)return
  const y=walkableHeight(world,x,z,expected,openDoors)
  if(y!==null&&Math.abs(y-expected)<=.45)return {x,y,z}
}

// Shared collision/surface query for movement and the command-only detour.
function walkableHeight(world,x,z,expected,openDoors) {
  const terrain=ground(world.heights,x,z)
  let y=terrain
  const site=siteAt(world,x,z)
  if(site) {
    const q=localPoint(site,x,z)
    if(siteBlocked(site,q.x,q.z,expected-site.y,openDoors,radius))return null
    y+=walkingHeight(site,q.x,q.z,expected-site.y)
  }
  if(!outdoorQueries(world).propClear(x,z)||terrain<ground(world.levels,x,z)-.01)return null
  return y
}
