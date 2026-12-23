import { withHomeDriveway } from './home-driveways.js'
// Compact residential catalogue: generator dimensions and bed placements
// are shared with the model compiler and authoritative simulation.
export const smallHouseSpecs=Object.freeze({
  house5:{X:3.8,Z:3.8,levels:1,style:'deco',siding:'ivory',trim:0x547e79,frame:0x34494b,double:true},
  house6:{X:3.95,Z:3.75,levels:1,style:'cottage',siding:'red-brick',trim:'ivory',frame:'steel',double:false},
  house7:{X:3.7,Z:3.95,levels:1,style:'modern',siding:'sage-siding',trim:'cedar',frame:'steel',double:true},
  house8:{X:4,Z:3.95,levels:2,style:'townhouse',siding:'buff-brick',trim:'ivory',frame:'steel',double:false}
})
export const smallHouseTypes=Object.keys(smallHouseSpecs)
export const smallHouseKey=type=>type.replace('house','houses')
export const smallHouseKeys=smallHouseTypes.map(smallHouseKey)
export const smallLift=.0625,smallRise=3.15
export const smallStair=Object.freeze({center:-2.42,halfWidth:1.32,front:.9,run:2.75,depth:4.36})
export function smallHouseSite(type) {
  const {X,Z}=smallHouseSpecs[type]
  return withHomeDriveway({key:smallHouseKey(type),label:type,halfWidth:X+.44,front:Z+.9,back:Z+.44,
    doorZ:Z,entryX:0,oldRadius:6,footprint:[X+.44,Z+.9,Z+.44]},2.6)
}
export function smallHouseBeds(type) {
  const {X,Z,levels,double}=smallHouseSpecs[type],level=levels-1
  return (double?[-1.45]:level?[.03,2.42]:[-2.7,-.55]).map((x,i)=>({
    id:'bed-'+(i+1),x,z:-Z+1.45,y:smallLift+smallRise*level,level,double
  }))
}
