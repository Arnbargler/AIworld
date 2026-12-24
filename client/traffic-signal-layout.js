// Static intersection geometry shared by generator and editor. No navigation
// searches, extra random draws, or per-frame geometry work.
import { roadWidth,sidewalkWidth } from './settings.js'
import { roadStrip } from './assets/road-surface.js'
import { nearRoadPolygon } from './road-corners.js'

export const signalKey=(x,z)=>Math.round(x*1e4)+','+Math.round(z*1e4)
const dot=(a,b)=>a.x*b.x+a.z*b.z
export function signalJunctions(roads=[]){
  const nodes=new Map()
  for(const r of roads){
    if(!(r.length>.05))continue
    const angle=r.angle??(r.vertical?Math.PI/2:0),dx=Math.cos(angle),dz=Math.sin(angle)
    for(const sign of [-1,1]){
      const x=r.x+sign*dx*r.length/2,z=r.z+sign*dz*r.length/2,k=signalKey(x,z)
      if(!nodes.has(k))nodes.set(k,{x,z,arms:[],turnaround:false})
      const n=nodes.get(k)
      n.turnaround||=!!r.turnaround
      n.arms.push({x:-sign*dx,z:-sign*dz,length:r.length})
    }
  }
  return [...nodes.values()].filter(n=>!n.turnaround&&n.arms.length>=3&&n.arms.length<=6).map(n=>{
    const arms=n.arms.sort((a,b)=>Math.atan2(a.z,a.x)-Math.atan2(b.z,b.x))
    const remaining=[...arms],groups=[]
    // Pair opposite approaches, not adjacent ones. Nonstandard junctions
    // get additional protected phases when there is no opposite arm.
    while(remaining.length){
      let pair=null,best=-.7
      for(let i=0;i<remaining.length;i++)for(let j=i+1;j<remaining.length;j++){
        const d=dot(remaining[i],remaining[j])
        if(d<best){best=d;pair=[i,j]}
      }
      const group=pair?[remaining[pair[0]],remaining[pair[1]]]:[remaining[0]]
      for(const a of group)remaining.splice(remaining.indexOf(a),1)
      groups.push(group)
    }
    return {x:n.x,z:n.z,groups}
  })
}
function rank(seed,n){
  let h=2166136261
  for(const c of seed+':'+signalKey(n.x,n.z))h=Math.imul(h^c.charCodeAt(0),16777619)
  return h>>>0
}
// Index the same outer road/sidewalk polygons the renderer uses, including
// mitered corners and accepted chamfers. One lookup per candidate pole;
// everything is computed once during generation.
const outerHalf=roadWidth/2+sidewalkWidth,cell=16,poleClearance=.2
const cellKey=(x,z)=>x*4096+z
function poleSurfaces(v){
  const cells=new Map(),crossings=new Map()
  function add(poly,kind){
    const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1])
    for(let x=Math.floor((Math.min(...xs)-1)/cell);x<=Math.floor((Math.max(...xs)+1)/cell);x++)
      for(let z=Math.floor((Math.min(...zs)-1)/cell);z<=Math.floor((Math.max(...zs)+1)/cell);z++){
        const k=cellKey(x,z)
        if(!cells.has(k))cells.set(k,{outer:[],paths:[],props:[]})
        cells.get(k)[kind].push(poly)
      }
  }
  const strip=(r,width)=>roadStrip({...r,angle:r.angle??(r.vertical?Math.PI/2:0)},width)
  for(const r of v.roads??[])add(strip(r,outerHalf*2),'outer')
  for(const j of v.roadJoins??[])add(j.outer,'outer')
  for(const p of v.paths??[])add(strip(p,p.width??1.55),'paths')
  for(const p of [...(v.lamps??[]),...(v.trees??[])])
    add([[p.x-.45,p.z-.45],[p.x-.45,p.z+.45],[p.x+.45,p.z+.45],[p.x+.45,p.z-.45]],'props')
  for(const c of v.crosswalks??[]){
    if(!crossings.has(c.junction))crossings.set(c.junction,[])
    crossings.get(c.junction).push(c)
  }
  return {crossings,valid(x,z,placed){
    const local=cells.get(cellKey(Math.floor(x/cell),Math.floor(z/cell)))
    if(!local)return false
    const p=[x,z]
    // The base and a little clearance must be outside every strip/join;
    // a valid spot is also close to the OUTER edge, not out in a house lot.
    return !local.outer.some(q=>nearRoadPolygon(p,q,poleClearance))&&
      local.outer.some(q=>nearRoadPolygon(p,q,.6))&&
      !local.paths.some(q=>nearRoadPolygon(p,q,poleClearance))&&
      !local.props.some(q=>nearRoadPolygon(p,q,poleClearance))&&
      !placed.some(q=>(q.x-x)**2+(q.z-z)**2<.5**2)
  }}
}
const tau=2*Math.PI
function poleFor(n,arm,all,crossings,surfaces,placed){
  // Right side of the INCOMING vehicle (which travels opposite arm).
  // Associate the actual painted approach stripe where one exists,
  // including stripes moved down an irregular or chamfered corner.
  const closest=c=>all.reduce((best,a)=>dot(a,{x:c.x-n.x,z:c.z-n.z})>
    dot(best,{x:c.x-n.x,z:c.z-n.z})?a:best,all[0])
  const cross=crossings.find(c=>closest(c)===arm)
  let dx=arm.x,dz=arm.z,cx=n.x,cz=n.z
  if(cross){
    dx=Math.cos(cross.angle);dz=Math.sin(cross.angle)
    if(dx*arm.x+dz*arm.z<0){dx=-dx;dz=-dz}
    // On the approach (near) side of the zebra crossing, not in it.
    cx=cross.x+dx*(cross.depth/2+.4);cz=cross.z+dz*(cross.depth/2+.4)
  }else{
    const theta=Math.atan2(arm.z,arm.x)
    const gap=Math.min(...all.filter(a=>a!==arm).map(a=>(theta-Math.atan2(a.z,a.x)+tau)%tau))
    const along=Math.max(3.5,Math.min(16,gap<Math.PI?outerHalf/Math.tan(gap/2)+.5:outerHalf+.5))
    cx+=dx*along;cz+=dz*along
  }
  // Search the verge nearest this corner. The full polygon checks, not
  // the nominal road width, decide where the sidewalk actually ends.
  // The second pass can extend along short/curved arms; never put a pole
  // back inside the pavement if the ideal corner is obstructed.
  for(const [limit,sideLimit] of [[4,8],[16,12]]){
    let best=null,score=Infinity
    for(let along=0;along<=limit;along+=.5){
      if(along**2>score)break
      for(let side=outerHalf-1.5;side<=sideLimit;side+=.15){
        const cost=along**2+(side-outerHalf-poleClearance)**2
        if(cost>=score)continue
        const x=cx+dx*along+dz*side,z=cz+dz*along-dx*side
        if((x-n.x)*arm.x+(z-n.z)*arm.z<=0||(x-n.x)*arm.z-(z-n.z)*arm.x<=0)continue
        if(surfaces.valid(x,z,placed)){best={x,z,dx,dz};score=cost}
      }
    }
    if(best)return best
  }
  return null
}

// Keep the exact density budget, but distribute it across T and other
// real intersections instead of exhausting four-ways before any T.
function selectByDensity(candidates,density,seed){
  const count=Math.round(candidates.length*density/100)
  if(!count)return []
  const kind=n=>n.groups.reduce((s,g)=>s+g.length,0)
  const sort=(a,b)=>rank(seed,a)-rank(seed,b)
  // Preserve the old stable phase-index ordering at full density (and
  // after selection), rather than perturbing every existing signal clock.
  const order=(a,b)=>Math.abs(kind(a)-4)-Math.abs(kind(b)-4)||sort(a,b)
  if(count===candidates.length)return [...candidates].sort(order)
  if(count===1)return [...candidates].sort(sort).slice(0,count)
  const tee=[],other=[]
  for(const n of candidates)(kind(n)===3?tee:other).push(n)
  if(!tee.length||!other.length)return [...candidates].sort(sort).slice(0,count).sort(order)
  const t=Math.max(1,count-other.length,Math.min(tee.length,count-1,Math.round(count*tee.length/candidates.length)))
  return [...tee.sort(sort).slice(0,t),...other.sort(sort).slice(0,count-t)].sort(order)
}
export function generateTrafficSignals(villages,density=0,seed=''){
  const selected=[]
  for(const [village,v] of villages.entries()){
    let candidates=signalJunctions(v.roads)
    if(v.manual){
      const keys=new Set((v.trafficSignals??[]).map(p=>signalKey(p.x,p.z)))
      candidates=candidates.filter(p=>keys.has(signalKey(p.x,p.z)))
    }else candidates=selectByDensity(candidates,density,seed)
    if(!candidates.length)continue
    const surfaces=poleSurfaces(v),placed=[]
    for(const n of candidates){
      const all=n.groups.flat(),crossings=surfaces.crossings.get(signalKey(n.x,n.z))??[],poles=[]
      for(const arm of all){
        const pole=poleFor(n,arm,all,crossings,surfaces,[...placed,...poles])
        if(!pole)break
        arm.pole=pole;poles.push(pole)
      }
      // An intersection must not be controlled by an invisible signal.
      // Reject an unusual corner only if no exterior position can be found.
      if(poles.length!==all.length)continue
      placed.push(...poles)
      selected.push({...n,y:v.y,village})
    }
  }
  return selected
}
