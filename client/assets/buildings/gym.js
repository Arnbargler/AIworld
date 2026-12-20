import { assembleModules,compilePlan,sliderParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { exerciseEquipment,dumbbellRack } from './exercise-equipment.js'
import { signText } from './restaurant-kit.js'

const cream=0xf2e3c6,teal=0x397d80, dark=0x304951
const window=(center,width)=>({kind:'window',center,width,style:'ribbon'})
export const gymPlan={
  width:16,depth:12,height:3.65,
  colors:{siding:cream,trim:teal,base:'dark-concrete',frame:dark,
    wood:'steel',floor:0x979a96,plaster:'ivory'},
  walls:[
    {axis:'x',at:6,start:-8,end:8,exterior:true,openings:[
      window(-4.65,4.4),{kind:'sliding',center:0,width:1.9},window(4.65,4.4)]},
    {axis:'x',at:-6,start:-8,end:8,exterior:true,openings:[window(-4.5,4.8),window(.7,3.1)]},
    {axis:'z',at:-8,start:-6,end:6,exterior:true,openings:[window(-3.2,3.1),window(2.6,3.1)]},
    {axis:'z',at:8,start:-6,end:6,exterior:true,openings:[window(.2,3.5)]},
    {axis:'z',at:5.15,start:-6,end:-2.35},
    {axis:'x',at:-2.35,start:5.15,end:8,openings:[{kind:'passage',center:6.55,width:1.35}]}
  ]
}
const row=(name,xs,z,turn=0)=>xs.map((x,i)=>({name,id:name+'-'+(i+1),x,z,turn}))
export const gym=assembleModules([
  {name:'shell'},
  ...row('treadmill',[-6.2,-4.2,-2.2],-3.5),
  ...row('exerciseBike',[-6.2,-4.2,-2.2],.25),
  ...row('squatRack',[.7,3.5],-3.8),
  ...row('weightBench',[1.3,4.2],.2),
  ...row('exerciseMat',[-4.5,3.5],3.65),
  {name:'dumbbellRack',x:7.2,z:.45},
  {name:'bench',id:'changing-bench',x:6.55,z:-5.22,turn:0,options:{width:1.8}},
  ...[-4,0,4].flatMap(x=>[-3.5,.6,4.35].map(z=>({name:'ceilingLight',x,z,options:{height:3.59,width:1.6,light:'cool-light'}}))),
  {name:'ceilingLight',x:6.6,z:-4.25,options:{height:3.59,width:1.2,light:'cool-light'}}
],{shell:compilePlan(gymPlan),...components,...furniture,...exerciseEquipment,dumbbellRack})

// Classic stepped parapet, strong horizontal banding and fluted entrance
// pylons. No texture atlases or imported meshes are required.
gym.box(dark,16.44,.22,12.45,0,3.86,0)
for(const y of [3.02,3.31]) {
  gym.box(teal,16.2,.105,.095,0,y,6.17)
  for(const x of [-8.13,8.13]) gym.box(teal,.095,.105,12.2,x,y,0)
}
gym.box(cream,6.5,.7,.46,0,4.05,6.02)
gym.box(cream,4.7,.55,.52,0,4.48,6.05)
gym.box(teal,4.8,.095,.58,0,4.8,6.05)
gym.box(dark,3.75,.65,.10,0,3.81,6.29)
signText(gym,'GYM',0,3.81,6.36,.075,1,'ivory')
for(const s of [-1,1]) {
  gym.box(cream,.68,3.42,.46,s*1.75,1.78,6.16)
  for(const dx of [-.19,0,.19]) gym.box(teal,.075,2.85,.055,s*1.75+dx,1.78,6.42)
  gym.box(teal,.78,.15,.55,s*1.75,3.52,6.19)
  gym.walls.push({x:s*1.75,z:6.16,hx:.34,hz:.23})
  gym.box('steel',.2,.45,.16,s*1.2,2.25,6.2)
  gym.parts.push({...gym.parts.at(-1),color:'warm-light',scale:[.15,.31,.08],position:[s*1.2,2.25,6.31],lamp:{kind:'porch',aim:[0,-1,.35]}})
}
gym.box(dark,3.05,.15,.68,0,2.81,6.37)
gym.paint('paving',3.7,.04,1.1,0,.035,6.5)
// Four lockers along the changing-room side wall.
for(const z of [-5.45,-4.78,-4.11,-3.44]) {
  gym.box(teal,.42,1.88,.6,7.62,1.0,z)
  gym.box('zinc',.045,.095,.07,7.38,1.12,z+.15)
  for(const p of gym.parts.slice(-2)) p.interior=true
}
gym.walls.push({x:7.62,z:-4.45,hx:.23,hz:1.31})
export const gymDoor=sliderParts(gym.doors[0],dark)
