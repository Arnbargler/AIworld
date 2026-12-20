// Serializable, camera-independent partition of the authored opaque shell.
// Never infer visibility from room labels, storeys, or distance alone.
import { lowRiseDesigns } from './low-rise-designs.js'
import { lowRiseSites } from './low-rise-sites.js'
import { bungalow } from './bungalow.js'
import { apartmentModel,rise } from './apartments.js'
import { prison } from './prison.js'
import { buildingSwitch } from './light-switch.js'

export function shellParts(design,type) {
  const sw=buildingSwitch(type)
  return sw?[...design.parts,...sw.parts]:design.parts
}
export function interiorPlan(parts,type) {
  const exterior=[],groups=new Map()
  const storey=type==='apartments1'?rise:type==='mediumHouse1'?3.2:type==='hospital'?lowRiseDesigns.hospital.plan.height:Infinity
  const outdoor=type==='pocketPark'||type==='townSquare'
  for(const [i,p] of parts.entries()) {
    if(!p.interior||outdoor) {exterior.push(i);continue}
    const [x,y,z]=p.position
    // Keep whole authored primitives, with full geometric bounds computed
    // after baking. Each floor is subdivided into four local quadrants.
    const level=Number.isFinite(storey)?Math.max(0,Math.floor((y+.015)/storey)):0
    const key=[level,Number(x>=0),Number(z>=0)].join('/')
    if(!groups.has(key)) groups.set(key,[])
    groups.get(key).push(i)
  }
  return {partCount:parts.length,exterior,groups:[...groups.values()]}
}
export function prepareInteriorPlans(world) {
  const entries=[['bungalow',world.bungalows,bungalow],['apartments1',world.apartments,world.apartments?.length?apartmentModel():null],
    ['prison',world.prisons,prison],...Object.entries(lowRiseSites).map(([type,{key}])=>[type,world[key],lowRiseDesigns[type].model])]
  return Object.fromEntries(entries.filter(([,sites])=>sites?.length).map(([type,,design])=>[type,interiorPlan(shellParts(design,type),type)]))
}
