import { restaurantTypes,restaurantSpecs } from './assets/buildings/restaurant-specs.js'
import { smallHouseTypes,smallHouseKeys,smallHouseKey,smallHouseSpecs } from './assets/buildings/small-house-specs.js'
import { mediumHouseTypes,mediumHouseKeys,mediumHouseSpecs,mediumHouseKey } from './assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes,variantBedCounts } from './assets/buildings/apartment-specs.js'
export const gridSpacings = [1,2,4]
export const maxTrafficCars = 1000
export const defaultPedestrianStopRadius = 20
export const maxPedestrianStopRadius = 50
export const validPedestrianStopRadius = value=>Number.isInteger(value)&&value>=0&&value<=maxPedestrianStopRadius

// Requested city diameter, before terrain or other cities limit it.
export const citySpan=(size,radius)=>Math.round(96+(radius*1.8-96)*(size-1)/9)
// Conservative equal-size packing limits for broad footprints. These are
// planning limits; coastal geometry and lakes may further constrain fit.
export const maxCitySize=count=>count<=1?10:count===2?5:count<=4?4:count<=7?3:count<=12?2:1
export const roadWidth = 6
export const sidewalkWidth = 1.5
export const dirtPathWidth = 1.25
export const ruralLinkDistance = 50
export const flightCeiling = 250
export const buildingCountKeys = ['bungalows','apartments1','apartments2',...apartmentVariantTypes,'houses','houses2','houses3','houses4',...smallHouseKeys,'mediumHouses1',...mediumHouseKeys,'burgerWorlds','pubs',...restaurantTypes,'schools','highSchools','homelessShelters','hospitals','policeStations','fireStations','furnitureStores','prisons','pocketParks','gyms','churches','officeBuildings1','officeBuildings2','officeBuildings3','busStops']
export const perVillageKey = key=>key+'PerVillage'
export const ruralKey = key=>key+'Rural'
export const buildingCategories = {
  smallHouses:{label:'Small Houses',models:['houses','houses2','houses3','houses4',...smallHouseKeys],max:2000},
  mediumHouses:{label:'Medium Houses',models:['mediumHouses1','bungalows',...mediumHouseKeys],max:200},
  smallApartments:{label:'Small Apartments',models:['apartments1','apartments2',...apartmentVariantTypes],max:50},
  restaurants:{disperse:true,label:'Restaurants',models:['burgerWorlds','pubs',...restaurantTypes],max:50},
  schools:{disperse:true,mixEvenly:true,label:'Schools',models:['schools','highSchools'],max:20},
  homelessShelters:{disperse:true,label:'Homeless Shelters',models:['homelessShelters'],max:20},
  hospitals:{disperse:true,label:'Hospital',models:['hospitals']},
  fireStations:{disperse:true,label:'Fire Stations',models:['fireStations']},
  policeStations:{disperse:true,label:'Police Station',models:['policeStations']},
  furnitureStores:{disperse:true,label:'Furniture Store',models:['furnitureStores']},
  prisons:{disperse:true,label:'Prisons',models:['prisons']},
  churches:{disperse:true,label:'Churches',models:['churches'],max:50},
  officeBuildings:{disperse:true,mixEvenly:true,label:'Office Buildings',models:['officeBuildings2','officeBuildings3','officeBuildings1'],max:20},
  recreation:{disperse:true,mixEvenly:true,label:'Recreation',models:['pocketParks','gyms'],max:50},
  busStops:{disperse:true,label:'Bus Stops',models:['busStops'],roadsideOnly:true}
}
export const categoryKeys = Object.keys(buildingCategories)
// Generation spacing is per exact non-residential model, not per category.
export const dispersedBuildingTypes = new Set(Object.values(buildingCategories)
  .filter(category=>category.disperse).flatMap(category=>category.models))
export const usesBuildingCategories = config=>categoryKeys.some(key=>!buildingCountKeys.includes(key) &&
  [key,ruralKey(key),perVillageKey(key)].some(field=>Object.hasOwn(config,field)))
export function pickBuilding(category,random) {
  const {models} = buildingCategories[category]
  return models.length===1 ? models[0] : models[Math.floor(random()*models.length)]
}
// Balanced mixed categories guarantee diversity when two or more lots
// are requested, while still picking their starting design by seed.
export function buildingPicker(random) {
  const next=new Map()
  return category=>{
    const {models,mixEvenly}=buildingCategories[category]
    if(!mixEvenly) return pickBuilding(category,random)
    const index=next.get(category)??Math.floor(random()*models.length)
    next.set(category,(index+1)%models.length)
    return models[index]
  }
}
export const urbanCount = (config,key)=>
  key==='prisons' && config[ruralKey(key)]===undefined && !config[perVillageKey(key)] ? 0 : config[key]
export const ruralCount = (config,key,villageCount,placedUrban)=>key==='busStops'?0:config[ruralKey(key)] ??
  Math.max(0,config[key]*(config[perVillageKey(key)] ? Math.max(1,villageCount) : 1)-placedUrban)

// Label, minimum, maximum, default and step. The server accepts only these values.
export const controls = {
  cities: ['Cities',0,20,0,1],
  citySize: ['City diameter',1,10,5,1],
  density: ['Building density',0,100,65,1],
  layoutRandomness: ['Layout randomness',0,100,50,1],
  cityShape: ['Regular ↔ Wonky',0,100,0,1],
  culDeSacs: ['Cul-de-sacs',0,10,0,1],
  prisons: ['Prisons',0,5,0,1],
  apartments1: ['Apartments 1',0,50,0,1],
  apartments2: ['Apartments 2',0,50,0,1],
  ...Object.fromEntries(apartmentVariantTypes.map((type,i)=>[type,['Apartments '+(i+3),0,50,0,1]])),
  bungalows: ['Medium House 2',0,100,1,1],
  houses: ['House1',0,1000,0,1],
  houses2: ['House2',0,1000,0,1],
  houses3: ['House3',0,1000,0,1],
  houses4: ['House4',0,1000,0,1],
  ...Object.fromEntries(smallHouseTypes.map(type=>[smallHouseKey(type),['House'+type.slice(-1),0,1000,0,1]])),
  mediumHouses1: ['Medium House 1',0,100,0,1],
  ...Object.fromEntries(mediumHouseTypes.map(type=>[mediumHouseKey(type),['Medium House '+type.slice(-1),0,100,0,1]])),
  burgerWorlds: ['Burger World',0,20,0,1],
  pubs: ['Pub',0,20,0,1],
  ...Object.fromEntries(restaurantTypes.map(type=>[type,[restaurantSpecs[type].name,0,20,0,1]])),
  schools: ['School',0,20,0,1],
  highSchools: ['High School',0,20,0,1],
  homelessShelters: ['Homeless Shelter',0,20,0,1],
  hospitals: ['Hospital',0,5,0,1],
  fireStations: ['Fire Station',0,5,0,1],
  policeStations: ['Police Station',0,5,0,1],
  furnitureStores: ['Furniture Store',0,5,0,1],
  busStops: ['Classic Bus Stop',0,100,0,1],
  pocketParks: ['Pocket Park',0,30,0,1],
  gyms: ['Deco Fitness Gym',0,25,0,1],
  churches: ['Churches',0,50,0,1],
  officeBuildings2: ['Office Building 2',0,20,0,1],
  officeBuildings3: ['Office Building 3',0,20,0,1],
  officeBuildings1: ['Office Building 1',0,20,0,1],
  population: ['Population',0,1000,20,1],
  cars: ['Parked cars',0,100,0,1],
  trafficLightDensity: ['Traffic lights',0,100,0,1],
  trafficCars: ['Moving test cars',0,maxTrafficCars,1,1],
  hills: ['Flat ↔ Hilly', 0, 100, 50, 5],
  mountains: ['Highest peak (m)', 0, 120, 100, 5],
  roughness: ['Roughness', 0, 100, 55, 5],
  island: ['Island radius (m)', 350, 435, 415, 5],
  coast: ['Coast variation', 0, 100, 75, 5],
  forest: ['All trees', 0, 100, 60, 5],
  pine: ['Pine', 0, 200, 100, 5],
  oak: ['Oak', 0, 200, 100, 5],
  birch: ['Birch', 0, 200, 100, 5],
  'dead-tree': ['Dead trees', 0, 200, 100, 5],
  rocks: ['Rocks', 0, 200, 100, 5],
  plants: ['Ground cover', 0, 200, 100, 5],
  lakes: ['Lakes', 0, 3, 3, 1],
  lakeSize: ['Max lake size', 1, 5, 1, 1],
  spacing: ['Grid spacing (m)', 1, 4, 2, 1]
}

export const categoryControls = Object.fromEntries(Object.entries(buildingCategories).map(([key,{label,models,max}])=>
  [key,[label,0,max??models.reduce((sum,model)=>sum+controls[model][2],0),0,1]]))

export function settings(values={}) {
  if (!values || typeof values!=='object' || Array.isArray(values)) throw new RangeError('Invalid settings')
  // One-way migration of old presets only; there is no legacy village
  // layout or village-size option in the new settings or generator.
  if(!Object.hasOwn(values,'citySize')) {
    const oldKeys=['smallVillages','mediumVillages','largeVillages','hugeVillages']
    let count=0,size=1
    for(const [i,key] of oldKeys.entries())if(Object.hasOwn(values,key)) {
      const raw=values[key],n=Number(raw)
      if((typeof raw!=='number'&&!(typeof raw==='string'&&/^[0-9]+$/.test(raw)))||!Number.isInteger(n)||n<0||n>20)
        throw new RangeError('Invalid '+key)
      count+=n;if(n)size=Math.max(size,i+1)
    }
    if(!count&&Object.hasOwn(values,'villages')) {
      const n=Number(values.villages),i=Number(values.villageSize??1)
      if(!Number.isInteger(n)||n<0||n>20||!Number.isInteger(i)||i<0||i>2)throw new RangeError('Invalid legacy settlement')
      count=n;size=i+1
    }
    const raw=values.cities??0,cities=Number(raw)
    if(count&&((typeof raw!=='number'&&!(typeof raw==='string'&&/^[0-9]+$/.test(raw)))||
      !Number.isInteger(cities)||cities<0||cities>20||cities+count>20))throw new RangeError('Invalid cities')
    if(count)values={...values,cities:cities+count,citySize:cities?5:size}
  }
  const result = {}
  function slider(key,[,min,max,initial,step],fallback=initial) {
    const raw = Object.hasOwn(values,key) ? values[key] : fallback
    // FormData sends decimal strings. Reject other JSON types before coercion.
    if (typeof raw!=='number' && !(typeof raw==='string' && /^[0-9]+$/.test(raw)))
      throw new RangeError('Invalid '+key)
    const value = Number(raw)
    if (key==='spacing' && !gridSpacings.includes(value)) throw new RangeError('Invalid spacing')
    if (!Number.isInteger(value) || value<min || value>max || (value-min)%step)
      throw new RangeError('Invalid '+key)
    return value
  }
  // Older presets only have a combined count and may spill into rural lots.
  // The Generate form sends both counts for every category.
  const categorical = usesBuildingCategories(values)
  const legacy = !categorical && !buildingCountKeys.some(key=>Object.hasOwn(values,ruralKey(key))) &&
    buildingCountKeys.some(key=>Object.hasOwn(values,key) || Object.hasOwn(values,perVillageKey(key)))
  for (const [key,spec] of Object.entries(controls)) {
    const building = buildingCountKeys.includes(key)
    if (categorical && building) continue
    result[key] = slider(key,spec,building && !legacy ? 0 : spec[3])
    if (building && !legacy) {
      const rural = ruralKey(key)
      result[rural] = slider(rural,key==='busStops'?[spec[0],0,0,0,1]:spec,Object.hasOwn(values,key) ? 0 : spec[3])
    }
  }
  result.citySize=Math.min(result.citySize,maxCitySize(result.cities))
  if (categorical) for (const [key,spec] of Object.entries(categoryControls)) {
    result[key] = slider(key,spec)
    result[ruralKey(key)] = slider(ruralKey(key),key==='busStops'?[spec[0],0,0,0,1]:spec)
  }
  for (const count of categorical ? categoryKeys : buildingCountKeys) {
    const key = perVillageKey(count)
    const value = Object.hasOwn(values,key) ? values[key] : false
    if (![true,false,1,0,'1','0'].includes(value)) throw new RangeError('Invalid '+key)
    result[key] = value===true || value===1 || value==='1'
  }
  return result
}

// Requested residential sleeping places, not a promise that terrain can
// accommodate every selected lot. Hospital and showroom beds are not homes.
export function requestedResidentialBeds(config) {
  const villages=Number(config.cities??0)
  const count=key=>(Number(config[key]??0)*(villages?(config[perVillageKey(key)]?villages:1):0))+
    Number(config[ruralKey(key)]??0)
  const mixed=count('smallApartments')
  const variants=apartmentVariantTypes.map(type=>({count:count(type),...variantBedCounts(type)}))
  const mediumSpaces=3*count('mediumHouses')
  const legacyMedium=count('mediumHouses1')+count('bungalows')
  const houseMix=mediumHouseTypes.map(type=>({n:count(mediumHouseKey(type)),double:mediumHouseSpecs[type].double}))
  const smallSpaces=2*count('smallHouses')
  const compactMix=smallHouseTypes.map(type=>({n:count(smallHouseKey(type)),double:smallHouseSpecs[type].double}))
  const doubles=compactMix.reduce((sum,h)=>sum+(h.double?h.n:0),0)+legacyMedium+houseMix.reduce((sum,h)=>sum+(h.double?h.n:0),0)+5*count('apartments2')+variants.reduce((sum,v)=>sum+v.count*v.doubles,0)
  const singles=2*['houses','houses2','houses3','houses4'].reduce((sum,key)=>sum+count(key),0)+compactMix.reduce((sum,h)=>sum+(h.double?0:2*h.n),0)+legacyMedium+houseMix.reduce((sum,h)=>sum+h.n*(h.double?1:3),0)+10*count('apartments1')+variants.reduce((sum,v)=>sum+v.count*v.singles,0)
  return {singles,doubles,smallSpaces,mediumSpaces,apartmentSpaces:10*mixed,spaces:singles+2*doubles+smallSpaces+mediumSpaces+10*mixed}
}
