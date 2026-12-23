import { addHomeDriveway } from './home-driveways.js'
import { lowRiseSites } from './low-rise-sites.js'
import { assembleModules, atHeight, compilePlan, doorParts, switchback } from './kit.js'
import { placeInteractions } from './interaction-kit.js'
import { components } from './components.js'

const width = 8.4, depth = 7.8, height = 3.2
const X = width/2, Z = depth/2
const floorLift = .0625
const deckY = height+floorLift
const stair = {halfWidth:1.32,run:2.75,depth:4.36,rise:height,steps:9,color:'oak',rail:'cedar'}
const stairFront = .9, stairBack = stairFront-stair.depth
const wing = 2.76
const base = {
  width,depth,height,slabs:false,
  colors:{siding:'sage-siding',trim:'ivory',frame:'steel',wood:'cedar',
    base:'buff-brick',floor:'oak',plaster:'plaster'}
}
const window = (center,width)=>({kind:'window',style:'double-hung',center,width})
const door = center=>({kind:'door',center,width:1.6})
const across = (at,start,end,openings=[],exterior=false,finish)=>
  ({axis:'x',at,start,end,openings,exterior,finish})
const along = (at,start,end,openings=[],exterior=false,finish)=>
  ({axis:'z',at,start,end,openings,exterior,finish})

function shell(front,finish) {
  return [
    across(Z,-X,X,front,true,finish),
    across(-Z,-X,X,[window(-wing,1.6),window(wing,1.5)],true,finish),
    along(-X,-Z,Z,[window(-1.28,1.55),window(1.96,1.3)],true,finish),
    along(X,-Z,Z,[window(-2.84,.85),window(.1,1.7)],true,finish),
    ...[-stair.halfWidth,stair.halfWidth].map(x=>along(x,-Z,stairFront)),
    across(stairBack,-stair.halfWidth,stair.halfWidth)
  ]
}

export const mediumHouse1Plan = {
  ...base,
  walls:[
    ...shell([window(-wing,1.8),door(0),window(wing,1.71)],'buff-brick'),
    across(-1.75,stair.halfWidth,X,[door(wing)]),
    across(stairFront,0,stair.halfWidth)
  ],
  ceilingLights:[
    {x:-2.74,z:-.45,height:height-.16},{x:.2,z:2.5,height:height-.16},
    {x:2.75,z:.15,height:height-.16},{x:2.75,z:-2.65,height:height-.16,width:.68}
  ]
}

const upperPlan = {
  ...base,
  roof:{rise:1.52,overhang:.43,color:'slate-metal'},
  walls:[
    ...shell([window(-wing,1.62),window(0,1.37),window(wing,1.62)]),
    across(stairFront,-X,-stair.halfWidth,[door(-wing)]),
    across(stairFront,stair.halfWidth,X,[door(wing)]),
    across(stairFront,-stair.halfWidth,0)
  ],
  ceilingLights:[
    {x:-2.75,z:-1.35,height:height-.13},{x:2.75,z:-1.35,height:height-.13},
    {x:0,z:2.46,height:height-.13},{x:0,z:-2.62,height:height-.13,width:.9}
  ]
}

const ground = compilePlan(mediumHouse1Plan), upper = compilePlan(upperPlan)
const flight = switchback(stair)
export const mediumHouse1 = assembleModules([
  {name:'ground'},
  {name:'awning',z:Z,options:{width:2.74,depth:1.02,clearance:2.64,finish:'slate-metal'}}
],{...components,ground})
const house = mediumHouse1
house.parts.push(...atHeight(upper.parts,deckY),...atHeight(flight.parts,floorLift)
  .map(piece=>({...piece,position:[piece.position[0],piece.position[1],piece.position[2]+stairFront]})))
house.panes.push(...atHeight(upper.panes,deckY))
house.doors.push(...upper.doors.map(d=>({...d,floorY:deckY})))
house.interactions.push(...placeInteractions(upper.interactions,{y:deckY,prefix:'upper'}))
house.solid(base.colors.base,width+.28,.35,depth+.28,0,-.15,0)
house.solid(base.colors.floor,width,.055,depth,0,.035,0)
house.solid(base.colors.plaster,width,.13,depth,0,deckY+height+.055,0)

// Fit the upstairs slab around the stair opening.
function floor(x0,x1,z0,z1) {
  house.solid('oak',x1-x0,.18,z1-z0,(x0+x1)/2,deckY-.09,(z0+z1)/2)
  house.parts.at(-1).face = {normal:[0,-1,0],finish:'plaster'}
}
floor(-X,-stair.halfWidth,-Z,Z)
floor(stair.halfWidth,X,-Z,Z)
floor(-stair.halfWidth,stair.halfWidth,-Z,stairBack)
floor(-stair.halfWidth,stair.halfWidth,stairFront,Z)
house.solid('plaster',.16,deckY+height,stair.run,0,(deckY+height)/2,stairFront-stair.run/2)
house.paint('porcelain',2.72,.014,1.97,wing,.0695,-2.845)
house.paint('sandstone',2.72,.014,2.47,wing,.0695,-.44)
for (const z of [-Z,Z]) house.box('cedar',width+.12,.16,.22,0,deckY+.14,z)
for (const x of [-X,X]) house.box('cedar',.22,.16,depth+.14,x,deckY+.14,0)
const divider = {x:0,z:stairFront-stair.run/2,hx:.08,hz:stair.run/2}

export const mediumHouse1StairRoute=flight.route.map(([x,y,z])=>[x,y+floorLift,z+stairFront])

export const mediumHouse1Storeys = {
  levelAt:y=>Number(y>=floorLift+height/2),
  floorY:y=>y>=floorLift+height/2 ? deckY : floorLift,
  walls:[[...ground.walls,divider],[...upper.walls,divider]],
  isStair:(x,z)=>Math.abs(x)<stair.halfWidth && z>=stairBack && z<stairFront,
  heightAt(x,z,y) {
    return this.isStair(x,z) ? floorLift+flight.elevation(x,z-stairFront) : this.floorY(y)
  }
}
export const mediumHouse1Door = doorParts(house.doors[0],base.colors)

addHomeDriveway(mediumHouse1,lowRiseSites.mediumHouse1)
