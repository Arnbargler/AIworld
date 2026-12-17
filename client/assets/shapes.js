// Model parts are plain data. Dimensions and centres are in local metres.
export function part(shape, color, width, height, depth, x, y, z, tilt = 0) {
  return {shape, color, scale:[width,height,depth], position:[x,y,z], tilt}
}

export function branch(color, width, x, y, dx, dy) {
  return part('pole',color,width,Math.hypot(dx,dy),width,
    x+dx/2,y+dy/2,0,-Math.atan2(dx,dy))
}
