import { addHomeDriveway } from './home-driveways.js'
import { lowRiseSites } from './low-rise-sites.js'
import { part } from '../shapes.js'
import { compilePlan, assembleModules, doorParts } from './kit.js'
import { components } from './components.js'

const window = (center,width)=>({kind:'window',center,width})
const passage = center=>({kind:'passage',center,width:1.6})

// Sage siding, warm cedar entry and a single roof plane rising toward the rear.
export const house3Plan = {
  width:8,depth:8,height:3.15,
  colors:{siding:'sage-siding',trim:'ivory',frame:'steel',wood:'cedar',
    base:'dark-concrete',floor:'oak',plaster:'plaster'},
  walls:[
    {axis:'x',at:4,start:-4,end:4,exterior:true,openings:[
      window(-2.65,1.65),{kind:'door',center:0,width:1.6},window(2.65,1.65)]},
    {axis:'x',at:-4,start:-4,end:4,exterior:true,openings:[window(-1.85,2.1)]},
    ...[-4,4].map(at=>({axis:'z',at,start:-4,end:4,exterior:true,openings:[window(1.75,1.8)]})),
    {axis:'x',at:0,start:-4,end:4,openings:[passage(-1.8),passage(1.75)]},
    {axis:'z',at:.25,start:-4,end:0},
    {axis:'z',at:1.15,start:2.45,end:4}
  ],
  ceilingLights:[
    {x:-2,z:2,height:3.1},{x:2.5,z:2,height:3.1},
    {x:-2,z:-2,height:3.1},{x:2.2,z:-2,height:3.1,light:'cool-light'}
  ]
}

export const house3 = assembleModules([{name:'shell'}],{...components,shell:compilePlan(house3Plan)})
const {height,width,depth} = house3Plan
const rise=1.35, pitch=Math.atan2(rise,depth), overhang=.35
// Narrow triangular end panels close the two sides; the ceiling remains flat.
for (const x of [-width/2,width/2]) {
  house3.parts.push({...part('shed-gable','sage-siding',depth,rise,.24,x,height,0),yaw:-Math.PI/2})
}
house3.box('sage-siding',width,rise,.24,0,height+rise/2,-depth/2)
house3.parts.push({...part('box','slate-metal',(depth+2*overhang)/Math.cos(pitch),.21,
  width+2*overhang,0,height+rise/2+.12,0,-pitch),yaw:-Math.PI/2})
for (const x of [-1.16,1.16]) house3.box('cedar',.48,3.02,.065,x,1.57,4.155)
house3.box('cedar',2.8,.42,.065,0,2.94,4.155)
house3.paint('porcelain',3.58,.014,3.65,2.12,.0695,-2)
house3.paint('sandstone',2.55,.014,3.55,2.6,.0695,2)

// Compact wall lamp rather than a full entrance canopy.
house3.box('steel',.32,.17,.19,0,2.94,4.23)
house3.box('warm-light',.26,.04,.15,0,2.835,4.23)
house3.parts.at(-1).lamp = {kind:'porch'}
export const house3Door = doorParts(house3.doors[0],house3Plan.colors)

addHomeDriveway(house3,lowRiseSites.house3)
