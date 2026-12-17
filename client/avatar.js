// Derive gait from actual movement rather than held keys (walls, water limits).
export function locomotion() {
  let last, phase = 0, forward = 0, side = 0, air = 0
  return (position,grounded,dt) => {
    const {x,y,z,yaw,pitch} = position
    const dx = last ? x-last.x : 0, dz = last ? z-last.z : 0
    const distance = Math.hypot(dx,dz)
    const speed = dt ? Math.min(10,distance/dt) : 0
    const scale = distance ? speed/distance : 0
    const blend = 1-Math.exp(-dt*18)
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    forward += ((-dx*sin-dz*cos)*scale-forward)*blend
    side += ((dx*cos-dz*sin)*scale-side)*blend
    air += ((grounded?0:1)-air)*blend
    phase = (phase+distance*2*Math.PI/(2.25+.16*speed))%(2*Math.PI)
    last = {x,y,z,yaw,pitch,phase,forward,side,air}
    return last
  }
}
