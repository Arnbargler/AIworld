import { groundSpawn } from '../ground-spawn.js'

// Walking/interaction tests explicitly arrange a grounded player rather
// than relying on the obsolete spawn clearing. Aircraft tests exercise the
// real aerial spawn separately.
export function joinGround(island) {
  const id=island.join(),p=island.members.get(id)?.p
  if(p?.vehicleId) {
    const v=island.fleet.vehicles.find(v=>v.id===p.vehicleId)
    Object.assign(p,island.world.spawn,{vehicleId:null,grounded:true,vy:0,yaw:0,pitch:-.13})
    v.pilot=null
  }
  return id
}

export function parkAircraft(island,pilot,{x=0,z=0}={}) {
  const pose=groundSpawn(island.world,{origin:{x,z},clearance:5})
  const v=island.fleet.vehicles[0]
  Object.assign(v,pose,{grounded:true,vx:0,vy:0,vz:0,yaw:0,pilot,passenger:null})
  if(pilot) {
    const p=island.members.get(pilot).p
    Object.assign(p,pose,{vehicleId:v.id,grounded:true,yaw:0,pitch:0,vy:0})
  }
  return v
}
