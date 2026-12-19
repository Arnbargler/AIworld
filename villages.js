import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
import { edge, grid } from './client/ground.js'
import { villageSizes, perVillageKey, roadWidth, sidewalkWidth } from './client/settings.js'

// Width and depth include roof overhangs and projecting entrances.
const designs = {
  apartments:{halfWidth:11,front:11.8,back:8.3,oldRadius:12,type:'apartments1'},
  bungalows:{halfWidth:9,front:8.4,back:6.8,oldRadius:12},
  prisons:{halfWidth:17,front:14.25,back:13,doorZ:11.52,oldRadius:20,type:'prison'},
  ...Object.fromEntries(Object.entries(lowRiseSites).map(([type,info])=>[info.key,{...info,type}]))
}
const roundUp = n=>4*Math.ceil(n/4)
const curb = roadWidth/2+sidewalkWidth
const junctionAngles = [30,45,60,75,90]

function rotate(x,z,angle) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return {x:c*x-s*z,z:s*x+c*z}
}

function layout(names,config,random,angles,streetCount,connectors) {
  const variation = config.layoutRandomness/100
  const gap = (100-config.density)/10
  const averageGap = 1+gap+variation*(16/3)
  // Allow both tight pairs and open gaps while keeping the average from
  // the density setting and at least a metre between building envelopes.
  const gapVariation = Math.min(averageGap-1,8*variation*(2-variation))
  const tee = streetCount===2
  const rows = Array.from({length:tee ? 2 : streetCount-connectors},()=>[])
  names.forEach((name,i)=>rows[i%rows.length].push(name))
  const mirror = random()<.5 ? -1 : 1
  const streets = [], lots = []
  for (const [index,row] of rows.entries()) {
    const junction = angles[tee ? 0 : index]*Math.PI/180
    const angle = !connectors ? 0 : tee ?
      (index===0 ? 0 : mirror*junction) : mirror*(Math.PI/2-junction)
    const corridor = connectors ? (curb+1)/Math.sin(junction) : 0
    const slope = tee ? mirror/Math.tan(junction) : Math.tan(angle)
    const dimensions = row.map(name=>{
      const design = designs[name]
      const originalSetback = design.oldRadius+6+gap*.4
      const setback = design.front+curb+Math.max(1.2,(originalSetback-design.front-curb)/2)
        +1.5*variation*random()
      return {name,design,setback}
    })
    const depth = Math.max(curb,...dimensions.map(d=>d.setback+d.design.back))
    const ends = Array.from({length:4},(_,lane)=>{
      const sign = lane%2 ? 1 : -1
      const side = lane===0 || lane===3 ? -1 : 1
      const towardCorner = sign*side*slope*(index===0 ? 1 : -1)>0
      const reserve = tee ?
        1/Math.sin(junction)+(towardCorner ? Math.abs(slope) : 0) :
        Math.max(0,sign*slope*side)
      return corridor+reserve*depth+(gap+1)/2+variation*random()*6
    })
    const reach = [0,0], laneCount = [0,0,0,0]
    const offset = random()<variation ? Math.floor(random()*4) : 0
    dimensions.forEach(({name,design,setback},i)=>{
      let lane = (i+offset)%4
      if (tee && index===1) lane = 1+2*((i+offset)%2)
      if (!i && connectors===2) lane |= 1
      const sign = lane%2 ? 1 : -1
      const side = lane===0 || lane===3 ? -1 : 1
      const x = sign*(ends[lane]+design.halfWidth)
      const end = ends[lane]+2*design.halfWidth
      reach[lane%2] = Math.max(reach[lane%2],end+.5)
      const jitter = (random()<.5 ? -1 : 1)*random()*gapVariation
      ends[lane] = end+averageGap+jitter
      lots.push({name,x,z:side*setback,side,setback,angle,sign,street:index,gaps:laneCount[lane]++})
    })
    const gaps = [Math.max(0,laneCount[0]-1,laneCount[2]-1),Math.max(0,laneCount[1]-1,laneCount[3]-1)]
    streets.push({angle,depth,reach,gaps,spacing:2+gap*.5+variation*random()*6})
  }
  const junctions = !connectors ? [] : tee ? [angles[0]] : angles.slice(0,streets.length)
  return {lots,streets,connectors,junctions,tee}
}

function rectangle(x,z,angle,halfLength,halfWidth) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return [-halfLength,halfLength].flatMap(u=>[-halfWidth,halfWidth].map(v=>({
    x:x+u*c-v*s,z:z+u*s+v*c
  })))
}

// Place the streets in the projected plane. Give each row a strip wide
// enough for roofs and sidewalks, then separate it from every earlier
// row along the average heading of the two streets.
function materialize(plan,extra) {
  const {streets,connectors,tee} = plan
  const grid = connectors===2
  const blockGaps = grid ? Math.max(1,...streets.map(r=>r.gaps[1])) : 0
  const gapCount = streets.reduce((sum,r)=>sum+r.gaps[0]+(grid ? blockGaps : r.gaps[1]),0)
  const openEnds = streets.reduce((sum,r)=>sum+Number(!connectors || r.reach[0]>0)+
    Number(!grid && (!connectors || r.reach[1]>0)),0)
  const spacingBudget = gapCount ? extra*(openEnds ? 1/3 : 1) : 0
  const gapLength = gapCount ? spacingBudget/gapCount : 0
  const extension = openEnds ? (extra-spacingBudget)/openEnds : 0
  const lots = plan.lots.map(lot=>{
    const extraStart = grid && lot.sign>0 && blockGaps===1 && !lot.gaps ? gapLength/2 : 0
    return {...lot,...rotate(lot.x+lot.sign*lot.gaps*gapLength+extraStart,lot.z,lot.angle)}
  })
  const width = grid ? Math.max(...streets.map(r=>
    (r.reach[1]+blockGaps*gapLength)*Math.cos(r.angle)+r.depth*Math.abs(Math.sin(r.angle))))+curb+1 : 0
  const prior = [], roads = [], junctions = []
  for (const [index,street] of streets.entries()) {
    const {reach,gaps,angle} = street
    const left = reach[0]+gaps[0]*gapLength+(!connectors || reach[0]>0 ? extension : 0)
    const right = grid ? width/Math.cos(angle) :
      reach[1]+gaps[1]*gapLength+(!connectors || reach[1]>0 ? extension : 0)
    const road = {...rotate((right-left)/2,0,angle),length:left+right,angle}
    const row = lots.filter(lot=>lot.street===index)
    if (connectors && !tee) {
      const corners = rectangle(road.x,road.z,angle,road.length/2,curb)
      for (const lot of row) corners.push(...lotCorners(lot))
      let offset = 0
      for (const earlier of prior) {
        const slope = Math.tan((angle+earlier.angle)/2)
        const lower = Math.min(...corners.map(p=>p.z-slope*p.x))
        const upper = Math.max(...earlier.corners.map(p=>p.z-slope*p.x))
        offset = Math.max(offset,upper-lower+street.spacing)
      }
      for (const p of [...corners,...row,road]) p.z+=offset
      prior.push({angle,corners})
      junctions.push({left:offset,right:offset+width*Math.tan(angle)})
    }
    roads.push(road)
  }
  for (let i=0;i<(tee ? 0 : connectors);i++) {
    const stops = junctions.map(j=>i ? j.right : j.left)
    const first = Math.min(...stops), last = Math.max(...stops)
    roads.push({x:i*width,z:(first+last)/2,length:last-first,angle:Math.PI/2})
  }
  return {...plan,roads,lots}
}

function lotCorners(lot) {
  const {halfWidth,front,back} = designs[lot.name]
  const shift = rotate(0,lot.side*(back-front)/2,lot.angle)
  return rectangle(lot.x+shift.x,lot.z+shift.z,lot.angle,halfWidth,(front+back)/2)
}

function roadLength(plan) {
  return plan.roads.reduce((total,road)=>total+road.length,0)
}

function expandRoads(plan,roadRatio) {
  const base = materialize(plan,0)
  if (roadRatio===100) return base
  const target = roadLength(base)*roadRatio/100
  // Spreading the houses can lengthen the connectors as well as the
  // frontages. Fit the budget against the whole network.
  let low = 0, high = target-roadLength(base), result = base
  for (let i=0;i<15;i++) {
    const extra = i ? (low+high)/2 : high
    result = materialize(plan,extra)
    const difference = roadLength(result)-target
    if (Math.abs(difference)<.001) break
    if (difference>0) high = extra
    else low = extra
  }
  return result
}

function orientLayout(plan,angle) {
  const c = Math.cos(angle), s = Math.sin(angle)
  const point = (x,z)=>({x:c*x-s*z,z:s*x+c*z})
  const roadCorners = plan.roads.flatMap(r=>rectangle(r.x,r.z,r.angle,r.length/2,curb))
  const corners = [...roadCorners,...plan.lots.flatMap(lotCorners)].map(p=>point(p.x,p.z))
  const xs = corners.map(p=>p.x), zs = corners.map(p=>p.z)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
  const hx = roundUp((x1-x0)/2+2), hz = roundUp((z1-z0)/2+2)
  function local(x,z) {
    const p = point(x,z)
    return {x:p.x-(x0+x1)/2,z:p.z-(z0+z1)/2}
  }
  return {angle,hx,hz,local}
}

// Score inexpensive samples first. Verify every terrain vertex on the
// selected pad and its transition strip before changing any elevation.
function findPad(heights,levels,result,plan,random) {
  const {stride,spacing} = grid(heights)
  const index = (x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  const blend = 12
  const candidates = []
  for (const angle of plan.angles) {
    const orientation = orientLayout(plan,angle)
    const {hx,hz} = orientation
    const w = hx+blend, d = hz+blend
    for (let x=-400;x<=400;x+=20) for (let z=-400;z<=400;z+=20) {
      if (Math.abs(x)+w>edge || Math.abs(z)+d>edge) continue
      if (Math.abs(x)<w+48 && Math.abs(z-32)<d+48) continue
      if (result.prisons.some(p=>Math.abs(x-p.x)<w+32 && Math.abs(z-p.z)<d+32)) continue
      if (result.villages.some(v=>Math.abs(x-v.x)<w+v.hx+blend && Math.abs(z-v.z)<d+v.hz+blend)) continue
      const y = heights[index(x,z)]
      if (y<=0) continue
      let slope = 0
      for (const u of [-w,0,w]) for (const v of [-d,0,d]) {
        const i = index(x+u,z+v)
        if (levels[i] || heights[i]<=0) slope = Infinity
        slope = Math.max(slope,Math.abs(heights[i]-y))
      }
      if (Number.isFinite(slope)) candidates.push({x,y,z,hx,hz,orientation,score:slope+random()*3})
    }
  }
  next: for (const pad of candidates.sort((a,b)=>a.score-b.score)) {
    const {x,y,z,hx,hz} = pad
    const w = hx+blend, d = hz+blend
    for (let u=-w;u<=w;u+=spacing) for (let v=-d;v<=d;v+=spacing) {
      const i = index(x+u,z+v)
      if (levels[i] || heights[i]<=0) continue next
    }
    // Widen the transition on dry slopes within the gap between pads.
    // Taper it near sea level and preserve all water samples.
    const apron = 24
    for (let u=-hx-apron;u<=hx+apron;u+=spacing) for (let v=-hz-apron;v<=hz+apron;v+=spacing) {
      const px = x+u, pz = z+v
      if (Math.abs(px)>edge || Math.abs(pz)>edge) continue
      const i = index(px,pz)
      const distance = Math.max(0,Math.abs(u)-hx,Math.abs(v)-hz)
      if (!distance) { heights[i] = y; continue }
      if (levels[i] || heights[i]<=0) continue
      const width = Math.min(apron,blend+Math.min(12,heights[i]*2))
      if (distance>=width) continue
      const t = distance/width
      heights[i] = Math.fround(y+(heights[i]-y)*t)
    }
    return pad
  }
}

export function placeVillages(result,heights,levels,config,random) {
  function inventory(perVillage,limit) {
    const offers = []
    for (const name of Object.keys(designs)) {
      const key = name==='apartments' ? 'apartments1' : name
      if (config[perVillageKey(key)]!==perVillage || (name==='prisons' && !perVillage)) continue
      const count = config[key]
      for (let i=0;i<Math.min(count,limit);i++) offers.push({name,priority:(i+.5)/count})
    }
    return offers.sort((a,b)=>a.priority-b.priority).slice(0,limit)
  }

  // Reserve per-village requests first, then share the island-wide
  // inventory across whichever villages have space left.
  const groups = [...villageSizes].reverse().flatMap(size=>{
    const reserved = inventory(true,size.capacity).map(({name})=>name)
    return Array.from({length:config[size.key]},()=>({size,reserved,names:[],target:0,active:false}))
  })
  const capacity = groups.reduce((sum,g)=>sum+g.size.capacity-g.reserved.length,0)
  const selected = inventory(false,capacity)
  let remaining = selected.length
  for (const group of groups) {
    const needed = Math.max(0,group.size.minHomes-group.reserved.length)
    if (needed>remaining) continue
    group.active = true
    group.target = needed
    remaining -= needed
  }
  const active = groups.filter(group=>group.active)
  while (remaining>0) {
    const before = remaining
    for (const group of active) {
      if (group.target+group.reserved.length<group.size.capacity && remaining) {
        group.target++
        remaining--
      }
    }
    if (remaining===before) break
  }
  const allocated = selected.slice(0,selected.length-remaining)
  let next = 0
  for (const name of Object.keys(designs)) {
    for (const item of allocated) {
      if (item.name!==name) continue
      while (active[next].names.length>=active[next].target) next = (next+1)%active.length
      active[next].names.push(name)
      next = (next+1)%active.length
    }
  }
  // Cycle a seeded shuffle so all five angles appear when enough
  // villages have junctions.
  const mix = [...junctionAngles]
  for (let i=mix.length-1;i>0;i--) {
    const j = Math.floor(random()*(i+1))
    const angle = mix[i]
    mix[i] = mix[j]
    mix[j] = angle
  }
  const used = new Set()
  for (const {size,names,reserved} of active) {
    const {connectors} = size
    const minHomes = Math.max(size.minHomes,reserved.length)
    // Steeper junctions keep grids with many blocks from sprawling.
    const eligible = connectors===2 ? mix.filter(angle=>angle>=60) : mix
    const intersection = eligible.find(angle=>!used.has(angle))??eligible[0]
    const angle = random()*Math.PI*2
    const requested = size.minStreets+Math.floor(random()*(size.maxStreets-size.minStreets+1))
    // Seed each branch separately. Avoid repeating the previous angle
    // and use the whole set before drawing repeats.
    const angles = [intersection]
    while (angles.length<requested) {
      const fresh = eligible.filter(angle=>!angles.includes(angle))
      const choices = fresh.length ? fresh : eligible.filter(angle=>angle!==angles.at(-1))
      angles.push(choices[Math.floor(random()*choices.length)])
    }
    let plan, pad, roadRatio
    for (let n=names.length+reserved.length;n>=minHomes && !pad;) {
      const maxStreets = Math.min(requested,n+connectors)
      for (let streets=maxStreets;streets>=size.minStreets && !pad;streets--) {
        const selected = [...reserved,...names.slice(names.length-(n-reserved.length))]
        const base = layout(selected,config,random,angles,streets,connectors)
        // Reduce surplus road length before dropping a street or a lot.
        for (const fraction of [1,.75,.5,.25,0]) {
          roadRatio = 100+fraction*(config.roadRatio-100)
          plan = expandRoads(base,roadRatio)
          plan.angles = [angle,angle+Math.PI/2,angle+Math.PI/4,angle+3*Math.PI/4]
          pad = findPad(heights,levels,result,plan,random)
          if (pad || roadRatio===100) break
        }
      }
      if (n===minHomes) break
      n = Math.max(minHomes,n>10 ? Math.floor((n-1)/10)*10 : Math.floor(n/2))
    }
    if (!pad) continue
    if (plan.junctions.length) {
      if (eligible.every(angle=>used.has(angle))) {
        for (const angle of eligible) used.delete(angle)
      }
      used.add(intersection)
    }
    const {x,y,z,hx,hz,orientation} = pad
    function point(u,v) {
      const p = orientation.local(u,v)
      return {x:x+p.x,z:z+p.z}
    }
    const roads = plan.roads.map(r=>({...point(r.x,r.z),length:r.length,angle:r.angle+orientation.angle}))
    const paths = [], lamps = [], trees = [], id = result.villages.length
    for (const lot of plan.lots) {
      const {name,side,setback} = lot
      const {type,front,doorZ=front,entryX=0} = designs[name]
      const heading = orientation.angle+lot.angle
      const yaw = (side<0 ? 0 : Math.PI)-heading
      const sites = result[name]
      sites.push({...point(lot.x,lot.z),y,yaw,id:sites.length,village:id,...(type && {type})})
      function frontage(u,distance) {
        const offset = rotate(u,side*(distance-setback),lot.angle)
        return point(lot.x+offset.x,lot.z+offset.z)
      }
      const length = setback-doorZ-curb
      const entrance = -side*entryX
      paths.push({...frontage(entrance,curb+length/2),length,angle:heading+Math.PI/2})
      const lampSide = entrance<0 ? 1 : -1
      if (paths.length%2) lamps.push({...frontage(lampSide*2.3,curb+.35),angle:side*Math.PI/2-heading})
      if (config.forest && config.birch)
        trees.push(frontage(entrance ? lampSide*3.65 : 2.7,curb+length/2))
    }
    result.villages.push({id,x,y,z,hx,hz,roads,paths,lamps,trees,size:size.label.toLowerCase(),junctionAngles:plan.junctions,roadRatio})
  }
}
