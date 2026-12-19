import { assembleModules, assembly, compilePlan, doorParts } from './kit.js'
import { components } from './components.js'
import { signText } from './restaurant-kit.js'

const window = (center,width)=>({kind:'window',center,width})
export const schoolPlan = {
  width:18,depth:13,height:3.55,
  colors:{siding:'buff-brick',trim:'blue-siding',base:'dark-concrete',frame:'steel',
    wood:'cedar',floor:'sandstone',plaster:'ivory'},
  walls:[
    {axis:'x',at:6.5,start:-9,end:9,exterior:true,openings:[
      window(-5.4,3.8),{kind:'door',center:0,width:1.8},window(5.4,3.8)]},
    {axis:'x',at:-6.5,start:-9,end:9,exterior:true},
    ...[-9,9].map(at=>({axis:'z',at,start:-6.5,end:6.5,exterior:true,
      openings:[window(-3.6,2.8),window(.02,2.25)]})),
    {axis:'x',at:2.1,start:-9,end:9,openings:[-4.8,4.8].map(center=>({kind:'passage',center,width:1.7}))},
    {axis:'z',at:0,start:-6.5,end:2.1}
  ]
}

function desk(width,depth,chair=true) {
  const result = assembly()
  result.box('cedar',width,.08,depth,0,.77,0)
  for (const x of [-width*.39,width*.39]) result.box('steel',.12,.74,depth*.83,x,.37,0)
  result.walls.push({x:0,z:0,hx:width/2,hz:depth/2})
  if (chair) {
    result.box('blue-siding',.42,.45,.42,0,.225,.57)
    result.box('blue-siding',.42,.34,.08,0,.61,.77)
    result.walls.push({x:0,z:.57,hx:.21,hz:.24})
  }
  return result
}

const classrooms = [-1,1].flatMap(s=>[
  {name:'teacherDesk',x:s*2.3,z:-4.66},
  ...[[3.55,-2.7],[6.4,-2.7],[3.55,-.93],[6.4,-.93],[6.4,.84]]
    .map(([x,z])=>({name:'studentDesk',x:s*x,z})),
  ...[-3.8,.3,4.3].map(z=>({name:'ceilingLight',x:s*4.65,z,options:{height:3.45,width:1.75,light:'cool-light'}}))
])

export const school = assembleModules([
  {name:'shell'},
  {name:'awning',z:6.5,options:{width:5.3,depth:1.25,clearance:2.65,finish:'blue-siding'}},
  ...classrooms
],{...components,shell:compilePlan(schoolPlan),studentDesk:desk(1.17,.52),teacherDesk:desk(1.75,.71,false)})

school.box('slate-metal',18.5,.23,13.5,0,3.81,0)
school.box('blue-siding',18.42,.65,.18,0,3.51,6.6)
signText(school,'SCHOOL',0,3.53,6.717,.077)
for (const x of [-4.65,4.65]) {
  school.box('cedar',3.75,1.17,.12,x,1.91,-6.32)
  school.box(0x32604e,3.55,1,.13,x,1.91,-6.25)
  school.box('cedar',3.74,.065,.23,x,1.42,-6.21)
}
export const schoolDoor = doorParts(school.doors[0],schoolPlan.colors)
