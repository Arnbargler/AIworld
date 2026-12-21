// Shared layout, footprint and staffing data; no rendering dependencies.
export const restaurantSpecs=Object.freeze({
  fastFood2:{name:'Taco Town',X:6.25,Z:5.9,H:3.5,counterZ:-1.15,style:'cantina',
    siding:'buff-brick',trim:0x318779,accent:0xe9b34e,seat:0x318779},
  fastFood3:{name:'Fry Stop',X:8,Z:6.25,H:3.65,counterZ:-1.2,style:'diner',
    siding:'ivory',trim:0x356b91,accent:0xe36548,seat:0x356b91},
  familyRestaurant1:{name:'Maple Room',X:9,Z:7.2,H:3.85,counterZ:-2.65,style:'deco',family:true,
    siding:'red-brick',trim:0x264d47,accent:0xd8b468,seat:0x426d60},
  familyRestaurant2:{name:'The Lantern',X:10,Z:8,H:4.05,counterZ:-3.65,style:'lodge',family:true,
    siding:'sage-siding',trim:'cedar',accent:0xe3b46b,seat:0x813c39},
  convenienceStore:{name:'24/7',X:7,Z:4.5,H:3.65,retail:true,
    site:{halfWidth:7.9,front:11.4,back:4.85,doorZ:4.74,oldRadius:16,
      footprint:[7.9,11.4,4.85],driveways:[{x:-3.65,width:5.1},{x:3.65,width:5.1}]}}
})
export const restaurantTypes=Object.keys(restaurantSpecs)
// Restaurants is the generator category; only dining variants serve meals.
export const diningRestaurantTypes=restaurantTypes.filter(type=>!restaurantSpecs[type].retail)
export const restaurantRoles=type=>restaurantSpecs[type].family?
  [{role:'Cook',capacity:2},{role:'Server',capacity:3}]:
  [{role:'Counter worker',capacity:1},{role:'Cook',capacity:1}]
export function restaurantSite(type) {
  const {X,Z,site}=restaurantSpecs[type]
  return {key:type,label:type,halfWidth:X+.5,front:Z+1.4,back:Z+.5,
    doorZ:Z,entryX:0,oldRadius:12,footprint:[X+.5,Z+1.4,Z+.5],...site}
}
export function restaurantTables(type) {
  const {X,Z,family}=restaurantSpecs[type]
  const xs=family?(X>=10?[-6,0,6]:[-4.5,4.5]):[-X+1.85,X-1.85]
  const zs=family?(X>=10?[.05,4.45]:[.55,4.35]):[1.25,Z-1.7]
  return xs.flatMap(x=>zs.map(z=>({x,z})))
}
