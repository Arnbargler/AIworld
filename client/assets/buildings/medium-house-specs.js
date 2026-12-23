import { withHomeDriveway } from './home-driveways.js'
// Shared generator metadata and authored bedroom placements for the new
// medium-house catalogue. Every bed is instantiated by residential-beds.
export const mediumHouseSpecs=Object.freeze({
  mediumHouse3:{X:6.2,Z:4.8,levels:1,style:'cottage',siding:'buff-brick',trim:'ivory',frame:'steel',wood:'cedar',double:true},
  mediumHouse4:{X:5.5,Z:4.6,levels:2,style:'deco',siding:'ivory',trim:0x597a75,frame:0x34494b,wood:'cedar',double:true},
  mediumHouse5:{X:6.8,Z:5,levels:1,style:'modern',siding:'blue-siding',trim:'zinc',frame:'steel',wood:'oak',double:false},
  mediumHouse6:{X:5.2,Z:4.7,levels:2,style:'brick',siding:'red-brick',trim:'ivory',frame:'steel',wood:'cedar',double:false}
})
export const mediumHouseTypes=Object.keys(mediumHouseSpecs)
export const mediumHouseKey=type=>type.replace('House','Houses')
export const mediumHouseKeys=mediumHouseTypes.map(mediumHouseKey)
export const mediumLift=.0625,mediumRise=3.2
export const mediumStair=Object.freeze({halfWidth:1.55,run:2.85,depth:4.5,front:.65})
export function mediumRooms(type) {
  const {X,Z,levels,double}=mediumHouseSpecs[type]
  if(levels===1) {
    const edges=double?[-X,-1.3,1.55,X]:[-X,-2.1,2.1,X]
    return edges.slice(0,-1).map((left,i)=>({left,right:edges[i+1],level:0,
      kind:double?['double','bath','single'][i]:'single'}))
  }
  const left=-X+1.9+mediumStair.halfWidth,split=double?left+(X-left)*.58:(left+X)/2
  return [
    {left,right:split,level:0,kind:'bath'},
    ...(double?[]:[{left:split,right:X,level:0,kind:'single'}]),
    {left,right:split,level:1,kind:double?'double':'single'},
    {left:split,right:X,level:1,kind:'single'}
  ]
}
export function mediumHouseSite(type) {
  const {X,Z}=mediumHouseSpecs[type],key=mediumHouseKey(type)
  return withHomeDriveway({key,label:'medium-house-'+type.slice(-1),halfWidth:X+.55,front:Z+1.15,back:Z+.55,
    doorZ:Z,oldRadius:12,entryX:0,footprint:[X+.55,Z+1.15,Z+.55]},type==='mediumHouse4'||type==='mediumHouse6'?-3.5:3.5)
}
