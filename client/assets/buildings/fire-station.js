import { part } from '../shapes.js'
import { assembleModules,assembly,compilePlan,doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'
import { fireStationSize as size,fireStationLot as lot } from './fire-station-specs.js'

const {X,Z,H,entryX,bayX,bayWidth,bayHeight}=size
const red=0x8d3027,cream='limestone',dark='slate-metal',brick='red-brick'
const colors={siding:brick,trim:cream,frame:'steel',wood:red,base:'dark-concrete',floor:'concrete',plaster:'ivory'}
const window=(center,width=1.4)=>({kind:'window',center,width,style:'double-hung'})
const wall=(axis,at,start,end,openings=[],exterior=true)=>({axis,at,start,end,openings,exterior})
export const fireStationPlan={
  width:X*2,depth:Z*2,height:H,colors,
  walls:[
    // Door zero stays the ordinary pedestrian entrance for NPC routes.
    wall('x',Z,.35,X,[{kind:'door',center:entryX,width:1.65}]),
    wall('x',Z,-X,.35,[{kind:'rollup',center:bayX,width:bayWidth,height:bayHeight}]),
    wall('x',-Z,-X,X,[window(-4.8),window(-1.55),window(2.05),window(5.1)]),
    wall('z',-X,-Z,Z,[window(-4.4),window(0),window(4.2)]),
    wall('z',X,-Z,Z,[window(-4.4),window(0),window(4.2)]),
    wall('z',.35,-Z,Z,[{kind:'passage',center:3.65,width:2.1}],false),
    // A rear rest room behind the duty room, with an open connecting aisle.
    wall('x',-2.4,.35,X,[{kind:'passage',center:3.65,width:1.65}],false)
  ],
  ceilingLights:[-4.6,-1.8,3.6].flatMap(x=>[-4.65,.1,4.7].map(z=>({x,z,height:H-.12,width:1.45,light:'warm-light'})))
}
const desk=assembleModules([
  {name:'desk',id:'desk',options:{width:1.7,depth:.7}},
  {name:'computerTerminal',id:'terminal',options:{baseY:.81}},
  {name:'officeChair',id:'chair',z:.86}
],furniture)
export const fireStation=assembleModules([
  {name:'shell'},
  {name:'dispatch',id:'dispatch',x:2,z:1.4},
  {name:'waitingBench',id:'crew-bench',x:6.05,z:4.35,turn:1},
  {name:'roundTable',id:'crew-table',x:3.6,z:-.68,options:{width:1.25,depth:1.25}},
  {name:'diningChair',id:'crew-chair',x:3.6,z:.43},
  {name:'domesticBed2',id:'bunk-1',x:1.7,z:-4.96},
  {name:'domesticBed2',id:'bunk-2',x:5.6,z:-4.96},
  {name:'refrigerator',id:'crew-fridge',x:1,z:-.65,turn:1},
  {name:'cooktop',id:'crew-cooktop',x:5.9,z:-1.55,turn:3,options:{baseY:.9}}
],{...components,...furniture,shell:compilePlan(fireStationPlan),dispatch:desk})

const p=fireStation
// Shared cooktop sits on a fitted galley cabinet, not the floor.
p.box('oak',.66,.86,.9,5.9,.43,-1.55)
p.box('dark-concrete',.71,.05,.95,5.9,.875,-1.55)
p.walls.push({x:5.9,z:-1.55,hx:.355,hz:.475})
for(const piece of p.parts.slice(-2))piece.interior=true
// Continuous limestone plinth, cornice and simple brick pilasters.
p.solid(dark,2*X+.28,.2,2*Z+.28,0,H+.15,0)
for(const s of [-1,1]) {
  p.box(cream,.34,.23,2*Z+.46,s*(X+.1),H+.38,0)
  p.box(brick,.28,.48,2*Z+.26,s*X,H+.74,0)
  p.box(cream,.39,.16,2*Z+.38,s*X,H+.99,0)
}
p.box(cream,2*X+.34,.23,.34,0,H+.38,-Z-.1)
p.box(brick,2*X,.48,.28,0,H+.74,-Z)
p.box(cream,2*X+.4,.16,.39,0,H+.99,-Z)
p.box(brick,7.05,.48,.30,-3.30,H+.74,Z)
p.box(cream,7.2,.18,.42,-3.30,H+1.04,Z+.04)
for(const x of [-6.55,.12]){
  p.box(brick,.48,H,.32,x,H/2,Z+.07)
  p.box(cream,.55,.25,.4,x,.23,Z+.09)
  p.box(cream,.6,.22,.42,x,H-.1,Z+.09)
}
// Shallow segmented stone arch surrounds the full-height roll-up opening.
for(let i=0;i<11;i++){
  const t=(i+.5)*Math.PI/11,rx=bayWidth/2+.16,ry=.58
  p.parts.push(part('box',cream,2*rx*Math.sin(Math.PI/22)+.018,.21,.26,
    bayX+rx*Math.cos(t),bayHeight+.11+ry*Math.sin(t),Z+.16,
    Math.atan2(ry*Math.cos(t),-rx*Math.sin(t))))
}
p.box(cream,4.1,.59,.29,bayX,H+.31,Z+.18)
signText(p,'FIRE HALL',bayX,H+.31,Z+.346,.086,1,red)
// A clear concrete vehicle apron with a separate pedestrian strip.
const apronDepth=lot.front-Z
p.landing('paving',bayWidth+.6,.06,apronDepth,bayX,0,Z+apronDepth/2)
p.landing('paving',2.35,.06,apronDepth,entryX,0,Z+apronDepth/2)
// Clock tower rises well above the single-storey hall. The ground storey
// remains part of the occupied hall; upper tower is solid decorative mass.
const tx=entryX,tz=Z-1.9,tw=4.35,td=4.05
p.solid(brick,tw,7.1,td,tx,H+3.55,tz)
for(const y of [H+.25,8.25,11.85]){
  p.box(cream,tw+.25,.27,td+.25,tx,y,tz)
}
for(const x of [tx-tw/2+.18,tx+tw/2-.18]){
  p.box(cream,.34,.4,.23,x,8.65,tz+td/2+.04)
  p.box(cream,.34,.4,.23,x,11.48,tz+td/2+.04)
}
p.solid(brick,tw,2.2,td,tx,12.95,tz)
for(const [turn,side] of [[0,td/2],[1,tw/2],[2,td/2],[3,tw/2]]){
  const c=Math.cos(turn*Math.PI/2),s=Math.sin(turn*Math.PI/2)
  const face=(x,y,d)=>[tx+c*x+s*(side+d),y,tz-s*x+c*(side+d)]
  const faceBox=(color,w,h,d,x,y,off=0,tilt=0)=>{
    const pos=face(x,y,off+d/2)
    p.parts.push({...part('box',color,w,h,d,...pos,tilt),yaw:turn*Math.PI/2})
  }
  faceBox(dark,2.05,1.43,.12,0,12.97,.06)
  for(let i=0;i<5;i++)faceBox(0x444950,2.09,.11,.17,0,12.41+i*.28,.09,.02)
  for(const x of [-1.11,1.11])faceBox(cream,.17,1.72,.19,x,12.97,.09)
  // Fixed clock faces, four sides; twelve ticks and separate hands.
  const cy=10.25
  for(const [diam,color,off] of [[2.22,dark,.04],[2.0,0xf0e4c9,.12]]){
    p.parts.push({...part('round',color,diam,.12,diam,...face(0,cy,off),Math.PI/2),yaw:Math.PI/2+turn*Math.PI/2})
  }
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6
    faceBox(0x303036,.065,.17,.025,.828*Math.sin(a),cy+.828*Math.cos(a),.19,-a)
  }
  for(const [a,l,w] of [[Math.PI/3,.73,.06],[-Math.PI/3,.52,.09]])
    faceBox(0x282b2d,w,l,.035,Math.sin(a)*l/2,cy+Math.cos(a)*l/2,.22,-a)
  faceBox(0x282b2d,.13,.13,.04,0,cy,.25)
}
p.box(cream,tw+.36,.25,td+.36,tx,14.14,tz)
p.parts.push(part('pyramid',dark,tw+.67,1.95,td+.68,tx,15.22,tz))
p.box(dark,.09,.57,.09,tx,16.45,tz)
// Doorhead and entry lanterns. These use the existing light grid.
p.box(cream,2.35,.22,.35,entryX,2.77,Z+.16)
for(const x of [entryX-1.18,entryX+1.18,bayX-2.63,bayX+2.73]){
  p.box(dark,.22,.48,.17,x,2.34,Z+.18)
  p.box('warm-light',.15,.32,.1,x,2.34,Z+.29)
  p.parts.at(-1).lamp={kind:'porch',aim:[0,-.8,.5]}
}
// One parked apparatus, not a simulated vehicle or emergency dispatch.
const truck=assembly()
const body=0xc2312b,steel=0x8a9498,glass=0x364c59
truck.box(0x292c30,2.33,.38,6.82,0,.66,0)
truck.box(body,2.33,1.52,2.15,0,1.63,2.18)
truck.box(glass,2.05,.65,.09,0,2.05,3.27)
truck.box(0xece0ca,2.42,.16,.22,0,.86,3.43)
truck.box(body,2.35,1.92,4.30,0,1.69,-1.08)
truck.box(0xe5d0a0,2.38,.11,4.32,0,1.67,-1.08)
truck.box(steel,1.96,.18,4.18,0,2.74,-1.08)
for(const s of [-1,1]){
  truck.box(glass,.045,.56,.91,s*1.18,2.07,2.16)
  truck.box('brushed-steel',.07,1.22,3.78,s*1.19,1.76,-1.13)
  for(const z of [-2.35,2.22]){
    truck.parts.push(part('round',0x23262b,.9,.32,.9,s*1.09,.52,z,Math.PI/2),
      part('round',steel,.46,.035,.46,s*1.26,.52,z,Math.PI/2))
  }
  truck.box(0xe5d0a0,.05,.11,2.06,s*1.18,1.24,2.18)
}
truck.box(dark,1.6,.11,.27,0,2.5,2.1)
truck.box(0xa82420,1.5,.16,.21,0,2.63,2.1)
for(const x of [-.81,.81])truck.box(0xf5e5c3,.28,.23,.07,x,1.18,3.3)
for(const x of [-.72,.72])truck.box(steel,.095,.11,3.4,x,2.9,-1.0)
for(let z=-2.5;z<=.5;z+=.5)truck.box(steel,1.45,.085,.08,0,2.9,z)
truck.walls.push({x:0,z:0,hx:1.35,hz:3.65})
for(const piece of truck.parts)piece.interior=true
p.add(truck,bayX,-1.35)
export const fireStationDoor=doorParts(p.doors[0],colors)
