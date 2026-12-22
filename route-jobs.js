// Pure route computations for the worker. No actor, clock, reservation or
// interaction state is mutated here. Register new serializable jobs here.
import { socialTrip } from './social-routes.js'
import { groundSpawn } from './ground-spawn.js'
import { inspectionPlanner } from './inspection-routes.js'
import { petTrip } from './pet-routes.js'
import { buildingSites } from './addresses.js'
import { buildingEntry,homeExit,outdoorRoute,localWalkRoute,leisurePlanner,workplaceRoute,commandRoute,recoveryRoute } from './navigation.js'

export function routeJobs(world,residents) {
  const people=new Map(residents.map(r=>[r.record.id,r]))
  const sites=new Map([...buildingSites(world)].map(({type,site})=>[type+':'+site.id,site]))
  const leisure=leisurePlanner(world,residents)
  const exits=new Map(),entries=new Map(),transfers=new Map()
  return {
    recoverRoute:data=>recoveryRoute(world,data),
    socialTrip:data=>socialTrip(world,people,data),
    inspectionTour:inspectionPlanner(world,residents),
    petTrip:data=>petTrip(world,data),
    leisureTrip(data) {
      return leisure(data)
    },
    // Generic home-to-furniture approach; used by admissions, but any
    // future temporary routine can ask for the same kind of trip.
    residentTrip({residentId,building,point}) {
      const resident=people.get(residentId),site=sites.get(building)
      if(!resident||!site) return
      if(!exits.has(residentId)) exits.set(residentId,homeExit(resident)??null)
      const entryKey=JSON.stringify([building,point.x,point.y,point.z])
      if(!entries.has(entryKey)) entries.set(entryKey,buildingEntry(site,point)??null)
      const exit=exits.get(residentId),entry=entries.get(entryKey)
      if(!entry) return {route:null,reason:'entry'}
      if(!exit) return
      const start=exit.at(-1),end=entry[0]
      const same=resident.site.village!==undefined&&resident.site.village===site.village
      if(!same&&Math.hypot(resident.site.x-site.x,resident.site.z-site.z)>=160) return
      const outside=outdoorRoute(world,start,end,same)
      if(outside) return {route:[...exit,...outside.slice(1),...entry.slice(1)]}
    },
    buildingTransfer({building,start,end}) {
      const site=sites.get(building)
      if(!site) return
      const key=JSON.stringify([building,start,end])
      if(!transfers.has(key)) transfers.set(key,workplaceRoute(site,start,end)??null)
      return transfers.get(key)
    },
    commandTrip({residentId,start,end,openDoors=[]}) {
      return commandRoute(world,people.get(residentId),start,end,new Set(openDoors))
    },
    unhousedTrip({residentId,start,end,openDoors=[]}) {
      return commandRoute(world,people.get(residentId),start,end,new Set(openDoors))
    },
    unhousedWander({residentId,start,angle,reach,openDoors=[]}) {
      for(let i=0;i<3;i++) {
        const a=angle+i*2.39996
        const end=groundSpawn(world,{origin:{x:start.x+Math.cos(a)*reach,z:start.z+Math.sin(a)*reach}})
        const route=commandRoute(world,people.get(residentId),start,end,new Set(openDoors))
        if(route?.length>1)return route
      }
    },
    outdoor({start,end,sameVillage}) {
      return outdoorRoute(world,start,end,!!sameVillage)
    },
    local({start,end,openDoors=[]}) {
      return localWalkRoute(world,start,end,new Set(openDoors))
    }
  }
}
