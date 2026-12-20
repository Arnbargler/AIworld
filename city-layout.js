// Road-first city generation. Only the zero-shape legacy grid assigns
// buildings to predetermined rows. Here every verge is a potential lot.
import { roadWidth,sidewalkWidth } from './client/settings.js'
import { roadStrip } from './client/assets/road-surface.js'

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

function network(nx,nz,pitch,shape,seed) {
  const xs=[0],zs=[0]
  for(let i=0;i<nx;i++) xs.push(xs.at(-1)+pitch*(1+shape*.36*(noise(seed,i,0,1)-.5)))
  for(let j=0;j<nz;j++) zs.push(zs.at(-1)+pitch*(1+shape*.36*(noise(seed,0,j,2)-.5)))
  const nodes=zs.flatMap((z,j)=>xs.map((x,i)=>({
    i,j,p:[x+(i===Math.floor(nx/2)?0:shape*pitch*.18*(noise(seed,i,j,3)-.5)),
      z+(j===Math.floor(nz/2)?0:shape*pitch*.18*(noise(seed,i,j,4)-.5))],links:new Map()
  })))
  const at=(i,j)=>nodes[j*(nx+1)+i]
  const cells=[]
  // Prune selected end blocks to make an irregular, connected footprint.
  // Keep a continuous central strip so every block is reachable.
  const topLeft=noise(seed,1,2,7)<.5,bottomLeft=noise(seed,2,3,7)<.5
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) {
    let cut=false
    if(shape>=.2&&nx>=2&&nz>=2) {
      const trim=shape>=.8&&nx>=5?2:1
      if(j===0) cut=topLeft?i<trim:i>=nx-trim
      if(j===nz-1) cut=bottomLeft?i<trim:i>=nx-trim
      if(shape>=.8&&nz>=4&&nx>=3) {
        if(j===1&&noise(seed,0,0,11)>.35) cut||=topLeft?i===0:i===nx-1
        if(j===nz-2&&noise(seed,0,0,12)>.55) cut||=bottomLeft?i===0:i===nx-1
      }
    }
    if(!cut) cells.push([at(i,j),at(i+1,j),at(i+1,j+1),at(i,j+1)])
  }
  const edges=[]
  for(const cell of cells) for(let d=0;d<4;d++) {
    const a=cell[d],b=cell[(d+1)%4]
    if(a.links.has(d)) {a.links.get(d).uses++;continue}
    const e={a,b,d,uses:1}
    a.links.set(d,e);b.links.set(opposite(d),e);edges.push(e)
  }
  // Merge a few blocks at higher wonkiness. Only remove interior links
  // between junctions and retain connectivity (test by traversal).
  function connected() {
    const active=nodes.filter(n=>n.links.size)
    const seen=new Set(active.slice(0,1))
    for(const n of seen) for(const e of n.links.values()) seen.add(e.a===n?e.b:e.a)
    return seen.size===active.length
  }
  for(const e of edges) if(e.uses===2&&e.a.links.size>=3&&e.b.links.size>=3&&
    noise(seed,e.a.i,e.a.j,e.d+18)<shape*.24) {
    e.a.links.delete(e.d);e.b.links.delete(opposite(e.d))
    if(connected()) e.removed=true
    else {e.a.links.set(e.d,e);e.b.links.set(opposite(e.d),e)}
  }
  function radius(node) {
    if(node.links.size!==2) return 0
    const [a,b]=node.links.keys()
    if(opposite(a)===b) return 0
    // Minimum inner sidewalk radius is positive. Leave at least half
    // each block edge for the connecting road between rounded corners.
    return Math.min(10+shape*5,pitch*.21,...[...node.links].map(([d,e])=>
      Math.abs((e.a===node?e.b:e.a).p[d%2]-node.p[d%2])*.24))
  }
  const continuation=(node,dir)=>node.links.size===2?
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
  const polygons=cells.map(cell=>[cell[0].p,cell[3].p,cell[2].p,cell[1].p])
  polygons.push(...roads.map(r=>roadStrip(r,2*curb)))
  return {roads,polygons,streetCount:count,junctions:[...junctions]}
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
    blocked(p){const seen=new Set();return visit(p,k=>{
      for(const q of cells.get(k)??[]) if(!seen.has(q)) {
        seen.add(q);if(overlaps(p,q))return true
      }
    })}}
}

function populate(roads,requests,designs,seed) {
  const full=index(),pavement=index(),occupied=index()
  for(const r of roads) {
    full.add(polygon(roadStrip(r,2*curb)))
    pavement.add(polygon(roadStrip(r,roadWidth)))
  }
  const lanes=new Map()
  for(const [i,r] of roads.entries()) for(const side of [-1,1]) {
    const key=r.street+':'+side
    if(!lanes.has(key)) lanes.set(key,[])
    const lane=lanes.get(key)
    const steps=Math.max(1,Math.floor(r.length/2))
    for(let j=0;j<steps;j++) lane.push({r,side,along:-r.length/2+r.length*(j+.5)/steps,i})
  }
  const groups=[...lanes.values()].sort((a,b)=>noise(seed,a[0].i,a[0].side,21)-noise(seed,b[0].i,b[0].side,21))
  // Interleave street verges, leaving long runs of candidate positions in
  // order along each street rather than randomizing individual doorways.
  const candidates=[]
  for(let i=0;i<Math.max(...groups.map(g=>g.length));i++) for(const g of groups) if(g[i]) candidates.push(g[i])
  const lots=[],nextCandidate=new Map()
  for(const request of requests) {
    const {name,gap}=request,d=designs[name]
    let chosen
    for(let ci=nextCandidate.get(name)??0;ci<candidates.length;ci++) {
      const candidate=candidates[ci],{r,side,along}=candidate,c=Math.cos(r.angle),s=Math.sin(r.angle)
      // Anchor the door, rather than the building centre, to the actual
      // road chord. This works even on short segments of a rounded bend.
      const t=along+side*(d.entryX??0)
      if(d.driveway&&Math.abs(t-side*d.driveway.x)>r.length/2-.1) continue
      for(const extra of [0,2,4]) {
        const setback=request.setback+extra,x=r.x+c*t-s*side*setback,z=r.z+s*t+c*side*setback
        const shift=side*(d.back-d.front)/2
        const footprint=polygon(box(x-s*shift,z+c*shift,r.angle,d.halfWidth+gap*.45,(d.front+d.back)/2+.35))
        if(full.blocked(footprint)||occupied.blocked(footprint)) continue
        function access(entry,front,width) {
          const mid=(curb+setback-front)/2,u=t-side*entry
          return polygon(box(r.x+c*u-s*side*mid,r.z+s*u+c*side*mid,r.angle,width/2,(setback-front-curb)/2))
        }
        const paths=[access(d.entryX??0,d.doorZ??d.front,1.55)]
        if(d.driveway)paths.push(access(d.driveway.x,d.front,d.driveway.width))
        if(paths.some(p=>pavement.blocked(p)||occupied.blocked(p)))continue
        chosen={lot:{name,x,z,angle:r.angle,side,setback},footprint,paths};break
      }
      if(chosen){nextCandidate.set(name,ci+1);break}
    }
    if(!chosen)return null
    lots.push(chosen.lot);occupied.add(chosen.footprint)
    for(const p of chosen.paths)occupied.add(p)
  }
  return lots
}

export function organicTemplate(names,config,designs,random,spacing,rows,cols,phase) {
  const shape=config.cityShape/100,seed=Math.floor(phase*1e8)
  const profiles=new Map()
  const requests=names.map(name=>{
    if(!profiles.has(name)) profiles.set(name,{name,setback:spacing.setback(designs[name],random),gap:spacing.lotGap(random)})
    return profiles.get(name)
  })
  // The largest and deepest sites claim frontage first; small houses can
  // fill the remaining curved or straight roadside spaces.
  requests.sort((a,b)=>(designs[b.name].halfWidth*(b.setback+designs[b.name].back))-
    (designs[a.name].halfWidth*(a.setback+designs[a.name].back)))
  const meanDepth=requests.reduce((sum,r)=>sum+r.setback+designs[r.name].back,0)/requests.length
  const meanWidth=requests.reduce((sum,r)=>sum+2*designs[r.name].halfWidth+r.gap,0)/requests.length
  const pitch=Math.max(36,meanDepth*1.65+5,meanWidth*2.55)
  const extra=names.length>=35?1:0
  return {shape,seed,requests,pitch,nx:cols+extra,nz:Math.max(1,rows-1)+extra}
}
export function organicCity(template,designs,ratio,scale=1) {
  const {nx,nz,shape,seed,pitch,requests}=template
  const plan=network(nx,nz,pitch*ratio/100*scale,shape,seed)
  const lots=populate(plan.roads,requests,designs,seed)
  return lots?{...plan,lots}:null
}
