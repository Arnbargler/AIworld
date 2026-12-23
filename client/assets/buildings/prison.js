import { components } from './components.js'
import { assembly, assembleModules, doorParts } from './kit.js'
import { checkpoint, perimeter, slidingGate, watchtower } from './yard-kit.js'

const colors = {siding:'concrete',base:'dark-concrete',frame:'steel',trim:'yellow',
  floor:0xb9b9ae,accent:0xb4462f,light:'cool-light',wood:0x546369,plaster:0xe9e6d9}
export const prisonLift = .065
// Secure yard boundary shared by traffic perception and the authored gate.
export const prisonYard = Object.freeze({halfWidth:16,halfDepth:12,gateZ:11.52,gateHalfWidth:2.5})
export const tower = watchtower(colors,{withCheckpoint:true})
export const guardPost = {name:'guardPost',id:'guard-post',x:6,z:6}
const entrance = slidingGate(prisonYard.gateHalfWidth*2,4,colors)
const enclosure = assembly()
const {halfWidth:X,halfDepth:Z,gateHalfWidth:G}=prisonYard
const panels = [
  ['x',Z,-X,-G],['x',Z,9,X],['x',-Z,-X,X],
  ['z',-X,-Z,Z],['z',X,-Z,Z]
]
for (const [axis,at,start,end] of panels)
  enclosure.add(perimeter({axis,at,start,end},4.5,colors))

const floodlight = assembly()
floodlight.box(colors.frame,.32,6.55,.32,0,3.27,0)
floodlight.box(colors.frame,1.44,.64,.48,0,6.56,0)
floodlight.box(colors.light,1.23,.45,.5,0,6.56,0)
floodlight.parts.at(-1).lamp = {kind:'flood',aim:[1,-.92,1]}

// Paved apron and worn aggregate court with a marked walking lane.
const court = assembly()
court.add(components.sidewalk({width:2*X,height:.19,depth:2*Z,finish:'concrete'}))
court.landing(0x797e78,5,.04,10,0,-.018,9)
for (const s of [-1,1]) {
  court.add(components.marking({width:18,finish:0xdad1aa}),s*12.5,0,1)
  court.add(components.marking({width:25,finish:0xdad1aa}),0,s*9)
  for (let j=0;j<4;j++) court.paint(colors.trim,.12,.018,.9,s*2.13,.01,5.5+j*1.6)
}

export const yardModules = {...components,gate:entrance.gate,checkpoint:checkpoint(colors),tower:watchtower(colors),guardPost:tower,enclosure,court,floodlight}
export const prisonPlan = [
  {name:'gate',z:prisonYard.gateZ},
  guardPost,
  {name:'enclosure'},
  {name:'court'},
  ...[-11,11].map(x=>({name:'barrier',x,z:13.5})),
  ...[-15.75,15.75].flatMap(x=>[-11.75,11.75].map(z=>({
    name:'floodlight',x,z,turn:x<0 ? (z<0?0:1) : (z<0?3:2)
  })))
]
export const prison = assembleModules(prisonPlan,yardModules)
export const gateLeaf = entrance.leaf
export const checkpointDoor = doorParts(tower.doors[0],colors)
