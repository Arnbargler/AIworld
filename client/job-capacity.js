import { buildingCategories,buildingCountKeys,usesBuildingCategories,perVillageKey,ruralKey,urbanCount } from './settings.js'
import { lowRiseSites } from './assets/buildings/low-rise-sites.js'
import { jobCapacity,workplaceRoles } from './workplace-shifts.js'

const models=Object.fromEntries(Object.entries(lowRiseSites).map(([type,site])=>[site.key,type]))
models.prisons='prison'

// Generate's requested counts are not a promise that all lots will fit.
// Derive from the same roles used by the authoritative population allocator.
export function requestedJobCapacity(config) {
  const categories=usesBuildingCategories(config)?buildingCategories:
    Object.fromEntries(buildingCountKeys.map(key=>[key,{models:[key]}]))
  const cities=Number(config.cities??0)
  const total={jobs:0,students:0}
  let maxJobs=0,maxStudents=0
  for(const [key,{models:keys}] of Object.entries(categories)) {
    const capacities=keys.map(model=>jobCapacity(workplaceRoles[models[model]]??[]))
    const explicit=config[ruralKey(key)]
    const urban=Number(urbanCount(config,key)??0)*(cities?(config[perVillageKey(key)]?cities:1):0)
    const rural=Number(explicit??(cities?Math.max(0,Number(config[key]??0)-urban):config[key]??0))
    const count=urban+rural
    total.jobs+=count*Math.min(...capacities.map(c=>c.jobs))
    total.students+=count*Math.min(...capacities.map(c=>c.students))
    maxJobs+=count*Math.max(...capacities.map(c=>c.jobs))
    maxStudents+=count*Math.max(...capacities.map(c=>c.students))
  }
  if(maxJobs!==total.jobs) total.maxJobs=maxJobs
  if(maxStudents!==total.students) total.maxStudents=maxStudents
  return total
}
