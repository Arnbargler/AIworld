import { ground, edge } from './ground.js'

export const tick = 1/120
export function player(world) {
  const nearby = new Map()
  for (const prop of world.props) {
    const key = Math.floor(prop.x/10)*1000 + Math.floor(prop.z/10)
    if (!nearby.has(key)) nearby.set(key, [])
    nearby.get(key).push(prop)
  }
  return {...world.spawn, yaw:0, pitch:-0.13, vy:0, grounded:true, nearby}
}

export function step(p, world, keys, jump) {
  const forward = keys.has('KeyW') - keys.has('KeyS')
  const side = keys.has('KeyD') - keys.has('KeyA')
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')
  const distance = (sprint ? 10 : 5)*tick / (Math.hypot(forward,side) || 1)
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
  const bound = n => Math.max(-edge+0.3, Math.min(edge-0.3,n))
  p.x = bound(p.x + (side*cos-forward*sin)*distance)
  p.z = bound(p.z - (forward*cos+side*sin)*distance)
  const cell = Math.floor(p.x/10)*1000 + Math.floor(p.z/10)
  for (let i=-1; i<=1; i++) for (let j=-1; j<=1; j++) {
    for (const obj of p.nearby.get(cell+i*1000+j) ?? []) {
      const dx = p.x-obj.x, dz = p.z-obj.z
      const length = Math.hypot(dx,dz)
      if (length < obj.radius+0.3) {
        p.x = bound(obj.x + dx*(obj.radius+0.3)/length)
        p.z = bound(obj.z + dz*(obj.radius+0.3)/length)
      }
    }
  }
  if (jump && p.grounded) {
    p.vy = 6
    p.grounded = false
  }
  const floor = ground(world.heights,p.x,p.z)
  p.vy -= 16*tick
  p.y += p.vy*tick
  p.grounded = p.grounded || p.y <= floor
  if (p.grounded) {
    p.y = floor
    p.vy = 0
  }
}
