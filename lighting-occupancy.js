import { apartmentVariants,variantLift,variantRise } from './client/assets/buildings/apartment-specs.js'
// Server-only presence tracking. A circuit changes at the first arrival or
// final departure, rather than when a work timer happens to start or expire.
import { buildingSites } from './addresses.js'
import { lowRiseDesigns } from './client/assets/buildings/low-rise-designs.js'
import { bungalowPlan } from './client/assets/buildings/bungalow.js'
import { apartmentUnitsFor,apartmentCircuit,slab,rise,halfWidth,halfDepth,core,onBalcony } from './client/assets/buildings/apartments.js'
import { apartments2Lift,apartments2Rise } from './client/assets/buildings/apartments2.js'
import { buildingCircuit,ordinaryWorkplaceTypes } from './client/assets/buildings/light-switch.js'

// These regions describe occupied private units and building interiors,
// not lot bounds (which also include sidewalks, canopies and parking).
export function lightRegion(site,unit) {
  const type=site.type??'bungalow'
  const apt=apartmentUnitsFor(type)?.find(u=>u.number===unit)
  const circuit=apt?apartmentCircuit(site,apt.index):buildingCircuit(site)
  if(!circuit) return null
  const plan=lowRiseDesigns[type]?.plan??bungalowPlan
  const yaw=site.yaw??(site.turn??0)*Math.PI/2,c=Math.cos(yaw),s=Math.sin(yaw)
  const contains=p=>{
    const dx=p.x-site.x,dz=p.z-site.z,y=p.y-site.y
    // Cheap bounding rejection while commuting across town.
    if(Math.abs(dx)>25||Math.abs(dz)>25||p.vehicleId) return false
    const x=dx*c-dz*s,z=dx*s+dz*c
    if(apt&&type==='apartments1') {
      if(Math.abs(y-(slab+apt.level*rise))>.55) return false
      return x*apt.side>(z>4.5?5:core)&&
        (Math.abs(x)<halfWidth&&Math.abs(z)<halfDepth||apt.level>0&&onBalcony(x,z))
    }
    if(apt&&apartmentVariants[type]) return Math.abs(y-(variantLift+apt.level*variantRise))<.55&&x>lowRiseDesigns[type].boundary&&x<plan.width/2&&Math.abs(z)<plan.depth/2
    if(apt&&type==='apartments2')
      return Math.abs(y-(apartments2Lift+apt.level*apartments2Rise))<.55&&x>-2&&x<plan.width/2&&Math.abs(z)<plan.depth/2
    return y>=-.3&&y<((lowRiseDesigns[type]?.storeys?.walls.length??1)*plan.height)+.3&&
      Math.abs(x)<plan.width/2&&Math.abs(z)<plan.depth/2&&
      lowRiseDesigns[type]?.storeys?.contains?.(x,z,y)!==false
  }
  return {site,circuit,contains,occupants:new Set()}
}

// A workplace with guaranteed overlapping shift windows around the whole
// civil day stays powered even if staffing is temporarily interrupted.
export function continuousWorkplace(jobs) {
  const intervals=[]
  for(const job of jobs) for(const shift of job.shifts??[]) {
    const start=shift.depart[1],end=shift.end[0]
    for(let i=-1;i<=1;i++) intervals.push([start+i*1440,end+i*1440])
  }
  let covered=0
  for(const [start,end] of intervals.sort((a,b)=>a[0]-b[0])) {
    if(start>covered) break
    covered=Math.max(covered,end)
    if(covered>=1440) return true
  }
  return false
}

export class OccupancyLighting {
  constructor(island,residents) {
    this.homes=new Map()
    this.workplaces=new Map()
    this.tracked=new Map()
    const {world,npcActors}=island
    const sites=new Map([...buildingSites(world)].map(({type,site})=>[type+':'+site.id,site]))
    const jobs=new Map(world.population.jobs.map(job=>[job.id,job]))
    const workplaceJobs=Map.groupBy(world.population.jobs,job=>job.building)
    const regions=(map,key,create)=>{
      if(!map.has(key)) map.set(key,create())
      return map.get(key)
    }
    const unhoused=[...npcActors.values()].filter(a=>a.unhoused).map(a=>({record:a.record}))
    for(const {record,home,site} of [...residents,...unhoused]) {
      const homeRegion=home&&regions(this.homes,home.id,()=>lightRegion(site,home.unit))
      const actor=npcActors.get(record.id)
      if(!actor) {
        // Inactive housed residents remain asleep in their assigned beds.
        homeRegion?.occupants.add(record.id)
        continue
      }
      const tracked=[]
      const attach=(region,isHome=false)=>{
        if(!region) return
        const inside=region.contains(actor.p)
        if(inside) region.occupants.add(actor.id)
        tracked.push({region,inside,isHome})
      }
      attach(homeRegion,true)
      const job=jobs.get(record.job?.id),work=job&&sites.get(job.building)
      if(work&&ordinaryWorkplaceTypes.includes(work.type)&&
        !continuousWorkplace(workplaceJobs.get(job.building))&&
        (actor.unhoused?.station||actor.opportunities.some(o=>o.activity==='workShift')))
        attach(regions(this.workplaces,job.building,()=>lightRegion(work)))
      const {x,y,z}=actor.p
      this.tracked.set(actor.id,{x,y,z,tracked})
    }
    // Initially vacant managed workplaces (and homes whose entire household
    // spawned on duty) start closed; unstaffed properties remain manual.
    for(const region of [...this.homes.values(),...this.workplaces.values()])
      if(region&&!region.occupants.size) island.setLightCircuit(region.site,region.circuit,true)
    for(const region of this.workplaces.values()) if(region&&!region.occupants.size) island.setWorkplaceClosed(region.site,true)
  }

  update(island,actor) {
    const entry=this.tracked.get(actor.id)
    if(!entry) return
    const p=actor.p
    if(p.x===entry.x&&p.y===entry.y&&p.z===entry.z) return
    Object.assign(entry,{x:p.x,y:p.y,z:p.z})
    for(const tracked of entry.tracked) {
      const region=tracked.region,inside=region.contains(p)
      if(inside===tracked.inside) continue
      tracked.inside=inside
      if(inside) {
        const wasEmpty=!region.occupants.size
        region.occupants.add(actor.id)
        if(wasEmpty&&!tracked.isHome) island.setWorkplaceClosed(region.site,false)
        if(wasEmpty||tracked.isHome&&island.offLights.has(region.circuit))
          island.setLightCircuit(region.site,region.circuit,false)
      } else {
        region.occupants.delete(actor.id)
        // Don't leave an actual player in the dark. Their manual switch
        // control is independent of NPC-managed arrivals and departures.
        if(!region.occupants.size&&!tracked.isHome) island.setWorkplaceClosed(region.site,true)
        if(!region.occupants.size&&![...island.members.values()].some(m=>region.contains(m.p)))
          island.setLightCircuit(region.site,region.circuit,true)
      }
    }
  }
}
