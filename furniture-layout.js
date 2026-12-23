// Compile conservative, private layouts once per design, before resident
// assignment. Every installed footprint (including the alternate) is reserved
// for navigation for the lifetime of the island.
import { homeAmenityCandidates,chooseHomeAmenities,siteInteractions,localPoint,furnitureSlotHit } from './client/buildings.js'
import { homeExit,localWalkRoute,worldPoint } from './navigation.js'
import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
const point=([x,y,z])=>({x,y,z})
function crosses(site,route,slots,clearance=.40) {
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i],n=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)/.12))
    for(let j=0;j<=n;j++){
      const t=j/n,q=localPoint(site,a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t)
      if(slots.some(p=>furnitureSlotHit(p,q.x,q.z,a.y+(b.y-a.y)*t-site.y,clearance)))return true
    }
  }
  return false
}
const cache=new Map()
export function validatedHomeAmenities(building) {
  const type=building.type??'bungalow'
  if(cache.has(type))return cache.get(type)
  const site={type,id:0,x:0,y:0,z:0,turn:0,amenities:[]}
  const world={[type==='apartments1'?'apartments':type==='bungalow'?'bungalows':lowRiseSites[type].key]:[site]}
  const all=homeAmenityCandidates(site),objects=siteInteractions(site),open=new Set(objects.filter(o=>o.model==='door').map(o=>o.legacyDoorId)),checks=[],residents=[]
  for(const bed of objects.filter(o=>o.model.startsWith('domestic')))for(const slot of bed.slots)if(slot.exit){
    const foot=point(slot.exit),home={unit:bed.unit??null,id:bed.residenceId??type+':0'}
    const resident={site,home,foot}
    const exit=homeExit(resident)
    if(exit){
      residents.push(resident)
      checks.push({route:exit,replan:()=>homeExit(resident)})
    }
  }
  // A route may use annotated interior doors and stairs via the ordinary
  // home exit network. Its final connector must use real closed-door and
  // reserved-footprint collision. No walking through a wall or other unit.
  const approach=(resident,goals)=>{
    const exit=homeExit(resident)
    if(!exit)return
    for(const goal of goals){
      for(let i=0;i<exit.length;i++){
        const origin=exit[i]
        if(Math.abs(origin.y-goal.y)>.16)continue
        const path=localWalkRoute(world,origin,goal,open,true)
        if(path)return [...exit.slice(0,i+1),...path]
      }
    }
  }
  for(const resident of residents)for(const object of objects){
    if((object.unit??null)!==resident.home.unit||object.model==='door'||object.model==='curtain'||object.model.startsWith('domestic'))continue
    for(const slot of object.slots){
      const goals=slot.approaches.map(point),replan=()=>approach(resident,goals),route=replan()
      if(route)checks.push({route,replan})
    }
  }
  for(const a of all){
    const household=residents.filter(r=>r.home.unit===(a.unit??null))
    if(!household.length)continue
    const old=site.amenities
    // If the second slot cannot be reached safely with the object in hand,
    // retain a single real, collidable location rather than a ghost prop.
    for(const slots of [a.slots,...(a.slots.length>1?a.slots.map(p=>[p]):[])]){
      const placed={...a,...slots[0],slots,choice:0}
      site.amenities=[...old,placed]
      const affected=checks.filter(check=>crosses(site,check.route,slots,check.clearance))
      const alternatives=affected.map(check=>check.replan())
      const added=[]
      if(alternatives.every(Boolean))for(const resident of household)for(const p of slots){
        const goal=worldPoint(site,...p.approach),replan=()=>approach(resident,[goal]),route=replan()
        if(route)added.push({route,replan})
      }
      const carryChecks=[]
      if(slots.length===2)for(const [source,target] of [slots,[slots[1],slots[0]]]){
        const start=worldPoint(site,...source.approach),end=worldPoint(site,...target.approach)
        const clearance=Math.max(.37,...slots.flatMap(p=>[p.hx+.02,p.hz+.02]))
        const replan=()=>{const path=localWalkRoute(world,start,end,open,true,clearance);return path?[start,...path]:null}
        const route=replan()
        if(route)carryChecks.push({replan,route,clearance:clearance+.04})
      }
      if(added.length===household.length*slots.length&&(slots.length===1||carryChecks.length===2)){
        for(let i=0;i<affected.length;i++)affected[i].route=alternatives[i]
        checks.push(...added,...carryChecks)
        break
      }
      site.amenities=old
    }
  }
  cache.set(type,site.amenities)
  return site.amenities
}
export function validateFurnitureLayouts(buildings,randomFor) {
  for(const site of buildings)if(site.beds?.length)
    site.amenities=chooseHomeAmenities(site,randomFor(site),validatedHomeAmenities(site))
}
