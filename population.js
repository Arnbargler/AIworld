import { restaurantTypes } from './client/assets/buildings/restaurant-specs.js'
import { smallHouseTypes,smallHouseKey } from './client/assets/buildings/small-house-specs.js'
import { mediumHouseTypes,mediumHouseKey } from './client/assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './client/assets/buildings/apartment-specs.js'
import { npcPreferences,npcTraits } from './npc-personality.js'
import { residentWalkingSpeedPercent } from './npc-mobility.js'
import { residentSchedule } from './npc-schedule.js'
import { residentRoster } from './npc-roster.js'
import { apartmentUnitsFor } from './client/assets/buildings/apartments.js'
import { siteInteractions } from './client/buildings.js'

import { workplaceRoles } from './workplace-shifts.js'

export function populationFor(world,roster=residentRoster(world.seed,world.config.population),work=workplaceRoles) {
  const residences = [], jobs = [], sites = new Map()
  const groups = [
    ['house',world.houses,2],['house2',world.houses2,2],['house3',world.houses3??[],2],['house4',world.houses4??[],2],...smallHouseTypes.map(type=>[type,world[smallHouseKey(type)]??[],2]),['mediumHouse1',world.mediumHouses1,3],...mediumHouseTypes.map(type=>[type,world[mediumHouseKey(type)]??[],3]),['bungalow',world.bungalows,3],
    ['apartments1',world.apartments,1],['apartments2',world.apartments2??[],2],...apartmentVariantTypes.map(type=>[type,world[type]??[],true]),['burgerWorld',world.burgerWorlds],['pub',world.pubs??[]],...restaurantTypes.map(type=>[type,world[type]??[]]),['furnitureStore',world.furnitureStores??[]],
    ['prison',world.prisons],['school',world.schools],['highSchool',world.highSchools??[]],['homelessShelter',world.homelessShelters??[]],['hospital',world.hospitals??[]],['policeStation',world.policeStations??[]],['fireStation',world.fireStations??[]],['officeBuilding1',world.officeBuildings1??[]],['officeBuilding2',world.officeBuildings2??[]],['officeBuilding3',world.officeBuildings3??[]],['church',world.churches??[]],['gym',world.gyms??[]],['pocketPark',world.pocketParks??[]],['busStop',world.busStops??[]]
  ]
  for (const [type,list,capacity] of groups) {
    for (const site of list) {
      const building = type+':'+site.id
      const village = site.village??null
      sites.set(building,site)
      if (capacity) {
        const units = apartmentUnitsFor(type)?.map(unit=>unit.number)??[null]
        const beds=siteInteractions(site).filter(o=>o.model.startsWith('domestic'))
        for (const unit of units) {
          const slots=beds.filter(o=>unit===null||o.unit===unit).flatMap(o=>o.slots
            .filter(s=>s.actions.includes('sleep')&&s.exit)
            .map(s=>({target:o.id,slot:s.id,shared:o.slots.length===2})))
          residences.push({
          id:unit===null ? building : building+':'+unit,building,village,unit,capacity:slots.length,beds:slots,
          ...(site.amenities?.some(a=>a.kind==='television'&&a.unit===unit)?{television:true}:{}),
          address:(site.address??building)+(unit===null?'':' · Unit '+unit)
          })
        }
      }
      for (const slot of work[type]??[]) jobs.push({
        id:building+':'+slot.role,building,village,address:site.address??building,...slot
      })
    }
  }

  const npcs = roster.map(({id,name,firstName,lastName,model,species='human',gender,appearance})=>
    ({id,name,model,species,gender,home:null,job:null,
      ...(species==='human'?{preferences:npcPreferences(world.seed,id),appearance:{...appearance},
        traits:npcTraits(world.seed,id),walkingSpeedPercent:residentWalkingSpeedPercent(world.seed,id)}:{}),
      ...(firstName && lastName ? {firstName,lastName} : {})}))
  const people = npcs.filter(npc=>npc.species==='human')
  // Allocate actual bed slots, one vacancy in each district per pass.
  // For unrestricted slots take the larger remaining gender pool; for the
  // second side of a double only take the other gender. Never fabricate a bed.
  const villages=Map.groupBy(residences,home=>home.village)
  const districts=[...villages.values()].map(homes=>({homes,index:0,slot:0}))
  const homeById=new Map(residences.map(home=>[home.id,home]))
  const residentsByVillage=new Map(),owners=new Map()
  const queues=Object.fromEntries(['female','male'].map(gender=>[gender,people.filter(n=>n.gender===gender)]))
  const pick=gender=>queues[gender]?.shift()
  let assigned=0
  while(assigned<people.length) {
    let progressed=false
    for(const district of districts) {
      const home=district.homes[district.index]
      if(!home) continue
      const bed=home.beds[district.slot]
      if(!bed) {district.index++;district.slot=0;progressed=true;continue}
      const partner=bed.shared?owners.get(bed.target):null
      const gender=partner?(partner.gender==='female'?'male':'female'):
        queues.female.length>=queues.male.length?'female':'male'
      const npc=pick(gender)
      if(npc) {
        npc.home={id:home.id,slot:district.slot,bed:{target:bed.target,slot:bed.slot},...(home.television?{television:true}:{})}
        if(bed.shared) owners.set(bed.target,npc)
        if(!residentsByVillage.has(home.village)) residentsByVillage.set(home.village,[])
        residentsByVillage.get(home.village).push(npc)
        assigned++
      }
      if(++district.slot>=home.capacity) {district.index++;district.slot=0}
      progressed=true
    }
    if(!progressed) break
  }

  function assign(roles) {
    const limit = Math.max(0,...roles.map(job=>job.capacity))
    // Fill one slot at each workplace before the second. Students
    // are assigned in a second pass after all ordinary jobs.
    for (let slot=0;slot<limit;slot++) for (const job of roles) {
      if (slot>=job.capacity) continue
      const workSite = sites.get(job.building)
      let closest, distance = Infinity
      for (const npc of residentsByVillage.get(job.village)??[]) {
        if (npc.job||job.requiredGender&&npc.gender!==job.requiredGender) continue
        const homeSite = sites.get(homeById.get(npc.home.id).building)
        const d = (homeSite.x-workSite.x)**2+(homeSite.z-workSite.z)**2
        if (d<distance) {
          closest = npc
          distance = d
        }
      }
      if (closest) closest.job = {id:job.id,slot,...job.positions?.[slot]}
    }
  }
  const activity = job=>job.role==='Student'
  // Fill constrained roles first so unrestricted roles cannot consume their
  // eligible residents. An extra shift is still an ordinary job slot.
  assign(jobs.filter(job=>!activity(job)&&job.requiredGender))
  assign(jobs.filter(job=>!activity(job)&&!job.requiredGender))
  const shelters=world.homelessShelters??[]
  if(shelters.length) {
    const vacantPeople=people.filter(n=>!n.home)
    const occupied=new Set(people.filter(n=>n.job).map(n=>n.job.id+'/'+n.job.slot))
    const roles=jobs.filter(j=>!activity(j)).sort((a,b)=>Number(!!b.requiredGender)-Number(!!a.requiredGender))
    for(const job of roles) {
      const workSite=sites.get(job.building)
      if(!shelters.some(s=>s.village===workSite.village&&s.village!==undefined||Math.hypot(s.x-workSite.x,s.z-workSite.z)<160))continue
      for(let slot=0;slot<job.capacity;slot++) {
        if(occupied.has(job.id+'/'+slot))continue
        const npc=vacantPeople.find(n=>!n.job&&(!job.requiredGender||job.requiredGender===n.gender))
        if(npc)npc.job={id:job.id,slot,...job.positions?.[slot]}
      }
    }
  }
  assign(jobs.filter(activity))
  const roles=new Map(jobs.map(job=>[job.id,job]))
  for(const npc of people) {
    const job=roles.get(npc.job?.id)
    npc.schedule=residentSchedule(world.seed,npc.id,job?.role,job?.shifts?.find(s=>s.id===npc.job.shift),npc,job?.hours)
  }
  return {residences,jobs,npcs}
}
