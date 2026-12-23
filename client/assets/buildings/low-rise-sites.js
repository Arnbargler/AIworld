import { busStopLot } from './bus-stop-specs.js'
import { officeLot } from './office-specs.js'
import { fireStationLot } from './fire-station-specs.js'
import { churchLot } from './church-specs.js'
import { restaurantTypes,restaurantSite } from './restaurant-specs.js'
import { smallHouseTypes,smallHouseSite } from './small-house-specs.js'
import { mediumHouseTypes,mediumHouseSite } from './medium-house-specs.js'
import { apartmentVariantTypes,variantSite } from './apartment-specs.js'
import { withHomeDriveway } from './home-driveways.js'
// Shared dimensions for lot placement, frontage paths and building lookup.
export const houseSites = Object.freeze({
  house:withHomeDriveway({key:'houses',label:'house1',halfWidth:5,front:4,back:4.5,oldRadius:6,entryX:0,footprint:[4,5.1,4]},2.6),
  house2:withHomeDriveway({key:'houses2',label:'house2',halfWidth:4.5,front:3.5,back:3.9,oldRadius:6,entryX:-1.85,footprint:[3.95,4.5,3.75]},1.75),
  house3:withHomeDriveway({key:'houses3',label:'house3',halfWidth:4.65,front:4,back:4.4,oldRadius:6,entryX:0,footprint:[4.35,4.35,4.35]},-2.6),
  house4:withHomeDriveway({key:'houses4',label:'house4',halfWidth:4.65,front:4,back:4.4,oldRadius:6,entryX:.35,footprint:[4.38,4.38,4.38]},-2.5),
  ...Object.fromEntries(smallHouseTypes.map(type=>[type,smallHouseSite(type)]))
})

export const bungalowSite=Object.freeze(withHomeDriveway({key:'bungalows',halfWidth:9,front:8.4,back:6.8,oldRadius:12,entryX:0},5.3,6))

export const lowRiseSites = Object.freeze({
  ...houseSites,
  ...Object.fromEntries(restaurantTypes.map(type=>[type,restaurantSite(type)])),
  ...Object.fromEntries(mediumHouseTypes.map(type=>[type,mediumHouseSite(type)])),
  ...Object.fromEntries(apartmentVariantTypes.map(type=>[type,variantSite(type)])),
  apartments2:{key:"apartments2",label:"apartments2",halfWidth:6.3,front:8,back:6.8,doorZ:6.5,oldRadius:12,entryX:.2,footprint:[6.3,8,6.8]},
  busStop:busStopLot,
  pocketPark:{key:"pocketParks",label:"pocket-park",halfWidth:6,front:6,back:6,oldRadius:9,entryX:0,footprint:[6,6,6]},
  officeBuilding2:{key:'officeBuildings2',label:'office-building-2',...officeLot,doorZ:6},
  officeBuilding3:{key:'officeBuildings3',label:'office-building-3',...officeLot,doorZ:6},
  officeBuilding1:{key:'officeBuildings1',label:'office-building-1',...officeLot},
  fireStation:{key:'fireStations',label:'fire-station',...fireStationLot},
  church:{key:'churches',label:'church',...churchLot},
  gym:{key:"gyms",label:"gym",halfWidth:8.25,front:7.1,back:6.25,doorZ:6.24,oldRadius:13,entryX:0,footprint:[8.25,7.1,6.25]},
  burgerWorld:{
    key:'burgerWorlds',label:'burger-world',halfWidth:10.4,front:9,back:6.3,
    doorZ:6,oldRadius:12,entryX:0,footprint:[10.2,9,6.3]
  },
  mediumHouse1:withHomeDriveway({
    key:'mediumHouses1',label:'medium-house-1',halfWidth:4.8,front:5.05,back:4.4,
    doorZ:3.9,oldRadius:6.8,entryX:0,footprint:[4.65,5.05,4.35]
  },2.8),
  pub:{key:'pubs',label:'pub',halfWidth:5,front:5.15,back:4.4,doorZ:4,oldRadius:12,entryX:0,footprint:[4.7,5.15,4.25]},
  furnitureStore:{key:'furnitureStores',label:'furniture-store',halfWidth:13.3,front:10.5,back:9.25,doorZ:9,oldRadius:20,entryX:0,footprint:[13.3,10.5,9.25]},
  policeStation:{key:'policeStations',label:'police-station',halfWidth:9.35,front:11.25,back:5.85,doorZ:5.5,oldRadius:16,entryX:-6,driveway:{x:4.5,width:6.1},footprint:[9.35,11.25,5.85]},
  hospital:{key:'hospitals',label:'hospital',halfWidth:12.05,front:9.8,back:8.2,doorZ:8,oldRadius:16,entryX:-1.5,footprint:[12.05,9.8,8.2]},
  highSchool:{key:'highSchools',label:'high-school',halfWidth:9.5,front:7.8,back:6.8,doorZ:6.5,oldRadius:12,entryX:0,footprint:[9.25,7.8,6.75]},
  homelessShelter:{key:'homelessShelters',label:'homeless-shelter',halfWidth:10.5,front:9.4,back:8.8,doorZ:8.5,oldRadius:16,entryX:0,footprint:[10.5,9.4,8.8]},
  school:{
    key:'schools',label:'school',halfWidth:9.5,front:7.8,back:6.8,
    doorZ:6.5,oldRadius:12,entryX:0,footprint:[9.25,7.8,6.75]
  }
})

// A frontage can have one or multiple independent parking accesses.
const noDriveways=Object.freeze([])
export const siteDriveways=site=>site.driveways??(site.driveway?[site.driveway]:noDriveways)
