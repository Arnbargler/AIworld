import { assembly } from './kit.js'
import { steelGlassPanel } from './steel-panels.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'
import { interactionObject } from './interaction-kit.js'
import { busStopLot,busStopWaitingPoints } from './bus-stop-specs.js'

// Classic green steel shelter. The larger paved lot includes an open
// forecourt, independent seated slots, and a completely open street face.
const model=assembly()
const green=0x294f3d,cream=0xc5c6b6
const {halfWidth,front,back}=busStopLot
const plan={width:2*halfWidth,depth:front+back,height:2.65,outdoor:true,paths:[[0,0,2*halfWidth,front+back]]}
model.paint('concrete',plan.width,.0625,plan.depth,0,.03125,0)
const panel=(width)=>steelGlassPanel({width,height:2.45,bottom:.16,top:.16,
  bezel:.075,frame:green,spandrel:green,glass:'glass'})
for(const x of [-1.42,1.42])model.add(panel(2.84),x,-2,0)
for(const [x,turn] of [[-2.84,1],[2.84,3]])model.add(panel(2.5),x,-.75,turn)
model.solid(cream,6.02,.18,2.89,0,2.54,-.75)
model.box(green,6.07,.12,.10,0,2.44,.66)
for(const x of [-1.38,1.38])model.add(furniture.bench({finish:'cedar',frame:'steel'}),x,-1.45,0,'bench-'+(x<0?'left':'right'))
// Dimensional sign on its own post, outside the central walking corridor.
model.solid('steel',.095,2.65,.095,-2.9,1.325,1.72)
model.walls.push({x:-2.9,z:1.72,hx:.0475,hz:.0475})
model.box(0x265d9b,.61,.73,.07,-2.9,2.45,1.72)
model.box('ivory',.53,.65,.025,-2.9,2.45,1.766)
signText(model,'BUS',-2.9,2.62,1.797,.025,1,0x265d9b)
signText(model,'STOP',-2.9,2.30,1.797,.018,1,0x265d9b)
model.box(0x265d9b,.32,.14,.035,-2.9,2.46,1.797)
for(const x of [-3.005,-2.795]) {
  model.box('ivory',.087,.065,.038,x,2.48,1.82)
  model.box('steel',.065,.055,.045,x,2.37,1.82)
}
model.interactions.push(interactionObject('waiting','busStopWaiting',busStopWaitingPoints.map((anchor,i)=>({
  id:'stand-'+(i+1),pose:'standing',actions:['use','inspect'],anchor:[...anchor],
  facing:[0,0,1],approaches:[[...anchor]]
}))))
export const busStop={model,plan}
