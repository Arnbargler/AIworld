import { roadStrip } from './client/assets/road-surface.js'
import { organicTemplate,organicCity } from './city-layout.js'
import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
import { edge, grid } from './client/ground.js'
import { categoryKeys, pickBuilding, usesBuildingCategories, villageSizes, perVillageKey, urbanCount, roadWidth, sidewalkWidth } from './client/settings.js'

// Width and depth include roof overhangs and projecting entrances.
const designs = {
  apartments:{halfWidth:11,front:11.8,back:8.3,oldRadius:12,type:'apartments1'},
  bungalows:{halfWidth:9,front:8.4,back:6.8,oldRadius:12},
  prisons:{halfWidth:17,front:14.25,back:13,doorZ:11.52,oldRadius:20,type:'prison'},
  ...Object.fromEntries(Object.entries(lowRiseSites).map(([type,info])=>[info.key,{...info,type}]))
}
const roundUp = n=>4*Math.ceil(n/4)
const curb = roadWidth/2+sidewalkWidth
const junctionAngles = [45,60,75,90]
export const villageApron = 24

function rotate(x,z,angle) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return {x:c*x-s*z,z:s*x+c*z}
}

// Preserve the old spacing curve through the default density (65). Above
// that, suppress the extra spacing imposed by randomness and deep setbacks.
function frontageSpacing(config) {
  const variation = config.layoutRandomness/100
  const gap = (100-config.density)/10
  const compact = Math.max(0,(config.density-65)/35)
  const openness = 1-.9*compact
  const averageGap = 1+gap+variation*(16/3)*openness
  const gapVariation = Math.min(averageGap-1,8*variation*(2-variation)*openness)
  function setback(design,random) {
    const originalSetback = design.oldRadius+6+gap*.4
    const excess = Math.max(1.2,(originalSetback-design.front-curb)/2)
    return design.front+curb+1.2+(excess-1.2)*(1-compact)
      +1.5*variation*random()*openness
  }
  return {variation,setback,spacing:random=>2+gap*.5+variation*random()*6*openness,
    lotGap:random=>averageGap+(random()*2-1)*gapVariation}
}

function layout(names,config,random,angles,rowCount,connectorCount) {
  const {variation,setback,spacing,lotGap} = frontageSpacing(config)
  const rows = Array.from({length:rowCount},()=>[])
  names.forEach((name,i)=>rows[i%rowCount].push(name))
  const mirror = rowCount>1 && random()<.5 ? -1 : 1
  const frontages = rows.map((row,index)=>{
    const angle = rowCount===1 ? 0 : mirror*(90-angles[index])*Math.PI/180
    const ends = Array(connectorCount ? 4 : 2).fill(0), counts = ends.slice()
    const offset = Number(random()<variation && random()<.5)
    const lots = row.map((name,i)=>{
      const design = designs[name]
      const lane = (i+offset)%ends.length, side = lane%2 ? 1 : -1
      const distance = setback(design,random)
      const x = ends[lane]+design.halfWidth
      ends[lane] += 2*design.halfWidth+lotGap(random)
      return {name,x,z:side*distance,side,setback:distance,angle,gaps:counts[lane]++,block:Math.floor(lane/2)}
    })
    return {angle,lots,gaps:Math.max(0,...counts.map(count=>count-1)),
      spacing:spacing(random),balance:.5+(random()-.5)*variation}
  })
  return {rows:frontages,connectorCount}
}

function rectangle(x,z,angle,halfLength,halfWidth) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return [[-halfLength,-halfWidth],[-halfLength,halfWidth],[halfLength,halfWidth],[halfLength,-halfWidth]].map(([u,v])=>({
    x:x+u*c-v*s,z:z+u*s+v*c
  }))
}

// Endpoints meet at the centreline. Miters let the pavement and sidewalks
// turn the four perimeter corners without leaving triangular gaps.
function joinCorner(a,endA,b,endB) {
  const directionA = a.angle+(endA==='end' ? Math.PI : 0)
  const directionB = b.angle+(endB==='end' ? Math.PI : 0)
  const turn = directionB-directionA
  const miter = Math.sin(turn)/(1-Math.cos(turn))
  a[endA+'Miter'] = miter
  b[endB+'Miter'] = -miter
}

// Keep a single street open at both ends. In larger layouts, join the
// frontages to side streets and separate their pavement and lot envelopes.
function materialize({rows,connectorCount},extra) {
  const gapCount = rows.reduce((sum,row)=>sum+row.gaps,0)
  const gapLength = gapCount ? extra*.35/gapCount : 0
  const blocks = connectorCount ? [0,1] : [0]
  const sections = rows.map(row=>{
    const lots = row.lots.map(lot=>({...lot,...rotate(lot.x+lot.gaps*gapLength,lot.z,row.angle)}))
    const extents = blocks.map(block=>{
      const xs = lots.filter(lot=>lot.block===block).flatMap(lot=>lotCorners(lot)).map(p=>p.x)
      return [Math.min(0,...xs),Math.max(0,...xs)]
    })
    return {...row,lots,extents}
  })
  const margin = curb+(connectorCount ? 3 : 1)
  const widths = blocks.map(block=>Math.max(22,...sections.map(({extents})=>{
    const [left,right] = extents[block]
    return right-left+2*margin
  }))+extra/(rows.length*blocks.length))
  const width = widths.reduce((sum,w)=>sum+w,0)
  const roads = [], frontages = [], lots = []
  for (const row of sections) {
    const {angle,extents,spacing,balance} = row
    const shifts = extents.map(([left,right],block)=>
      (block ? widths[0] : 0)+margin-left+(widths[block]-2*margin-right+left)*balance)
    const slope = Math.tan(angle)
    const first = -shifts[0]*slope, last = (width-shifts[0])*slope
    const road = {x:width/2,z:(first+last)/2,length:width/Math.cos(angle),angle}
    for (const lot of row.lots) {
      const shift = shifts[lot.block]
      lot.x+=shift
      lot.z+=(shift-shifts[0])*slope
    }
    if (sections.length===1) return {roads:[road],lots:row.lots,junctions:[],outline:roadStrip(road,2*curb)}
    const corners = [...rectangle(road.x,road.z,angle,road.length/2,curb),...row.lots.flatMap(lot=>lotCorners(lot))]
    let offset = 0
    for (const earlier of frontages) {
      const axis = Math.tan((angle+earlier.angle)/2)
      const lower = Math.min(...corners.map(p=>p.z-axis*p.x))
      const upper = Math.max(...earlier.corners.map(p=>p.z-axis*p.x))
      offset = Math.max(offset,upper-lower+spacing,earlier.first-first+2*curb+2,earlier.last-last+2*curb+2)
    }
    if (frontages.length===sections.length-1) {
      const start = frontages[0]
      // Keep even a short side street wide enough between its two miters.
      const minLength = (1/Math.tan((Math.PI/2-Math.abs(start.angle))/2)+
        1/Math.tan((Math.PI/2-Math.abs(angle))/2))*curb+1
      offset = Math.max(offset,start.first-first+minLength,start.last-last+minLength)
    }
    for (const point of [...corners,...row.lots,road]) point.z+=offset
    frontages.push({angle,corners,first:first+offset,last:last+offset})
    roads.push(road)
    lots.push(...row.lots)
  }
  const first = frontages[0], last = frontages.at(-1)
  const left = {x:0,z:(first.first+last.first)/2,length:last.first-first.first,angle:Math.PI/2}
  const right = {x:width,z:(first.last+last.last)/2,length:last.last-first.last,angle:Math.PI/2}
  joinCorner(roads[0],'start',left,'start')
  joinCorner(roads[0],'end',right,'start')
  joinCorner(roads.at(-1),'start',left,'end')
  joinCorner(roads.at(-1),'end',right,'end')
  // The two outside frontages provide the four mitred corners of the loop.
  const near = roadStrip(roads[0],2*curb), far = roadStrip(roads.at(-1),2*curb)
  const outline = [near[0],far[1],far[2],near[3]]
  roads.push(left,right)
  // Short interior streets divide some of the larger blocks. Stagger the
  // junctions within the space left clear between the two groups of lots.
  for (let i=0;i<connectorCount;i++) {
    const row = Math.floor((i+.5)*(frontages.length-1)/connectorCount)
    const x = widths[0]+(i%2 ? 2 : -2)
    const position = ({first,last})=>first+(last-first)*x/width
    const start = position(frontages[row]), end = position(frontages[row+1])
    roads.push({x,z:(start+end)/2,length:end-start,angle:Math.PI/2})
  }
  return {roads,lots,outline,junctions:[...new Set(rows.map(({angle})=>90-Math.round(Math.abs(angle)*180/Math.PI*2)/2))]}
}

function lotCorners(lot,front=designs[lot.name].front) {
  const {halfWidth,back} = designs[lot.name]
  const shift = rotate(0,lot.side*(back-front)/2,lot.angle)
  return rectangle(lot.x+shift.x,lot.z+shift.z,lot.angle,halfWidth,(front+back)/2)
}

// A city is a connected grid rather than a fixed number of angled village
// streets. Derive the number of blocks from the requested lot inventory.
// Each block frontage is populated on both sides of its street.
function cityLayout(names,config,random,rowCount,columnCount,phase) {
  const {variation,setback,spacing,lotGap}=frontageSpacing(config)
  const rows=Array.from({length:rowCount},()=>({
    cells:Array.from({length:columnCount},()=>({lots:[],ends:[0,0]})),
    spacing:spacing(random)
  }))
  // Concentrate similar-depth lots in the same streets, so a handful of
  // hospitals or apartment towers do not widen every residential block.
  // Allocate row widths by metres rather than number of buildings.
  const ordered=names.map(name=>{
    const design=designs[name]
    return {name,design,length:2*design.halfWidth+lotGap(random),
      setback:setback(design,random)}
  }).sort((a,b)=>(b.setback+b.design.back)-(a.setback+a.design.back))
  let remaining=ordered.reduce((sum,l)=>sum+l.length,0),at=0
  for(const [i,row] of rows.entries()) {
    const target=remaining/(rowCount-i)
    let length=0
    // Start the next row when adding another lot would put it farther from
    // its fair share. A single large building always fits its own row.
    const selected=[]
    while(at<ordered.length) {
      const lot=ordered[at]
      if(i<rowCount-1&&selected.length&&(ordered.length-at<=rowCount-i-1||
        Math.abs(length-target)<Math.abs(length+lot.length-target))) break
      selected.push(lot);length+=lot.length;at++
    }
    remaining-=length
    // Fill the shortest side of a block first. Balance large footprints
    // against small ones so that columns share a compact road alignment.
    const lanes=row.cells.flatMap(cell=>[0,1].map(lane=>({cell,lane,order:random()})))
    for(const lot of selected.sort((a,b)=>b.length-a.length)) {
      const {cell,lane}=lanes.reduce((best,a)=>{
        const d=a.cell.ends[a.lane]-best.cell.ends[best.lane]
        return d<0||d===0&&variation>0&&a.order<best.order?a:best
      })
      const {name,design,setback:distance}=lot,side=lane?1:-1
      const x=cell.ends[lane]+design.halfWidth
      cell.ends[lane]+=lot.length
      cell.lots.push({name,x,z:side*distance,setback:distance,side,angle:0})
    }
  }
  return {rows,columnCount,shape:config.cityShape/100,phase}
}

function materializeCity({rows,columnCount},extra) {
  // Measure the actual mixed-width lots rather than allocating a fixed-size
  // plot to every house. Shared cross streets start at each column boundary.
  const margin=curb+1.2
  const widths=Array.from({length:columnCount},(_,col)=>2*margin+Math.max(1,...rows.map(row=>
    Math.max(0,...row.cells[col].lots.map(lot=>lot.x+designs[lot.name].halfWidth))))+extra/(rows.length*columnCount))
  const columns=[0]
  for(const width of widths) columns.push(columns.at(-1)+width)
  const width=columns.at(-1),roads=[],lots=[]
  let z=0,previousBack=0
  for(const [i,row] of rows.entries()) {
    const local=row.cells.flatMap((cell,col)=>cell.lots.map(lot=>({...lot,x:lot.x+columns[col]+margin})))
    const extent=side=>Math.max(curb,...local.filter(lot=>lot.side===side).map(lot=>lot.setback+designs[lot.name].back))
    if(i) z+=previousBack+extent(-1)+row.spacing
    previousBack=extent(1)
    roads.push({x:width/2,z,length:width,angle:0})
    lots.push(...local.map(lot=>({...lot,z:lot.z+z})))
  }
  const vertical=columns.map(x=>({x,z:z/2,length:z,angle:Math.PI/2}))
  const left=vertical[0],right=vertical.at(-1)
  joinCorner(roads[0],'start',left,'start')
  joinCorner(roads[0],'end',right,'start')
  joinCorner(roads.at(-1),'start',left,'end')
  joinCorner(roads.at(-1),'end',right,'end')
  const near=roadStrip(roads[0],2*curb),far=roadStrip(roads.at(-1),2*curb)
  return {roads:[...roads,...vertical],lots,outline:[near[0],far[1],far[2],near[3]],
    junctions:[90],streetCount:roads.length+vertical.length}
}

// Several aspect ratios let the same number of blocks follow available
// land. These are demand-derived candidates, not a cap on city roads.
function cityDimensions(count) {
  const frontages=Math.max(2,Math.ceil(count/10))
  const rows=Math.max(2,Math.round(Math.sqrt(frontages*2)))
  return [...new Set([rows,Math.max(2,Math.round(rows*1.4)),Math.max(2,Math.round(rows/1.4))])]
    .map(n=>[n,Math.max(1,Math.ceil(frontages/n))])
}

function roadLength(plan) {
  return plan.roads.reduce((total,road)=>total+road.length,0)
}

function expandRoads(plan,roadRatio,build=materialize) {
  const base = build(plan,0)
  if (roadRatio===100) return base
  const target = roadLength(base)*roadRatio/100
  // Spreading the houses can lengthen the connectors as well as the
  // frontages. Fit the budget against the whole network.
  let low = 0, high = target-roadLength(base), result = base
  for (let i=0;i<23;i++) {
    const extra = i ? (low+high)/2 : high
    result = build(plan,extra)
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
  const roadCorners = plan.roads.flatMap(road=>roadStrip(road,2*curb).map(([x,z])=>({x,z})))
  const corners = [...roadCorners,...plan.lots.flatMap(lot=>lotCorners(lot))].map(p=>point(p.x,p.z))
  const xs = corners.map(p=>p.x), zs = corners.map(p=>p.z)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
  const hx = roundUp((x1-x0)/2+2), hz = roundUp((z1-z0)/2+2)
  function local(x,z) {
    const p = point(x,z)
    return {x:p.x-(x0+x1)/2,z:p.z-(z0+z1)/2}
  }
  return {angle,hx,hz,local}
}

// Rasterize conservative row intervals from the actual cell, pavement and
// lot envelopes. A large unoccupied corner is not part of the city pad.
// Use per-polygon AABBs (not the whole-city AABB) so dry-ground and grading
// reserves remain safely outside every rotated footprint.
function cityMask(plan,orientation,step,margin) {
  const {hx,hz}=orientation
  const rows=Array.from({length:2*(hz+margin)/step+1},()=>[])
  const firstZ=-hz-margin
  const polys=[...plan.polygons.map(poly=>poly.map(([x,z])=>({x,z}))),
    ...plan.lots.map(lot=>lotCorners(lot,lot.setback-curb))]
  for(const poly of polys) {
    const points=poly.map(p=>orientation.local(p.x,p.z))
    const l=Math.floor((Math.min(...points.map(p=>p.x))-margin)/step)*step
    const r=Math.ceil((Math.max(...points.map(p=>p.x))+margin)/step)*step
    const a=Math.max(0,Math.floor((Math.min(...points.map(p=>p.z))-margin-firstZ)/step))
    const b=Math.min(rows.length-1,Math.ceil((Math.max(...points.map(p=>p.z))+margin-firstZ)/step))
    for(let j=a;j<=b;j++)rows[j].push([l,r])
  }
  for(let j=0;j<rows.length;j++) {
    const merged=[]
    for(const [l,r] of rows[j].sort((a,b)=>a[0]-b[0])) {
      if(merged.length&&l<=merged.at(-1)+step)merged[merged.length-1]=Math.max(r,merged.at(-1))
      else merged.push(l,r)
    }
    rows[j]=merged
  }
  return {step,firstZ,rows}
}

function maskHitsRect(mask,x,z,l,r,b,t) {
  const {rows,step,firstZ}=mask
  const lo=Math.max(0,Math.ceil((b-z-firstZ)/step)),hi=Math.min(rows.length-1,Math.floor((t-z-firstZ)/step))
  for(let j=lo;j<=hi;j++)for(let i=0;i<rows[j].length;i+=2)
    if(x+rows[j][i]<=r&&x+rows[j][i+1]>=l)return true
  return false
}
function masksOverlap(a,x,z,b,u,v) {
  const {step,firstZ,rows}=a
  for(let j=0;j<rows.length;j++) {
    const other=b.rows[(z+firstZ+j*step-v-b.firstZ)/step]
    if(!other)continue
    for(let i=0;i<rows[j].length;i+=2)for(let k=0;k<other.length;k+=2)
      if(x+rows[j][i]<=u+other[k+1]&&x+rows[j][i+1]>=u+other[k])return true
  }
  return false
}
function findOrganicPad(heights,levels,result,plan,random,pads) {
  const {stride,spacing}=grid(heights),margin=12
  const index=(x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  const candidates=[]
  const previous=new Map(pads.filter(p=>p.village!==undefined).map(p=>[p.village,p]))
  for(const angle of plan.angles) {
    const orientation=orientLayout(plan,angle),{hx,hz}=orientation
    const mask=cityMask(plan,orientation,spacing,margin),{rows,firstZ}=mask
    // Score a coarse sample of only the reserved area before inspecting
    // every grid vertex. At least 12 m of dry land surrounds its cores.
    const samples=[]
    for(let j=0;j<rows.length;j+=20/spacing)for(let i=0;i<rows[j].length;i+=2) {
      const l=rows[j][i],r=rows[j][i+1]
      for(let px=l;px<=r;px+=20)samples.push([px,firstZ+j*spacing])
      samples.push([r,firstZ+j*spacing])
    }
    const w=hx+margin,d=hz+margin
    for(let x=-400;x<=400;x+=20)for(let z=-400;z<=400;z+=20) {
      if(Math.abs(x)+w>edge||Math.abs(z)+d>edge)continue
      if(maskHitsRect(mask,x,z,-48,48,32-48,32+48))continue
      if(result.prisons.some(p=>maskHitsRect(mask,x,z,p.x-32,p.x+32,p.z-32,p.z+32)))continue
      if(result.villages.some(v=>{
        if(Math.abs(x-v.x)>=w+v.hx+margin||Math.abs(z-v.z)>=d+v.hz+margin)return false
        const other=previous.get(v.id)
        return other?.fitMask?masksOverlap(mask,x,z,other.fitMask,v.x,v.z):
          maskHitsRect(mask,x,z,v.x-v.hx-margin,v.x+v.hx+margin,v.z-v.hz-margin,v.z+v.hz+margin)
      }))continue
      const y=heights[index(x,z)]
      if(y<=0)continue
      let slope=0
      for(const [px,pz] of samples) {
        const i=index(x+px,z+pz)
        if(levels[i]||heights[i]<=0){slope=Infinity;break}
        slope=Math.max(slope,Math.abs(heights[i]-y))
      }
      if(Number.isFinite(slope))candidates.push({x,y,z,hx,hz,orientation,fitMask:mask,score:slope+random()*3})
    }
  }
  next:for(const pad of candidates.sort((a,b)=>a.score-b.score)) {
    const {x,z,fitMask:{rows,firstZ}}=pad
    for(let j=0;j<rows.length;j++)for(let i=0;i<rows[j].length;i+=2)
      for(let u=rows[j][i];u<=rows[j][i+1];u+=spacing) {
        const k=index(x+u,z+firstZ+j*spacing)
        if(levels[k]||heights[k]<=0)continue next
      }
    return pad
  }
}

// Score inexpensive samples first, then verify every terrain vertex on
// the selected pad and its margin before reserving it.
function findPad(heights,levels,result,plan,random,pads) {
  if(plan.culDeSacs!==undefined)return findOrganicPad(heights,levels,result,plan,random,pads)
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
    const {x,z,hx,hz} = pad
    const w = hx+blend, d = hz+blend
    for (let u=-w;u<=w;u+=spacing) for (let v=-d;v<=d;v+=spacing) {
      const i = index(x+u,z+v)
      if (levels[i] || heights[i]<=0) continue next
    }
    return pad
  }
}

// Spend the old frontage-based lamp budget on the entire road network,
// including connectors and empty frontages. No random draws: changing the
// lighting must not rearrange lots, trees, or the seeded world.
export function roadLights(roads,paths,trees,buildings,budget) {
  const lamps=[]
  if(!budget||!roads.length) return lamps
  const axes=roads.map((road,index)=>({...road,c:Math.cos(road.angle),s:Math.sin(road.angle),index}))
  const groups=new Map()
  for(const axis of axes) {
    const key=axis.street??axis.index
    if(!groups.has(key)) groups.set(key,{length:0,count:0,parts:[]})
    const street=groups.get(key)
    street.parts.push(axis)
    street.length+=axis.length
  }
  const streets=[...groups.values()]
  const bounds=(site,width,length)=>({
    ...site,c:Math.cos(site.angle),s:Math.sin(site.angle),halfWidth:width/2,halfLength:length/2})
  const obstacles=[...paths.map(p=>bounds(p,p.width??1.55,p.length)),
    ...buildings.map(b=>bounds(b,b.width,b.length))]
  const inside=(p,b,margin)=>{
    const dx=p.x-b.x,dz=p.z-b.z
    return Math.abs(dx*b.c+dz*b.s)<b.halfLength+margin&&
      Math.abs(dz*b.c-dx*b.s)<b.halfWidth+margin
  }
  const crossings=axes.map(r=>({...r,halfWidth:curb,halfLength:r.length/2}))
  // Cover distinct streets first where the budget permits, then assign
  // extra lamps to the longest remaining distance per lamp.
  const longest=[...streets].sort((a,b)=>b.length-a.length)
  for(const road of longest.slice(0,budget)) road.count++
  for(let i=Math.min(budget,streets.length);i<budget;i++) {
    const road=streets.reduce((best,r)=>r.length/r.count>best.length/best.count?r:best)
    road.count++
  }
  function candidate(road,index,t,side) {
    const offset=side*(curb+.35)
    const p={x:road.x+road.c*t-road.s*offset,z:road.z+road.s*t+road.c*offset,
      angle:side*Math.PI/2-road.angle}
    if(crossings.some((r,i)=>i!==index&&inside(p,r,.6))||
      obstacles.some(b=>inside(p,b,.4))||
      trees.some(tree=>Math.hypot(p.x-tree.x,p.z-tree.z)<.8)||
      lamps.some(lamp=>Math.hypot(p.x-lamp.x,p.z-lamp.z)<2)) return
    return p
  }
  // Give each lamp a uniformly sized road segment. Search outwards from
  // its midpoint, trying the opposite verge before moving along the road.
  function station(street,t,limit,side) {
    for(let d=0;d<=limit;d+=.5) {
      for(const shift of d?[d,-d]:[0]) {
        let distance=t+shift
        if(distance<0||distance>street.length) continue
        for(const road of street.parts) {
          if(distance>road.length) {distance-=road.length;continue}
          const along=distance-road.length/2
          if(Math.abs(along)>road.length/2-1) break
          const lamp=candidate(road,road.index,along,side)??candidate(road,road.index,along,-side)
          if(lamp) return lamp
          break
        }
      }
    }
  }
  streets.forEach((road,index)=>{
    const step=road.length/road.count
    for(let i=0;i<road.count;i++) {
      const lamp=station(road,step*(i+.5),step/2,(i+index)%2?1:-1)
      if(lamp) lamps.push(lamp)
    }
  })
  // If a short/obstructed segment could not fit a pole, fill the deficit
  // at the most widely separated safe point on another road.
  while(lamps.length<budget) {
    let best,clearance=0
    axes.forEach((road,index)=>{
      for(let t=-road.length/2+1;t<=road.length/2-1;t+=2) {
        for(const side of [-1,1]) {
          const p=candidate(road,index,t,side)
          if(!p) continue
          const distance=Math.min(road.length,...lamps.map(l=>Math.hypot(l.x-p.x,l.z-p.z)))
          if(distance>clearance) {best=p;clearance=distance}
        }
      }
    })
    if(!best) break
    lamps.push(best)
  }
  return lamps
}

export function placeVillages(result,heights,levels,config,random,pads) {
  const categorical = usesBuildingCategories(config)
  const keys = categorical ? categoryKeys : Object.keys(designs)
  function inventory(perVillage,limit) {
    const offers = []
    for (const name of keys) {
      const key = name==='apartments' ? 'apartments1' : name
      if (config[perVillageKey(key)]!==perVillage) continue
      const count = urbanCount(config,key)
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
  // Category offers are already interleaved by priority. Preserve that mix
  // when sharing buildings across villages, including the smaller ones.
  const distribution = categorical ? allocated : keys.flatMap(name=>allocated.filter(item=>item.name===name))
  let next = 0
  for (const {name} of distribution) {
    while (active[next].names.length>=active[next].target) next = (next+1)%active.length
    active[next].names.push(name)
    next = (next+1)%active.length
  }
  // Vary the first junction angle across villages as well as within them.
  const mix = [...junctionAngles]
  for (let i=mix.length-1;i>0;i--) {
    const j = Math.floor(random()*(i+1))
    const angle = mix[i]
    mix[i] = mix[j]
    mix[j] = angle
  }
  const used = new Set()
  for (const {size,names,reserved} of active) {
    const {minHomes} = size
    const small = size.key==='smallVillages'
    const huge = size.key==='hugeVillages', city=size.key==='cities'
    // Use shallower changes in heading in long networks, where successive
    // angled blocks otherwise need much more land.
    const eligible = city ? [90] : huge ? [75,82.5,90]
      : size.key==='largeVillages' ? mix.filter(angle=>angle>=60) : mix
    const firstAngle = eligible.find(angle=>!used.has(angle))??eligible[0]
    const angle = random()*Math.PI*2
    const requested = city ? 0 : size.minStreets+Math.floor(random()*(size.maxStreets-size.minStreets+1))
    // Use the whole set of frontage angles before repeating any of them.
    const angles = small ? [] : [firstAngle]
    while (!small && angles.length<requested) {
      const fresh = eligible.filter(angle=>!angles.includes(angle))
      const choices = fresh.length ? fresh : eligible.filter(angle=>angle!==angles.at(-1))
      angles.push(choices[Math.floor(random()*choices.length)])
    }
    function resolveModels(requests) {
      if (!categorical) return requests
      return requests.map(category=>{
        const model = pickBuilding(category,random)
        return model==='apartments1' ? 'apartments' : model
      })
    }
    const reservedModels = resolveModels(reserved), models = resolveModels(names)
    let plan, pad, roadRatio
    for (let n=models.length+reservedModels.length;n>=minHomes && !pad;) {
      if(city) {
        const reservedCount=Math.min(reservedModels.length,n)
        const selected=[...reservedModels.slice(0,reservedCount),...models.slice(models.length-(n-reservedCount))]
        for(const [rows,columns] of cityDimensions(n)) {
          const base=(config.cityShape||config.culDeSacs)?organicTemplate(selected,config,designs,random,frontageSpacing(config),rows,columns,angle):
            cityLayout(selected,config,random,rows,columns,angle)
          for(const fraction of [1,.75,.5,.25,0]) {
            roadRatio=100+fraction*(config.roadRatio-100)
            if(config.cityShape||config.culDeSacs) {
              plan=organicCity(base,designs,roadRatio)??organicCity(base,designs,roadRatio,1.13)
              if(!plan) {if(roadRatio===100) break;continue}
            } else plan=expandRoads(base,roadRatio,materializeCity)
            // Cardinal grids can pack against the island's dry corridors;
            // alternate seeded orientations also try angled city sites.
            plan.angles=[0,Math.PI/2,angle,angle+Math.PI/2]
            pad=findPad(heights,levels,result,plan,random,pads)
            if(pad||roadRatio===100) break
          }
          if(pad) break
        }
        if(n===minHomes) break
        n=Math.max(minHomes,Math.floor(n*.9))
        continue
      }
      const maxStreets = huge ? requested : Math.min(requested,Math.max(size.minStreets,n+2))
      for (let streets=maxStreets;streets>=size.minStreets && !pad;streets--) {
        const reservedCount = Math.min(reservedModels.length,n)
        const selected = [...reservedModels.slice(0,reservedCount),...models.slice(models.length-(n-reservedCount))]
        const rowCount = small ? 1 : size.key==='mediumVillages' ? streets
          : huge ? Math.ceil(streets/2) : streets-2
        const connectors = huge ? streets-rowCount-2 : 0
        const base = layout(selected,config,random,angles,rowCount,connectors)
        // Reduce surplus road length before dropping a street or a lot.
        for (const fraction of [1,.75,.5,.25,0]) {
          roadRatio = 100+fraction*(config.roadRatio-100)
          plan = expandRoads(base,roadRatio)
          plan.streetCount = streets
          plan.angles = [angle,angle+Math.PI/2,angle+Math.PI/4,angle+3*Math.PI/4]
          pad = findPad(heights,levels,result,plan,random,pads)
          if (pad || roadRatio===100) break
        }
      }
      if (n===minHomes) break
      n = Math.max(minHomes,n>10 ? Math.floor((n-1)/10)*10 : Math.floor(n/2))
    }
    if (!pad) continue
    if (!small&&!city) {
      if (eligible.every(angle=>used.has(angle))) for (const angle of eligible) used.delete(angle)
      used.add(firstAngle)
    }
    const {x,y,z,hx,hz,orientation} = pad
    function point(u,v) {
      const p = orientation.local(u,v)
      return {x:x+p.x,z:z+p.z}
    }
    const roads = plan.roads.map(r=>({...r,...point(r.x,r.z),angle:r.angle+orientation.angle}))
    // Keep each occupied frontage level all the way to its sidewalk.
    const polygons = [...(plan.polygons??[plan.outline]).map(polygon=>polygon.map(([u,v])=>point(u,v))),
      ...plan.lots.map(lot=>lotCorners(lot,lot.setback-curb).map(p=>point(p.x,p.z)))]
    pads.push({x,y,z,hx,hz,apron:villageApron,polygons,village:result.villages.length,fitMask:pad.fitMask})
    const paths = [], trees = [], buildings = [], id = result.villages.length
    let oldLampCount=0
    for (const lot of plan.lots) {
      const {name,side,setback} = lot
      const {type,front,back,halfWidth,doorZ=front,entryX=0,driveway} = designs[name]
      const heading = orientation.angle+lot.angle
      const yaw = (side<0 ? 0 : Math.PI)-heading
      const center=rotate(0,side*(back-front)/2,lot.angle)
      buildings.push({...point(lot.x+center.x,lot.z+center.z),angle:heading,
        length:2*halfWidth,width:front+back})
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
      if (driveway) {
        const access = setback-front-curb
        paths.push({...frontage(-side*driveway.x,curb+access/2),
          length:access,width:driveway.width,surface:'asphalt',angle:heading+Math.PI/2})
        // Roadside furnishings must not occupy the parking aisle.
        oldLampCount++
      } else {
        if (paths.length%2) oldLampCount++
        if (config.forest && config.birch)
          trees.push(frontage(entrance ? lampSide*3.65 : 2.7,curb+length/2))
      }
    }
    if(plan.culDeSacs!==undefined) {
      // Curved verges need a final furnishing check: a tree offset along a
      // short chord can otherwise project back onto the adjacent sidewalk.
      const strips=roads.map(r=>roadStrip(r,2*curb))
      const obstructions=[...strips,...paths.map(p=>roadStrip(p,p.width??1.55)),
        ...buildings.map(b=>roadStrip(b,b.width))]
      const close=(p,poly)=>{
        let inside=true,min=Infinity
        for(let i=0;i<poly.length;i++) {
          const [x,z]=poly[i],[u,v]=poly[(i+1)%poly.length],dx=u-x,dz=v-z
          const a=p.x-x,b=p.z-z
          if(dx*b-dz*a>0)inside=false
          const t=Math.max(0,Math.min(1,(a*dx+b*dz)/(dx*dx+dz*dz)))
          min=Math.min(min,Math.hypot(a-t*dx,b-t*dz))
        }
        return inside||min<.55
      }
      for(let i=trees.length-1;i>=0;i--)
        if(obstructions.some(poly=>close(trees[i],poly)))trees.splice(i,1)
    }
    const lamps=roadLights(roads,paths,trees,buildings,Math.round(oldLampCount*.8))
    result.villages.push({id,x,y,z,hx,hz,roads,paths,lamps,trees,size:size.label.toLowerCase(),junctionAngles:plan.junctions,streetCount:plan.streetCount,roadRatio,...(plan.culDeSacs!==undefined?{culDeSacs:plan.culDeSacs,footprint:cityMask(plan,orientation,4,4)}:{})})
  }
}
