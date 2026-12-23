// Pets use authored park access and the common outdoor route planner. A
// lawn nap is not a furniture interaction: leave benches and beds to humans.
import { buildingEntry,navigationStep,outdoorRoute,worldPoint } from './navigation.js'

export function petParkEntry(world,site,species,spot=0) {
  if(!site||site.type!=='pocketPark'||!['dog','cat'].includes(species)||![0,1].includes(spot))return
  const z=spot?4.4:2.3,x=species==='dog'?-2.55:2.55
  const entry=buildingEntry(site,worldPoint(site,0,.0625,z))
  if(!entry)return
  const nap=worldPoint(site,x,.0625,z),p={...entry.at(-1),grounded:true}
  // Prove that the short grass detour is actually traversable, including
  // terrain, prop/tree and bench clearance, with the normal walking radius.
  for(let i=0;i<100;i++) {
    if(navigationStep(world,p,nap,.12,new Set()))return [...entry,{x:p.x,y:p.y,z:p.z}]
  }
}

export function petParkPlans(world) {
  const parks=(world.pocketParks??[]).slice().sort((a,b)=>
    Math.hypot(a.x-world.spawn.x,a.z-world.spawn.z)-Math.hypot(b.x-world.spawn.x,b.z-world.spawn.z)||a.id-b.id)
  const result=[],used=new Set()
  for(const record of world.population.npcs.filter(n=>n.species==='dog'||n.species==='cat')) {
    const ordered=[...parks].sort((a,b)=>Number(used.has(a.id))-Number(used.has(b.id)))
    for(const park of ordered) {
      const entry=petParkEntry(world,park,record.species,0)
      if(!entry)continue
      result.push({id:record.id,parkId:park.id,spot:0,pose:{...entry.at(-1),yaw:park.yaw??(park.turn??0)*Math.PI/2}})
      used.add(park.id)
      break
    }
  }
  return result
}

export function petTrip(world,{species,from,to}) {
  const parks=world.pocketParks??[],a=parks.find(p=>p.id===from?.parkId),b=parks.find(p=>p.id===to?.parkId)
  const exit=petParkEntry(world,a,species,from?.spot),entry=petParkEntry(world,b,species,to?.spot)
  if(!exit||!entry)return
  const reverse=[...exit].reverse()
  if(a===b)return [...reverse,...entry.slice(1)]
  const same=a.village!==undefined&&a.village===b.village
  const outside=outdoorRoute(world,reverse.at(-1),entry[0],same,{jaywalk:true})
  if(outside)return [...reverse,...outside.slice(1),...entry.slice(1)]
}
