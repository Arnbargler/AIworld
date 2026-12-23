// Shared parking geometry and site placement, in metres.
const perSide=3,bayWidth=2.5,depth=4.8,walkWidth=2.8,front=14.7,back=9.5
const width=perSide*bayWidth,offset=(walkWidth+width)/2,start=front-depth
export const churchParking=Object.freeze({
  perSide,bayWidth,depth,walkWidth,width,offset,start,centerZ:front-depth/2,walkStart:9.1
})
export const churchLot=Object.freeze({
  halfWidth:9.2,front,back,doorZ:9,oldRadius:19,entryX:0,frontGap:1,
  driveways:[{x:-offset,width},{x:offset,width}],footprint:[9.2,front,back]
})
