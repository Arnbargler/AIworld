// Static intersection geometry shared by generator and editor. No navigation
// searches, extra random draws, or per-frame geometry work.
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
export function generateTrafficSignals(villages,density=0,seed=''){
  const selected=[]
  for(const [village,v] of villages.entries()){
    let candidates=signalJunctions(v.roads)
    if(v.manual){
      const keys=new Set((v.trafficSignals??[]).map(p=>signalKey(p.x,p.z)))
      candidates=candidates.filter(p=>keys.has(signalKey(p.x,p.z)))
    }else{
      const arms=n=>n.groups.reduce((s,g)=>s+g.length,0)
      candidates.sort((a,b)=>Math.abs(arms(a)-4)-Math.abs(arms(b)-4)||rank(seed,a)-rank(seed,b))
      candidates=candidates.slice(0,Math.round(candidates.length*density/100))
    }
    for(const n of candidates)selected.push({...n,y:v.y,village})
  }
  return selected
}
