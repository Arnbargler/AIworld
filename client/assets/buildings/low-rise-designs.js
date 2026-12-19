import { house, housePlan, houseDoor } from './house.js'
import { house2, house2Plan, house2Door } from './house2.js'
import { burgerWorld, burgerWorldPlan, burgerWorldDoor } from './burger-world.js'

import { school, schoolPlan, schoolDoor } from './school.js'

import { mediumHouse1, mediumHouse1Plan, mediumHouse1Door, mediumHouse1Storeys } from './medium-house1.js'

export const lowRiseDesigns = Object.freeze({
  house:{model:house,plan:housePlan,door:houseDoor},
  house2:{model:house2,plan:house2Plan,door:house2Door},
  mediumHouse1:{model:mediumHouse1,plan:mediumHouse1Plan,door:mediumHouse1Door,storeys:mediumHouse1Storeys},
  burgerWorld:{model:burgerWorld,plan:burgerWorldPlan,door:burgerWorldDoor},
  school:{model:school,plan:schoolPlan,door:schoolDoor}
})
