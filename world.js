import { generateTrafficSignals } from './client/traffic-signal-layout.js'
import { generateCrosswalks } from './crosswalks.js'
import { restaurantTypes } from './client/assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './client/assets/buildings/small-house-specs.js'
import { mediumHouseKeys } from './client/assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './client/assets/buildings/apartment-specs.js'
import { assignAddresses } from './addresses.js'
import { populationFor } from './population.js'
import { randomStream } from './random.js'
import { validateFurnitureLayouts } from './furniture-layout.js'
import { npcRandom,traitValue } from './npc-personality.js'
import { homeSpawns } from './resident-homes.js'
import { chooseWorkplaceBins,setFurnitureChoice } from './client/buildings.js'
import { chooseHomeBeds } from './client/assets/buildings/residential-beds.js'
import { houseSites,lowRiseSites,bungalowSite } from './client/assets/buildings/low-rise-sites.js'
import { buildingLots } from './lots.js'
import { designSettings,designTerrainPreview } from './manual-city.js'
import { connectStandaloneBuildings, pathClearance } from './dirt-paths.js'
import { catalogue } from './client/assets/catalogue.js'
import { settings } from './client/settings.js'
import { relief, carve, habitats } from './geography.js'
import { groundSpawn } from './ground-spawn.js'
import { edge, grid, ground } from './client/ground.js'

// Organic cities keep the vegetation in their unused margins. Row spans
// conservatively cover the actual grade, roads and rotated building lots.
// The driveway is exterior pavement, not part of the walkable shell.
function onHomeDriveway(site,x,z,radius=0) {
  const parking=(site.type===undefined?bungalowSite:lowRiseSites[site.type])?.homeParking
  if(!parking||Math.abs(x-site.x)>14+radius||Math.abs(z-site.z)>14+radius)return false
  const yaw=site.yaw??(site.turn??0)*Math.PI/2,c=Math.cos(yaw),s=Math.sin(yaw)
  const u=(x-site.x)*c-(z-site.z)*s,v=(x-site.x)*s+(z-site.z)*c
  return Math.abs(u-parking.x)<parking.width/2+radius&&Math.abs(v-parking.z)<parking.length/2+radius
}

export function inSettlement(v,x,z,radius=0) {
  if(!v.footprint)return Math.abs(x-v.x)<v.hx&&Math.abs(z-v.z)<v.hz
  const {step,firstZ,rows}=v.footprint
  const lo=Math.max(0,Math.floor((z-radius-v.z-firstZ)/step)),
    hi=Math.min(rows.length-1,Math.ceil((z+radius-v.z-firstZ)/step))
  for(let j=lo;j<=hi;j++)for(let i=0;i<rows[j].length;i+=2)
    if(x+radius>=v.x+rows[j][i]&&x-radius<=v.x+rows[j][i+1])return true
  return false
}

function terrainFor(seed,config,random) {
  const {heights,b,c} = relief(config,random)
  const {levels,lakes} = carve(heights,config,randomStream(seed+"-lakes"))
  // Keep lake surfaces and beds aligned when setting the summit elevation.
  if (config.mountains) {
    const scale = config.mountains/heights.reduce((a,b)=>Math.max(a,b))
    for (let i=0;i<heights.length;i++) {
      if (levels[i]>0 && heights[i]<levels[i]) {
        const depth = Math.min(1,(levels[i]-heights[i])*scale)
        heights[i] = Math.fround(levels[i]*scale-depth)
      } else if (heights[i]>0) heights[i] = Math.fround(heights[i]*scale)
      levels[i] = Math.fround(levels[i]*scale)
    }
    for (const lake of lakes) lake.elevation=Math.fround(lake.elevation*scale)
  }
  return {heights,levels,lakes,b,c}
}

export function previewDesignTerrain(seed,options,width) {
  const config=settings(options),{heights,levels}=terrainFor(seed,config,randomStream(seed))
  return designTerrainPreview(heights,levels,width)
}

export function generate(seed,options,workplaceRoles,manual) {
  const config = settings(options)
  const random = randomStream(seed)
  const {heights,levels,lakes,b,c}=terrainFor(seed,config,random)
  const lots=buildingLots(heights,levels,manual?designSettings(config):config,randomStream(seed+"-bungalows"),lakes,manual)
  const {villages,houses,houses2,houses3,houses4,mediumHouses1,burgerWorlds,pubs,schools,highSchools,homelessShelters,hospitals,policeStations,fireStations,furnitureStores,pocketParks,gyms,busStops,churches,officeBuildings1,officeBuildings2,officeBuildings3,bungalows,apartments,apartments2,prisons} = lots
  const buildings = [...bungalows,...apartments,...apartments2,...apartmentVariantTypes.flatMap(type=>lots[type]),...prisons,...houses,...houses2,...houses3,...houses4,...smallHouseKeys.flatMap(key=>lots[key]),...mediumHouses1,...mediumHouseKeys.flatMap(key=>lots[key]),...burgerWorlds,...pubs,...restaurantTypes.flatMap(type=>lots[type]),...schools,...highSchools,...homelessShelters,...hospitals,...policeStations,...fireStations,...furnitureStores,...pocketParks,...gyms,...busStops,...churches,...officeBuildings1,...officeBuildings2,...officeBuildings3]
  for (const site of buildings) {
    const beds=chooseHomeBeds(site,randomStream(seed+"-home-beds-"+site.type+"-"+site.id))
    if (beds.length) {
      site.beds=beds
    } else {
      const bins=chooseWorkplaceBins(site)
      if(bins.length)site.amenities=bins
    }
  }
  const dirtPaths = connectStandaloneBuildings(buildings,villages,heights,levels)
  const onPath = pathClearance(dirtPaths)
  const biomes = habitats(heights,levels,b,c)
  const {stride,spacing} = grid(heights)
  const habitat = (x,z) => biomes[Math.round((z+edge)/spacing)*stride+Math.round((x+edge)/spacing)]
  const props = []
  const appearance = randomStream(seed+"-appearance")
  function place(type,x,z,angle = appearance()*2*Math.PI) {
    const {size:[min,max],radius,halfLength} = catalogue[type]
    const size = min + appearance()*(max-min)
    const y = ground(heights,x,z)
    if (y<=ground(levels,x,z)) return
    const variant = ['boulder','granite','sandstone'].includes(type) ? Math.floor(appearance()*3) : 0
    const prop = {type,x,y,z,size,angle,variant,radius:radius*size}
    if (halfLength) {
      prop.halfLength = halfLength
      prop.slope = (ground(heights,x+halfLength,z)-ground(heights,x-halfLength,z))/(2*halfLength)
    }
    props.push(prop)
  }

  for (let i = -edge; i < edge; i += 10) {
    for (let j = -edge; j < edge; j += 10) {
      const x = i+2+random()*6, z = j+2+random()*6
      const y = ground(heights,x,z)
      const biome = habitat(x,z)
      const rocky = biome==='rock' || biome==='highland'
      const density = biome==='forest' ? .82 : biome==='meadow' ? .17 : .32
      const slope = Math.hypot(ground(heights,x+1,z)-y,ground(heights,x,z+1)-y)
      if (y>0.7) {
        const roll = random()
        const rock = random()<.13+slope*.65 || y<2 || rocky
        const type = rock
          ? (rocky ? 'granite' : y<6 ? 'sandstone' : slope>.29 || y>27 ? 'granite' : 'boulder')
          : (roll<.055 ? 'dead-tree' : y>23 || roll<.39 ? 'pine' : y<8 || roll<.63 ? 'birch' : 'oak')
        const rate = rock ? config.rocks/100 : config.forest*config[type]/10000
        if (random()<density*rate) place(type,x,z)
      }
      // Smaller plants occupy separate patches, on natural ground.
      const px = i+1+random()*8, pz = j+1+random()*8
      const h = ground(heights,px,pz)
      if (h<=0) continue
      const patch = habitat(px,pz)
      if (patch==='rock' || patch==='highland' || patch==='beach') continue
      const chance = random(), roll = random()
      if (patch==='wetland' || h-ground(levels,px,pz)<.85) {
        if (chance<config.plants/100) place('reeds',px,pz)
      } else if (chance<.48*config.plants/100) {
        if (patch==='forest' && roll<.5) place('bush',px,pz)
        else place(h<18 && roll<.42 ? 'flowers' : 'grass',px,pz)
      }
    }
  }
  const scenery = buildings.length||villages.length ? props.filter(p=>!onPath(p.x,p.z,p.radius) && !villages.some(v=>inSettlement(v,p.x,p.z,p.radius)) && !buildings.some(b=>onHomeDriveway(b,p.x,p.z,p.radius)||
    Math.max(Math.abs(p.x-b.x),Math.abs(p.z-b.z))<(b.type?.startsWith('officeBuilding')?23:b.type==='fireStation'?lowRiseSites.fireStation.oldRadius:b.type==='church'?lowRiseSites.church.oldRadius:b.type==='gym'?13:b.type==='pocketPark'?9:b.type==='busStop'?lowRiseSites.busStop.oldRadius:(b.type==='prison'||b.type==='furnitureStore')?19:(b.type==='hospital'||b.type==='homelessShelter'||b.type==='policeStation')?16:houseSites[b.type]?6:12))) : props
  for (const village of villages) {
    for (const lamp of village.lamps)
      scenery.push({...lamp,y:village.y,type:'streetlight',size:1,radius:catalogue.streetlight.radius,variant:0})
    for (const tree of village.trees) {
      if (appearance()>config.forest*config.birch/10000) continue
      const size = 5+appearance()
      scenery.push({...tree,y:village.y,type:'birch',size,radius:size*catalogue.birch.radius,angle:appearance()*Math.PI,variant:0})
    }
  }
  const world = {version:78, villages, houses, houses2, houses3, houses4, mediumHouses1, burgerWorlds, pubs, schools, highSchools, homelessShelters, hospitals, policeStations, fireStations, furnitureStores, pocketParks, gyms, busStops, churches, officeBuildings1, officeBuildings2, officeBuildings3, bungalows, apartments, apartments2, ...Object.fromEntries([...apartmentVariantTypes,...mediumHouseKeys,...smallHouseKeys,...restaurantTypes].map(key=>[key,lots[key]])), prisons, dirtPaths, seed, config, biomes, levels, lakes, heights, water:0, props:scenery}
  if(manual)world.manualCity={width:manual.width}
  if (config.cars) placeCars(world,buildings,randomStream(seed+'-lots'),onPath)
  generateCrosswalks(villages,world.props)
  world.trafficSignals=generateTrafficSignals(villages,config.trafficLightDensity,seed)
  world.spawn = groundSpawn(world)
  assignAddresses(world)
  validateFurnitureLayouts(buildings,site=>randomStream(seed+"-home-amenities-"+site.type+"-"+site.id))
  world.population = populationFor(world,undefined,workplaceRoles)
  // Choose the initial reserved slot from the household's stable traits.
  // Empty homes still get a deterministic layout, without consuming terrain RNG.
  const households=Map.groupBy(world.population.npcs.filter(n=>n.home),n=>n.home.id)
  for(const site of buildings)for(const a of site.amenities??[])if(a.slots?.length>1) {
    const id=(site.type??'bungalow')+':'+site.id+(a.unit==null?'':':'+a.unit)
    const people=households.get(id)??[]
    const tidy=people.length?people.reduce((sum,n)=>sum+traitValue(n,'cleanliness'),0)/people.length:50
    const restless=people.length?people.reduce((sum,n)=>sum+traitValue(n,'restlessness'),0)/people.length:50
    setFurnitureChoice(site,a,Number(npcRandom(seed,id,'layout:'+a.kind)<.3+.004*restless-.002*tidy))
    for(const n of people)n.home.movableFurniture=true
  }
  world.spawnNpcs = homeSpawns(world)
  return world
}

// Prefer flatter dry ground.
function placeCars(world,sites,random,onPath) {
  const {config,heights,levels} = world
  const lots = []
  const pitch = sites.length ? 12 : 13
  for (let x=-480;x<=480;x+=pitch) for (let z=-480;z<=480;z+=pitch) {
    if (world.villages.some(v=>Math.abs(x-v.x)<v.hx+4 && Math.abs(z-v.z)<v.hz+4)) continue
    if (sites.some(b=>onHomeDriveway(b,x,z,catalogue.car.radius)||Math.max(Math.abs(x-b.x),Math.abs(z-b.z))<(b.type?.startsWith('officeBuilding')?25:b.type==='fireStation'?lowRiseSites.fireStation.oldRadius+2:b.type==='church'?lowRiseSites.church.oldRadius+2:b.type==='gym'?16:b.type==='pocketPark'?11:b.type==='busStop'?lowRiseSites.busStop.oldRadius+2:(b.type==='prison'||b.type==='furnitureStore') ? 24 : (b.type==='hospital'||b.type==='homelessShelter'||b.type==='policeStation') ? 20 : houseSites[b.type] ? 9 : b.type ? 17 : 15))) continue
    const y = ground(heights,x,z)
    if (y<=ground(levels,x,z)) continue
    let slope = 0
    for (const dx of [-5,5]) for (const dz of [-5,5]) {
      const h = ground(heights,x+dx,z+dz)
      if (h<=ground(levels,x+dx,z+dz)) slope = Infinity
      slope = Math.max(slope,Math.abs(h-y))
    }
    if (Number.isFinite(slope)) lots.push({x,y,z,score:slope+random(),angle:random()*2*Math.PI})
  }
  lots.sort((a,b)=>a.score-b.score)
  const occupied = new Map()
  const key = (x,z)=>Math.round((x+480)/pitch)*100+Math.round((z+480)/pitch)
  const cars = lots.filter(({x,z})=>!onPath(x,z,catalogue.car.radius)).slice(0,config.cars).map(({x,y,z,angle})=>{
    occupied.set(key(x,z),{x,z})
    return {type:'car',x,y,z,angle,size:1,variant:0,radius:catalogue.car.radius}
  })
  world.props = world.props.filter(p=>{
    const lot = occupied.get(key(p.x,p.z))
    return !lot || Math.hypot(p.x-lot.x,p.z-lot.z)>3
  }).concat(cars)
}
