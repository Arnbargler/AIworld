import { addHomeDriveway } from './home-driveways.js'
import { part } from '../shapes.js'
import { compilePlan, assembleModules, doorParts } from './kit.js'
import { components } from './components.js'
import { houseSites } from './low-rise-sites.js'

const windowAt = (center,width)=>({kind:'window',center,width})
const passage = (center,width)=>({kind:'passage',center,width})
const {doorZ:front,entryX} = houseSites.house2

// A combined living room and kitchen spans the front. Two openings off
// that room lead to the bedroom and bathroom at the back.
export const house2Plan = {
  width:7.4,depth:7,height:3.05,
  colors:{siding:'buff-brick',trim:'slate-metal',frame:'steel',wood:'cedar',
    base:'dark-concrete',floor:'oak',plaster:'plaster'},
  walls:[
    {axis:'x',at:front,start:-3.7,end:3.7,exterior:true,openings:[
      {kind:'door',center:entryX,width:1.5},windowAt(1.25,3.2)]},
    {axis:'x',at:-3.5,start:-3.7,end:3.7,exterior:true,openings:[windowAt(-1.55,2.35)]},
    {axis:'z',at:-3.7,start:-3.5,end:3.5,exterior:true,finish:'cream-siding',
      openings:[windowAt(-1.9,1.7),windowAt(1.45,1.5)]},
    {axis:'z',at:3.7,start:-3.5,end:3.5,exterior:true,finish:'cream-siding',
      openings:[windowAt(1.35,1.6)]},
    {axis:'x',at:-.45,start:-3.7,end:3.7,openings:[passage(-1.85,1.5),passage(2.45,1.3)]},
    {axis:'z',at:1.22,start:-3.5,end:-.45}
  ]
}

export const house2 = assembleModules([
  {name:'shell'},
  {name:'awning',x:entryX,z:front,options:{width:2.65,depth:.96,clearance:2.62,finish:'slate-metal'}},
  {name:'ceilingLight',z:1.55,options:{height:3}},
  {name:'ceilingLight',x:-1.5,z:-2,options:{height:3}},
  {name:'ceilingLight',x:2.45,z:-1.9,options:{height:3,width:.68,light:'cool-light'}}
],{...components,shell:compilePlan(house2Plan)})

// Low parapet, projecting fascia and a cedar screen at the entrance.
house2.box('slate-metal',7.9,.21,7.48,0,3.24,0)
for (const side of [-1,1]) {
  house2.box('steel',7.9,.24,.15,0,3.41,side*3.66)
  house2.box('steel',.15,.24,7.2,side*3.875,3.41,0)
}
for (let i=0;i<4;i++) house2.box('cedar',.09,2.67,.14,-3.26+i*.12,1.4,3.65)
house2.parts.push(
  part('box','porcelain',2.34,.014,2.9,2.46,.0695,-1.98),
  part('box','sandstone',2.25,.014,2.5,2.45,.0695,1.08)
)
export const house2Door = doorParts(house2.doors[0],house2Plan.colors)

addHomeDriveway(house2,houseSites.house2)
