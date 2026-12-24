// Static world preparation: pure, deterministic data, no live session state.
// Used by the generation worker (and synchronous test fixtures).
import { generate } from './world.js'
import { residentHomes } from './resident-homes.js'
import { planResidentRoutines } from './navigation.js'
import { prepareInteriorPlans } from './client/assets/buildings/interior-plan.js'
import { hospitalAdmissions } from './npc-admissions.js'
import { unhousedPlans,shelterBeds } from './npc-unhoused.js'
import { buildTrafficNetwork } from './traffic-network.js'
import { prepareBusService } from './client/bus-routes.js'
import { petParkPlans } from './pet-routes.js'

export function prepareIsland(seed,config,workplaceRoles,revision,progress=()=>{},manual) {
  progress('terrain')
  const world=generate(seed,config,workplaceRoles,manual)
  const trafficNetwork=buildTrafficNetwork(world.villages,new Set(world.busStops.map(s=>s.village)))
  world.busService=prepareBusService(trafficNetwork,world)
  progress('routes')
  const residents=residentHomes(world),plans=[...planResidentRoutines(world,residents),...unhousedPlans(world)]
  world.shelterBedCapacity=shelterBeds(world).length
  world.hospitalBedCapacity=hospitalAdmissions(world,residents).capacity
  world.npcActive=plans.map(plan=>({id:plan.id,activity:plan.activity,homeAddress:plan.homeAddress,
    destinationAddress:plan.destinationAddress,role:plan.role,...(plan.shift?{shift:plan.shift}:{})}))
  if(plans.length) world.npcFocus=plans[0]
  const pets=petParkPlans(world)
  world.petActive=pets.map(p=>p.id)
  const active=new Set([...plans.map(p=>p.id),...world.petActive])
  world.spawnNpcs=world.spawnNpcs.filter(n=>!active.has(n.npcId))
  world.interiorPlans=prepareInteriorPlans(world)
  progress('packaging')
  return {world,residents,plans,pets,trafficNetwork,revision,json:JSON.stringify({...world,revision})}
}
