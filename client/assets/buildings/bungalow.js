import { addHomeDriveway } from './home-driveways.js'
import { bungalowSite } from './low-rise-sites.js'
import { compilePlan, doorParts } from './kit.js'

const windowAt = (center,width)=>({kind:'window',center,width})
const passage = center=>({kind:'passage',center,width:1.6})

// Front faces +Z. Rear bedrooms flank a bathroom off the open great room.
export const bungalowPlan = {
  width:16,depth:12,height:3.25,
  colors:{siding:'sage-siding',trim:'ivory',frame:'steel',wood:'cedar',
    base:'dark-concrete',floor:'oak',plaster:'plaster'},
  roof:{rise:2.2,overhang:.65,color:'slate-metal',chimney:{x:-5.6,z:-1.4}},
  porch:{center:0,width:5.2,depth:2.4},
  ceilingLights:[
    {x:-4,z:2.3,height:3.18},{x:4,z:2.3,height:3.18},
    {x:-4,z:-3.4,height:3.18},{x:4,z:-3.4,height:3.18},
    {x:0,z:-3.4,height:3.18,width:.65,light:'cool-light'}
  ],
  walls:[
    {axis:'x',at:6,start:-8,end:8,exterior:true,openings:[
      windowAt(-5,3.8),{kind:'door',center:0,width:1.6},windowAt(5,3.8)]},
    {axis:'x',at:-6,start:-8,end:8,exterior:true,openings:[
      windowAt(-5,2.8),windowAt(0,1.4),windowAt(5,2.8)]},
    ...[-8,8].map(at=>({axis:'z',at,start:-6,end:6,exterior:true,
      openings:[windowAt(-3.5,2.2),windowAt(2.8,2.8)]})),
    {axis:'x',at:-1,start:-8,end:8,openings:[passage(-4),passage(0),passage(4)]},
    ...[-2,2].map(at=>({axis:'z',at,start:-6,end:-1}))
  ]
}

export const bungalow = compilePlan(bungalowPlan)
export const entry = bungalow.doors[0]
export const frontDoor = doorParts(entry,bungalowPlan.colors)

addHomeDriveway(bungalow,bungalowSite)
