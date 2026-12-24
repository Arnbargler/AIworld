// Small inside-corner chamfers on final road pieces. All coordinates are
// metres in the same plane as roadStrip; the centre lines remain unchanged.
import { roadWidth,sidewalkWidth } from './settings.js'

const half=roadWidth/2,outerHalf=half+sidewalkWidth,tau=2*Math.PI
const key=(x,z)=>Math.round(x*1e4)+','+Math.round(z*1e4)
const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
const shift=(p,d,k)=>[p[0]+d[0]*k,p[1]+d[1]*k]
const normal=d=>[-d[1],d[0]]
const cachedBounds=new WeakMap()
function bounds(poly){
  let box=cachedBounds.get(poly)
  if(!box){
    box=[Math.min(...poly.map(p=>p[0])),Math.min(...poly.map(p=>p[1])),
      Math.max(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[1]))]
    cachedBounds.set(poly,box)
  }
  return box
}
export const inRoadPolygon=(p,poly)=>poly.every((a,i)=>cross(a,poly[(i+1)%poly.length],p)<=1e-5)
export function roadPolygonsOverlap(a,b){
  const A=bounds(a),B=bounds(b)
  if(A[0]>=B[2]-.001||A[2]<=B[0]+.001||A[1]>=B[3]-.001||A[3]<=B[1]+.001)return false
  for(const p of [a,b])for(let i=0;i<p.length;i++){
    const q=p[i],r=p[(i+1)%p.length],nx=r[1]-q[1],nz=q[0]-r[0],eps=.001*Math.hypot(nx,nz)
    const u=a.map(v=>v[0]*nx+v[1]*nz),v=b.map(v=>v[0]*nx+v[1]*nz)
    if(Math.max(...u)<=Math.min(...v)+eps||Math.max(...v)<=Math.min(...u)+eps)return false
  }
  return true
}
export function nearRoadPolygon(p,poly,margin){
  const [a,b,c,d]=bounds(poly)
  if(p[0]<a-margin||p[0]>c+margin||p[1]<b-margin||p[1]>d+margin)return false
  if(inRoadPolygon(p,poly))return true
  return poly.some((a,i)=>{
    const b=poly[(i+1)%poly.length],dx=b[0]-a[0],dz=b[1]-a[1]
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz)))
    return (p[0]-a[0]-dx*t)**2+(p[1]-a[1]-dz*t)**2<margin*margin
  })
}
function hull(points){
  const sorted=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1])
  // Clockwise convex polygon (renderer/traffic use the same convention).
  const side=ps=>{
    const out=[]
    for(const p of ps){
      while(out.length>1&&cross(out.at(-2),out.at(-1),p)>=-1e-9)out.pop()
      out.push(p)
    }
    return out.slice(0,-1)
  }
  return [...side(sorted),...side(sorted.reverse())]
}
export function cornerChamfers(roads,accept=()=>true){
  const nodes=new Map(),joins=[]
  for(const road of roads){
    const angle=road.angle??(road.vertical?Math.PI/2:0),d=[Math.cos(angle),Math.sin(angle)]
    for(const sign of [1,-1]){
      const p=shift([road.x,road.z],d,-sign*road.length/2),k=key(...p)
      if(!nodes.has(k))nodes.set(k,{p,arms:[]})
      const h=(angle+(sign===1?0:Math.PI)+tau)%tau
      nodes.get(k).arms.push({h,d:d.map(v=>v*sign||0),road,end:key(...shift(p,d,sign*road.length))})
    }
  }
  // Procedural streets are tessellated into ~5 m chords, even on nearly
  // straight approaches. Measure the continuous approach, not just its
  // first piece; never extend past a separate junction or sharp bend.
  function reach(first){
    let arm=first,total=0
    const seen=new Set()
    while(arm&&!seen.has(arm.road)&&!arm.road.turnaround){
      const alignment=arm.d[0]*first.d[0]+arm.d[1]*first.d[1]
      if(alignment<Math.cos(Math.PI/18))break
      seen.add(arm.road);total+=arm.road.length*alignment
      if(total>=14)break
      const next=nodes.get(arm.end)?.arms
      if(next?.length!==2)break
      arm=next.find(a=>a.road!==arm.road)
    }
    return total
  }
  for(const {p,arms} of nodes.values()){
    if(arms.length<2||arms.some(a=>a.road.turnaround))continue
    arms.sort((a,b)=>a.h-b.h)
    for(const [i,a] of arms.entries()){
      const b=arms[(i+1)%arms.length],gap=(b.h-a.h+tau)%tau
      // Between adjacent arms only: no fill at terminals, near-straight
      // curve chords, U-turns or the outside of a road bend.
      if(gap<Math.PI/4||gap>3*Math.PI/4)continue
      const cot=1/Math.tan(gap/2),u=a.d,v=b.d,available=Math.min(reach(a),reach(b))
      // Intersection of the two inside edges of equal-width road strips.
      const vertex=w=>shift(shift(p,u,w*cot),normal(u),w)
      const C=vertex(half),O=vertex(outerHalf)
      for(const cut of [2.5,1.75,1]){
        if(available<outerHalf*cot+cut+.5)continue
        const A=shift(C,u,cut),B=shift(C,v,cut)
        // Overlap the old edge paint by a small strip, so it can be clipped
        // and replaced by one diagonal edge line without coincident asphalt.
        const asphalt=hull([C,A,B,shift(A,normal(u),-.35),shift(B,normal(v),.35),
          shift(shift(C,normal(u),-.35),normal(v),.35)])
        const outer=hull([...asphalt,O,shift(O,u,cut),shift(O,v,cut)])
        const join={asphalt,outer,chamfer:{origin:p,node:key(...p),arms:[u,v],edge:[A,B],cut}}
        if(accept(join)){joins.push(join);break}
      }
    }
  }
  return joins
}
