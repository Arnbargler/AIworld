import { compilePlan, assembleModules, doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'

const window = (center,width)=>({kind:'window',center,width})
export const pubPlan = {
  width:9,depth:8,height:3.15,
  colors:{siding:'cream-siding',trim:'ivory',frame:'steel',wood:'cedar',
    base:'dark-concrete',floor:'oak',plaster:'plaster'},
  walls:[
    {axis:'x',at:4,start:-4.5,end:1.15,exterior:true,openings:[
      window(-2.6,2.35),{kind:'door',center:0,width:1.6}]},
    {axis:'x',at:4,start:1.15,end:4.5,exterior:true,finish:'buff-brick',openings:[window(2.8,2.25)]},
    {axis:'x',at:-4,start:-4.5,end:1.15,exterior:true},
    {axis:'x',at:-4,start:1.15,end:4.5,exterior:true,finish:'buff-brick'},
    {axis:'z',at:-4.5,start:-4,end:4,exterior:true,openings:[window(1.7,2)]},
    {axis:'z',at:4.5,start:-4,end:4,exterior:true,finish:'buff-brick',openings:[window(1.7,2)]}
  ],
  ceilingLights:[
    {x:-2.5,z:2,height:3.1},{x:2.5,z:2,height:3.1},
    {x:-2.5,z:-2.5,height:3.1},{x:2.5,z:-2.5,height:3.1}
  ]
}

// Walk in between the booths, then reach the staff side via the right aisle.
export const pub = assembleModules([
  {name:'shell'},
  {name:'awning',z:4,options:{width:2.6,depth:1.05,clearance:2.68,finish:'slate-metal'}},
  {name:'serviceCounter',id:'bar-front',x:-.95,z:-1.35,options:{width:5.6,depth:.8,finish:'cedar'}},
  {name:'serviceCounter',id:'bar-back',x:-.95,z:-3.4,options:{width:5.6,depth:.65,finish:'cedar'}},
  {name:'diningBooth',id:'booth-west',x:-2.65,z:1.65},
  {name:'diningBooth',id:'booth-east',x:2.65,z:1.65}
],{...components,...furniture,shell:compilePlan(pubPlan)})

// Raised left volume, lower brick wing and simple dark roof slabs.
pub.box('cream-siding',5.65,.7,8,-1.675,3.5,0)
pub.box('slate-metal',6.02,.21,8.45,-1.68,3.96,0)
pub.box('slate-metal',3.72,.21,8.45,2.825,3.4,0)
pub.box('steel',2.15,.62,.1,-1.55,3.5,4.065)
signText(pub,'PUB',-1.55,3.5,4.14,.075)
export const pubDoor = doorParts(pub.doors[0],pubPlan.colors)
