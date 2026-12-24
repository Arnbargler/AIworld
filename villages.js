import { roadStrip } from './client/assets/road-surface.js'
import { cornerChamfers,roadPolygonsOverlap,nearRoadPolygon } from './client/road-corners.js'
import { cityTemplate,cityPlan,spreadCityWorkplaces,roundPrunedCorners,populate } from './city-layout.js'
import { pruneUnusedRoads,dryRoadNetwork } from './road-cleanup.js'
import { busStopBoarding } from './client/assets/buildings/bus-stop-specs.js'
import { lowRiseSites,siteDriveways,bungalowSite } from './client/assets/buildings/low-rise-sites.js'
import { homeDrivewayGap,homeDrivewaySlack } from './client/assets/buildings/home-driveways.js'
import { edge, grid } from './client/ground.js'
import { categoryKeys, buildingPicker, usesBuildingCategories, citySpan, perVillageKey, urbanCount, roadWidth, sidewalkWidth } from './client/settings.js'

// Width and depth include roof overhangs and projecting entrances.
const designs = {
  apartments:{halfWidth:11,front:11.8,back:8.3,oldRadius:12,type:'apartments1'},
  bungalows:bungalowSite,
  prisons:{halfWidth:17,front:14.25,back:13,doorZ:11.52,oldRadius:20,type:'prison'},
  ...Object.fromEntries(Object.entries(lowRiseSites).map(([type,info])=>[info.key,{...info,type}]))
}
const roundUp = n=>4*Math.ceil(n/4)
const curb = roadWidth/2+sidewalkWidth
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
    const draw=random()
    // A design may author a fixed frontage rather than a density-based apron.
    if(design.frontGap!==undefined) return design.front+curb+design.frontGap
    // A full residential bay already supplies the front-yard depth.
    // Do not retain the old lawn setback on top of the new driveway.
    if(design.homeParking)return design.front+curb+homeDrivewayGap+homeDrivewaySlack*(1-compact)
    const originalSetback = design.oldRadius+6+gap*.4
    const front=design.baseFront??design.front
    const excess = Math.max(1.2,(originalSetback-front-curb)/2)
    const previous=front+curb+1.2+(excess-1.2)*(1-compact)
      +1.5*variation*draw*openness
    return Math.max(previous,design.front+curb+.8)
  }
  return {variation,setback,spacing:random=>2+gap*.5+variation*random()*6*openness,
    lotGap:random=>averageGap+(random()*2-1)*gapVariation}
}

function rectangle(x,z,angle,halfLength,halfWidth) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return [[-halfLength,-halfWidth],[-halfLength,halfWidth],[halfLength,halfWidth],[halfLength,-halfWidth]].map(([u,v])=>({
    x:x+u*c-v*s,z:z+u*s+v*c
  }))
}

function lotCorners(lot,front=designs[lot.name].front) {
  const {halfWidth,back} = designs[lot.name]
  const shift = rotate(0,lot.side*(back-front)/2,lot.angle)
  return rectangle(lot.x+shift.x,lot.z+shift.z,lot.angle,halfWidth,(front+back)/2)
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
    const l=Math.floor((Math.min(...points.map(p=>p.x))-margin)/step)*step||0
    const r=Math.ceil((Math.max(...points.map(p=>p.x))+margin)/step)*step||0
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

export function maskHitsRect(mask,x,z,l,r,b,t) {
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
function findOrganicPad(heights,levels,result,plan,random,pads,preferred) {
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
      if(result.prisons.some(p=>maskHitsRect(mask,x,z,p.x-32,p.x+32,p.z-32,p.z+32)))continue
      if(result.villages.some(v=>{
        if(Math.abs(x-v.x)>=w+v.hx+margin||Math.abs(z-v.z)>=d+v.hz+margin)return false
        const other=previous.get(v.id)
        return other?.fitMask?masksOverlap(mask,x,z,other.fitMask,v.x,v.z):
          maskHitsRect(mask,x,z,v.x-v.hx-margin,v.x+v.hx+margin,v.z-v.hz-margin,v.z+v.hz+margin)
      }))continue
      const center=index(x,z)
      if(heights[center]<=0)continue
      const drySample=levels[center]?samples.find(([u,v])=>!levels[index(x+u,z+v)]&&heights[index(x+u,z+v)]>0):null
      const y=drySample?heights[index(x+drySample[0],z+drySample[1])]:heights[center]
      let slope=0,dry=0
      for(const [px,pz] of samples) {
        const i=index(x+px,z+pz)
        if(heights[i]<=0){slope=Infinity;break}
        if(levels[i])continue
        dry++
        slope=Math.max(slope,Math.abs(heights[i]-y))
      }
      if(Number.isFinite(slope)&&dry>=samples.length*(plan.small?1:.5)) {
        // Multiple cities benefit from spreading across the island and
        // orienting their longest axes tangentially. This is a soft fit
        // preference, not another central exclusion or reserved parcel.
        const packing=preferred?Math.hypot(x-preferred.x,z-preferred.z)*.12+
          (Math.abs(preferred.ux)*hx+Math.abs(preferred.uz)*hz)*.04:0
        candidates.push({x,y,z,hx,hz,orientation,fitMask:mask,score:slope+random()*3+packing})
      }
    }
  }
  next:for(const pad of candidates.sort((a,b)=>a.score-b.score)) {
    const {x,z,fitMask:{rows,firstZ}}=pad
    for(let j=0;j<rows.length;j++)for(let i=0;i<rows[j].length;i+=2)
      for(let u=rows[j][i];u<=rows[j][i+1];u+=spacing) {
        const k=index(x+u,z+firstZ+j*spacing)
        if(heights[k]<=0||(plan.small&&levels[k]))continue next
      }
    return pad
  }
}

// Exclude each lake's full possible shoreline plus a dry bank, grid
// interpolation allowance and repaired junction miters.
function lakeClearance(lakes,pad,spacing) {
  const clear=poly=>lakes.every(lake=>{
    const points=poly.map(([x,z])=>pad.orientation.local(x,z))
    const x=lake.x-pad.x,z=lake.z-pad.z
    const r=lake.radius*1.12+8+2*Math.SQRT2*spacing+5
    if(x<Math.min(...points.map(p=>p.x))-r||x>Math.max(...points.map(p=>p.x))+r||
      z<Math.min(...points.map(p=>p.z))-r||z>Math.max(...points.map(p=>p.z))+r)return true
    let inside=false
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
      const a=points[j],b=points[i],dx=b.x-a.x,dz=b.z-a.z
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)))
      if(Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<=r)return false
      if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inside=!inside
    }
    return !inside
  })
  return {road:r=>clear(roadStrip(r,2*curb)),lot:l=>clear(lotCorners(l,l.setback-curb).map(p=>[p.x,p.z])),polygon:clear}
}

// Spend the old frontage-based lamp budget on the entire road network,
// including connectors and empty frontages. No random draws: changing the
// lighting must not rearrange lots, trees, or the seeded world.
export function roadLights(roads,paths,trees,buildings,budget,roadJoins=[]) {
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
    if(roadJoins.some(j=>nearRoadPolygon([p.x,p.z],j.outer,.35))||
      crossings.some((r,i)=>i!==index&&inside(p,r,.6))||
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

export function placeVillages(result,heights,levels,config,random,pads,lakes=[]) {
  const categorical=usesBuildingCategories(config)
  const keys=categorical?categoryKeys:Object.keys(designs)
  function inventory(perCity) {
    const offers=[]
    for(const name of keys) {
      const key=name==='apartments'?'apartments1':name
      if(config[perVillageKey(key)]!==perCity)continue
      const count=urbanCount(config,key)
      for(let i=0;i<count;i++)offers.push({name,priority:(i+.5)/count})
    }
    return offers.sort((a,b)=>a.priority-b.priority)
  }
  const reserved=inventory(true),shared=inventory(false)
  // Share island-wide requests evenly, while each city receives its own
  // per-city requests. No fixed model count or village-tier capacity.
  const groups=Array.from({length:config.cities},()=>[])
  shared.forEach(({name},i)=>groups[i%groups.length].push(name))
  const targetSpan=citySpan(config.citySize,config.island)
  let phase
  for(const [index,names] of groups.entries()) {
    const angle=random()*Math.PI*2
    phase??=Math.round(angle/(Math.PI/2))*Math.PI/2
    const direction=phase+index*Math.PI*2/groups.length
    const ux=Math.cos(direction),uz=Math.sin(direction)
    const preferredCenter=groups.length>1?{x:ux*config.island*.5,z:uz*config.island*.5,ux,uz}:{x:0,z:0,ux:0,uz:0}
    const pick=buildingPicker(random)
    const resolve=(name,reserved)=>{
      const model=categorical&&name!=='schools'?pick(name):name
      return {name:model==='apartments1'?'apartments':model,reserved}
    }
    const requests=[...reserved.map(({name})=>resolve(name,true)),...names.map(name=>resolve(name,false))]
    const template=cityTemplate(requests,config,designs,random,frontageSpacing(config),angle)
    let plan,pad
    // Try round footprints first, then mildly oval ones. Reduce diameter
    // rather than turn a city into a long narrow strip. The smallest
    // settlement remains a single street and can fit a narrow peninsula.
    const aspects=groups.length===1?[1,.9]:[1,.86,.74]
    const spans=[...new Set([1,.97,.94,.9,.85,.78,.68,.56,.44,.32,.2,.12].map(f=>Math.max(96,Math.round(targetSpan*f))))]
    for(const span of spans) {
      const small=span<=110
      let best
      const tries=!small&&template.shape>0?3:1
      for(let retry=0;retry<tries;retry++) {
        const rotation=(angle+retry*Math.PI/4)%(Math.PI*2)
        const variant=retry?{...template,seed:Math.floor(rotation*1e8),pitch:template.pitch*[1,.94,1.06][retry]}:template
        for(const aspect of small?[0]:aspects) {
          let candidate=cityPlan(variant,designs,span,aspect,small)
          if(!candidate)continue
          const potential=candidate.lots.length+candidate.lots.filter(l=>l.reserved).length*.1
          if(best&&potential<=best.score&&!lakes.length)continue
          candidate.angles=[0,Math.PI/2,rotation,rotation+Math.PI/2]
          const site=findOrganicPad(heights,levels,result,candidate,random,pads,preferredCenter)
          if(!site)continue
          const clear=lakeClearance(lakes,site,grid(heights).spacing)
          const roads=dryRoadNetwork(candidate.roads,clear.road)
          if(!roads.length)continue
          if(roads!==candidate.roads||candidate.lots.some(l=>!clear.lot(l))) {
            candidate={...candidate,roads,lots:populate(roads,template.requests,designs,candidate.seed,clear.lot),
              polygons:candidate.polygons.filter(clear.polygon)}
          }
          const score=candidate.lots.length+candidate.lots.filter(l=>l.reserved).length*.1
          if(best&&score<=best.score)continue
          best={plan:candidate,pad:site,score}
          if(candidate.lots.length===requests.length)break
        }
        if(best?.plan.lots.length===requests.length)break
      }
      if(best){({plan,pad}=best);break}
    }
    if(!pad)continue
    // Retain the exact fitted dry-land reservation, so a more dispersed
    // workplace layout cannot compromise another city or the housing mix.
    const {fitMask,orientation}=pad
    const clear=lakeClearance(lakes,pad,grid(heights).spacing)
    const fits=lot=>{
      if(!clear.lot(lot))return false
      const points=lotCorners(lot,lot.setback-curb).map(p=>orientation.local(p.x,p.z))
      const {step,firstZ,rows}=fitMask,margin=12
      const l=Math.floor((Math.min(...points.map(p=>p.x))-margin)/step)*step
      const r=Math.ceil((Math.max(...points.map(p=>p.x))+margin)/step)*step
      const a=Math.floor((Math.min(...points.map(p=>p.z))-margin-firstZ)/step)
      const b=Math.ceil((Math.max(...points.map(p=>p.z))+margin-firstZ)/step)
      if(a<0||b>=rows.length)return false
      for(let j=a;j<=b;j++) {
        const row=rows[j]
        if(!row.some((left,i)=>i%2===0&&left<=l&&row[i+1]>=r))return false
      }
      return true
    }
    plan=spreadCityWorkplaces(plan,template.requests,designs,fits)
    const cleanup=roundPrunedCorners(pruneUnusedRoads(plan.roads,plan.lots.flatMap(lot=>lot.frontageRoads??[lot.roadIndex])),plan.lots,designs,template.shape,clear.road)
    const {x,y,z,hx,hz} = pad
    function point(u,v) {
      const p = orientation.local(u,v)
      return {x:x+p.x,z:z+p.z}
    }
    const roads = cleanup.roads.map(r=>({...r,...point(r.x,r.z),angle:r.angle+orientation.angle}))
    // Keep each occupied frontage level all the way to its sidewalk.
    const polygons = [...plan.polygons.map(polygon=>polygon.map(([u,v])=>point(u,v))),
      ...cleanup.roads.map(r=>roadStrip(r,2*curb).map(([u,v])=>point(u,v))),
      ...plan.lots.map(lot=>lotCorners(lot,lot.setback-curb).map(p=>point(p.x,p.z)))]
    pads.push({x,y,z,hx,hz,apron:villageApron,polygons,village:result.villages.length,fitMask:pad.fitMask})
    const paths = [], trees = [], buildings = [], id = result.villages.length
    let oldLampCount=0,originalPathCount=0
    for (const lot of plan.lots) {
      const {name,side,setback} = lot
      const {type,front,back,halfWidth,doorZ=front,entryX=0} = designs[name]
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
      if(type==='busStop')sites.at(-1).boarding=busStopBoarding(sites.at(-1),length,sidewalkWidth)
      const entrance = -side*entryX
      paths.push({...frontage(entrance,curb+length/2),length,angle:heading+Math.PI/2})
      const lampSide = entrance<0 ? 1 : -1
      const drives=siteDriveways(designs[name])
      const residential=Boolean(designs[name].homeParking)
      originalPathCount++
      if (drives.length) {
        const access = setback-front-curb
        for(const drive of drives) paths.push({...frontage(-side*drive.x,curb+access/2),
          length:access,width:drive.width,surface:'asphalt',...(residential&&{homeDriveway:true}),angle:heading+Math.PI/2})
        // Roadside furnishings must not occupy the parking aisle.
        if(!residential){oldLampCount++;originalPathCount+=drives.length}
      }
      if(!drives.length||residential) {
        if (originalPathCount%2) oldLampCount++
        if (config.forest && config.birch)
          trees.push(frontage(entrance ? lampSide*3.65 : 2.7,curb+length/2))
      }
    }
    // Widen inside corners only where the added sidewalk fits the already
    // placed buildings and entrances. Keep the centres, lots and seeded
    // layout untouched; grade the added polygons with the rest of the city.
    const obstacles=[...buildings.map(b=>roadStrip(b,b.width)),...paths.map(p=>roadStrip(p,p.width??1.55))]
    const worldPoly=poly=>poly.map(([u,v])=>{const q=point(u,v);return [q.x,q.z]})
    const localJoins=cornerChamfers(cleanup.roads,j=>{
      if(!clear.polygon(j.outer))return false
      const outer=worldPoly(j.outer)
      return !obstacles.some(poly=>roadPolygonsOverlap(poly,outer))
    })
    // Transform the accepted polygons and their edge metadata together.
    const roadJoins=localJoins.map(j=>{
      const q=point(...j.chamfer.origin)
      return {asphalt:worldPoly(j.asphalt),outer:worldPoly(j.outer),chamfer:{...j.chamfer,
        origin:[q.x,q.z],node:Math.round(q.x*1e4)+','+Math.round(q.z*1e4),
        arms:j.chamfer.arms.map(([u,v])=>{const d=rotate(u,v,orientation.angle);return [d.x||0,d.z||0]}),edge:worldPoly(j.chamfer.edge)}}
    })
    polygons.push(...roadJoins.map(j=>j.outer))
    {
      // Curved verges need a final furnishing check: a tree offset along a
      // short chord can otherwise project back onto the adjacent sidewalk.
      const strips=[...roads.map(r=>roadStrip(r,2*curb)),...roadJoins.map(j=>j.outer)]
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
    const lamps=roadLights(roads,paths,trees,buildings,Math.round(oldLampCount*.8),roadJoins)
    result.villages.push({id,x,y,z,hx,hz,roads,paths,lamps,trees,size:'city',...(roadJoins.length?{roadJoins}:{}),junctionAngles:cleanup.junctions,streetCount:cleanup.streetCount,roadCleanup:cleanup.stats,citySize:config.citySize,targetSpan,span:Math.round(plan.span*10)/10,diameter:Math.round(plan.span*10)/10,width:Math.round(plan.width*10)/10,depth:Math.round(plan.depth*10)/10,culDeSacs:new Set(roads.filter(r=>r.culDeSac!==undefined).map(r=>r.culDeSac)).size,footprint:cityMask({...plan,polygons:[...plan.polygons,...(lakes.length?cleanup.roads.map(r=>roadStrip(r,2*curb)):[]),...localJoins.map(j=>j.outer)]},orientation,4,4)})
  }
}
