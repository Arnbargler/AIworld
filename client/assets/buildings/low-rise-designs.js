import { enclosedOfficeDesigns } from './office-enclosed.js'
import { officeBuilding1,officeBuilding1Plan,officeBuilding1Door,officeBuilding1Storeys,officeStairRoutes } from './office-building1.js'
import { convenienceStore } from './convenience-store.js'
import { restaurantDesigns } from './restaurant-variants.js'
import { smallHouseDesigns } from './small-house-variants.js'
import { mediumHouseDesigns } from './medium-house-variants.js'
import { apartmentVariantDesigns } from './apartment-variants.js'
import { house, housePlan, houseDoor } from './house.js'
import { house2, house2Plan, house2Door } from './house2.js'
import { house3, house3Plan, house3Door } from './house3.js'
import { house4, house4Plan, house4Door } from './house4.js'
import { pub, pubPlan, pubDoor } from './pub.js'
import { burgerWorld, burgerWorldPlan, burgerWorldDoor } from './burger-world.js'

import { highSchool,highSchoolPlan,highSchoolDoor } from './high-school.js'
import { homelessShelter,homelessShelterPlan,homelessShelterDoor } from './homeless-shelter.js'
import { school, schoolPlan, schoolDoor } from './school.js'
import { furnitureStore,furnitureStorePlan,furnitureStoreDoor } from './furniture-store.js'
import { policeStation,policeStationPlan,policeStationDoor } from './police-station.js'
import { hospital,hospitalPlan,hospitalDoor,hospitalStoreys } from './hospital.js'

import { mediumHouse1, mediumHouse1Plan, mediumHouse1Door, mediumHouse1Storeys } from './medium-house1.js'

import { fireStation,fireStationPlan,fireStationDoor } from './fire-station.js'
import { church,churchPlan,churchDoor } from './church.js'
import { gym,gymPlan,gymDoor } from "./gym.js"
import { busStop } from "./bus-stop.js"
import { pocketPark } from "./parks.js"

import { apartments2,apartments2Plan,apartments2Door,apartments2Storeys } from "./apartments2.js"

export const lowRiseDesigns = Object.freeze({
  ...enclosedOfficeDesigns,
  officeBuilding1:{model:officeBuilding1,plan:officeBuilding1Plan,door:officeBuilding1Door,storeys:officeBuilding1Storeys,stairRoutes:officeStairRoutes},
  fireStation:{model:fireStation,plan:fireStationPlan,door:fireStationDoor},
  church:{model:church,plan:churchPlan,door:churchDoor},
  busStop,pocketPark,gym:{model:gym,plan:gymPlan,door:gymDoor},
  ...apartmentVariantDesigns,
  ...mediumHouseDesigns,
  ...smallHouseDesigns,
  ...restaurantDesigns,convenienceStore,
  apartments2:{model:apartments2,plan:apartments2Plan,door:apartments2Door,storeys:apartments2Storeys},
  house:{model:house,plan:housePlan,door:houseDoor},
  house2:{model:house2,plan:house2Plan,door:house2Door},
  house3:{model:house3,plan:house3Plan,door:house3Door},
  house4:{model:house4,plan:house4Plan,door:house4Door},
  pub:{model:pub,plan:pubPlan,door:pubDoor},
  mediumHouse1:{model:mediumHouse1,plan:mediumHouse1Plan,door:mediumHouse1Door,storeys:mediumHouse1Storeys},
  burgerWorld:{model:burgerWorld,plan:burgerWorldPlan,door:burgerWorldDoor},
  highSchool:{model:highSchool,plan:highSchoolPlan,door:highSchoolDoor},
  homelessShelter:{model:homelessShelter,plan:homelessShelterPlan,door:homelessShelterDoor},
  school:{model:school,plan:schoolPlan,door:schoolDoor},
  furnitureStore:{model:furnitureStore,plan:furnitureStorePlan,door:furnitureStoreDoor},
  policeStation:{model:policeStation,plan:policeStationPlan,door:policeStationDoor},
  hospital:{model:hospital,plan:hospitalPlan,door:hospitalDoor,storeys:hospitalStoreys}
})
