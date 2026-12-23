import test from 'node:test'
import assert from 'node:assert/strict'
import { gridRoute,homeExit,outdoorRoute,planResidentRoutines,navigationStep,leisurePlanner } from '../navigation.js'
import { removeStraightPoints,smoothOutdoorPath } from '../route-smoothing.js'
import { generate } from '../world.js'
import { ground } from '../client/ground.js'
import { residentHomes } from '../resident-homes.js'
import { waitingEdge } from '../crosswalks.js'
import { roadWidth,sidewalkWidth,dirtPathWidth } from '../client/settings.js'

const length=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const walkLength=p=>p.slice(1).reduce((sum,b,i)=>sum+length(p[i],b),0)
const sample=(a,b,fn,spacing=.06)=>{
  const n=Math.max(1,Math.ceil(length(a,b)/spacing))
  for(let i=0;i<=n;i++) {
    const t=i/n
    if(!fn([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])) return false
  }
  return true
}
const pathClear=(path,fn)=>path.every((p,i)=>!i||sample(path[i-1],p,fn))

test('an angled sidewalk grid zigzag collapses to a straight segment without moving the endpoints',()=>{
  const start=[0,0],end=[24,12]
  const surface=([x,z])=>Math.abs(z-x*.5)/Math.sqrt(1.25)<=.75?0:2
  const raw=gridRoute(start,end,{bounds:[-2,-2,26,14],spacing:.75,check:()=>0,
    cost:p=>surface(p)===0?.65:3.5,minimum:.65})
  const before=removeStraightPoints(raw)
  assert.ok(before.length>12)
  const after=smoothOutdoorPath(raw,{clear:()=>true,surface})
  assert.deepEqual(after,[start,end])
  assert.ok(walkLength(after)<walkLength(before))
  assert.ok(pathClear(after,p=>surface(p)===0))
  // Identical points/order on repeat; never mutate the input A* route.
  const copy=structuredClone(raw)
  assert.deepEqual(smoothOutdoorPath(raw,{clear:()=>true,surface}),after)
  assert.deepEqual(raw,copy)
})

test('a sidewalk-only L turn cannot be shortened into a road or lawn crossing',()=>{
  const raw=[[0,0],[0,3],[0,6],[0,8],[3,8],[6,8],[8,8]]
  for(const outside of [1,2]) {
    const surface=([x,z])=>Math.abs(x)<=.5||Math.abs(z-8)<=.5?0:outside
    // Even with a generous geometry corridor and fully clear ground, the
    // separate road/ground exposure tests must preserve the walking surface.
    const after=smoothOutdoorPath(raw,{clear:()=>true,surface,maxDeviation:100})
    assert.deepEqual(after,[[0,0],[0,8],[8,8]])
    assert.ok(pathClear(after,p=>surface(p)===0))
  }
})

test('a shortcut with clear endpoints still cannot cross a rejected intermediate segment',()=>{
  const raw=[[0,0],[1,0],[1,2],[3,2],[3,0],[4,0]]
  const barrier=([x,z])=>x>1.5&&x<2.5&&z<1.5
  const clear=(a,b)=>sample(a,b,p=>!barrier(p))
  const after=smoothOutdoorPath(raw,{clear,surface:()=>2,maxDeviation:3})
  assert.ok(after.length>2)
  assert.ok(pathClear(after,p=>!barrier(p)))
  assert.deepEqual(after[0],raw[0]);assert.deepEqual(after.at(-1),raw.at(-1))
  assert.ok(walkLength(after)<=walkLength(raw))
  assert.deepEqual(removeStraightPoints([[0,0],[1,0],[0,0]]),[[0,0],[1,0],[0,0]])
})

test('real outdoor shortcuts retain prop clearance, dry ground and traversable slopes',()=>{
  const stride=1001,heights=new Float32Array(stride**2).fill(5),levels=new Float32Array(heights.length)
  const index=(x,z)=>(z+500)*stride+x+500
  for(let z=-1;z<=1;z++) for(let x=-1;x<=1;x++) {
    levels[index(x,z)]=6 // a small flooded depression
    heights[index(x+4,z)]=9 // a steep raised patch
  }
  const world={heights,levels,props:[{x:-4,z:0,radius:.85}],villages:[],dirtPaths:[]}
  const start={x:-8,y:5,z:0},end={x:8,y:5,z:0}
  const raw=outdoorRoute(world,start,end,true,{smooth:false}),after=outdoorRoute(world,start,end,true)
  assert.ok(raw&&after)
  assert.ok(after.length<=raw.length)
  assert.deepEqual(after[0],raw[0]);assert.deepEqual(after.at(-1),raw.at(-1))
  for(let i=1;i<after.length;i++) {
    const a=[after[i-1].x,after[i-1].z],b=[after[i].x,after[i].z]
    let last
    assert.ok(sample(a,b,([x,z])=>{
      const y=ground(heights,x,z)
      const ok=y>ground(levels,x,z)+.025&&Math.hypot(x+4,z)>=.85+.3+.08-1e-6&&
        (last===undefined||Math.abs(y-last)<=.06*.9+.06+1e-6)
      last=y
      return ok
    }), 'shortcut crosses water, a prop or a steep grade')
  }
})

// Independent geometry classifier, using generated road and path strips.
function worldSurface(world) {
  const strips=[]
  function add({x,z,length,angle=0,startMiter=0,endMiter=0},width,kind,offset=0,crossing=false) {
    const c=Math.cos(angle),s=Math.sin(angle)
    strips.push({x:x-s*offset,z:z+c*offset,c,s,half:length/2,width:width/2,kind,offset,startMiter,endMiter,crossing})
  }
  for(const v of world.villages) {
    for(const r of v.roads) {
      add(r,roadWidth,1)
      for(const side of [-1,1]) add(r,sidewalkWidth,0,side*(roadWidth+sidewalkWidth)/2)
    }
    for(const p of v.paths) add(p,p.width??1.55,0)
    for(const c of v.crosswalks??[])add({...c,length:2*waitingEdge,angle:c.angle+Math.PI/2},c.depth,0,0,true)
  }
  for(const {points} of world.dirtPaths) for(let i=1;i<points.length;i++) {
    const [x,z]=points[i-1],[u,v]=points[i]
    add({x:(x+u)/2,z:(z+v)/2,length:length([x,z],[u,v]),angle:Math.atan2(v-z,u-x)},dirtPathWidth,0)
  }
  const marked=world.villages.some(v=>v.crosswalks?.length)
  return ([x,z])=>{
    let kind=2,road=false,crossing=false
    for(const r of strips) {
      const dx=x-r.x,dz=z-r.z
      const along=dx*r.c+dz*r.s,across=-dx*r.s+dz*r.c,side=across+r.offset
      if(along>=-r.half+side*r.startMiter&&along<=r.half+side*r.endMiter&&Math.abs(across)<=r.width){
        kind=Math.min(kind,r.kind);road||=r.kind===1;crossing||=r.crossing
      }
    }
    return marked&&road&&!crossing?1:kind
  }
}
function exposure(path,surface) {
  const result=[0,0]
  for(let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i],d=length(a,b),n=Math.max(1,Math.ceil(d/.08))
    for(let j=0;j<n;j++) {
      const t=(j+.5)/n,s=surface([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
      if(s>0) result[0]+=d/n
      if(s>1) result[1]+=d/n
    }
  }
  return result
}

test('generated routes shrink while preserving surface preference, home stairs and doors, and exact outdoor endpoints',()=>{
  const world=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,apartments1:1,pubs:1,bungalows:2})
  const residents=residentHomes(world),plans=planResidentRoutines(world,residents),surface=worldSurface(world)
  const leisure=leisurePlanner(world,residents)
  let before=0,after=0,stairs=0,walks=0
  for(let plan of plans) {
    const person=residents.find(r=>r.record.id===plan.id),exit=homeExit(person)
    // The original authored apartment switchback and door waypoints are
    // byte-for-byte preserved; only the outdoor span is replaced.
    assert.deepEqual(plan.route.slice(0,exit.length),exit)
    stairs+=exit.filter(p=>p.stair).length
    if(plan.activity==='goForWalk') {
      assert.deepEqual(plan.route,exit)
      const trip=leisure({residentId:plan.id,activities:['goForWalk'],draw:.25,maxDistance:600})
      if(!trip)continue
      plan={...plan,route:trip.route};walks++
    }
    const a=plan.route.findIndex(p=>p.outdoor)-1,b=plan.route.findLastIndex(p=>p.outdoor)
    assert.ok(a>=0&&b>a)
    const start=plan.route[a],end=plan.route[b]
    const same=plan.activity==='goForWalk'||(plan.homeAddress.startsWith('City')&&plan.homeAddress.split(' · ')[0]===plan.destinationAddress.split(' · ')[0])
    const jaywalk=!!plan.route[b].jaywalk
    const raw=outdoorRoute(world,start,end,same,{smooth:false,jaywalk}),smooth=outdoorRoute(world,start,end,same,{jaywalk})
    assert.equal(raw[0].x,smooth[0].x);assert.equal(raw[0].z,smooth[0].z)
    assert.deepEqual(raw.at(-1),smooth.at(-1))
    assert.deepEqual(plan.route.slice(a+1,b+1),smooth.slice(1))
    before+=raw.length;after+=smooth.length
    const xz=points=>points.map(p=>[p.x,p.z]),original=exposure(xz(raw),surface),newExposure=exposure(xz(smooth),surface)
    // Midpoint sampling can differ by a fraction of one cell at a strip
    // boundary; require no meaningful increase in road/ground distance.
    assert.ok(newExposure[0]<=original[0]+.16)
    assert.ok(newExposure[1]<=original[1]+.16)
    assert.ok(walkLength(xz(smooth))<=walkLength(xz(raw))+1e-7)
    // Walk the actual authoritative movement step along the simplified
    // outdoor edges in both directions, not just the debug line.
    const p={...smooth[0]},doors=new Set()
    for(const points of [smooth,[...smooth].reverse()]) for(const target of points.slice(1)) {
      let reached=false
      for(let n=0;n<160000;n++) {
        const previous={...p}
        reached=navigationStep(world,p,target,.015,doors)
        if(reached) break
        assert.ok(Math.hypot(p.x-previous.x,p.z-previous.z)>0,'outdoor route blocked')
      }
      assert.ok(reached,'outdoor route did not finish')
    }
  }
  assert.ok(stairs>=80)
  assert.ok(walks>0)
  // The seeded city silhouette changed; different street geometry changes
  // the raw waypoint count. Keep a substantial aggregate reduction while
  // independently enforcing the exact endpoints and safe surfaces above.
  assert.ok(after<before*.70,`insufficient reduction: ${before} → ${after}`)
})
