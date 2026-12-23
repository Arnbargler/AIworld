import { blocksAircraft, landingHeight, localPoint, siteAt, siteBlocked, walkingHeight } from './client/buildings.js'
import { edge, ground } from './client/ground.js'
import { tick,player } from './client/movement.js'
import { flightCeiling } from './client/settings.js'
import { Traffic,carContains } from './traffic.js'
import { groundSpawn } from './ground-spawn.js'

function gyro(world,id) {
  const x=0,z=0
  // Begin at 130 m world elevation. Lift above terrain or a tall building
  // if the highest terrain preset would obstruct the initial aircraft.
  let y=Math.max(130,ground(world.heights,x,z)+5)
  while(y<flightCeiling&&blocksAircraft(world,x,y,z))y+=2
  return {id,type:'gyro',x,z,y,yaw:0,grounded:false,vx:0,vy:0,vz:0,pilot:null,passenger:null}
}

function blocked(p,x,y,z,radius) {
  const cell = Math.floor(x/10)*1000+Math.floor(z/10)
  for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) {
    for (const o of p.nearby.get(cell+i*1000+j) ?? []) {
      const dx = Math.max(0,Math.abs(x-o.x)-(o.halfLength??0))
      if (y<o.y+(o.type==='streetlight' ? 5 : o.size+1) && Math.hypot(dx,z-o.z)<radius+o.radius) return true
    }
  }
  return false
}

function fly(v,world,{p,keys},openDoors) {
  v.yaw = p.yaw
  const forward = keys.has('KeyW')-keys.has('KeyS')
  const side = keys.has('KeyD')-keys.has('KeyA')
  const climb = keys.has('Space')-Number(keys.has('ShiftLeft')||keys.has('ShiftRight'))
  const speed = v.grounded ? 0 : 32/Math.max(1,Math.hypot(forward,side))
  const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw)
  const approach = (a,b)=>a+(b-a)*tick*4
  v.vx = approach(v.vx,speed*(side*cos-forward*sin))
  v.vz = approach(v.vz,-speed*(forward*cos+side*sin))
  v.vy = approach(v.vy,climb*10)
  const bound = n=>Math.max(4-edge,Math.min(edge-4,n))
  const x = bound(v.x+v.vx*tick), z = bound(v.z+v.vz*tick)
  if (!blocked(p,x,v.y,z,1.6) && !blocksAircraft(world,x,v.y,z,openDoors)) {
    v.x = x
    v.z = z
  } else v.vx = v.vz = 0
  const terrain = ground(world.heights,v.x,v.z)
  const floor = landingHeight(world,v.x,v.z,terrain)
  const water = ground(world.levels,v.x,v.z)
  const dry = terrain>water
  const minimum = dry ? floor : water+1
  const next = Math.min(flightCeiling,v.y+v.vy*tick)
  // Resolve ascent as well as descent, including under projecting decks.
  const y = Math.max(minimum,next)
  if (!blocked(p,v.x,y,v.z,1.6) && !blocksAircraft(world,v.x,y,v.z,openDoors)) v.y = y
  v.grounded = dry && v.y===floor
  if (v.grounded) v.vx = v.vz = 0
  if (v.y!==next || v.y===flightCeiling) v.vy = 0
}

// Vehicle types own their motion. Seat assignment and safe exits are shared.
const types = {gyro:{create:gyro,step:fly}}

export class Fleet {
  constructor(world,openDoors=new Set(),trafficNetwork) {
    this.openDoors = openDoors
    this.world = world
    this.nearbyProps=player(world).nearby
    this.vehicles = [types.gyro.create(world,1)]
    this.traffic=new Traffic(trafficNetwork)
    if(this.traffic.car)this.vehicles.push(this.traffic.car)
  }

  startPilot(id,p) {
    const v=this.vehicles[0]
    // If the last player disconnected with an NPC still aboard and no clear
    // exit, preserve the landed aircraft rather than orphaning its passenger.
    if(typeof v.passenger==='string'&&v.grounded)v.pilot=id
    else Object.assign(v,types[v.type].create(this.world,v.id),{pilot:id})
    Object.assign(p,{vehicleId:v.id,yaw:v.yaw,pitch:-.35})
    this.sync(p,v)
  }

  overlaps(x,y,z) {
    const aircraft=this.vehicles[0],car=this.traffic.car
    if(Math.abs(y-aircraft.y)<2&&Math.hypot(x-aircraft.x,z-aircraft.z)<1.3)return true
    // Cheap broad phase before rotating a pedestrian point into car space.
    return !!(car&&Math.abs(x-car.x)<2.5&&Math.abs(z-car.z)<2.5&&carContains(car,{x,y,z}))
  }

  nearby(p) {
    return this.vehicles.find(v=>v.type==='gyro'&&(!v.pilot || !v.passenger) && v.grounded && p.grounded &&
      Math.hypot(v.x-p.x,v.z-p.z)<=5 && Math.abs(v.y-p.y)<4)
  }

  // NPCs can only occupy the passenger seat and never displace a rider.
  boardPassenger(id,member,v) {
    const {p}=member
    if(v?.type!=='gyro'||!v.pilot||v.passenger!=null||!v.grounded||!p.grounded||p.vehicleId||p.seated||p.lying||
      Math.hypot(v.x-p.x,v.z-p.z)>5||Math.abs(v.y-p.y)>=1.5)return false
    v.passenger=id
    p.vehicleId=v.id
    this.sync(p,v)
    return true
  }

  exit(id,member) {
    const {p}=member,v=this.vehicles.find(v=>v.id===p.vehicleId)
    if(!v?.grounded)return false
    const role=v.pilot===id?'pilot':v.passenger===id?'passenger':null
    if(!role)return false
    for(let i=0;i<12;i++) {
      const angle=v.yaw+(role==='pilot'?Math.PI:0)+i*Math.PI/6
      const x=v.x+2.5*Math.cos(angle),z=v.z-2.5*Math.sin(angle)
      let y=ground(this.world.heights,x,z)
      if(y<=ground(this.world.levels,x,z)||blocked({nearby:p.nearby??this.nearbyProps},x,y,z,.4))continue
      const site=siteAt(this.world,x,z)
      if(site) {
        const q=localPoint(site,x,z)
        y+=walkingHeight(site,q.x,q.z,v.y-site.y)
        if(siteBlocked(site,q.x,q.z,y-site.y,this.openDoors,.4))continue
      }
      if(Math.abs(y-v.y)>1.5)continue
      v[role]=null
      Object.assign(p,{x,y,z,vehicleId:null,grounded:true,vy:0,supportY:y})
      member.keys?.clear();member.jump=false
      return true
    }
    return false
  }

  // Explicit sandbox observation may leave the aircraft from anywhere.
  // A departing pilot parks it safely, with its passenger still assigned.
  detachForTeleport(member,members,npcs) {
    const v=this.vehicles.find(v=>v.id===member.p.vehicleId)
    if(!v)return false
    if(v.pilot===member.id) {
      if(!v.grounded) {
        const occupied=[...members.values(),...npcs.values()].map(m=>m.p).filter(Boolean)
        let safe
        try {safe=groundSpawn(this.world,{origin:v,clearance:3.6,separation:5,occupied})}
        catch {return false}
        Object.assign(v,safe,{grounded:true,vx:0,vy:0,vz:0})
      }
      v.pilot=null
      const passenger=members.get(v.passenger)??npcs.get(v.passenger)
      if(passenger)this.sync(passenger.p,v)
    } else if(v.passenger===member.id)v.passenger=null
    else return false
    member.p.vehicleId=null
    return true
  }

  interact(id,member) {
    const {p}=member
    if(p.vehicleId)return this.exit(id,member)
    const seat=this.nearby(p)
    if(!seat)return
    if(seat.pilot)seat.passenger=id
    else seat.pilot=id
    p.vehicleId=seat.id
    this.sync(p,seat)
    member.keys.clear()
    member.jump=false
  }

  sync(p,v) {
    Object.assign(p,{x:v.x,y:v.y,z:v.z,grounded:v.grounded,vy:0})
  }

  advance(members,npcs=new Map()) {
    for (const v of this.vehicles) {
      if(v.type==='car')continue
      const pilot = members.get(v.pilot)
      const passenger = members.get(v.passenger)??npcs.get(v.passenger)
      if (!passenger) v.passenger = null
      if (pilot) {
        types[v.type].step(v,this.world,pilot,this.openDoors)
        this.sync(pilot.p,v)
      } else if (v.pilot) {
        // Return a stranded passenger with the aircraft on pilot disconnect.
        if (!v.grounded) {
          const occupied=[...members.values(),...npcs.values()].map(m=>m.p).filter(Boolean)
          const pose=groundSpawn(this.world,{clearance:3.6,separation:5,occupied})
          Object.assign(v,pose,{grounded:true,vx:0,vy:0,vz:0})
        }
        v.pilot = null
      }
      if (passenger) this.sync(passenger.p,v)
    }
  }
}
