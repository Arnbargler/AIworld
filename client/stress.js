import { siteAt } from './buildings.js'
import { scenery } from './assets/models.js'
import { ground } from './ground.js'

// Reproducible visual loads independent of the server's simulation and RNG.
function placements(world,count,seed,origin,range) {
  let state = seed
  const random = ()=>((state = (Math.imul(state,1664525)+1013904223)>>>0)/2**32)
  const result = []
  for (let i=0;i<count*40 && result.length<count;i++) {
    const x = origin.x+(random()*2-1)*range, z = origin.z+(random()*2-1)*range
    if (Math.max(Math.abs(x),Math.abs(z))>490 || Math.hypot(x-origin.x,z-origin.z)<7) continue
    if (siteAt(world,x,z) || world.villages?.some(v=>Math.abs(x-v.x)<v.hx && Math.abs(z-v.z)<v.hz)) continue
    const y = ground(world.heights,x,z)
    if (y>ground(world.levels,x,z)) result.push({x,y,z,angle:random()*Math.PI*2})
  }
  return result
}

export function extraTrees(world,count) {
  const sites = placements(world,count,17,world.spawn,450)
  return scenery(sites.map(site=>({...site,type:'pine',variant:0,radius:1,size:6+site.angle})))
}
