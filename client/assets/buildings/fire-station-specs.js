// Metres. Compact site, one full-size apparatus entrance and a separate
// pedestrian entrance beneath the heritage tower.
export const fireStationSize=Object.freeze({X:6.8,Z:6.5,H:4.75,entryX:4.45,bayX:-3.25,bayWidth:4.4,bayHeight:3.95})
const {X,Z,entryX,bayX,bayWidth}=fireStationSize
export const fireStationLot=Object.freeze({
  halfWidth:7.3,front:10.8,back:6.95,doorZ:Z,oldRadius:15,entryX,frontGap:1,
  driveway:{x:bayX,width:bayWidth+.6},footprint:[7.3,10.8,6.95]
})
