// Shared authoritative car dimensions. Clearance is in metres around the
// oriented rectangle, not a circle around the middle of the vehicle.
export const carLength=3.6,carWidth=1.65
export const busLength=5.2,busWidth=1.85
// These offsets follow the physical body ends when the shuttle is resized.
export const busDoorAlong=busLength/2-.95,busAxle=busLength/2-1.04
export const vehicleLength=v=>v?.type==='bus'?busLength:carLength
export const vehicleWidth=v=>v?.type==='bus'?busWidth:carWidth
export const roadVehicle=v=>v?.type==='car'||v?.type==='bus'
export function carLocal(car,p){
  const s=Math.sin(car.yaw),c=Math.cos(car.yaw),x=p.x-car.x,z=p.z-car.z
  return {along:-x*s-z*c,side:x*c-z*s}
}
export function carPoint(car,along,side){
  const s=Math.sin(car.yaw),c=Math.cos(car.yaw)
  return {x:car.x-along*s+side*c,y:car.y,z:car.z-along*c-side*s}
}
export function carGap(car,p){
  if(!car||Math.abs(car.y-p.y)>1.5)return Infinity
  const {along,side}=carLocal(car,p)
  return Math.max(Math.abs(along)-vehicleLength(car)/2,Math.abs(side)-vehicleWidth(car)/2)
}
export function carContains(car,p,pad=.3){return carGap(car,p)<=pad}
export function vehicleContains(v,p,otherRadius=1.3){
  return roadVehicle(v)&&Number.isFinite(v.yaw)?
    Math.abs(v.x-p.x)<=vehicleLength(v)/2+1&&Math.abs(v.z-p.z)<=vehicleLength(v)/2+1&&carContains(v,p):
    Math.abs(v.y-p.y)<2&&Math.hypot(v.x-p.x,v.z-p.z)<otherRadius
}

// Intersection interval on a segment, in fractions of its length.
export function carSegment(car,a,b,pad=.3){
  if(Math.min(a.y,b.y)>car.y+1.5||Math.max(a.y,b.y)<car.y-1.5)return null
  const p=carLocal(car,a),q=carLocal(car,b)
  let enter=0,exit=1
  for(const [axis,half] of [['along',vehicleLength(car)/2+pad],['side',vehicleWidth(car)/2+pad]]){
    const d=q[axis]-p[axis]
    if(Math.abs(d)<1e-9){if(Math.abs(p[axis])>half)return null;continue}
    const t0=(-half-p[axis])/d,t1=(half-p[axis])/d
    enter=Math.max(enter,Math.min(t0,t1));exit=Math.min(exit,Math.max(t0,t1))
    if(enter>exit)return null
  }
  return {enter,exit}
}
