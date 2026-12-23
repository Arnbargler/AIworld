import { restaurantTypes } from './client/assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './client/assets/buildings/small-house-specs.js'
import { mediumHouseTypes,mediumHouseKey,mediumHouseKeys } from './client/assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './client/assets/buildings/apartment-specs.js'
import { houseSites } from './client/assets/buildings/low-rise-sites.js'
import { placeVillages, villageApron, maskHitsRect } from './villages.js'
import { gradeBuildingTerrain } from './grading.js'
import { placeManualCity } from './manual-city.js'
import { buildingCountKeys, categoryKeys, buildingPicker, dispersedBuildingTypes, usesBuildingCategories, ruralCount, ruralKey, perVillageKey, ruralLinkDistance } from './client/settings.js'
import { grid,edge } from './client/ground.js'

// Reserve dry lots before grading the shared terrain and placing props.
export function buildingLots(heights,levels,config,random,lakes=[],manual) {
  const result = {villages:[],houses:[],houses2:[],houses3:[],houses4:[],mediumHouses1:[],burgerWorlds:[],pubs:[],schools:[],highSchools:[],homelessShelters:[],hospitals:[],policeStations:[],fireStations:[],furnitureStores:[],pocketParks:[],busStops:[],gyms:[],churches:[],officeBuildings1:[],officeBuildings2:[],officeBuildings3:[],bungalows:[],apartments:[],apartments2:[],...Object.fromEntries([...apartmentVariantTypes,...mediumHouseKeys,...smallHouseKeys,...restaurantTypes].map(key=>[key,[]])),prisons:[]}
  const categorical = usesBuildingCategories(config)
  const countKeys = categorical ? categoryKeys : buildingCountKeys
  if (!manual&&!config.cities&&!countKeys.some(key=>config[key] || config[ruralKey(key)])) return result
  const {villages,bungalows,apartments,apartments2,mediumHouses1,burgerWorlds,pubs,schools,highSchools,homelessShelters,hospitals,policeStations,fireStations,furnitureStores,pocketParks,gyms,churches,officeBuildings1,officeBuildings2,officeBuildings3,prisons} = result
  const pads = [],cityPads=[]
  const clusterPads = [],recreationPads=[]
  let nextCluster = 0
  const {stride,spacing} = grid(heights)
  const index = (x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  // Protect the actual graded city footprint, not its empty corner land.
  // The fit mask already contains a 12 m margin; add the remainder of
  // the city apron for rural pads so their solid cores cannot collide.
  const outsideVillages = (x,z,radius)=>cityPads.every(p=>{
    if(Math.abs(x-p.x)>=p.hx+villageApron+radius||Math.abs(z-p.z)>=p.hz+villageApron+radius)return true
    const r=radius+villageApron-12
    return !maskHitsRect(p.fitMask,p.x,p.z,x-r,x+r,z-r,z+r)
  })
  function dryRectangle(x,z,hx,hz,y=heights[index(x,z)]) {
    if (Math.abs(x)+hx>edge || Math.abs(z)+hz>edge || !outsideVillages(x,z,Math.max(hx,hz))) return
    let slope = 0
    for (let i=-hx;i<=hx;i+=spacing) for (let j=-hz;j<=hz;j+=spacing) {
      const k = index(x+i,z+j)
      if (levels[k]!==0 || heights[k]<=0) return
      slope = Math.max(slope,Math.abs(y-heights[k]))
    }
    return {y,slope}
  }
  const dryPad=(x,z,radius,y)=>dryRectangle(x,z,radius,radius,y)
  const overlaps = (x,z,half,other)=>Math.abs(x-other.x)<half+other.hx+spacing &&
    Math.abs(z-other.z)<half+other.hz+spacing

  function clusteredLots(half,needed,previews) {
    const lots = []
    if (needed<3) return lots
    const apron = half===8 ? 12 : 16
    const step = half===8 ? 60 : 84
    const snap = n=>Math.round(n/4)*4
    const centers = []
    for (let x=-420;x<=420;x+=step) for (let z=-420;z<=420;z+=step) {
      const cx = snap(x+(random()-.5)*step*.75), cz = snap(z+(random()-.5)*step*.75)
      const terrain = dryPad(cx,cz,4)
      if (terrain) centers.push({cx,cz,score:terrain.slope+3*random()})
    }
    const reserved = previews.map(({x,z,pad})=>pad??({x,z,hx:half,hz:half}))
    for (const {cx,cz} of centers.sort((a,b)=>a.score-b.score)) {
      const size = Math.min(needed-lots.length,3+Math.floor(random()*4))
      if (size<3) break
      const rotation = random()*Math.PI*2
      const c = Math.cos(rotation), s = Math.sin(rotation)
      const stretch = 1+random()*.3
      const radius = (2*half+7)/(2*Math.sin(Math.PI/size))+3
      const ring = []
      for (let i=0;i<size;i++) {
        const angle = 2*Math.PI*i/size+(random()-.5)*.26
        const reach = radius+(random()-.5)*6
        const u = reach*Math.cos(angle)*stretch, v = reach*Math.sin(angle)
        const x = snap(cx+u*c-v*s), z = snap(cz+u*s+v*c)
        if (pads.some(p=>p.village===undefined&&overlaps(x,z,half,p)) ||
            reserved.some(p=>overlaps(x,z,half,p)) || ring.some(p=>overlaps(x,z,half,p))) break
        const terrain = dryPad(x,z,half)
        if (!terrain) break
        const yaw = Math.atan2(cx-x,cz-z)+(random()-.5)*.4
        ring.push({x,y:terrain.y,z,yaw,hx:half,hz:half,apron})
      }
      if (ring.length!==size || ring.some((p,i)=>{
        const q = ring[(i+1)%size]
        return Math.hypot(p.x-q.x,p.z-q.z)>ruralLinkDistance
      })) continue
      const ruralCluster = nextCluster++
      for (const pad of ring) {
        pads.push(pad)
        clusterPads.push(pad)
        const {x,y,z,yaw} = pad
        lots.push({x,y,z,yaw,ruralCluster})
      }
    }
    return lots
  }

  function candidates(radius,preferred,needed,cluster=false,spread=false) {
    const list = []
    function consider(x,z,first=false) {
      if (prisons.some(p=>Math.max(Math.abs(x-p.x),Math.abs(z-p.z))<radius+24) ||
          furnitureStores.some(p=>p.village===undefined && Math.max(Math.abs(x-p.x),Math.abs(z-p.z))<radius+20) ||
          [...clusterPads,...recreationPads].some(p=>overlaps(x,z,radius-4,p))) return
      const terrain = dryPad(x,z,radius)
      if (!terrain) return
      const {y,slope} = terrain
      list.push({x,y,z,turn:first?0:Math.floor(random()*4),score:first?-1:slope+random()*3})
    }
    for (const [x,z] of preferred) consider(x,z,true)
    const grouped = cluster ? clusteredLots(radius,needed-list.length,list) : []
    const remaining = needed-grouped.length
    if (remaining>list.length) {
      const pitch = 2*radius, limit = Math.floor(448/pitch)*pitch
      for (let x=-limit;x<=limit;x+=pitch) for (let z=-limit;z<=limit;z+=pitch)
        if (preferred.every(([u,v])=>Math.max(Math.abs(x-u),Math.abs(z-v))>=pitch))
          consider(x,z)
    }
    list.sort((a,b)=>a.score-b.score)
    // Repeated standalone facilities can use different parts of the island.
    // Prefer a dry pad outside the immediate neighbourhood, then fall back
    // to the usual terrain ranking if there is not enough land.
    const selected=[]
    if(spread) {
      while(selected.length<remaining&&list.length) {
        const i=list.findIndex(p=>selected.every(q=>Math.hypot(p.x-q.x,p.z-q.z)>=45))
        selected.push(...list.splice(i<0?0:i,1))
      }
    } else selected.push(...list.slice(0,remaining))
    const scattered = selected.map(({x,y,z,turn})=>{
      pads.push({x,y,z,hx:radius-4,hz:radius-4,apron:radius===24 ? 24 : 16})
      return {x,y,z,turn}
    })
    return [...scattered,...grouped]
  }
  const villagesEnabled = config.cities>0
  const ruralPrisons = config.prisonsRural ?? (villagesEnabled && config[perVillageKey('prisons')] ? 0 : config.prisons)
  function placePrisons(preferred,count) {
    for (const lot of candidates(24,preferred,count,false,true))
      prisons.push({...lot,id:prisons.length,type:'prison'})
  }
  // Cities have first claim on land; rural prisons no longer reserve the centre.
  if (villagesEnabled) {
    if(manual)placeManualCity(result,heights,levels,pads,manual)
    else placeVillages(result,heights,levels,config,random,pads,lakes)
    cityPads.push(...pads)
  }
  if (ruralPrisons) placePrisons(villages.length ? [] : [[-40,0]],ruralPrisons)
  // Draw a design for every Rural request and distribute the designs across
  // the available lots. Keep pad selection based on the building's size.
  const pick=buildingPicker(random)
  const ruralModels = categorical ? categoryKeys.flatMap(category=>
    Array.from({length:config[ruralKey(category)]},()=>({key:category==='schools'?'schools':pick(category),order:random()}))
  ).sort((a,b)=>a.order-b.order).map(({key})=>key) : null
  const plannedCounts = ruralModels && Map.groupBy(ruralModels,key=>key)
  const targets = Object.fromEntries(buildingCountKeys.map(key=>{
    const sites = result[key==='apartments1' ? 'apartments' : key]
    const placedUrban = sites.filter(site=>site.village!==undefined).length
    const rural = categorical ? plannedCounts.get(key)?.length??0 : ruralCount(config,key,villages.length,placedUrban)
    return [key,placedUrban+rural]
  }))
  const target = key=>targets[key]
  const remainingPrisons = target('prisons')-prisons.length
  if (!ruralPrisons && remainingPrisons>0)
    placePrisons(villages.length ? [] : [[-40,0]],remainingPrisons)

  // The 26 m showroom needs a 32 m level core; reserve it before
  // ordinary 24 m large lots. Keep quarter turns on these wider pads.
  const storeCount=target('furnitureStores')-furnitureStores.length
  if (storeCount>0) {
    for (const lot of candidates(20,villages.length ? [] : [[0,4]],storeCount,false,true))
      furnitureStores.push({...lot,id:furnitureStores.length,type:'furnitureStore'})
  }

  for(const [key,type,sites,radius] of [["officeBuildings1","officeBuilding1",officeBuildings1,20],["officeBuildings2","officeBuilding2",officeBuildings2,20],["officeBuildings3","officeBuilding3",officeBuildings3,20],["churches","church",churches,20],["fireStations","fireStation",fireStations,16],["gyms","gym",gyms,16],["pocketParks","pocketPark",pocketParks,12]]) {
    const count=target(key)-sites.length
    if(count<=0) continue
    for(const lot of candidates(radius,[],count,false,true)) {
      sites.push({...lot,id:sites.length,type})
      recreationPads.push({x:lot.x,z:lot.z,hx:radius-4,hz:radius-4})
    }
  }

  // Use the rural budget for dry standalone pads after reserving villages.
  const large = [
    {key:'bungalows',sites:bungalows},
    {key:'apartments1',sites:apartments,type:'apartments1'},
    {key:'apartments2',sites:apartments2,type:'apartments2'},
    ...apartmentVariantTypes.map(type=>({key:type,sites:result[type],type})),
    {key:'mediumHouses1',sites:mediumHouses1,type:'mediumHouse1'},
    ...mediumHouseTypes.map(type=>({key:mediumHouseKey(type),sites:result[mediumHouseKey(type)],type})),
    {key:'burgerWorlds',sites:burgerWorlds,type:'burgerWorld'},
    {key:'pubs',sites:pubs,type:'pub'},
    ...restaurantTypes.map(type=>({key:type,sites:result[type],type})),
    {key:'schools',sites:schools,type:'school'},
    {key:'highSchools',sites:highSchools,type:'highSchool'},
    {key:'homelessShelters',sites:homelessShelters,type:'homelessShelter'},
    {key:'hospitals',sites:hospitals,type:'hospital'},
    {key:'policeStations',sites:policeStations,type:'policeStation'}
  ].map(design=>({...design,count:target(design.key)})).filter(({sites,count})=>sites.length<count)
  const largeOrder = ruralModels?.filter(key=>large.some(design=>design.key===key))
  const count = large.reduce((sum,design)=>sum+design.count-design.sites.length,0)
  const compactCount = Object.values(houseSites).reduce((sum,{key})=>sum+target(key)-result[key].length,0)
  const requestedArea = count*40**2+compactCount*12*20
  // Large rings use more space between lots. Keep that space for houses
  // when the requested mix is already close to the available dry land.
  let dryArea = 0
  for (let x=-480;x<=480;x+=16) for (let z=-480;z<=480;z+=16) {
    const k = index(x,z)
    if (heights[k]>0 && levels[k]===0 && outsideVillages(x,z,0)) dryArea+=16**2
  }
  const preferred = villages.length ? [] : large.map((_,i)=>[i*32,4])
  const assignments=[],assigned=new Map()
  const mostlyFacilities=large.some(d=>dispersedBuildingTypes.has(d.key)&&d.count-d.sites.length>count/2)
  for (const [i,lot] of candidates(16,preferred,count,requestedArea<dryArea&&!mostlyFacilities,mostlyFacilities).entries()) {
    const index = preferred.findIndex(([x,z])=>lot.x===x && lot.z===z)
    const design = largeOrder ? large.find(d=>d.key===largeOrder[i]) :
      large[index] ?? [...large].reverse().find(d=>d.sites.length+(assigned.get(d.key)??0)<d.count)
    assigned.set(design.key,(assigned.get(design.key)??0)+1)
    assignments.push({lot,design})
  }
  // All large rural pads have the same clearance. Exchange designs without
  // changing the reserved terrain if two matching facilities are neighbours.
  function ruralPenalty(lot,design,skipA,skipB) {
    if(!dispersedBuildingTypes.has(design.key))return 0
    let score=0
    for(const other of assignments) {
      if(other===skipA||other===skipB||other.design!==design)continue
      const p=other.lot
      score+=Number(lot.ruralCluster!==undefined&&lot.ruralCluster===p.ruralCluster)*100+
        10*Math.max(0,1-Math.hypot(lot.x-p.x,lot.z-p.z)/45)**2
    }
    return score
  }
  if(large.some(d=>dispersedBuildingTypes.has(d.key)&&(assigned.get(d.key)??0)>1)) {
    for(const a of assignments) {
      if(!ruralPenalty(a.lot,a.design,a))continue
      let best=0,chosen
      for(const b of assignments) {
        if(a.design===b.design)continue
        const before=ruralPenalty(a.lot,a.design,a,b)+ruralPenalty(b.lot,b.design,a,b)
        const after=ruralPenalty(a.lot,b.design,a,b)+ruralPenalty(b.lot,a.design,a,b)
        if(before-after>best){best=before-after;chosen=b}
      }
      if(chosen)[a.design,chosen.design]=[chosen.design,a.design]
    }
  }
  for(const {lot,design:{sites,type}} of assignments)
    sites.push({...lot,id:sites.length,...(type && {type})})
  const compact = Object.entries(houseSites).filter(([,design])=>result[design.key].length<target(design.key))
  if (compact.length) {
    const compactOrder = ruralModels?.filter(key=>compact.some(([,design])=>design.key===key))
    let placed = 0
    // Compact homes keep their original 8 m foundation but need a
    // level driveway in front. Scattered plots face +Z and share a
    // rectangular lattice: 12 m sideways, 20 m front-to-back. The
    // offset core covers both the shell and driveway at all grid sizes.
    const choices = []
    const padFor=(x,z,turn=0)=>({
      x:x+[0,4,0,-4][turn],z:z+[4,0,-4,0][turn],hx:turn%2?8:4,hz:turn%2?4:8,apron:12
    })
    const clashes=(a,b)=>Math.abs(a.x-b.x)<a.hx+b.hx+spacing &&
      Math.abs(a.z-b.z)<a.hz+b.hz+spacing
    const otherPads=pads.filter(p=>p.village===undefined)
    function consider(x,z,type,turn=0) {
      const pad=padFor(x,z,turn)
      if(otherPads.some(p=>clashes(pad,p))||clusterPads.some(p=>clashes(pad,p)))return
      const terrain=dryRectangle(pad.x,pad.z,pad.hx,pad.hz,heights[index(x,z)])
      if(!terrain)return
      choices.push({x,z,y:terrain.y,type,turn,score:type?-1:terrain.slope+random(),pad})
    }
    const firstX = preferred.length ? preferred.at(-1)[0]+24 : 0
    if (!villages.length) compact.forEach(([type],i)=>consider(firstX+i*16,4,type))
    const previews = [...choices]
    const needed = compact.reduce((sum,[,design])=>sum+target(design.key)-result[design.key].length,0)
    // Rotate clustered cottages freely, reserving a larger square core;
    // keep enough of the island for the compact high-count lattice.
    const grouped = clusteredLots(12,Math.min(needed-previews.length,needed<=150?needed:Math.max(6,Math.floor(needed*.15))),previews)
    if (needed>previews.length+grouped.length) for (let z=-480;z<=480;z+=20) for (let x=-480;x<=480;x+=4) {
      if (previews.some(p=>clashes(padFor(x,z),p.pad))) continue
      const before=choices.length
      consider(x,z)
      if(choices.length>before)x+=8
    }
    const scattered = choices.slice(previews.length).sort((a,b)=>a.score-b.score)
    function addHouse({x,z,y,turn,yaw,ruralCluster,type}) {
      // Allocate scarce lots in proportion to the requested counts.
      const available = compact.filter(([,d])=>result[d.key].length<target(d.key))
      if (!available.length) return false
      const requested = compactOrder ? available.find(([,d])=>d.key===compactOrder[placed]) :
        available.find(([name])=>name===type)
      const [design,info] = requested ??
        available.reduce((a,b)=>result[a[1].key].length/target(a[1].key)<=
          result[b[1].key].length/target(b[1].key) ? a : b)
      const sites = result[info.key]
      const orientation = ruralCluster===undefined ? {turn,fixedFrontage:true} : {yaw,ruralCluster}
      if (ruralCluster===undefined) pads.push({...padFor(x,z,turn),y})
      sites.push({x,y,z,...orientation,id:sites.length,type:design})
      placed++
      return true
    }
    for (const lot of [...previews,...grouped,...scattered]) if (!addHouse(lot)) break

    if (compact.some(([,design])=>result[design.key].length<target(design.key))) {
      // Recover gaps at other grid-aligned offsets and orientations,
      // including narrow dry strips which cannot fit the normal lattice.
      const coarseStride=2*edge/4+1,occupied=new Uint8Array(coarseStride**2)
      const slot=(x,z)=>(z+edge)/4*coarseStride+(x+edge)/4
      function vertices(p,visit) {
        for(let x=p.x-p.hx;x<=p.x+p.hx;x+=4)
          for(let z=p.z-p.hz;z<=p.z+p.hz;z+=4)if(visit(slot(x,z)))return true
        return false
      }
      const occupy=p=>vertices(p,i=>{occupied[i]=1;return false})
      const free=p=>!vertices(p,i=>occupied[i])
      for(const [,design] of compact) for(const site of result[design.key])
        if(site.village===undefined&&site.ruralCluster===undefined)occupy(padFor(site.x,site.z,site.turn))
      // Try the same orientation first, then turn the whole graded
      // footprint if only differently oriented gaps remain.
      for(const turn of [0,1,2,3]) {
        choices.length=0
        for(let z=-480;z<=480;z+=4)for(let x=-480;x<=480;x+=4)
          if(free(padFor(x,z,turn)))consider(x,z,undefined,turn)
        for(const lot of choices.sort((a,b)=>a.score-b.score)) {
          if(!free(lot.pad))continue
          if(!addHouse(lot))break
          occupy(lot.pad)
        }
        if(compact.every(([,design])=>result[design.key].length>=target(design.key)))break
      }
    }
  }
  gradeBuildingTerrain(heights,levels,pads)
  // Both school designs share the same fitted site envelope. Choose the
  // architecture after grading so this addition cannot perturb the seeded
  // terrain, school dispersion, road layout or other building choices.
  if(categorical&&schools.length) {
    const first=Math.floor(random()*2),start=manual?schools.findIndex(s=>s.village===undefined):0
    const placed=schools.splice(start<0?schools.length:start)
    for(const [i,site] of placed.entries()) {
      const high=(i+first)%2===1,list=high?highSchools:schools
      list.push({...site,id:list.length,type:high?'highSchool':'school'})
    }
  }
  return result
}
