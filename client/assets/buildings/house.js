import { addHomeDriveway } from './home-driveways.js'
import { lowRiseSites } from './low-rise-sites.js'
import { part } from '../shapes.js'
import { compilePlan, doorParts, assembleModules } from './kit.js'
import { components } from './components.js'

const windowAt = (center,width)=>({kind:'window',center,width})
const passage = center=>({kind:'passage',center,width:1.6})

// Front faces +Z. A short partition separates the kitchen from the main
// room. Both rear rooms open directly onto the main living space.
export const housePlan = {
  width:8,depth:8,height:3.15,
  colors:{siding:'blue-siding',trim:'ivory',frame:'steel',wood:'cedar',
    base:'dark-concrete',floor:'oak',plaster:'plaster'},
  roof:{rise:1.55,overhang:.44,color:'slate-metal'},
  walls:[
    {axis:'x',at:4,start:-4,end:4,exterior:true,openings:[
      windowAt(-2.45,2.2),{kind:'door',center:0,width:1.6},windowAt(2.55,1.8)]},
    {axis:'x',at:-4,start:-4,end:4,exterior:true,openings:[windowAt(-1.5,2.4)]},
    {axis:'z',at:-4,start:-4,end:4,exterior:true,openings:[windowAt(1.9,2.2)]},
    {axis:'z',at:4,start:-4,end:4,exterior:true,openings:[windowAt(1.9,1.8)]},
    {axis:'x',at:0,start:-4,end:4,openings:[passage(-1.7),passage(1.55)]},
    {axis:'z',at:.45,start:-4,end:0},
    {axis:'z',at:1.45,start:2.45,end:4}
  ],
  modules:[
    {name:'awning',z:4,options:{width:2.45,depth:1.05,clearance:2.68}},
    {name:'ceilingLight',x:-1.5,z:2,options:{height:3.1}},
    {name:'ceilingLight',x:-2,z:-2,options:{height:3.1}},
    {name:'ceilingLight',x:2.7,z:2,options:{height:3.1}},
    {name:'ceilingLight',x:2.2,z:-2,options:{height:3.1,light:'cool-light'}}
  ]
}

export const house = assembleModules([{name:'shell'},...housePlan.modules],
  {...components,shell:compilePlan(housePlan)})
house.parts.push(part('box','porcelain',3.4,.014,3.8,2.2,.0695,-2),
  part('box','sandstone',2.4,.014,3.8,2.68,.0695,2))
export const houseDoor = doorParts(house.doors[0],housePlan.colors)

addHomeDriveway(house,lowRiseSites.house)
