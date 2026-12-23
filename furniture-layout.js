// Validate the complete candidate layout using the real generation and
// local route planners. Cached per design, not per resident or frame.
import { chooseHomeAmenities,siteInteractions,localPoint,furnitureSlotHit } from './client/buildings.js'
import { homeExit,localWalkRoute,worldPoint } from './navigation.js'
import { lowRiseSites } from './client/assets/buildings/low-rise-sites.js'
const point=([x,y,z])=>({x,y,z})
function crosses(site,route,slots) {
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i],n=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)/.12))
    for(let j=0;j<=n;j++){
      const t=j/n,q=localPoint(site,a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t)
      if(slots.some(p=>furnitureSlotHit(p,q.x,q.z,a.y+(b.y-a.y)*t-site.y,.40)))return true
    }
  }
  return false
}
const key=a=>a.kind+':'+a.unit
const cache=new Map()
export function validateFurnitureLayouts(buildings) {
  for(const building of buildings) {
    const site=building
    if(!site.amenities?.some(a=>a.slots))continue
    if(!cache.has(site.type??'bungalow')){
      // A canonical building makes the cache independent of seed, yaw,
      // occupancy and the position of neighbouring lots.
      const type=building.type??'bungalow',site={type,id:0,x:0,y:0,z:0,turn:0}
      const world={[type==='apartments1'?'apartments':type==='bungalow'?'bungalows':lowRiseSites[type].key]:[site]}
      const all=chooseHomeAmenities(site,()=>0)
      // The original bin/TV remain even if a safe moving layout is not
      // possible. New optional chairs/tables only exist in validated zones.
      site.amenities=all.filter(a=>a.kind==='kitchenBin'||a.kind==='television').map(({slots,fallback,choice,...a})=>fallback??a)
      const checks=[]
      const objects=siteInteractions(site),closed=new Set()
      for(const bed of objects.filter(o=>o.model.startsWith('domestic')))for(const slot of bed.slots)if(slot.exit){
        const foot=point(slot.exit),home={unit:bed.unit??null,id:bed.residenceId??site.type+':'+site.id}
        const resident={site,home,foot}
        const exit=homeExit(resident)
        if(exit)checks.push({route:exit,replan:()=>homeExit(resident)})
        for(const object of objects) {
          if(object.id===bed.id||object.movable||object.model==='door'||(object.unit??null)!==home.unit)continue
          for(const target of object.slots) {
            const approaches=target.approaches.map(point).filter(p=>Math.abs(p.y-foot.y)<.2)
            if(!approaches.length)continue
            const replan=()=>{
              for(const p of approaches){
                const path=localWalkRoute(world,foot,p,closed,true)
                if(path)return [foot,...path]
              }
            }
            const route=replan()
            if(route)checks.push({route,replan})
          }
        }
      }
      const approved=new Set()
      for(const a of all.filter(a=>a.slots)){
        const old=site.amenities
        if(a.slots.some(p=>old.some(b=>key(b)!==key(a)&&!b.slots&&Math.abs(p.y-b.y)<.22&&
          Math.abs(p.x-b.x)<p.hx+(b.hx??.4)&&Math.abs(p.z-b.z)<p.hz+(b.hz??.25))))continue
        const proposed=[...old.filter(b=>key(b)!==key(a)),a]
        site.amenities=proposed
        const affected=checks.filter(check=>crosses(site,check.route,a.slots))
        const alternatives=affected.map(check=>check.replan())
        const start=worldPoint(site,...a.slots[0].approach)
        const end=worldPoint(site,...a.slots[1].approach)
        if(alternatives.every(Boolean)&&localWalkRoute(world,start,end,closed,true,Math.max(.37,a.hx+.02,a.hz+.02))){
          approved.add(key(a))
          for(let i=0;i<affected.length;i++)affected[i].route=alternatives[i]
        }else site.amenities=old
      }
      cache.set(site.type,approved)
    }
    const approved=cache.get(site.type??'bungalow')
    site.amenities=site.amenities.flatMap(a=>{
      if(!a.slots)return [a]
      if(approved.has(key(a))){const {fallback,...placed}=a;return [placed]}
      if(a.kind!=='television'&&a.kind!=='kitchenBin')return []
      const {slots,choice,fallback,...fixed}=a
      return [fallback??fixed]
    })
  }
}
