// Clockwise strip corners. A road's corner miter shifts the end along
// its heading as the strip moves across the road.
export function roadStrip(road,width,offset=0,start=-road.length/2,end=road.length/2) {
  const {x,z,angle,length} = road
  const c = Math.cos(angle), s = Math.sin(angle), half = width/2
  const first = start===-length/2 ? road.startMiter??0 : 0
  const last = end===length/2 ? road.endMiter??0 : 0
  return [[start,-half,first],[start,half,first],[end,half,last],[end,-half,last]]
    .map(([along,across,miter])=>{
      const side = across+offset
      const u = along+side*miter
      return [x+c*u-s*side,z+s*u+c*side]
    })
}
