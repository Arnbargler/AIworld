import { restaurantTypes,restaurantSpecs } from './client/assets/buildings/restaurant-specs.js'
import { smallHouseTypes } from './client/assets/buildings/small-house-specs.js'
import { mediumHouseTypes } from './client/assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './client/assets/buildings/apartment-specs.js'
// Readable, deterministic addresses for this generated island. The model/id
// pair is the durable instance key; no street-name system is implied yet.
import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
const designs={...Object.fromEntries(restaurantTypes.map(type=>[type,restaurantSpecs[type].name])),...Object.fromEntries(smallHouseTypes.map(type=>[type,"House "+type.slice(-1)])),...Object.fromEntries(mediumHouseTypes.map(type=>[type,'Medium House '+type.slice(-1)])),...Object.fromEntries(apartmentVariantTypes.map((type,i)=>[type,'Apartments '+(i+3)])),house:'House 1',house2:'House 2',house3:'House 3',house4:'House 4',
  mediumHouse1:'Medium House 1',bungalow:'Medium House 2',apartments1:'Apartments 1',apartments2:'Apartments 2',
  burgerWorld:'Burger World',pub:'Pub',school:'School',highSchool:'High School',homelessShelter:'Homeless Shelter',hospital:'Hospital',
  policeStation:'Police Station',fireStation:'Fire Hall',furnitureStore:'Furniture Store',prison:'Prison',busStop:'Bus Stop',pocketPark:'Pocket Park',gym:'Deco Fitness',church:"St. Michael's Church",officeBuilding1:'Office Building 1',officeBuilding2:'Office Building 2',officeBuilding3:'Office Building 3'}
const groups={...Object.fromEntries(Object.entries(lowRiseSites).map(([type,v])=>[type,v.key])),
  bungalow:'bungalows',apartments1:'apartments',prison:'prisons'}
export function* buildingSites(world) {
  for(const [type,key] of Object.entries(groups))
    for(const site of world[key]??[]) yield {type,site}
}
export function assignAddresses(world) {
  for(const {type,site} of buildingSites(world)) {
    const district=site.village===undefined?'Rural':'City '+(site.village+1)
    site.address=district+' · '+designs[type]+' #'+(site.id+1)
  }
}
