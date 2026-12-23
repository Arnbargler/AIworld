import { addHomeDriveway } from './home-driveways.js'
import { lowRiseSites } from './low-rise-sites.js'
import { compilePlan, assembleModules, doorParts } from './kit.js'
import { components } from './components.js'

const window = (center,width)=>({kind:'window',center,width})
const passage = center=>({kind:'passage',center,width:1.6})

// Red brick cottage with the gable end facing the street.
export const house4Plan = {
  width:8,depth:8,height:3.15,
  colors:{siding:'red-brick',trim:'ivory',frame:'steel',wood:'cedar',
    base:'dark-concrete',floor:'oak',plaster:'plaster'},
  roof:{rise:1.45,overhang:.38,color:'slate-metal'},
  walls:[
    {axis:'x',at:4,start:-4,end:4,exterior:true,openings:[
      window(-2.4,1.8),{kind:'door',center:.35,width:1.6},window(2.7,1.5)]},
    {axis:'x',at:-4,start:-4,end:4,exterior:true,openings:[window(-1.9,2.1)]},
    ...[-4,4].map(at=>({axis:'z',at,start:-4,end:4,exterior:true,openings:[window(1.65,1.8)]})),
    {axis:'x',at:-.15,start:-4,end:4,openings:[passage(-1.8),passage(1.7)]},
    {axis:'z',at:.25,start:-4,end:-.15},
    {axis:'z',at:1.45,start:2.45,end:4}
  ],
  ceilingLights:[
    {x:-2,z:2,height:3.1},{x:2.5,z:2,height:3.1},
    {x:-2,z:-2,height:3.1},{x:2.15,z:-2,height:3.1,light:'cool-light'}
  ]
}

// Rotate just the existing gable module a quarter turn, not the entrance.
const roof = compilePlan({...house4Plan,slabs:false,walls:[],ceilingLights:[]})
export const house4 = assembleModules([{name:'shell'},{name:'roof',turn:1}],{
  ...components,shell:compilePlan({...house4Plan,roof:undefined}),roof
})
house4.paint('porcelain',3.58,.014,3.5,2.12,.0695,-2.075)
house4.paint('sandstone',2.35,.014,3.55,2.68,.0695,2)
// Compact wall lamp rather than a full entrance canopy.
house4.box('steel',.32,.17,.19,.35,2.94,4.23)
house4.box('warm-light',.26,.04,.15,.35,2.835,4.23)
house4.parts.at(-1).lamp = {kind:'porch'}
export const house4Door = doorParts(house4.doors[0],house4Plan.colors)

addHomeDriveway(house4,lowRiseSites.house4)
