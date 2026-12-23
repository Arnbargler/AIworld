// Immutable two-way lane network built once from the final, rendered roads.
// All angles and positions are in the same x/z plane as roadStrip.
import { roadWidth } from './client/settings.js'
import { roadStrip } from './client/assets/road-surface.js'

import { carLength,carWidth } from './vehicle-footprint.js'
export { carLength,carWidth }
const offset=roadWidth/4
const bucketSize=12,bucket=(x,z)=>x+','+z
const key=(x,z)=>Math.round(x*1e4)+','+Math.round(z*1e4)
const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const shift=(p,d,k)=>[p[0]+d[0]*k,p[1]+d[1]*k]
const unit=(a,b)=>{const l=dist(a,b);return [(b[0]-a[0])/l,(b[1]-a[1])/l]}
const normal=d=>[-d[1],d[0]]
const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
const contains=(poly,p)=>poly.every((a,i)=>cross(a,poly[(i+1)%poly.length],p)<=1e-5)

function path(points) {
  const distances=[0]
  for(let i=1;i<points.length;i++)distances.push(distances.at(-1)+dist(points[i-1],points[i]))
  return {points,distances,length:distances.at(-1)}
}
export function lanePose(path,s) {
  s=Math.max(0,Math.min(s,path.length))
  let lo=1,hi=path.distances.length-1
  while(lo<hi){const mid=(lo+hi)>>1;if(path.distances[mid]<s)lo=mid+1;else hi=mid}
  const a=path.points[lo-1],b=path.points[lo],d=unit(a,b),t=s-path.distances[lo-1]
  return {x:a[0]+d[0]*t,z:a[1]+d[1]*t,yaw:Math.atan2(-d[0],-d[1])}
}

function cubic(a,b,c,d) {
  const count=Math.max(8,Math.ceil((dist(a,b)+dist(b,c)+dist(c,d))/.2)),points=[]
  for(let i=0;i<=count;i++){
    const t=i/count,u=1-t
    points.push(a.map((v,j)=>u*u*u*v+3*u*u*t*b[j]+3*u*t*t*c[j]+t*t*t*d[j]))
  }
  return path(points)
}

// Reject connectors that run outside the actual road strips and joins.
// Sample the footprint (not just the centre), including longitudinal edges.
function fits(p,polys) {
  if(p.length<.001)return false
  const count=Math.max(1,Math.ceil(p.length/.25))
  for(let i=0;i<=count;i++){
    const {x,z,yaw}=lanePose(p,p.length*i/count),d=[-Math.sin(yaw),-Math.cos(yaw)],n=normal(d)
    for(const f of [-carLength/2,0,carLength/2])for(const side of [-carWidth/2,0,carWidth/2]){
      const q=shift(shift([x,z],d,f),n,side)
      if(!polys.some(poly=>contains(poly,q)))return false
    }
  }
  return true
}

export function buildTrafficNetwork(villages=[]) {
  const lanes=[],nodes=[],pavementIndex=[]
  let rejected=0
  for(const [village,site] of villages.entries()){
    const index=new Map(),roads=[],joins=site.roadJoins??[]
    const node=(x,z)=>{
      const k=key(x,z)
      if(!index.has(k)){const n={id:nodes.length,x,z,y:site.y,edges:[]};index.set(k,n);nodes.push(n)}
      return index.get(k)
    }
    for(const road of site.roads??[]){
      if(!(road.length>.05))continue
      const angle=road.angle??(road.vertical?Math.PI/2:0),d=[Math.cos(angle),Math.sin(angle)]
      const a=node(road.x-d[0]*road.length/2,road.z-d[1]*road.length/2)
      const b=node(road.x+d[0]*road.length/2,road.z+d[1]*road.length/2)
      if(a===b)continue
      const poly=roadStrip({...road,angle},roadWidth)
      const r={road,a,b,d,poly};roads.push(r);a.edges.push(r);b.edges.push(r)
    }
    // Local pavement lookup includes adjacent chords; no city-wide scan per
    // sample, even for long segmented curves and complex manual junctions.
    const buckets=new Map()
    pavementIndex.push(buckets)
    for(const poly of [...roads.map(r=>r.poly),...joins.map(j=>j.asphalt)]){
      const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1])
      for(let x=Math.floor(Math.min(...xs)/bucketSize);x<=Math.floor(Math.max(...xs)/bucketSize);x++)
        for(let z=Math.floor(Math.min(...zs)/bucketSize);z<=Math.floor(Math.max(...zs)/bucketSize);z++){
          const k=bucket(x,z);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(poly)
        }
    }
    const pavement=(points,margin=3)=>{
      const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]),out=new Set()
      for(let x=Math.floor((Math.min(...xs)-margin)/bucketSize);x<=Math.floor((Math.max(...xs)+margin)/bucketSize);x++)
        for(let z=Math.floor((Math.min(...zs)-margin)/bucketSize);z<=Math.floor((Math.max(...zs)+margin)/bucketSize);z++)
          for(const p of buckets.get(bucket(x,z))??[])out.add(p)
      return [...out]
    }
    const incoming=new Map(),outgoing=new Map()
    const add=(map,n,l)=>{if(!map.has(n))map.set(n,[]);map.get(n).push(l)}
    for(const r of roads)for(const sign of [1,-1]){
      const from=sign===1?r.a:r.b,to=sign===1?r.b:r.a,d=r.d.map(v=>v*sign),n=normal(d)
      const cap=(node,miter)=>shift(shift([node.x,node.z],n,offset),r.d,miter*sign*offset)
      const start=cap(from,sign===1?r.road.startMiter??0:r.road.endMiter??0)
      const end=cap(to,sign===1?r.road.endMiter??0:r.road.startMiter??0)
      const available=(end[0]-start[0])*d[0]+(end[1]-start[1])*d[1]
      const trim=node=>Math.min(available*.40,node.edges.length===2?2.6:4.2)
      const a=shift(start,d,trim(from)),b=shift(end,d,-trim(to))
      if((b[0]-a[0])*d[0]+(b[1]-a[1])*d[1]<.05)continue
      const p=path([a,b])
      if(!fits(p,pavement(p.points)))continue
      const l={id:lanes.length,village,y:site.y,from:from.id,to:to.id,toKey:key(to.x,to.z),d,...p,turns:[]}
      lanes.push(l);add(incoming,to,l);add(outgoing,from,l)
    }
    for(const [n,arr] of incoming)for(const a of arr)for(const b of outgoing.get(n)??[]){
      const reverse=a.from===b.to
      // Ordinary intersections and curves never perform mid-road U-turns.
      // A bare terminal may use a turn only if its entire footprint fits.
      if(reverse&&n.edges.length>1)continue
      const start=a.points.at(-1),end=b.points[0],gap=dist(start,end)
      if(gap<.001)continue
      let chosen
      for(const scale of [.55,.35,.8,1.15]){
        const reach=Math.max(.15,gap*scale)
        const p=cubic(start,shift(start,a.d,reach),shift(end,b.d,-reach),end)
        if(fits(p,pavement(p.points))){chosen=p;break}
      }
      if(chosen)a.turns.push({to:b.id,...chosen})
      else rejected++
    }
  }
  // A one-car roaming test needs a route which can continue forever.
  // Remove nonreturning dead ends (without inventing pavement or teleporting).
  const live=new Set(lanes.map(l=>l.id)),predecessors=lanes.map(()=>[]),degree=lanes.map(l=>l.turns.length)
  for(const l of lanes)for(const t of l.turns)predecessors[t.to].push(l.id)
  const queue=lanes.filter(l=>!degree[l.id]).map(l=>l.id)
  for(const id of queue){
    if(!live.delete(id))continue
    for(const before of predecessors[id])if(--degree[before]===0)queue.push(before)
  }
  for(const l of lanes)l.turns=l.turns.filter(t=>live.has(l.id)&&live.has(t.to))
  const totals=new Map()
  for(const l of lanes)if(live.has(l.id))totals.set(l.village,(totals.get(l.village)??0)+l.length)
  const start=lanes.filter(l=>live.has(l.id)).sort((a,b)=>(totals.get(b.village)-totals.get(a.village))||b.length-a.length||a.id-b.id)[0]?.id??null
  const junctionPoints=nodes.filter(n=>n.edges.length>2&&!n.edges.some(e=>e.road.turnaround))
    .map(({id,x,y,z})=>({id,x,y,z}))
  return {lanes,pavementIndex,nodes:nodes.length,junctions:nodes.filter(n=>n.edges.length>2).length,junctionPoints,rejected,usable:live.size,start}
}

// Runtime steering may use pavement beyond the lane centre, but never
// sidewalks, grass or the island in a turnaround. Reuse the generation
// buckets without modifying the lane network or testing distant roads.
export function pavedCarPose(graph,village,{x,z,yaw}){
  const buckets=graph?.pavementIndex?.[village]
  if(!buckets)return false
  const dx=-Math.sin(yaw),dz=-Math.cos(yaw)
  for(const f of [-carLength/2,0,carLength/2])for(const side of [-carWidth/2,0,carWidth/2]){
    const q=[x+dx*f-dz*side,z+dz*f+dx*side]
    const polys=buckets.get(bucket(Math.floor(q[0]/bucketSize),Math.floor(q[1]/bucketSize)))
    if(!polys?.some(poly=>contains(poly,q)))return false
  }
  return true
}

// Compact optional debug view. Do not send the routing graph, cumulative
// arc lengths or full precision samples to every browser on island load.
export function trafficPreview(graph){
  const lanes=[],turns=[]
  const line=(out,a,b,y)=>out.push(...[a[0],y,a[1],b[0],y,b[1]].map(n=>Math.round(n*100)/100))
  for(const lane of graph?.lanes??[]){
    if(!lane.turns.length)continue
    const y=lane.y+.16,a=lane.points[0],d=lane.d
    line(lanes,a,lane.points.at(-1),y)
    for(let s=3;s<lane.length;s+=12){
      const x=a[0]+d[0]*s,z=a[1]+d[1]*s
      for(const side of [-1,1])line(lanes,[x,z],[x-d[0]*1.1-d[1]*side*.6,z-d[1]*1.1+d[0]*side*.6],y)
    }
    for(const turn of lane.turns){
      // The full validated samples stay on the server.
      const stride=Math.max(1,Math.floor(turn.points.length/Math.max(3,Math.ceil(turn.length/.8))))
      for(let i=0;i<turn.points.length-1;i+=stride)line(turns,turn.points[i],turn.points[Math.min(i+stride,turn.points.length-1)],y+.04)
    }
  }
  return {lanes,turns}
}
