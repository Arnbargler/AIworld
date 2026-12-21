import { officeCenter,officeDepth } from './office-specs.js'
import { restaurantTypes,diningRestaurantTypes,restaurantSpecs } from './restaurant-specs.js'
import { smallHouseTypes,smallHouseSpecs } from './small-house-specs.js'
import { mediumHouseTypes,mediumHouseSpecs } from './medium-house-specs.js'
import { assembly } from './kit.js'
import { interactionObject } from './interaction-kit.js'

// All locations are just inside the front door, on a solid section of wall.
// One master circuit per single-family house or ordinary workplace. Apartment switches
// are authored per unit in apartments.js.
const placements=Object.freeze({
  house:[1.02,4],house2:[-.85,3.5],house3:[-1.3,4],house4:[-.95,4],
  mediumHouse1:[1.23,3.9],bungalow:[1.28,6],
  ...Object.fromEntries(smallHouseTypes.map(type=>[type,[1.18,smallHouseSpecs[type].Z]])),
  ...Object.fromEntries(mediumHouseTypes.map(type=>[type,[1.18,mediumHouseSpecs[type].Z]])),
  ...Object.fromEntries(restaurantTypes.map(type=>[type,[1.35,restaurantSpecs[type].Z]])),
  pub:[1.05,4],burgerWorld:[1.35,6],school:[1.45,6.5],highSchool:[1.45,6.5],furnitureStore:[1.65,9],officeBuilding1:[officeCenter-1.125,officeDepth/2],officeBuilding2:[officeCenter-1.25,officeDepth/2],officeBuilding3:[officeCenter-1.25,officeDepth/2]
})
export const ordinaryWorkplaceTypes=Object.freeze(['pub','burgerWorld',...diningRestaurantTypes,'school','highSchool','furnitureStore','officeBuilding1','officeBuilding2','officeBuilding3'])
export const switchedBuildingTypes=Object.freeze(Object.keys(placements))
export function buildingCircuit(site) {
  const type=site.type??'bungalow'
  return Object.hasOwn(placements,type)?type+'/'+site.id:null
}

// Private entrance fixtures follow the master circuit probabilistically.
const privatePorches=new Set(['house','house2','house3','house4','mediumHouse1','bungalow',...mediumHouseTypes,...smallHouseTypes])
export const porchFollowChance=.8
export function porchCircuit(site) {
  return privatePorches.has(site.type??'bungalow')?buildingCircuit(site)+'/porch':null
}

export function lightSwitch() {
  const sw=assembly()
  // A slim ivory backplate, metal border and contrasting rocker, facing -Z.
  sw.box('steel',.13,.18,.024,0,1.26,-.012)
  sw.box('ivory',.114,.158,.018,0,1.26,-.029)
  sw.box('switch-rocker',.048,.084,.027,0,1.26,-.049)
  for(const p of sw.parts) p.interior=true
  sw.interactions.push(interactionObject('light-switch','lightSwitch',[{
    id:'toggle',pose:'standing',actions:['turnOn','turnOff'],
    anchor:[0,1.26,-.063],facing:[0,0,-1],
    approaches:[[0,0,-.70],[-.2,0,-.70],[.2,0,-.70]]
  }],{powered:true}))
  return sw
}

const switches=new Map()
export function buildingSwitch(type) {
  if (!Object.hasOwn(placements,type)) return null
  if (!switches.has(type)) {
    const [x,z]=placements[type]
    const result=assembly()
    result.add(lightSwitch(),x,z-.12,0,'entry')
    switches.set(type,result)
  }
  return switches.get(type)
}
