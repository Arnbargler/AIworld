import { nearbyDoor, localPoint, doorHit, doorElevation, siteAt, siteBlocked, walkingHeight } from './client/buildings.js'
import { Fleet } from './vehicles.js'
import { generate } from './world.js'
import { ground, edge } from './client/ground.js'
import { player, step } from './client/movement.js'
import { daySeconds } from './client/day-cycle.js'

const codes = new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space'])

export class Island {
  members = new Map()
  revision = 0
  openDoors = new Set()
  nextId = 1
  clockElapsed = 0
  clockStarted = null

  constructor(now=()=>performance.now()) {
    this.now = now
  }

  worldTime() {
    const running = this.clockStarted===null ? 0 : this.now()-this.clockStarted
    return daySeconds+(this.clockElapsed+running)/1000
  }

  get host() { return this.members.keys().next().value }

  build(seed,config) {
    const world = generate(seed,config)
    this.clockElapsed = 0
    this.clockStarted = this.members.size ? this.now() : null
    this.openDoors.clear()
    this.world = world
    this.fleet = new Fleet(world,this.openDoors)
    this.revision++
    this.json = JSON.stringify({...world,revision:this.revision})
    const ids = [...this.members.keys()]
    this.members.clear()
    for (const id of ids) this.spawn(id)
  }

  join() {
    const id = this.nextId++
    if (this.world) {
      if (!this.members.size) this.clockStarted = this.now()
      this.spawn(id)
    }
    else this.members.set(id,{})
    return id
  }

  leave(id) {
    if (!this.members.delete(id) || this.members.size || this.clockStarted===null) return
    this.clockElapsed += this.now()-this.clockStarted
    this.clockStarted = null
  }

  spawn(id) {
    const p = player(this.world)
    const others = [...this.members.values()].map(m=>m.p)
    const anchor = others[0]
    if (anchor) {
      // Search outward from the host's line of sight. Fall back to the
      // original clearing if the host is on a cliff or in dense scenery.
      outer: for (const base of [anchor,p]) {
        for (const radius of [4,6,8]) for (let i=0;i<16;i++) {
          const angle = base.yaw + (i%2 ? 1 : -1)*Math.ceil(i/2)*Math.PI/8
          const x = base.x-Math.sin(angle)*radius, z = base.z-Math.cos(angle)*radius
          if (Math.max(Math.abs(x),Math.abs(z))>edge-1) continue
          let y = ground(this.world.heights,x,z)
          const site = siteAt(this.world,x,z)
          if (site) {
            const point = localPoint(site,x,z)
            y += walkingHeight(site,point.x,point.z,base.y-site.y)
            if (siteBlocked(site,point.x,point.z,y-site.y,this.openDoors)) continue
          }
          if (y<=ground(this.world.levels,x,z) || Math.abs(y-base.y)>2) continue
          if (this.fleet.overlaps(x,y,z)) continue
          if (others.some(o=>Math.hypot(o.x-x,o.z-z)<1.5)) continue
          if (this.world.props.some(o=>o.radius && Math.hypot(o.x-x,o.z-z)<o.radius+(o.halfLength??0)+.6)) continue
          Object.assign(p,{x,y,z,yaw:angle+Math.PI,pitch:Math.atan2(base.y-y,radius)-.12})
          break outer
        }
      }
    }
    this.members.set(id,{p,keys:new Set(),jump:false,age:0})
  }

  command(id,msg) {
    const member = this.members.get(id)
    if (!member || msg?.revision!==this.revision) return
    if (msg.type==='generate') {
      if (id!==this.host || typeof msg.seed!=='string' || !msg.seed.trim() ||
        msg.seed.length>64 || !msg.config || typeof msg.config!=='object') return
      this.build(msg.seed.trim(),msg.config)
      return
    }
    if (this.world && msg.type==='interact') {
      const target = nearbyDoor(this.world,member.p)
      if (!target) return this.fleet.interact(id,member)
      const {site,door} = target
      const opening = !this.openDoors.has(target.id)
      for (const {p} of this.members.values()) {
        if (p.vehicleId || Math.abs(p.y-site.y-doorElevation(door))>1.3) continue
        const point = localPoint(site,p.x,p.z)
        if (doorHit(point.x,point.z,opening,.3,door)) return
      }
      if (opening) this.openDoors.add(target.id)
      else this.openDoors.delete(target.id)
      return
    }
    if (!this.world || msg.type!=='input' || !Number.isFinite(msg.yaw) || !Number.isFinite(msg.pitch)
      || !Array.isArray(msg.keys) || msg.keys.length>codes.size || !msg.keys.every(k=>codes.has(k))) return
    member.keys = new Set(msg.keys)
    member.jump ||= msg.jump===true
    member.p.yaw = msg.yaw%(2*Math.PI)
    member.p.pitch = Math.max(-1.54,Math.min(1.54,msg.pitch))
    member.age = 0
  }

  advance() {
    if (!this.world) return
    for (const m of this.members.values()) {
      if (++m.age>60) m.keys.clear()
      if (!m.p.vehicleId) {
        const {x,z} = m.p
        step(m.p,this.world,m.keys,m.jump,this.openDoors)
        if (this.fleet.overlaps(m.p.x,m.p.y,m.p.z) && !this.fleet.overlaps(x,m.p.y,z)) {
          Object.assign(m.p,{x,z})
          if (m.p.grounded) m.p.y = ground(this.world.heights,x,z)
        }
      }
      m.jump = false
    }
    this.fleet.advance(this.members)
  }

  snapshot() {
    const players = []
    for (const [id,{p}] of this.members) {
      if (!p) continue
      const {x,y,z,yaw,pitch,grounded} = p
      const nearby = !p.vehicleId && this.fleet.nearby(p)
      const boardAs = nearby ? (nearby.pilot ? 'passenger' : 'pilot') : null
      const site = nearbyDoor(this.world,p)
      const door = site && (this.openDoors.has(site.id) ? 'Close' : 'Open')
      players.push({id,door,fixture:site?.door.label,x,y,z,yaw,pitch,grounded,vehicleId:p.vehicleId??null,boardAs})
    }
    return {revision:this.revision,host:this.host,players,
      ...(this.world && {worldTime:Number(this.worldTime().toFixed(3))}),
      ...((this.world?.houses.length || this.world?.houses2?.length || this.world?.houses3?.length || this.world?.houses4?.length || this.world?.mediumHouses1?.length || this.world?.burgerWorlds?.length || this.world?.pubs?.length || this.world?.schools?.length || this.world?.hospitals?.length || this.world?.policeStations?.length || this.world?.furnitureStores?.length || this.world?.prisons.length || this.world?.bungalows.length || this.world?.apartments.length) && {openDoors:[...this.openDoors]}),
      ...(this.fleet && {vehicles:this.fleet.vehicles})}
  }
}
