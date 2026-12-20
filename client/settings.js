export const gridSpacings = [1,2,4]

export const villageSizes = [
  {key:'smallVillages',label:'Small',capacity:10,minStreets:1,maxStreets:1,minHomes:1},
  {key:'mediumVillages',label:'Medium',capacity:20,minStreets:2,maxStreets:5,minHomes:2},
  {key:'largeVillages',label:'Large',capacity:30,minStreets:6,maxStreets:10,minHomes:4},
  {key:'hugeVillages',label:'Huge',capacity:60,minStreets:11,maxStreets:20,minHomes:1},
  // Cities have no preset lot or road quota; only inventory and dry land limit them.
  {key:'cities',label:'City',capacity:Infinity,minHomes:1}
]
export const roadWidth = 6
export const sidewalkWidth = 1.5
export const dirtPathWidth = 1.25
export const ruralLinkDistance = 50
export const flightCeiling = 250
export const buildingCountKeys = ['bungalows','apartments1','apartments2','houses','houses2','houses3','houses4','mediumHouses1','burgerWorlds','pubs','schools','hospitals','policeStations','furnitureStores','prisons','pocketParks','townSquares']
export const perVillageKey = key=>key+'PerVillage'
export const ruralKey = key=>key+'Rural'
export const buildingCategories = {
  smallHouses:{label:'Small Houses',models:['houses','houses2','houses3','houses4'],max:2000},
  mediumHouses:{label:'Medium Houses',models:['mediumHouses1','bungalows']},
  smallApartments:{label:'Small Apartments',models:['apartments1','apartments2'],max:50},
  restaurants:{label:'Restaurants',models:['burgerWorlds','pubs'],max:20},
  schools:{label:'School',models:['schools']},
  hospitals:{label:'Hospital',models:['hospitals']},
  policeStations:{label:'Police Station',models:['policeStations']},
  furnitureStores:{label:'Furniture Store',models:['furnitureStores']},
  prisons:{label:'Prisons',models:['prisons']},
  smallParks:{label:'Small Parks',models:['pocketParks']},
  mediumParks:{label:'Medium Parks',models:['townSquares']}
}
export const categoryKeys = Object.keys(buildingCategories)
export const usesBuildingCategories = config=>categoryKeys.some(key=>!buildingCountKeys.includes(key) &&
  [key,ruralKey(key),perVillageKey(key)].some(field=>Object.hasOwn(config,field)))
export function pickBuilding(category,random) {
  const {models} = buildingCategories[category]
  return models.length===1 ? models[0] : models[Math.floor(random()*models.length)]
}
export const urbanCount = (config,key)=>
  key==='prisons' && config[ruralKey(key)]===undefined && !config[perVillageKey(key)] ? 0 : config[key]
export const ruralCount = (config,key,villageCount,placedUrban)=>config[ruralKey(key)] ??
  Math.max(0,config[key]*(config[perVillageKey(key)] ? Math.max(1,villageCount) : 1)-placedUrban)

// Label, minimum, maximum, default and step. The server accepts only these values.
export const controls = {
  smallVillages: ['Small villages',0,20,0,1],
  mediumVillages: ['Medium villages',0,20,0,1],
  largeVillages: ['Large villages',0,20,0,1],
  hugeVillages: ['Huge village',0,20,0,1],
  cities: ['Cities',0,20,0,1],
  roadRatio: ['Road to houses',100,500,100,5],
  density: ['Building density',0,100,65,1],
  layoutRandomness: ['Layout randomness',0,100,50,1],
  cityShape: ['Rectangular ↔ Wonky',0,100,0,1],
  culDeSacs: ['Cul-de-sacs',0,10,0,1],
  prisons: ['Prisons',0,5,0,1],
  apartments1: ['Apartments 1',0,50,0,1],
  apartments2: ['Apartments 2',0,50,0,1],
  bungalows: ['Medium House 2',0,100,1,1],
  houses: ['House1',0,1000,0,1],
  houses2: ['House2',0,1000,0,1],
  houses3: ['House3',0,1000,0,1],
  houses4: ['House4',0,1000,0,1],
  mediumHouses1: ['Medium House 1',0,100,0,1],
  burgerWorlds: ['Burger World',0,20,0,1],
  pubs: ['Pub',0,20,0,1],
  schools: ['School',0,20,0,1],
  hospitals: ['Hospital',0,5,0,1],
  policeStations: ['Police Station',0,5,0,1],
  furnitureStores: ['Furniture Store',0,5,0,1],
  pocketParks: ['Pocket Park',0,30,0,1],
  townSquares: ['Town Square',0,20,0,1],
  population: ['Population',0,1000,20,1],
  cars: ['Parked cars',0,100,0,1],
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
  // Old Generate presets requested one count and one size.
  if (!villageSizes.some(size=>Object.hasOwn(values,size.key)) && Object.hasOwn(values,'villages')) {
    const sizeIndex = values.villageSize??1
    if ((typeof sizeIndex!=='number' && typeof sizeIndex!=='string') || !/^[012]$/.test(String(sizeIndex)))
      throw new RangeError('Invalid villageSize')
    values = {...values,[villageSizes[Number(sizeIndex)].key]:values.villages}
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
      result[rural] = slider(rural,spec,Object.hasOwn(values,key) ? 0 : spec[3])
    }
  }
  if (categorical) for (const [key,spec] of Object.entries(categoryControls)) {
    result[key] = slider(key,spec)
    result[ruralKey(key)] = slider(ruralKey(key),spec)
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
  const villages=villageSizes.reduce((sum,size)=>sum+Number(config[size.key]??0),0)
  const count=key=>(Number(config[key]??0)*(villages?(config[perVillageKey(key)]?villages:1):0))+
    Number(config[ruralKey(key)]??0)
  const mixed=count('smallApartments')
  const doubles=count('mediumHouses')+5*count('apartments2')
  const singles=2*count('smallHouses')+count('mediumHouses')+10*count('apartments1')
  return {singles,doubles,apartmentSpaces:10*mixed,spaces:singles+2*doubles+10*mixed}
}
