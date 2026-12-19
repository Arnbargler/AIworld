export const gridSpacings = [1,2,4]

export const villageSizes = [
  {key:'smallVillages',label:'Small',capacity:10,minStreets:1,maxStreets:1,connectors:0,minHomes:1},
  {key:'mediumVillages',label:'Medium',capacity:20,minStreets:2,maxStreets:5,connectors:1,minHomes:2},
  {key:'largeVillages',label:'Large',capacity:30,minStreets:6,maxStreets:10,connectors:2,minHomes:4}
]
export const roadWidth = 6
export const sidewalkWidth = 1.5
export const buildingCountKeys = ['bungalows','apartments1','houses','houses2','mediumHouses1','burgerWorlds','schools','prisons']
export const perVillageKey = key=>key+'PerVillage'

// Label, minimum, maximum, default and step. The server accepts only these values.
export const controls = {
  smallVillages: ['Small villages',0,20,0,1],
  mediumVillages: ['Medium villages',0,20,0,1],
  largeVillages: ['Large villages',0,20,0,1],
  roadRatio: ['Road to houses',100,500,100,5],
  density: ['Building density',0,100,65,1],
  layoutRandomness: ['Layout randomness',0,100,50,1],
  prisons: ['Prisons',0,5,0,1],
  apartments1: ['Apartments 1',0,20,0,1],
  bungalows: ['Bungalows',0,100,1,1],
  houses: ['House1',0,1000,0,1],
  houses2: ['House2',0,1000,0,1],
  mediumHouses1: ['Medium house 1',0,100,0,1],
  burgerWorlds: ['Burger World',0,20,0,1],
  schools: ['School',0,20,0,1],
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
  for (const [key,[,min,max,initial,step]] of Object.entries(controls)) {
    const raw = Object.hasOwn(values,key) ? values[key] : initial
    // FormData sends decimal strings. Reject other JSON types before coercion.
    if (typeof raw!=='number' && !(typeof raw==='string' && /^[0-9]+$/.test(raw)))
      throw new RangeError('Invalid '+key)
    const value = Number(raw)
    if (key==='spacing' && !gridSpacings.includes(value)) throw new RangeError('Invalid spacing')
    if (!Number.isInteger(value) || value<min || value>max || (value-min)%step)
      throw new RangeError('Invalid '+key)
    result[key] = value
  }
  for (const count of buildingCountKeys) {
    const key = perVillageKey(count)
    const value = Object.hasOwn(values,key) ? values[key] : false
    if (![true,false,1,0,'1','0'].includes(value)) throw new RangeError('Invalid '+key)
    result[key] = value===true || value===1 || value==='1'
  }
  return result
}
