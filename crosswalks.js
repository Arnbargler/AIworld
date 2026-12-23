// Deterministic, static crosswalks on finished (including manual) road geometry.
// One strip record per crossing; no object, light or per-frame mesh.
import { roadWidth,sidewalkWidth } from './client/settings.js'
import { roadStrip } from './client/assets/road-surface.js'

export const crossingDepth=2.8,curb=roadWidth/2,waitingEdge=curb+.65
const cell=12,key=(x,z)=>x*4096+z
const endpoint=(x,z)=>Math.round(x*1e4)+','+Math.round(z*1e4)
const heading=r=>r.angle??(r.vertical?Math.PI/2:0)
const local=(r,p)=>{const dx=p.x-r.x,dz=p.z-r.z,c=Math.cos(r.angle),s=Math.sin(r.angle);return {along:dx*c+dz*s,across:-dx*s+dz*c}}
export const crossingLocal=local
export function crossingPoint(r,along,across){
  const c=Math.cos(r.angle),s=Math.sin(r.angle)
  return {x:r.x+c*along-s*across,y:r.y,z:r.z+s*along+c*across}
}
const contains=(poly,p)=>poly.every(([x,z],i)=>{
  const [u,v]=poly[(i+1)%poly.length];return (u-x)*(p.z-z)-(v-z)*(p.x-x)<=1e-5
})
function buckets(items,bounds){
  const cells=new Map()
  for(const item of items){
    const [a,b,c,d]=bounds(item)
    for(let i=Math.floor(a/cell);i<=Math.floor(c/cell);i++)for(let j=Math.floor(b/cell);j<=Math.floor(d/cell);j++){
      const k=key(i,j);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(item)
    }
  }
  return {at:(x,z)=>cells.get(key(Math.floor(x/cell),Math.floor(z/cell)))??[],
    near(x,z,r){
      const found=new Set()
      for(let i=Math.floor((x-r)/cell);i<=Math.floor((x+r)/cell);i++)for(let j=Math.floor((z-r)/cell);j<=Math.floor((z+r)/cell);j++)
        for(const item of cells.get(key(i,j))??[])found.add(item)
      return found
    }}
}
const polyBounds=p=>[Math.min(...p.map(q=>q[0])),Math.min(...p.map(q=>q[1])),Math.max(...p.map(q=>q[0])),Math.max(...p.map(q=>q[1]))]
const square=(p,r)=>[p.x-r,p.z-r,p.x+r,p.z+r]
export function crossingIndex(villages=[]){
  const crossings=villages.flatMap(v=>v.crosswalks??[])
  const index=buckets(crossings,c=>square(c,Math.hypot(c.depth/2,waitingEdge)+.2))
  return {crossings,at(p,margin=0){
    return index.at(p.x,p.z).find(c=>Math.abs(p.y-c.y)<.6&&Math.abs(local(c,p).along)<=c.depth/2+margin&&Math.abs(local(c,p).across)<=waitingEdge+margin)
  },near:(x,z,r)=>index.near(x,z,r)}
}
export function roadIndex(villages=[]){
  const roads=villages.flatMap(v=>(v.roads??[]).map(r=>{
    const road={...r,angle:heading(r),y:v.y}
    const poly=roadStrip(road,roadWidth),outer=roadStrip(road,roadWidth+2*sidewalkWidth)
    return {...road,poly,outer}
  }))
  const index=buckets(roads,r=>polyBounds(r.outer))
  return {count:roads.length,at(p,margin=0){
    let best,score=Infinity
    for(const r of index.at(p.x,p.z)){
      if(Math.abs(r.y-p.y)>.6||!contains(margin?r.outer:r.poly,p))continue
      const q=local(r,p)
      if(Math.abs(q.across)<score){score=Math.abs(q.across);best=r}
    }
    return best
  },near:(x,z,r)=>index.near(x,z,r)}
}

// Traverse real road chords from junctions, not arbitrary render subdivisions.
// Choose a sufficiently straight, fully paved stripe with clear sidewalk ends.
export function generateCrosswalks(villages,props=[]){
  const blockers=buckets(props.filter(p=>p.radius>0),p=>square(p,p.radius+(p.halfLength??0)+.5))
  for(const [vi,v] of villages.entries()){
    const nodes=new Map(),edges=[],crossings=[]
    const node=p=>{const k=endpoint(p.x,p.z);if(!nodes.has(k))nodes.set(k,{...p,edges:[]});return nodes.get(k)}
    for(const raw of v.roads??[]){
      if(raw.length<.05)continue
      const r={...raw,angle:heading(raw),y:v.y}
      const a=node(crossingPoint(r,-r.length/2,0)),b=node(crossingPoint(r,r.length/2,0))
      if(a===b)continue
      const e={r,a,b};a.edges.push(e);b.edges.push(e);edges.push(e)
    }
    const pavement=buckets(edges.map(e=>({e,poly:roadStrip(e.r,roadWidth),outer:roadStrip(e.r,roadWidth+2*sidewalkWidth)})),q=>polyBounds(q.outer))
    const junctions=buckets([...nodes.values()].filter(n=>n.edges.length>2),n=>square(n,5.5))
    function tryAt(e,d,kind){
      if(e.r.turnaround)return false
      const c={...crossingPoint(e.r,d-e.r.length/2,0),angle:e.r.angle,depth:crossingDepth,kind}
      if(crossings.some(q=>Math.hypot(q.x-c.x,q.z-c.z)<11)||junctions.at(c.x,c.z).some(n=>Math.hypot(n.x-c.x,n.z-c.z)<5.5))return false
      for(const a of [-crossingDepth/2,0,crossingDepth/2]){
        for(const side of [-1,1]){
          for(const b of [0,.6,1.2,1.8,2.4,curb-.03]){
            const p=crossingPoint(c,a,side*b)
            if(!pavement.at(p.x,p.z).some(q=>contains(q.poly,p)))return false
          }
          const p=crossingPoint(c,a,side*waitingEdge),near=pavement.at(p.x,p.z)
          if(near.some(q=>contains(q.poly,p))||!near.some(q=>contains(q.outer,p)))return false
          if(blockers.at(p.x,p.z).some(o=>Math.abs(o.y-v.y)<1.5&&Math.hypot(p.x-o.x,p.z-o.z)<o.radius+(o.halfLength??0)+.45))return false
        }
      }
      crossings.push({...c,id:vi+':'+crossings.length});return true
    }
    function chain(start,edge){
      let n=start,e=edge,length=0;const parts=[],seen=new Set()
      while(e&&!seen.has(e)){
        seen.add(e);const forward=e.a===n
        parts.push({e,forward,start:length});length+=e.r.length
        n=forward?e.b:e.a
        if(n.edges.length!==2||n===start)break
        e=n.edges.find(q=>q!==e)
      }
      return {parts,length,end:n}
    }
    function at(run,d,kind){
      if(d<1||d>run.length-1)return false
      const p=run.parts.findLast(p=>p.start<=d),along=d-p.start
      return tryAt(p.e,p.forward?along:p.e.r.length-along,kind)
    }
    for(const n of nodes.values())if(n.edges.length>2)for(const e of n.edges){
      const run=chain(n,e)
      // Prefer some storage between crossing and junction, then shorter
      // approaches where the existing road network actually has room.
      for(const d of [10,12,8,14,6])if(at(run,d,'junction'))break
    }
    const visited=new Set()
    for(const n of nodes.values())if(n.edges.length!==2)for(const e of n.edges){
      if(visited.has(e))continue
      const run=chain(n,e);for(const p of run.parts)visited.add(p.e)
      if(run.length>=55||n.edges.length===1&&run.end.edges.length===1&&run.length>=18){
        const count=Math.max(1,Math.floor(run.length/65))
        for(let i=1;i<=count;i++){
          const d=run.length*i/(count+1)
          for(const offset of [0,3,-3,6,-6])if(at(run,d+offset,'midblock'))break
        }
      }
    }
    v.crosswalks=crossings
  }
}
