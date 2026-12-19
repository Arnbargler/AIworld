import { part } from '../shapes.js'
import { assembleModules, compilePlan, barParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'

// Design 4: cream and charcoal civic station, high entrance bay and a
// single roof plane falling from left to right. +Z faces the street.
const X=9, Z=5.5, H=3.35, entrance=-6, cellFront=-1.55, cellLeft=4.7
const navy=0x28466b
const colors={siding:'ivory',trim:'slate-metal',frame:'steel',wood:navy,
  base:'dark-concrete',floor:'porcelain',plaster:'plaster'}
const ribbon=(center,width)=>({kind:'window',center,width,style:'ribbon'})
const door=center=>({kind:'door',center,width:1.8})
const wall=(axis,at,start,end,openings=[],exterior=false,finish)=>({axis,at,start,end,openings,exterior,finish})
const cool=(x,z)=>({x,z,height:H-.1,width:1.5,light:'cool-light'})

export const policeStationPlan={
  width:X*2,depth:Z*2,height:H,colors,
  walls:[
    wall('x',Z,-X,-3.7,[door(entrance)],true,'slate-metal'),
    wall('x',Z,-3.7,X,[ribbon(2.7,5.4)],true),
    wall('x',-Z,-X,cellLeft,[ribbon(-5.9,3.6),ribbon(.9,4)],true),
    wall('x',-Z,cellLeft,X,[],true,'slate-metal'),
    wall('z',-X,-Z,Z,[ribbon(-2.9,3.5),ribbon(2.9,3.5)],true,'slate-metal'),
    wall('z',X,-Z,cellFront,[{kind:'window',center:-3.6,width:1.9,style:'security-slit'}],true,'slate-metal'),
    wall('z',X,cellFront,Z,[ribbon(2.4,3.6)],true,'slate-metal'),
    // Reception on the left; staff area and a rear-right holding room.
    wall('z',-2.8,-Z,Z,[door(2.15)]),
    wall('z',cellLeft,-Z,cellFront)
  ],
  ceilingLights:[cool(-6,2.7),cool(-6,-3),cool(.5,2.7),cool(.5,-3),cool(6.8,2.7),cool(6.8,-3.7)]
}

const reception = assembleModules([
  {name:'receptionCounter',id:'counter',options:{width:3.45,finish:'slate-metal'}},
  {name:'computerTerminal',id:'terminal',x:-.8,options:{baseY:1.11}}
],furniture)
const workstation = assembleModules([
  {name:'pedestalDesk',id:'desk'},
  {name:'computerTerminal',id:'terminal',options:{baseY:.8}},
  {name:'officeChair',id:'chair',z:.86}
],furniture)
export const policeStation=assembleModules([
  {name:'shell'},
  {name:'awning',x:entrance,z:Z,options:{width:4.4,depth:1.25,clearance:2.72,finish:'ivory',lining:'ivory'}},
  {name:'reception',id:'reception',x:-5.9,z:-.15,turn:2},
  {name:'waitingBench',id:'waiting-bench',x:-8.35,z:2.9,turn:3},
  {name:'workstation',id:'officer-1',x:1.25,z:2.4},
  {name:'workstation',id:'officer-2',x:5.75,z:2.4}
],{...components,...furniture,shell:compilePlan(policeStationPlan),reception,workstation})

const p=policeStation
// The holding cell uses real solid collision across its fixed bars, and a
// separate synchronized door leaf. The solid jambs meet both side walls.
const cellDoor={x:6.05,z:cellFront,width:1.6,height:2.55,leaf:'barred'}
for (const [a,b] of [[cellLeft,cellDoor.x],[cellDoor.x+cellDoor.width,X]]) {
  for (const piece of barParts({width:b-a,height:H})) {
    const [x,y,z]=piece.position
    p.parts.push({...piece,position:[x+a,y,z+cellFront]})
  }
  p.walls.push({x:(a+b)/2,z:cellFront,hx:(b-a)/2,hz:.055})
}
p.solid('steel',cellDoor.width,H-cellDoor.height,.12,cellDoor.x+cellDoor.width/2,
  (H+cellDoor.height)/2,cellFront)
p.doors.push(cellDoor)
p.add(furniture.backlessBench(),8.23,-3.8,0,'holding-cell-bench')

// Closed shed roof and dark vertical accents at the tall entrance.
const rise=2.05,overhang=.28,pitch=Math.atan2(rise,2*X)
for (const z of [-Z,Z]) p.parts.push(part('shed-gable','slate-metal',2*X,rise,.24,0,H,z))
p.box('slate-metal',.24,rise,2*Z,-X,H+rise/2,0)
p.box('slate-metal',(2*X+2*overhang)/Math.cos(pitch),.24,2*Z+2*overhang,
  0,H+rise/2+.12,0,-pitch)
for (const x of [-8,-4]) p.box('slate-metal',.46,H+rise*(X-x)/(2*X),.18,x,
  (H+rise*(X-x)/(2*X))/2,Z+.17)
p.box(navy,4.05,.85,.16,entrance,3.68,Z+.245)
signText(p,'POLICE',entrance,3.68,Z+.35,.102,1)
p.box('slate-metal',12.3,.43,.14,2.85,.48,Z+.13)

// An asphalt forecourt includes two full-size 3 × 5.4 m painted bays.
// The pedestrian approach across its left side stays clear.
p.landing('asphalt',17.7,.13,5.75,0,-.041,Z+2.875)
for (const x of [1.5,4.5,7.5]) p.paint(0xf5f5f0,.095,.012,5.4,x,.033,8.35)
for (const z of [5.65,11.05]) p.paint(0xf5f5f0,6.095,.012,.095,4.5,.033,z)
// Simple dark blue door leaf with a contrasting inset and metal pull.
// The front entry and staff door share the same dimensions and batch.
const w=p.doors[0].width,h=p.doors[0].height
export const policeStationDoor=[
  part('box',navy,w,h-.07,.11,w/2,(h+.07)/2,0),
  ...[-1,1].flatMap(s=>[
    part('box',0x354f68,w-.28,h-.35,.025,w/2,h/2,s*.064),
    part('box','zinc',.055,.42,.115,w-.17,1.2,s*.1)
  ])
]
