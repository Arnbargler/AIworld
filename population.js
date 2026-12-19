import { npcPreferences } from './npc-personality.js'
import { residentSchedule } from './npc-schedule.js'
import { residentRoster } from './npc-roster.js'
import { apartmentUnits } from './client/assets/buildings/apartments.js'
import { siteInteractions } from './client/buildings.js'

const work = {
  burgerWorld:[{role:'Counter worker',capacity:1},{role:'Cook',capacity:1}],
  furnitureStore:[{role:'Salesman',capacity:1}],
  pub:[{role:'Bartender',capacity:2}],
  prison:[{role:'Guard',capacity:4}],
  school:[{role:'Teacher',capacity:2},{role:'Student',capacity:10}],
  policeStation:[{role:'Receptionist',capacity:1},{role:'Officer',capacity:2}],
  hospital:[{role:'Doctor',capacity:2,shiftTeams:2},{role:'Nurse',capacity:4,shiftTeams:2},
    {role:'Receptionist',capacity:2,shiftTeams:2},{role:'Patient',capacity:6}]
}

export function populationFor(world,roster=residentRoster(world.seed,world.config.population)) {
  const residences = [], jobs = [], sites = new Map()
  const groups = [
    ['house',world.houses,2],['house2',world.houses2,2],['house3',world.houses3??[],2],['house4',world.houses4??[],2],['mediumHouse1',world.mediumHouses1,2],['bungalow',world.bungalows,2],
    ['apartments1',world.apartments,1],['burgerWorld',world.burgerWorlds],['pub',world.pubs??[]],['furnitureStore',world.furnitureStores??[]],
    ['prison',world.prisons],['school',world.schools],['hospital',world.hospitals??[]],['policeStation',world.policeStations??[]]
  ]
  for (const [type,list,capacity] of groups) {
    for (const site of list) {
      const building = type+':'+site.id
      const village = site.village??null
      sites.set(building,site)
      if (capacity) {
        const units = type==='apartments1' ? apartmentUnits.map(unit=>unit.number) : [null]
        const beds=siteInteractions(site).filter(o=>o.model.startsWith('domestic'))
        for (const unit of units) {
          const slots=beds.filter(o=>unit===null||o.unit===unit).flatMap(o=>o.slots
            .filter(s=>s.actions.includes('sleep')&&s.exit)
            .map(s=>({target:o.id,slot:s.id,shared:o.slots.length===2})))
          residences.push({
          id:unit===null ? building : building+':'+unit,building,village,unit,capacity:slots.length,beds:slots,
          address:(site.address??building)+(unit===null?'':' · Unit '+unit)
          })
        }
      }
      for (const slot of work[type]??[]) jobs.push({
        id:building+':'+slot.role,building,village,...slot
      })
    }
  }

  const npcs = roster.map(({id,name,firstName,lastName,model,species='human',gender,appearance})=>
    ({id,name,model,species,gender,home:null,job:null,
      ...(species==='human'?{preferences:npcPreferences(world.seed,id),appearance:{...appearance}}:{}),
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
        npc.home={id:home.id,slot:district.slot,bed:{target:bed.target,slot:bed.slot}}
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
    // Fill one slot at each workplace before the second. Patients and
    // students share a second pass after all ordinary jobs.
    for (let slot=0;slot<limit;slot++) for (const job of roles) {
      if (slot>=job.capacity) continue
      const workSite = sites.get(job.building)
      let closest, distance = Infinity
      for (const npc of residentsByVillage.get(job.village)??[]) {
        if (npc.job) continue
        const homeSite = sites.get(homeById.get(npc.home.id).building)
        const d = (homeSite.x-workSite.x)**2+(homeSite.z-workSite.z)**2
        if (d<distance) {
          closest = npc
          distance = d
        }
      }
      if (closest) closest.job = {id:job.id,slot,...(job.shiftTeams?{shift:slot%2===0?'day':'night'}:{})}
    }
  }
  const activity = job=>job.role==='Student' || job.role==='Patient'
  // Fill essential day/night hospital posts before other ordinary jobs.
  assign(jobs.filter(job=>job.shiftTeams))
  assign(jobs.filter(job=>!job.shiftTeams&&!activity(job)))
  assign(jobs.filter(activity))
  const roles=new Map(jobs.map(job=>[job.id,job.role]))
  for(const npc of people) npc.schedule=residentSchedule(world.seed,npc.id,roles.get(npc.job?.id),npc.job?.shift)
  return {residences,jobs,npcs}
}
