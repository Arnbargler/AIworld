// Local +Z faces the road. Reserve the open forecourt as well as the shelter.
export const busStopLot=Object.freeze({
  key:'busStops',label:'bus-stop',halfWidth:3.25,front:2.25,back:2.25,
  doorZ:2.25,entryX:0,frontGap:.8,oldRadius:4.5,footprint:[3.25,2.25,2.25]
})
export const busStopWaitingPoints=Object.freeze(
  [-2,-.65,.65,2].flatMap(x=>[.3,1.4].map(z=>Object.freeze([x,.0625,z])))
)
// The same access length used by the actual frontage path leads to the
// middle of the sidewalk. Pass the real path length, not a guessed setback.
export function busStopBoarding(site,accessLength,sidewalkWidth) {
  const distance=busStopLot.front+accessLength+sidewalkWidth/2
  return {x:site.x+Math.sin(site.yaw)*distance,y:site.y,z:site.z+Math.cos(site.yaw)*distance,yaw:site.yaw}
}
