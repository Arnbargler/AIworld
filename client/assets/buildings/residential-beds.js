import { furniture } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { flightGeometry } from './collision.js'

const singles=['domesticBed1','domesticBed2','domesticBed3','domesticBed4']
const doubles=['domesticDoubleBed1','domesticDoubleBed2','domesticDoubleBed3']
const colors=[0x91b5d7,0x8eaa93,0x903b49,0x4e628a,0xd1ac71,0x956e9c,0xe1d8bf,0x468d89]
const small=(x1,x2,z)=>[x1,x2].map((x,i)=>({id:'bed-'+(i+1),x,z,y:.0625,level:0,models:singles,width:1.05}))
const double=(x,z,y,level)=>[{id:'bed-1',x,z,y,level,models:doubles,width:1.65}]
const layouts={
  house:small(-2.95,-.65,-2.35),
  house2:small(-2.75,-.45,-2.08),
  house3:small(-2.95,-.75,-2.35),
  house4:small(-2.95,-.75,-2.35),
  mediumHouse1:double(-2.76,-2.45,3.2625,1),
  bungalow:double(-5,-3.7,.0625,0)
}
const layout=site=>layouts[site.type??'bungalow']??[]
// Choices are part of the generated site, independent of world-generation RNG.
export function chooseHomeBeds(site,random) {
  return layout(site).map(({models})=>({
    model:models[Math.floor(random()*models.length)],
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
    .map(o=>({...o,id:p.id})))
}
// All interchangeable models share the same walking footprint.
export function homeBedBlocked(site,x,z,level,radius) {
  return layout(site).some(p=>p.level===level&&Math.abs(x-p.x)<p.width/2+radius&&
    Math.abs(z-p.z)<1.05+radius)
}
const flights=new WeakMap()
export function homeBedFlightBlocked(site,x,y,z) {
  return homeBeds(site).some(p=>{
    const module=homeBedModule(p)
    if(!flights.has(module)) flights.set(module,flightGeometry(module))
    return flights.get(module).blocks(x-p.x,y-p.y,z-p.z)
  })
}
