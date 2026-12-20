// Small apartment design dimensions and capacity shared by Generate,
// settlement placement, residential furnishing and the model compiler.
export const apartmentVariants=Object.freeze({
  apartments3:{levels:3,X:7,Z:7,groundHome:true,rooms:2,siding:'red-brick',trim:0xc7ad82,frame:0x55483e,style:'brick'},
  apartments4:{levels:4,X:6.6,Z:6.5,groundHome:true,rooms:1,groundRooms:2,siding:'buff-brick',trim:0xd8e5d0,frame:0x365c59,style:'deco'},
  apartments5:{levels:5,X:6,Z:6.5,groundHome:true,rooms:1,studio:true,siding:'plaster',trim:0xd49a50,frame:0x434e53,style:'modern'},
  apartments6:{levels:7,X:6.5,Z:6.8,groundHome:false,rooms:1,siding:'brown-brick',trim:0xd9d4c4,frame:0x344049,style:'tower'}
})
export const apartmentVariantTypes=Object.keys(apartmentVariants)
export const variantRise=3.5,variantLift=.0625
const unitCache=new Map()
export function variantUnits(type) {
  const spec=apartmentVariants[type]
  if(!spec) return null
  const first=spec.groundHome?0:1
  if(unitCache.has(type)) return unitCache.get(type)
  const units=Object.freeze(Array.from({length:spec.levels-first},(_,i)=>{
    const level=i+first
    return Object.freeze({index:i+1,level,number:(level+1)*100+1,rooms:level===0?(spec.groundRooms??spec.rooms):spec.rooms})
  }))
  unitCache.set(type,units)
  return units
}
export function variantBedCounts(type) {
  const units=variantUnits(type)
  return {singles:units.filter(u=>u.rooms===2).length,doubles:units.length}
}
export const variantSite=type=>{
  const {X,Z}=apartmentVariants[type]
  return {key:type,label:type,halfWidth:X+.45,front:Z+1.4,back:Z+.45,doorZ:Z,
    oldRadius:12,entryX:-X+2,footprint:[X+.45,Z+1.4,Z+.45]}
}
