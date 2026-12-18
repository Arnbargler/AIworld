import { Fleet } from './vehicles.js'
import { generate } from './world.js'
import { ground, edge } from './client/ground.js'
import { player, step } from './client/movement.js'

const codes = new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space'])

export class Island {
  members = new Map()
  revision = 0
  nextId = 1

  get host() { return this.members.keys().next().value }

  build(seed,config) {
    const world = generate(seed,config)
    this.walkerStart = performance.now()
    this.world = world
    this.fleet = new Fleet(world)
    this.revision++
    this.json = JSON.stringify({...world,revision:this.revision})
    const ids = [...this.members.keys()]
    this.members.clear()
    for (const id of ids) this.spawn(id)
  }

  join() {
    const id = this.nextId++
    if (this.world) this.spawn(id)
    else this.members.set(id,{})
    return id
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
          const y = ground(this.world.heights,x,z)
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
    if (this.world && msg.type==='interact') return this.fleet.interact(id,member)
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
        step(m.p,this.world,m.keys,m.jump)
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
      players.push({id,x,y,z,yaw,pitch,grounded,vehicleId:p.vehicleId??null,boardAs})
    }
    return {revision:this.revision,host:this.host,players,
      ...(this.world?.walkers.length && {walkerTime:(performance.now()-this.walkerStart)/1000}),
      ...(this.fleet && {vehicles:this.fleet.vehicles})}
  }
}
