// Road-first city generation. A rounded district outline contains a connected
// street graph; every verge is a potential building lot.
import { roadWidth,sidewalkWidth,dispersedBuildingTypes } from './client/settings.js'
import { roadStrip } from './client/assets/road-surface.js'
import { siteDriveways } from './client/assets/buildings/low-rise-sites.js'
import { homeDrivewaySlack } from './client/assets/buildings/home-driveways.js'

const curb=roadWidth/2+sidewalkWidth
const directions=[[1,0],[0,1],[-1,0],[0,-1]]
const opposite=d=>(d+2)%4
const lerp=(a,b,t)=>a+(b-a)*t
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
function noise(seed,i,j,salt=0) {
  let n=Math.imul(i+31,374761393)^Math.imul(j+71,668265263)^Math.imul(seed+salt,1274126177)
  n=Math.imul(n^(n>>>13),1274126177)
  return ((n^(n>>>16))>>>0)/4294967296
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const offset=(p,d,r)=>[p[0]+directions[d][0]*r,p[1]+directions[d][1]*r]
function segment(a,b,street) {
  return {x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,length:distance(a,b),
    angle:Math.atan2(b[1]-a[1],b[0]-a[0]),street}
}
function join(a,b) {
  const turn=b.angle-a.angle-Math.PI
  const m=Math.sin(turn)/(1-Math.cos(turn))
  a.endMiter=m;b.startMiter=-m
}

// Uniformly sample a smooth S-shaped connector with axis-aligned tangents.
// Straight runs remain one piece; curves are subdivided finely enough that
// their heading changes are small, rather than a series of abrupt corners.
function connector(a,b,dir) {
  const axis=dir%2===0?0:1,other=1-axis
  if(Math.abs(a[other]-b[other])<1e-7) return [a,b]
  const run=Math.abs(a[axis]-b[axis]),bend=Math.abs(a[other]-b[other])
  // The first and last pieces are straight tangent leads. Divide the
  // remaining run into a smooth cubic, with zero perpendicular derivative.
  const lead=Math.min(5,run*.13)
  const start=offset(a,dir,lead),end=offset(b,opposite(dir),lead)
  const steps=Math.max(4,Math.ceil((run-2*lead)/8),Math.ceil(4*bend/Math.max(1,run-2*lead)/.17))
  const points=[a,start]
  for(let n=1;n<steps;n++) {
    const t=n/steps,p=[]
    p[axis]=lerp(start[axis],end[axis],t)
    p[other]=lerp(start[other],end[other],t*t*(3-2*t))
    points.push(p)
  }
  points.push(end,b)
  return points
}

function arc(node,inDir,outDir,r) {
  const a=offset(node,inDir,r),b=offset(node,outDir,r)
  const center=offset(a,outDir,r)
  const initial=[a[0]-center[0],a[1]-center[1]]
  const final=[b[0]-center[0],b[1]-center[1]]
  const angle=Math.atan2(initial[1],initial[0]),turn=Math.sign(cross(initial,final))*Math.PI/2
  const steps=9,points=[a]
  for(let i=1;i<steps;i++) {
    const t=angle+turn*i/steps
    points.push([center[0]+r*Math.cos(t),center[1]+r*Math.sin(t)])
  }
  points.push(b)
  return points
}

function network(nx,nz,pitch,shape,seed,culDeSacs=0) {
  const xs=[0],zs=[0]
  for(let i=0;i<nx;i++) xs.push(xs.at(-1)+pitch*(1+shape*.36*(noise(seed,i,0,1)-.5)))
  for(let j=0;j<nz;j++) zs.push(zs.at(-1)+pitch*(1+shape*.36*(noise(seed,0,j,2)-.5)))
  const nodes=zs.flatMap((z,j)=>xs.map((x,i)=>({
    i,j,p:[x+(i===Math.floor(nx/2)?0:shape*pitch*.18*(noise(seed,i,j,3)-.5)),
      z+(j===Math.floor(nz/2)?0:shape*pitch*.18*(noise(seed,i,j,4)-.5))],links:new Map()
  })))
  const at=(i,j)=>nodes[j*(nx+1)+i]
  const cells=[]
  // Select connected rows from a roughly circular envelope. The regular
  // endpoint still has rectangular blocks, not a rectangular city. Wonky
  // perturbs the perimeter and the street nodes without elongating the city.
  const phase=noise(seed,2,3,7)*Math.PI*2
  let previous
  for(let j=0;j<nz;j++) {
    const t=2*(j+.5)/nz-1
    const half=Math.sqrt(1-Math.min(.999,Math.abs(t)+.55/nz)**2)
    const variation=1+shape*.13*Math.sin(phase+t*Math.PI*1.6)
    const width=clamp(Math.round(nx*half*variation),1,nx)
    const swing=.5+.32*shape*Math.sin(phase+t*Math.PI)
    let start=clamp(Math.round((nx-width)*swing),0,nx-width)
    if(previous)start=clamp(start,Math.max(0,previous.start-width+1),Math.min(nx-width,previous.end-1))
    const end=start+width
    for(let i=start;i<end;i++)cells.push([at(i,j),at(i+1,j),at(i+1,j+1),at(i,j+1)])
    previous={start,end}
  }
  const edges=[]
  function link(a,b,d) {
    if(a.links.has(d)) {a.links.get(d).uses++;return}
    const e={a,b,d,uses:1}
    a.links.set(d,e);b.links.set(opposite(d),e);edges.push(e)
  }
  for(const cell of cells)for(let d=0;d<4;d++)link(cell[d],cell[(d+1)%4],d)
  // The same graph supports the smallest city: a single open street.
  if(!nz)for(let i=0;i<nx;i++)link(at(i,0),at(i+1,0),0)
  // Merge a few blocks at higher wonkiness. Only remove interior links
  // between junctions and retain connectivity (test by traversal).
  function connected() {
    const active=nodes.filter(n=>n.links.size)
    const seen=new Set(active.slice(0,1))
    for(const n of seen) for(const e of n.links.values()) seen.add(e.a===n?e.b:e.a)
    return seen.size===active.length
  }
  const stubs=[]
  function unlink(e) {
    e.a.links.delete(e.d);e.b.links.delete(opposite(e.d))
    if(connected()) {e.removed=true;return true}
    e.a.links.set(e.d,e);e.b.links.set(opposite(e.d),e);return false
  }
  // Some dead ends branch out from the uneven perimeter instead of
  // replacing useful connections between occupied blocks. Keep the bulb
  // well clear of the rest of the road graph, including other turnarounds.
  function pointSegment(p,a,b) {
    const dx=b[0]-a[0],dz=b[1]-a[1],t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz),0,1)
    return distance(p,[a[0]+t*dx,a[1]+t*dz])
  }
  function clearOfStubs(node,dir,spot,radius) {
    const attach=offset(spot,opposite(dir),radius)
    return stubs.every(s=>s.node!==node&&
      distance(s.spot,spot)>=s.radius+radius+2*curb+1&&
      pointSegment(s.spot,node.p,attach)>=s.radius+2*curb+1&&
      pointSegment(spot,s.node.p,offset(s.spot,opposite(s.dir),s.radius))>=radius+2*curb+1)
  }
  const outside=[]
  for(const node of nodes)if(node.links.size>=2)for(let dir=0;dir<4;dir++)if(!node.links.has(dir)) {
    const [dx,dz]=directions[dir],i=node.i+dx,j=node.j+dz
    if(i>=0&&i<=nx&&j>=0&&j<=nz&&at(i,j).links.size)continue
    // Favour extensions at the irregular end of the city rather than
    // surrounding every outer edge with an extra rectangular layer.
    const inside=i>=0&&i<=nx&&j>=0&&j<=nz
    outside.push({node,dir,score:noise(seed,node.i,node.j,dir+56)+(inside?0:1)})
  }
  outside.sort((a,b)=>a.score-b.score)
  for(const {node,dir} of outside) {
    if(stubs.length>=Math.round(culDeSacs*shape*.8))break
    const radius=7,reach=Math.max(21,pitch*.47),spot=offset(node.p,dir,reach)
    if(!clearOfStubs(node,dir,spot,radius))continue
    if(edges.some(e=>pointSegment(spot,e.a.p,e.b.p)<radius+2*curb+2))continue
    // The approach must also avoid every road not incident to its mouth.
    const attach=offset(spot,opposite(dir),radius)
    if(edges.some(e=>e.a!==node&&e.b!==node&&
      (pointSegment(e.a.p,node.p,attach)<2*curb+2||pointSegment(e.b.p,node.p,attach)<2*curb+2||
       pointSegment(attach,e.a.p,e.b.p)<2*curb+2)))continue
    stubs.push({node,dir,spot,radius})
  }
  // Replace surplus connections by genuine dead-end streets. Each has a
  // single connection to the remaining network and a circular turnaround
  // with a small central island. Never sever a bridge or isolate a block.
  const eligible=edges.filter(e=>e.uses===2).sort((a,b)=>
    noise(seed,a.a.i,a.a.j,a.d+29)-noise(seed,b.a.i,b.a.j,b.d+29))
  for(const e of eligible) {
    if(stubs.length>=culDeSacs)break
    if(e.a.links.size<3||e.b.links.size<3)continue
    const reverse=noise(seed,e.a.i,e.a.j,e.d+33)<.5
    const node=reverse?e.b:e.a,other=reverse?e.a:e.b,dir=reverse?opposite(e.d):e.d
    const run=Math.abs(other.p[dir%2]-node.p[dir%2])
    const radius=Math.min(8,run*.19)
    if(radius<6||run/2-radius-curb<curb+.5)continue
    const spot=offset(node.p,dir,run/2)
    if(!clearOfStubs(node,dir,spot,radius)||!unlink(e))continue
    stubs.push({node,dir,spot,radius})
  }
  for(const e of edges) if(!e.removed&&e.uses===2&&e.a.links.size>=3&&e.b.links.size>=3&&
    noise(seed,e.a.i,e.a.j,e.d+18)<shape*.16)unlink(e)
  function radius(node) {
    if(!shape||node.links.size!==2||stubs.some(stub=>stub.node===node)) return 0
    const [a,b]=node.links.keys()
    if(opposite(a)===b) return 0
    // Minimum inner sidewalk radius is positive. Leave at least half
    // each block edge for the connecting road between rounded corners.
    return Math.min(10+shape*5,pitch*.21,...[...node.links].map(([d,e])=>
      Math.abs((e.a===node?e.b:e.a).p[d%2]-node.p[d%2])*.24))
  }
  const continuation=(node,dir)=>node.links.size===2&&!stubs.some(stub=>stub.node===node)?
    [...node.links.keys()].find(d=>d!==dir):
    node.links.has(opposite(dir))?opposite(dir):undefined
  const active=edges.filter(e=>!e.removed),used=new Set(),roads=[],junctions=new Set()
  let count=0
  function trace(start,dir) {
    const first=start.links.get(dir),points=[]
    let node=start,d=dir,closed=false
    while(d!==undefined) {
      const e=node.links.get(d)
      if(used.has(e)) {closed=e===first;break}
      used.add(e)
      const next=e.a===node?e.b:e.a,inDir=opposite(d)
      const a=offset(node.p,d,radius(node)),b=offset(next.p,inDir,radius(next))
      if(points.length&&radius(node)) {
        const prev=continuation(node,d)
        points.push(...arc(node.p,prev,d,radius(node)).slice(1))
      }
      points.push(...connector(a,b,d).slice(points.length?1:0))
      if(next.links.size>=3) junctions.add(90)
      node=next;d=continuation(next,inDir)
    }
    if(closed&&radius(start)) points.push(...arc(start.p,continuation(start,dir),dir,radius(start)).slice(1))
    const chain=[]
    for(let i=1;i<points.length;i++) if(distance(points[i-1],points[i])>1e-7) {
      const r=segment(points[i-1],points[i],'city:'+count)
      if(chain.length) join(chain.at(-1),r)
      chain.push(r)
    }
    if(closed&&chain.length>1) join(chain.at(-1),chain[0])
    roads.push(...chain);count++
  }
  // Start at actual street ends first, then traverse closed loops.
  for(const node of nodes) for(const [dir,e] of node.links)
    if(!used.has(e)&&continuation(node,dir)===undefined) trace(node,dir)
  for(const e of active) if(!used.has(e)) trace(e.a,e.d)
  for(const [id,{node,dir,spot,radius:r}] of stubs.entries()) {
    const attach=offset(spot,opposite(dir),r)
    const spur=segment(node.p,attach,'city:'+count++)
    spur.culDeSac=id;spur.turnaround=false
    roads.push(spur)
    const ring=[],steps=24,angle=opposite(dir)*Math.PI/2
    const points=Array.from({length:steps},(_,i)=>[
      spot[0]+r*Math.cos(angle+2*Math.PI*i/steps),
      spot[1]+r*Math.sin(angle+2*Math.PI*i/steps)])
    points[0]=attach
    for(let i=0;i<steps;i++) {
      const chord=segment(points[i],points[(i+1)%steps],'city:'+count)
      chord.culDeSac=id;chord.turnaround=true
      if(ring.length)join(ring.at(-1),chord)
      ring.push(chord)
    }
    join(ring.at(-1),ring[0]);roads.push(...ring);count++
    junctions.add(90);junctions.add(82.5)
  }
  const polygons=cells.map(cell=>[cell[0].p,cell[3].p,cell[2].p,cell[1].p])
  polygons.push(...roads.map(r=>roadStrip(r,2*curb)))
  return {roads,polygons,streetCount:count,junctions:[...junctions].sort((a,b)=>a-b),culDeSacs:stubs.length}
}

// Convex footprint and access corridor tests, with a small spatial index.
// Each polygon is inserted once. Nearby lots/road pieces are checked by SAT.
function box(x,z,angle,halfLength,halfWidth) {
  const c=Math.cos(angle),s=Math.sin(angle)
  return [[-halfLength,-halfWidth],[-halfLength,halfWidth],[halfLength,halfWidth],[halfLength,-halfWidth]]
    .map(([u,v])=>[x+c*u-s*v,z+s*u+c*v])
}
function polygon(points) {
  const bounds=[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),
    Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))]
  const axes=points.map(([x,z],i)=>{
    const [u,v]=points[(i+1)%points.length],axis=[v-z,x-u],length=Math.hypot(...axis)
    if(length) {axis[0]/=length;axis[1]/=length}
    return axis
  })
  return {points,bounds,axes}
}
function overlaps(a,b) {
  const A=a.bounds,B=b.bounds
  if(A[0]>=B[2]-1e-6||A[2]<=B[0]+1e-6||A[1]>=B[3]-1e-6||A[3]<=B[1]+1e-6)return false
  for(const [x,z] of [...a.axes,...b.axes]) {
    if(!x&&!z)continue
    let a0=Infinity,a1=-Infinity,b0=Infinity,b1=-Infinity
    for(const p of a.points) {const v=p[0]*x+p[1]*z;a0=Math.min(a0,v);a1=Math.max(a1,v)}
    for(const p of b.points) {const v=p[0]*x+p[1]*z;b0=Math.min(b0,v);b1=Math.max(b1,v)}
    if(a1<=b0+1e-6||b1<=a0+1e-6)return false
  }
  return true
}
function index() {
  const cells=new Map(),size=16
  function visit(p,fn) {
    const [x,z,u,v]=p.bounds
    for(let i=Math.floor(x/size);i<=Math.floor(u/size);i++) for(let j=Math.floor(z/size);j<=Math.floor(v/size);j++) {
      if(fn(i+','+j)) return true
    }
    return false
  }
  return {add(p){visit(p,k=>{if(!cells.has(k))cells.set(k,[]);cells.get(k).push(p)})},
    nearby(p){const seen=new Set();visit(p,k=>{for(const q of cells.get(k)??[])seen.add(q)});return seen},
    blocked(p){const seen=new Set();return visit(p,k=>{
      for(const q of cells.get(k)??[]) if(!seen.has(q)) {
        seen.add(q);if(overlaps(p,q))return true
      }
    })}}
}

// All buildings use the same seeded ordering of road verges. Curves and
// cul-de-sacs participate only when the actual footprint and access fit.
function frontageCandidates(roads,seed) {
  const lanes=new Map()
  for(const [i,r] of roads.entries()) for(const side of [-1,1]) {
    const key=r.street+':'+side
    if(!lanes.has(key)) lanes.set(key,[])
    const lane=lanes.get(key),steps=Math.max(1,Math.floor(r.length/2))
    for(let j=0;j<steps;j++) {
      const along=-r.length/2+r.length*(j+.5)/steps
      lane.push({r,side,along,i,lane,slot:lane.length,x:r.x+Math.cos(r.angle)*along,z:r.z+Math.sin(r.angle)*along})
    }
  }
  const groups=[...lanes.values()].sort((a,b)=>noise(seed,a[0].i,a[0].side,21)-noise(seed,b[0].i,b[0].side,21))
  const candidates=[]
  for(let i=0;i<Math.max(...groups.map(g=>g.length));i++) for(const g of groups) if(g[i]) {g[i].rank=candidates.length;candidates.push(g[i])}
  return candidates
}

function lotGeometry(lot,request,design,road) {
  const {x,z,side,setback}=lot,{gap}=request,d=design
  const c=Math.cos(road.angle),s=Math.sin(road.angle)
  const shift=side*(d.back-d.front)/2
  const footprint=polygon(box(x-s*shift,z+c*shift,road.angle,d.halfWidth+gap*.45,(d.front+d.back)/2+.35))
  function access(entry,front,width) {
    const mid=(setback+front-curb)/2
    return polygon(box(x-c*side*entry+s*side*mid,z-s*side*entry-c*side*mid,road.angle,width/2,(setback-front-curb)/2))
  }
  const paths=[access(d.entryX??0,d.doorZ??d.front,1.55)]
  for(const drive of siteDriveways(d))paths.push(access(drive.x,d.front,drive.width))
  return {lot,footprint,paths}
}

function lotAllocator(roads,requests,designs,seed,accept=()=>true) {
  const full=index(),pavement=index(),profiles=new Map(requests.map(r=>[r.name,r]))
  // Identify actual connected pieces, not just identical street labels.
  // Lake clipping can split one original street into disconnected runs.
  const components=roads.map((_,i)=>i),ends=new Map()
  function root(i){while(components[i]!==i){components[i]=components[components[i]];i=components[i]}return i}
  for(const [i,r] of roads.entries())for(const sign of [-1,1]) {
    const key=r.street+':'+endpointKey(endpoint(r,sign))
    if(ends.has(key))components[root(i)]=root(ends.get(key))
    else ends.set(key,i)
  }
  for(const [i,r] of roads.entries()) {
    full.add({...polygon(roadStrip(r,2*curb)),i})
    pavement.add(polygon(roadStrip(r,roadWidth)))
  }
  const candidates=frontageCandidates(roads,seed)
  const geometry=lot=>lotGeometry(lot,profiles.get(lot.name),designs[lot.name],roads[lot.roadIndex])
  function occupy(occupied,placed) {
    occupied.add(placed.footprint)
    for(const path of placed.paths)occupied.add(path)
  }
  function occupancy(lots) {
    const occupied=index()
    for(const lot of lots)occupy(occupied,geometry(lot))
    return occupied
  }
  function fits(placed,occupied) {
    return !full.blocked(placed.footprint)&&!occupied.blocked(placed.footprint)&&
      !placed.paths.some(p=>pavement.blocked(p)||occupied.blocked(p))&&accept(placed.lot)
  }
  // The full sidewalk strip at a driveway's outer end must cover its
  // width. Clip that line against nearby connected, similarly aligned
  // street strips; merge their intervals across chord boundaries. The
  // separate pavement test still forbids a driveway crossing asphalt.
  function drivewayFrontage(lot,drives,paths,r) {
    const c=Math.cos(r.angle),s=Math.sin(r.angle),supports=new Set([lot.roadIndex])
    for(const [j,drive] of drives.entries()) {
      const x=lot.x-c*lot.side*drive.x+s*lot.side*(lot.setback-curb)
      const z=lot.z-s*lot.side*drive.x-c*lot.side*(lot.setback-curb)
      const intervals=[]
      for(const strip of full.nearby(paths[j+1])) {
        if(root(strip.i)!==root(lot.roadIndex)||Math.abs(Math.cos(roads[strip.i].angle-r.angle))<.95)continue
        const points=strip.points.map(([a,b])=>[(a-x)*c+(b-z)*s,-(a-x)*s+(b-z)*c])
        const crossings=[]
        for(let k=0;k<points.length;k++) {
          const [u,v]=points[k],[U,V]=points[(k+1)%points.length]
          if(Math.abs(v)<1e-6)crossings.push(u)
          if(v*V<0)crossings.push(u+(U-u)*(-v)/(V-v))
        }
        if(crossings.length>=2)intervals.push([Math.min(...crossings),Math.max(...crossings),strip.i])
      }
      intervals.sort((a,b)=>a[0]-b[0])
      const half=drive.width/2
      let covered=-half
      for(const [a,b,i] of intervals) {
        if(b<=covered+1e-6)continue
        if(a>covered+1e-6)break
        covered=b;supports.add(i)
        if(covered>=half-1e-6)break
      }
      if(covered<half-1e-6)return
    }
    return [...supports]
  }
  function at(request,candidate,occupied,score=()=>0,best=Infinity) {
    const {name,reserved}=request,d=designs[name],drives=siteDriveways(d)
    const {r,side,along}=candidate,c=Math.cos(r.angle),s=Math.sin(r.angle)
    const t=along+side*(d.entryX??0)
    for(const extra of d.frontGap!==undefined?[0]:d.homeParking?[0,homeDrivewaySlack]:r.turnaround?[0,2,4,6,8]:[0,2,4]) {
      const setback=request.setback+extra,x=r.x+c*t-s*side*setback,z=r.z+s*t+c*side*setback
      const lot={name,x,z,angle:r.angle,side,setback,roadIndex:candidate.i,reserved}
      const cost=score(lot)
      if(cost>=best)continue
      const placed=lotGeometry(lot,request,d,r)
      if(!fits(placed,occupied))continue
      if(drives.length) {
        const supports=drivewayFrontage(lot,drives,placed.paths,r)
        if(!supports)continue
        if(supports.length>1)lot.frontageRoads=supports
      }
      return {...placed,cost,candidate}
    }
  }
  return {candidates,profiles,occupancy,occupy,at}
}

export function populate(roads,requests,designs,seed,accept) {
  const allocator=lotAllocator(roads,requests,designs,seed,accept),occupied=allocator.occupancy([])
  const lots=[],placements=[],nextCandidate=new Map(),exhausted=new Set(),orders=new Map()
  // Infill next to already fitted, unlike buildings before opening new
  // frontage. Only nearby candidates on the same verge are considered;
  // fall back to the original seeded city-wide order without losing lots.
  function order(request) {
    const scores=new Map(),d=designs[request.name]
    for(const {lot,candidate} of placements) {
      if(lot.name===request.name)continue
      const other=designs[lot.name],lane=candidate.lane
      const separation=d.halfWidth+other.halfWidth+.45*(request.gap+allocator.profiles.get(lot.name).gap)
      const span=Math.ceil((separation+16)/1.5)
      for(let i=Math.max(0,candidate.slot-span);i<Math.min(lane.length,candidate.slot+span+1);i++) {
        const p=lane[i]
        if(Math.cos(p.r.angle-candidate.r.angle)<.95)continue
        const c=Math.cos(p.r.angle),s=Math.sin(p.r.angle)
        const dx=p.x+c*p.side*(d.entryX??0)-lot.x,dz=p.z+s*p.side*(d.entryX??0)-lot.z
        const gap=Math.abs(dx*c+dz*s)-separation
        if(gap< -2||gap>12)continue
        const score=Math.abs(gap)
        if(score<(scores.get(p.rank)??Infinity))scores.set(p.rank,score)
      }
    }
    const preferred=[...scores].sort((a,b)=>a[1]-b[1]||a[0]-b[0]).map(([i])=>allocator.candidates[i])
    return preferred.concat(allocator.candidates.filter(p=>!scores.has(p.rank)))
  }
  for(const request of requests) {
    const {name}=request
    if(exhausted.has(name))continue
    let chosen
    if(!orders.has(name))orders.set(name,order(request))
    const candidates=orders.get(name)
    for(let i=nextCandidate.get(name)??0;i<candidates.length;i++) {
      chosen=allocator.at(request,candidates[i],occupied)
      if(chosen){nextCandidate.set(name,i+1);break}
    }
    if(!chosen){exhausted.add(name);continue}
    lots.push(chosen.lot);placements.push(chosen)
    allocator.occupy(occupied,chosen)
  }
  return lots
}

export function cityTemplate(names,config,designs,random,spacing,phase) {
  const shape=config.cityShape/100,seed=Math.floor(phase*1e8)
  const profiles=new Map()
  const requests=names.map(({name,reserved})=>{
    if(!profiles.has(name))profiles.set(name,{name,setback:spacing.setback(designs[name],random),gap:spacing.lotGap(random)})
    return {...profiles.get(name),reserved}
  })
  // Protect per-city reservations, then prioritise wide-frontage facilities
  // and place the largest remaining footprints before smaller homes.
  requests.sort((a,b)=>Number(b.reserved)-Number(a.reserved)||
    (designs[b.name].placementPriority??0)-(designs[a.name].placementPriority??0)||
    designs[b.name].halfWidth*(b.setback+designs[b.name].back)-
    designs[a.name].halfWidth*(a.setback+designs[a.name].back))
  const meanDepth=requests.length?requests.reduce((sum,r)=>sum+r.setback+designs[r.name].back,0)/requests.length:22
  const meanWidth=requests.length?requests.reduce((sum,r)=>sum+2*designs[r.name].halfWidth+r.gap,0)/requests.length:15
  const pitch=Math.max(36,meanDepth*1.65+5,meanWidth*2.55)
  // A block needs room for the deeper civic frontage plus an ordinary
  // opposing lot. Bound the adjustment to avoid excessive road loss.
  const depths=requests.map(r=>r.setback+designs[r.name].back).sort((a,b)=>a-b)
  const typical=depths[Math.floor(depths.length/2)]??meanDepth
  const deep=depths.at(-1)??meanDepth
  const basePitch=pitch*(1-.035*shape)
  return {shape,seed,requests,basePitch,pitch:Math.max(basePitch,Math.min(basePitch*1.12,deep+typical+1)),
    meanDepth,culDeSacs:config.culDeSacs}
}

// Move individual duplicated non-residential designs within the already
// fitted land. Never sacrifice a building/reservation if spacing is tight.
// Same turnaround and immediate-neighbour conflicts outweigh a preference
// for separate neighbourhoods. Different models incur no spacing penalty.
export function spreadCityWorkplaces(plan,requests,designs,accept) {
  const lots=plan.lots.slice(),roads=plan.roads
  const groups=Map.groupBy(lots.filter(lot=>dispersedBuildingTypes.has(lot.name)),lot=>lot.name)
  if(![...groups.values()].some(peers=>peers.length>1))return plan
  const spacing=Math.min(100,Math.max(45,plan.pitch*1.5))
  const sameBulb=(a,b)=>roads[a.roadIndex].culDeSac!==undefined&&roads[a.roadIndex].culDeSac===roads[b.roadIndex].culDeSac
  const close=(a,b)=>sameBulb(a,b)||Math.hypot(a.x-b.x,a.z-b.z)<45
  function cost(a,b) {
    const d=Math.hypot(a.x-b.x,a.z-b.z)
    return (sameBulb(a,b)?100:0)+
      10*Math.max(0,1-d/45)**2+Math.max(0,1-d/spacing)**2
  }
  const allocator=lotAllocator(roads,requests,designs,plan.seed,accept)
  const peers=lot=>lots.filter(other=>other!==lot&&other.name===lot.name)
  const requestFor=lot=>({...allocator.profiles.get(lot.name),reserved:lot.reserved})
  function entrance(lot) {
    const r=roads[lot.roadIndex],c=Math.cos(r.angle),s=Math.sin(r.angle)
    return {r,i:lot.roadIndex,side:lot.side,along:(lot.x-r.x)*c+(lot.z-r.z)*s-lot.side*(designs[lot.name].entryX??0)}
  }
  // If free frontage cannot resolve an immediate conflict, try trading a
  // doorway with a different design. Recheck BOTH footprints and accesses.
  function swap(i) {
    const a=lots[i],same=peers(a)
    if(!same.some(b=>close(a,b)))return false
    const score=lot=>same.reduce((sum,b)=>sum+cost(lot,b),0),original=score(a)
    const alternatives=lots.flatMap((b,j)=>b.name===a.name||same.some(p=>close(b,p))?[]:[{j,b,estimate:score(b)}])
      .sort((a,b)=>a.estimate-b.estimate).slice(0,32)
    for(const {j,b} of alternatives) {
      const others=dispersedBuildingTypes.has(b.name)?peers(b):[]
      const otherScore=lot=>others.reduce((sum,p)=>sum+cost(lot,p),0)
      const occupied=allocator.occupancy(lots.filter((_,k)=>k!==i&&k!==j))
      const first=allocator.at(requestFor(a),entrance(b),occupied,score,original)
      if(!first||same.some(p=>close(first.lot,p)))continue
      allocator.occupy(occupied,first)
      const second=allocator.at(requestFor(b),entrance(a),occupied,otherScore,original+otherScore(b)-first.cost)
      if(!second||others.some(p=>close(second.lot,p)&&!close(b,p)))continue
      lots[i]=first.lot;lots[j]=second.lot
      return true
    }
    return false
  }
  // Bounded deterministic sweeps. Each accepted move strictly lowers
  // the total pair penalty, even when not every conflict can be removed.
  for(let pass=0;pass<2;pass++) {
    let changed=false
    for(let i=0;i<lots.length;i++) {
      const original=lots[i]
      if(!dispersedBuildingTypes.has(original.name))continue
      const same=peers(original)
      const score=lot=>same.reduce((sum,other)=>sum+cost(lot,other),0)
      let best=score(original),chosen
      if(best<1e-9)continue
      const occupied=allocator.occupancy(lots.filter((_,j)=>i!==j))
      const request=requestFor(original)
      for(const candidate of allocator.candidates) {
        const placement=allocator.at(request,candidate,occupied,score,best)
        if(!placement)continue
        best=placement.cost;chosen=placement.lot
        if(best<1e-9)break
      }
      if(chosen){lots[i]=chosen;changed=true}
      if(swap(i))changed=true
    }
    if(!changed)break
  }
  return {...plan,lots}
}

// Size specifies the target diameter across the rounded street district,
// not a building or street quota. A broad oval is allowed for terrain fit.
// Roads are laid out even when the user requests no buildings.
export function cityPlan(template,designs,span,aspect=1,small=false) {
  const preferred=fitCityPlan(template,designs,span,aspect,small)
  if(small||!template.basePitch||template.pitch<=template.basePitch+.01||preferred?.lots.length===template.requests.length)return preferred
  const fallback=fitCityPlan({...template,pitch:template.basePitch},designs,span,aspect,small)
  const score=p=>p?p.lots.length+p.lots.filter(l=>l.reserved).length*.1:-Infinity
  return score(fallback)>score(preferred)?fallback:preferred
}

function fitCityPlan(template,designs,span,aspect,small) {
  const {shape,seed,requests,meanDepth,culDeSacs}=template
  // Reserve space for outward-facing lots and roadside furnishings. A
  // narrow/small town has fewer blocks, not compressed roads or buildings.
  const reserve=small?12:Math.max(28,Math.min(56,meanDepth*2))
  const run=Math.max(42,span-reserve)
  const long=small?1:Math.max(2,Math.round(run/template.pitch))
  const short=small?0:Math.max(2,Math.round(long*aspect))
  let pitch=small?run*.85:run/long
  // Roads and lots must stay inside the requested span. Shape variation
  // and perimeter bulbs can increase it, so re-fit the road scale if needed.
  for(let attempt=0;attempt<5;attempt++) {
    const plan=network(small?1:short,small?0:long,pitch,shape,seed,small?0:culDeSacs)
    const lots=populate(plan.roads,requests,designs,seed)
    const corners=[...plan.roads.flatMap(r=>roadStrip(r,2*curb))]
    for(const lot of lots) {
      const d=designs[lot.name],shift=lot.side*(d.back-d.front)/2,c=Math.cos(lot.angle),s=Math.sin(lot.angle)
      corners.push(...box(lot.x-s*shift,lot.z+c*shift,lot.angle,d.halfWidth,(d.front+d.back)/2))
    }
    const xs=corners.map(p=>p[0]),zs=corners.map(p=>p[1])
    const width=Math.max(...xs)-Math.min(...xs),depth=Math.max(...zs)-Math.min(...zs)
    const actual=Math.max(width,depth)
    if(actual<=span+.01)return {...plan,lots,span:actual,width,depth,seed,pitch,small}
    pitch*=Math.max(.8,(span-4)/actual)
  }
  return null
}

// Round elbows created by the final road-pruning pass. This is intentionally
// after lot placement: the existing buildings, entrances and driveways are
// fixed obstacles, not candidates for relocation.
const endpoint=(r,sign)=>[r.x+sign*r.length/2*Math.cos(r.angle),r.z+sign*r.length/2*Math.sin(r.angle)]
const endpointKey=p=>p.map(x=>Math.round(x*1e5)).join(',')
const turnAngle=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)))
function incidence(roads) {
  const graph=new Map()
  for(const r of roads)for(const sign of [-1,1]) {
    const key=endpointKey(endpoint(r,sign))
    if(!graph.has(key))graph.set(key,[])
    graph.get(key).push({r,sign})
  }
  return graph
}
const outward=({r,sign})=>r.angle+(sign===1?Math.PI:0)
function reverseRoad(r) {
  return {...r,angle:r.angle+Math.PI,startMiter:r.endMiter,endMiter:r.startMiter}
}
function fromEnd(e) {
  return e.sign===-1?{...e.r}:reverseRoad(e.r)
}
function chainRoads(roads) {
  const graph=incidence(roads),seen=new Set(),out=[],sourceIndices=[]
  let streetCount=0
  function next(e) {
    const others=graph.get(endpointKey(endpoint(e.r,e.sign))).filter(p=>p.r!==e.r)
    // Retain original through-streets at true intersections. Merge smooth
    // degree-two joints (including our newly inserted rounded bends).
    return others.find(p=>p.r.street===e.r.street)??(others.length===1&&
      e.r.culDeSac===undefined&&others[0].r.culDeSac===undefined&&
      Math.abs(Math.PI-turnAngle(outward(e),outward(others[0])))<Math.PI/9?others[0]:undefined)
  }
  function trace(start) {
    let e=start
    const street='city:'+streetCount++
    while(e&&!seen.has(e.r)) {
      seen.add(e.r)
      const {source,...r}=fromEnd(e)
      out.push({...r,street});sourceIndices.push(source)
      e=next({r:e.r,sign:-e.sign})
    }
  }
  // Original circular turnaround chains are kept in their original order
  // and orientation; their access spur is a distinct street.
  for(const r of roads)if(r.culDeSac!==undefined&&!seen.has(r)) {
    const street='city:'+streetCount++
    for(const p of roads)if(p.street===r.street) {
      seen.add(p);const {source,...q}=p;out.push({...q,street});sourceIndices.push(source)
    }
  }
  for(const r of roads)for(const sign of [-1,1])
    if(!seen.has(r)&&!next({r,sign}))trace({r,sign})
  for(const r of roads)if(!seen.has(r))trace({r,sign:-1})
  const junctions=new Set()
  for(const entries of incidence(out).values())for(const [i,{r:a}] of entries.entries())for(const {r:b} of entries.slice(i+1)) {
    if(a.street===b.street)continue
    const angle=Math.round(Math.acos(Math.min(1,Math.abs(Math.cos(a.angle-b.angle))))*360/Math.PI)/2
    if(angle>0)junctions.add(angle)
  }
  return {roads:out,sourceIndices,streetCount,junctions:[...junctions].sort((a,b)=>a-b)}
}

export function roundPrunedCorners(cleanup,lots,designs,shape,clear=()=>true) {
  if(!shape)return cleanup
  let roads=cleanup.roads.map((r,i)=>({...r,source:cleanup.sourceIndices[i]}))
  const byRoad=new Map(),sharedFrontage=new Set(),obstacles=index(),accessPaths=index(),stripCache=new WeakMap()
  for(const lot of lots) {
    const d=designs[lot.name],c=Math.cos(lot.angle),s=Math.sin(lot.angle)
    for(const i of lot.frontageRoads??[])sharedFrontage.add(i)
    if(!byRoad.has(lot.roadIndex))byRoad.set(lot.roadIndex,[])
    byRoad.get(lot.roadIndex).push(lot)
    const shift=lot.side*(d.back-d.front)/2
    obstacles.add(polygon(box(lot.x-s*shift,lot.z+c*shift,lot.angle,d.halfWidth,(d.front+d.back)/2)))
    for(const [entry,front,width] of [[d.entryX??0,d.doorZ??d.front,1.55],...siteDriveways(d).map(drive=>[drive.x,d.front,drive.width])]) {
      const length=lot.setback-front-curb,across=-lot.side*(front+length/2),along=-lot.side*entry
      accessPaths.add(polygon(box(lot.x+c*along-s*across,lot.z+s*along+c*across,lot.angle,width/2,length/2)))
    }
  }
  let graph=incidence(roads),roundedCorners=0
  // Only work on the original sharp, two-way corners, not intersections
  // or the many existing gentle chords of the original S-curves.
  const candidates=[...graph].filter(([,pair])=>pair.length===2&&
    pair.every(e=>e.r.culDeSac===undefined)&&
    Math.abs(turnAngle(outward(pair[0]),outward(pair[1]))-Math.PI/2)<.12).map(([key])=>key)
  function trim(e,length) {
    const remove=[],initial=outward(e)
    while(e&&e.r.culDeSac===undefined&&turnAngle(initial,outward(e))<.25) {
      const r=fromEnd(e),a=endpoint(r,-1),b=endpoint(r,1)
      if(sharedFrontage.has(r.source))return
      const lotList=byRoad.get(r.source)??[]
      if(length>r.length+.01) {
        if(lotList.length)return
        remove.push(e.r);length-=r.length
        const pair=graph.get(endpointKey(b))
        if(pair?.length!==2)return
        e=pair.find(p=>p.r!==e.r)
        continue
      }
      // Never erase an occupied chord; retain clearance for every access
      // centre and its full width at the shortened road's new cap.
      if(r.length-length<1||length<.05)return
      const point=[lerp(a[0],b[0],length/r.length),lerp(a[1],b[1],length/r.length)]
      for(const lot of lotList) {
        const d=designs[lot.name],t=(lot.x-a[0])*Math.cos(r.angle)+(lot.z-a[1])*Math.sin(r.angle)
        const side=lot.side*(Math.cos(lot.angle-r.angle)>0?1:-1)
        for(const [entry,width] of [[d.entryX??0,1.55],...siteDriveways(d).map(drive=>[drive.x,drive.width])])
          if(t-side*entry<length+width/2+.35)return
      }
      const shortened={...r,...segment(point,b,r.street)}
      delete shortened.startMiter
      return {point,r:shortened,remove:[...remove,e.r]}
    }
  }
  for(const key of candidates) {
    const pair=graph.get(key)
    if(pair?.length!==2)continue
    for(const radius of [12,10,8,6.5]) {
      const a=trim(pair[0],radius),b=trim(pair[1],radius)
      if(!a||!b||a.remove.some(r=>b.remove.includes(r)))continue
      const first=reverseRoad(a.r),last=b.r
      const A=a.point,B=b.point,h=radius*.55228475
      const P=[A[0]+h*Math.cos(first.angle),A[1]+h*Math.sin(first.angle)]
      const Q=[B[0]-h*Math.cos(last.angle),B[1]-h*Math.sin(last.angle)]
      const points=[A]
      for(let i=1;i<9;i++) {
        const t=i/9,u=1-t
        points.push(A.map((v,j)=>u*u*u*v+3*u*u*t*P[j]+3*u*t*t*Q[j]+t*t*t*B[j]))
      }
      points.push(B)
      const curve=points.slice(1).map((p,i)=>segment(points[i],p,'rounded:'+key))
      const chain=[first,...curve,last]
      for(let i=1;i<chain.length;i++)join(chain[i-1],chain[i])
      if(chain.some(r=>r.length-curb*Math.abs((r.endMiter??0)-(r.startMiter??0))<=.01)||
        chain.slice(1).some((r,i)=>turnAngle(r.angle,chain[i].angle)>Math.PI/9))continue
      const gone=new Set([...a.remove,...b.remove])
      const strips=curve.map(r=>polygon(roadStrip(r,2*curb)))
      // A corner may cut across a building on the inside of the bend.
      // Check the actual full-width strip, not just the centre line.
      if(strips.some(p=>obstacles.blocked(p))||chain.some(r=>!clear(r)))continue
      const others=roads.filter(r=>!gone.has(r))
      const otherStrips=others.map(r=>{
        if(!stripCache.has(r))stripCache.set(r,polygon(roadStrip(r,2*curb)))
        return stripCache.get(r)
      })
      if(strips.some(p=>otherStrips.some(q=>overlaps(p,q))))continue
      // Keep the original access paths clear of new asphalt.
      if(curve.some(r=>accessPaths.blocked(polygon(roadStrip(r,roadWidth)))))continue
      // Keep the original orientations and IDs on the surviving pieces;
      // chainRoads will join them to the new arc by endpoint afterwards.
      const orient=(r,original)=>turnAngle(r.angle,original.angle)<.01?r:reverseRoad(r)
      roads=[...others,orient(first,a.remove.at(-1)),...curve,orient(last,b.remove.at(-1))]
      graph=incidence(roads);roundedCorners++;break
    }
  }
  if(!roundedCorners)return {...cleanup,stats:{...cleanup.stats,roundedCorners:0}}
  const result=chainRoads(roads)
  return {...cleanup,...result,stats:{...cleanup.stats,roundedCorners}}
}
