// Resident spawn transforms come directly from the owned furniture slot.
import { buildingSites } from './addresses.js'
import { siteInteractions } from './client/buildings.js'
import { animalSpawns } from './npc-roster.js'

export function residentHomes(world) {
  const sites=new Map([...buildingSites(world)].map(({type,site})=>[type+':'+site.id,site]))
  const homes=new Map(world.population.residences.map(home=>[home.id,home]))
  const cache=new Map()
  const residents=[]
  for(const record of world.population.npcs) {
    if(!record.home?.bed) continue
    const home=homes.get(record.home.id),site=sites.get(home.building)
    if(!cache.has(site)) cache.set(site,new Map(siteInteractions(site).map(o=>[o.id,o])))
    const object=cache.get(site).get(record.home.bed.target)
    const slot=object?.slots.find(s=>s.id===record.home.bed.slot)
    if(!slot?.exit) continue
    const [x,y,z]=slot.anchor,[fx,fy,fz]=slot.exit
    const yaw=Math.atan2(-slot.facing[0],-slot.facing[2])||0
    const lying={target:object.id,slot:slot.id,height:y-fy,yaw,approach:[...slot.exit],sleeping:true}
    residents.push({record,home,site,foot:{x:fx,y:fy,z:fz,yaw},pose:{x,y:fy,z,yaw,lying}})
  }
  return residents
}
export function homeSpawns(world) {
  const homes=residentHomes(world).map(({record,home,pose})=>{
    const {id,name,model,species,gender,firstName,lastName,appearance}=record
    return {npcId:id,name,model,species,gender,firstName,lastName,appearance,homeId:home.id,...pose}
  })
  return [...homes,...animalSpawns(world.population.npcs,world.spawn,world.heights)]
}
