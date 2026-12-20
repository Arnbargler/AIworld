import { apartmentVariantTypes } from './assets/buildings/apartment-specs.js'
import { siteAt, localPoint, siteBlocked, walkingHeight } from './buildings.js'
import { ground, edge } from './ground.js'

export const tick = 1/120
export function player(world) {
  const nearby = new Map()
  for (const prop of world.props) {
    if (!prop.radius) continue
    const key = Math.floor(prop.x/10)*1000 + Math.floor(prop.z/10)
    if (!nearby.has(key)) nearby.set(key, [])
    nearby.get(key).push(prop)
  }
  return {...world.spawn, yaw:0, pitch:-0.13, vy:0, grounded:true, nearby}
}

export function step(p, world, keys, jump, openDoors) {
  const forward = keys.has('KeyW') - keys.has('KeyS')
  const side = keys.has('KeyD') - keys.has('KeyA')
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')
  const distance = (sprint ? 10 : 5)*tick / (Math.hypot(forward,side) || 1)
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
  const bound = n => Math.max(-edge+0.3, Math.min(edge-0.3,n))
  const oldX = p.x, oldZ = p.z
  p.x = bound(p.x + (side*cos-forward*sin)*distance)
  p.z = bound(p.z - (forward*cos+side*sin)*distance)
  const cell = Math.floor(p.x/10)*1000 + Math.floor(p.z/10)
  for (let i=-1; i<=1; i++) for (let j=-1; j<=1; j++) {
    for (const obj of p.nearby.get(cell+i*1000+j) ?? []) {
      // Fence rails run along X. Resolve against the nearest point on the rail.
      const half = obj.halfLength ?? 0
      const cx = Math.max(obj.x-half,Math.min(obj.x+half,p.x))
      const dx = p.x-cx, dz = p.z-obj.z
      const length = Math.hypot(dx,dz)
      if (length < obj.radius+0.3) {
        p.x = bound(cx + dx*(obj.radius+0.3)/length)
        p.z = bound(obj.z + dz*(obj.radius+0.3)/length)
      }
    }
  }
  const site = siteAt(world,p.x,p.z)
  let offset = 0
  if (site) {
    // A jump down a flight can put the feet nearer the stairs overhead.
    // Follow the previous supporting surface until the player lands.
    const support = (p.grounded ? p.y : p.supportY??p.y)-site.y
    const blocked = (x,z)=>{
      const point = localPoint(site,x,z)
      return siteBlocked(site,point.x,point.z,support,openDoors)
    }
    // Resolve axes independently so diagonal movement slides along walls.
    if (blocked(p.x,oldZ)) p.x = oldX
    if (blocked(p.x,p.z)) p.z = oldZ
    const point = localPoint(site,p.x,p.z)
    offset = walkingHeight(site,point.x,point.z,support)
  }
  // Keep shallow lakes walkable and stop at the deep-water contour.
  if (ground(world.heights,p.x,p.z) < world.water - 1.15) {
    p.x = oldX
    p.z = oldZ
  }
  if (jump && p.grounded) {
    p.vy = 6
    p.grounded = false
  }
  const floor = ground(world.heights,p.x,p.z)+offset
  p.supportY = floor
  p.vy -= 16*tick
  p.y += p.vy*tick
  if ((site?.type==='apartments1' || (site?.type==='apartments2'||apartmentVariantTypes.includes(site?.type)) || site?.type==='prison' || site?.type==='mediumHouse1' || site?.type==='hospital') && offset>0 && p.y>floor+1.25) {
    p.y = floor+1.25
    p.vy = Math.min(0,p.vy)
  }
  p.grounded = p.grounded || p.y <= floor
  if (p.grounded) {
    p.y = floor
    p.vy = 0
  }
}
