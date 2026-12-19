import { part } from '../shapes.js'
import { assembleModules, atHeight, compilePlan, doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'

export const burgerWorldPlan = {
  width:14,depth:12,height:3.65,
  colors:{siding:'cream-siding',trim:'red-siding',frame:'steel',wood:'cedar',
    base:'buff-brick',floor:'sandstone',plaster:'ivory'},
  walls:[
    {axis:'x',at:6,start:-7,end:7,exterior:true,openings:[
      {kind:'window',center:-4,width:4.1},{kind:'door',center:0,width:1.8},
      {kind:'window',center:4,width:4.1}]},
    {axis:'x',at:-6,start:-7,end:7,exterior:true,finish:'buff-brick'},
    ...[-7,7].map(at=>({axis:'z',at,start:-6,end:6,exterior:true,openings:[
      {kind:'window',center:3.8,width:3.05}]}))
  ]
}
const sign = {x:7.9,z:8.2}
const apron = components.sidewalk({width:17.4,depth:3})
const lights = [-4,0,4].flatMap(x=>[2.55,-3.15].map(z=>
  ({name:'ceilingLight',x,z,options:{height:3.55,width:1.65}})))

export const burgerWorld = assembleModules([
  {name:'shell'},
  {name:'awning',z:6,options:{width:13.9,depth:1.15,clearance:2.65,finish:'red-siding',lining:'ivory'}},
  {name:'apron',z:7.5},
  {name:'column',...sign,options:{width:.32,depth:.32,height:5.8,finish:'steel'}},
  {name:'foundation',...sign,options:{width:.9,depth:.9,height:.28}},
  ...lights,
  {name:'serviceCounter',id:'order-counter',x:-1.6,z:-1.1,options:{width:9.35}},
  {name:'serviceCounter',id:'cook-counter',x:-1.7,z:-5.27,options:{width:8.9,depth:.7,finish:'zinc'}},
  {name:'serviceCounter',id:'prep-counter',x:-1.5,z:-3.52,options:{width:4.3,depth:.95,finish:'zinc'}},
  ...[-4.82,4.82].flatMap((x,i)=>[1.13,3.65].map((z,j)=>({name:'diningBooth',id:'booth-'+(i*2+j+1),x,z})))
],{
  ...components,...furniture,apron:{...apron,parts:atHeight(apron.parts,.026)},
  shell:compilePlan(burgerWorldPlan)
})

const b = burgerWorld
// A flat parapet and wide red fascia give the restaurant its silhouette.
b.box('slate-metal',14.32,.21,12.29,0,3.87,0)
b.box('red-siding',14.3,.73,.23,0,3.53,6.06)
b.box('yellow',14.3,.065,.25,0,3.21,6.06)
signText(b,'BURGER WORLD',0,3.56,6.205,.083)
b.box('red-siding',14.24,.2,.22,0,3.82,-6)
for (const x of [-7.04,7.04]) b.box('red-siding',.22,.2,12, x,3.82,0)

// The counter separates the queue from the kitchen. A wide opening at
// its right end keeps the prep line reachable from the dining area.
b.paint('porcelain',13.72,.014,4.75,0,.0695,-3.48)
const register = furniture.cashRegister({baseY:1.11})
for (const [i,x] of [-4.5,1.55].entries()) b.add(register,x,-1.07,0,'register-'+(i+1))
for (const x of [-4.2,-1.32,1.56]) {
  for (const side of [-1,1]) b.box('steel',.056,.44,.056,x+side*.92,3.43,-2.08)
  b.box('steel',2.66,.84,.12,x,2.81,-2.08)
  b.box('ivory',2.47,.66,.03,x,2.81,-2.006)
  b.box('red-siding',2.47,.11,.035,x,3.03,-1.986)
  for (let row=0;row<3;row++) {
    b.box('slate-metal',1.53-row*.21,.027,.034,x-.2,2.89-row*.13,-1.985)
    b.box('red-siding',.21,.027,.034,x+.91,2.89-row*.13,-1.985)
  }
}
b.add(furniture.rangeHood({baseY:2.755}),-1.5,-5.39,0,'hood')
const cooktop = furniture.cooktop({baseY:1.1225})
for (const [i,x] of [-3.4,-2.7,-2,-1.3].entries()) b.add(cooktop,x,-5.25,0,'cooktop-'+(i+1))
b.add(furniture.refrigerator(),5.63,-5.34,0,'fridge')

// Both sides of the roadside sign carry the name under a sculpted burger.
b.box('steel',4.45,2.01,.43,sign.x,6.62,sign.z)
b.box('red-siding',4.2,1.77,.49,sign.x,6.62,sign.z)
for (const side of [-1,1]) {
  const z = sign.z+side*.266
  signText(b,'BURGER',sign.x,7.01,z,.092,side)
  signText(b,'WORLD',sign.x,6.34,z,.081,side,'yellow')
  b.box('steel',.43,.17,.3,sign.x,5.48,sign.z+side*.69)
  b.box('warm-light',.35,.055,.23,sign.x,5.57,sign.z+side*.69)
  b.parts.at(-1).lamp = {kind:'sign',aim:[0,1,-side*.31]}
}
b.parts.push(
  part('crown',0xe8a63e,2.98,.85,.84,sign.x,8.12,sign.z),
  part('pole',0x8e502b,2.94,.23,.81,sign.x,7.86,sign.z),
  part('pole',0x73a142,3.05,.09,.84,sign.x,7.72,sign.z),
  part('pole',0xe8a63e,2.75,.21,.8,sign.x,7.57,sign.z)
)

export const burgerWorldDoor = doorParts(b.doors[0],burgerWorldPlan.colors)
