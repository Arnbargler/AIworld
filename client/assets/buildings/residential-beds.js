import { smallHouseTypes,smallHouseBeds } from './small-house-specs.js'
import { mediumHouseTypes,mediumHouseSpecs,mediumRooms,mediumLift,mediumRise } from './medium-house-specs.js'
import { apartmentVariants,apartmentVariantTypes,variantUnits,variantRise,variantLift } from './apartment-specs.js'
import { furniture } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { flightGeometry } from './collision.js'
import { apartmentUnits,apartmentUnitsFor,apartmentResidenceId,slab,rise } from './apartments.js'

import { apartments2Units,apartments2Lift,apartments2Rise } from './apartments2.js'

const singles=['domesticBed1','domesticBed2','domesticBed3','domesticBed4']
const doubles=['domesticDoubleBed1','domesticDoubleBed2','domesticDoubleBed3']
const colors=[0x91b5d7,0x8eaa93,0x903b49,0x4e628a,0xd1ac71,0x956e9c,0xe1d8bf,0x468d89]
const small=(x1,x2,z)=>[x1,x2].map((x,i)=>({id:'bed-'+(i+1),x,z,y:.0625,level:0,models:singles,width:1.05}))
const medium=(x1,x2,z,y,level)=>[
  {id:'bed-1',x:x1,z,y,level,models:doubles,width:1.65},
  {id:'bed-2',x:x2,z,y,level,models:singles,width:1.05}
]
const variantLayouts=Object.fromEntries(apartmentVariantTypes.map(type=>{
  const {X,Z}=apartmentVariants[type],boundary=-X+4,split=(boundary+X)/2
  return [type,variantUnits(type).flatMap(unit=>{
    const common={unit:unit.number,z:-Z+1.55,y:variantLift+unit.level*variantRise,level:unit.level}
    return [{...common,id:'unit-'+unit.number+'-bed',x:(split+X)/2,models:doubles,width:1.65},
      ...(unit.rooms===2?[{...common,id:'unit-'+unit.number+'-single',x:(boundary+split)/2,models:singles,width:1.05}]:[])]
  })]
}))
const mediumLayouts=Object.fromEntries(mediumHouseTypes.map(type=>[type,mediumRooms(type).filter(r=>r.kind!=='bath').map((r,i)=>({
  id:'bed-'+(i+1),x:(r.left+r.right)/2,z:-mediumHouseSpecs[type].Z+1.55,
  y:mediumLift+r.level*mediumRise,level:r.level,models:r.kind==='double'?doubles:singles,width:r.kind==='double'?1.65:1.05
}))]))
const smallLayouts=Object.fromEntries(smallHouseTypes.map(type=>[type,smallHouseBeds(type).map(({double,...p})=>({...p,models:double?doubles:singles,width:double?1.65:1.05}))]))
const layouts={
  ...smallLayouts,
  ...mediumLayouts,
  ...variantLayouts,
  house:small(-2.95,-.65,-2.35),
  // The shallower House 2 bedroom needs its beds across the room so
  // neither foot exit occupies the narrow gap against the entry partition.
  house2:[-2.78,-1.33].map((z,i)=>({id:'bed-'+(i+1),x:-.05,z,y:.0625,level:0,
    turn:3,models:singles,width:1.05})),
  house3:small(-2.95,-.75,-2.35),
  house4:small(-2.95,-.75,-2.35),
  mediumHouse1:medium(-2.76,2.76,-2.45,3.2625,1),
  bungalow:medium(-5,5,-3.7,.0625,0),
  apartments2:apartments2Units.map(unit=>({id:'unit-'+unit.number+'-bed',unit:unit.number,
    x:3.65,z:-4.85,y:apartments2Lift+unit.level*apartments2Rise,level:unit.level,models:doubles,width:1.65})),
  apartments1:apartmentUnits.map(unit=>({id:'unit-'+unit.number+'-bed',unit:unit.number,
    x:unit.side*8.85,z:-1.5,y:slab+unit.level*rise,level:unit.level,models:singles,width:1.05}))
}
const layout=site=>layouts[site.type??'bungalow']??[]
// Choices are part of the generated site, independent of world-generation RNG.
export function chooseHomeBeds(site,random) {
  const beds=layout(site)
  const shared=beds.length===2&&beds.every(p=>p.models===singles)?
    singles[Math.floor(random()*singles.length)]:null
  return beds.map(({models})=>({
    model:shared??models[Math.floor(random()*models.length)],
    finish:colors[Math.floor(random()*colors.length)]
  }))
}
export function homeBeds(site) {
  return layout(site).map(({models,...p},i)=>({
    ...p,model:site.beds?.[i]?.model??models[0],finish:site.beds?.[i]?.finish
  }))
}
const modules=new Map()
export function homeBedModule({model,finish}) {
  const key=model+'/'+finish
  if(!modules.has(key)) modules.set(key,furniture[model](finish===undefined?{}:{finish}))
  return modules.get(key)
}
export function homeBedInteractions(site) {
  return homeBeds(site).flatMap(p=>placeInteractions(homeBedModule(p).interactions,p)
    .map(o=>({...o,id:p.id,...(p.unit?{unit:p.unit,residenceId:apartmentResidenceId(site,apartmentUnitsFor(site.type).find(u=>u.number===p.unit).index)}:{})})))
}
// All interchangeable models share the same walking footprint.
export function homeBedBlocked(site,x,z,level,radius) {
  return layout(site).some(p=>p.level===level&&Math.abs(x-p.x)<(p.turn%2?1.05:p.width/2)+radius&&
    Math.abs(z-p.z)<(p.turn%2?p.width/2:1.05)+radius)
}
const flights=new WeakMap()
export function homeBedFlightBlocked(site,x,y,z) {
  return homeBeds(site).some(p=>{
    const module=homeBedModule(p)
    if(!flights.has(module)) flights.set(module,flightGeometry(module))
    const c=[1,0,-1,0][p.turn??0],s=[0,1,0,-1][p.turn??0]
    const dx=x-p.x,dz=z-p.z
    return flights.get(module).blocks(c*dx-s*dz,y-p.y,s*dx+c*dz)
  })
}
