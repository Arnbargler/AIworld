import { assembly,assembleModules,atHeight,compilePlan,stairStack } from './kit.js'
import { furniture } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { signText } from './restaurant-kit.js'
import { steelGlassPanel,solidSteelPanel,steelBeam } from './steel-panels.js'
import { officeWidth,officeDepth,officeCenter,officeRise,officeLevels,officeLift,officeParking,officeLot } from './office-specs.js'

const X=officeWidth/2,Z=officeDepth/2,H=officeRise,lift=officeLift,C=officeCenter
const coreX=-5,half=1.8,front=.5,back=-5.5,run=4.55
const colors={siding:'brushed-steel',base:'brushed-steel',trim:'brushed-steel',frame:'steel',
  wood:'steel',floor:'porcelain',plaster:'plaster'}
const wall=(axis,at,start,end)=>({axis,at,start,end})
const light=(x,z)=>({x,z,height:H-.12,width:1.45,light:'cool-light'})

// Cubicle furniture is reusable; the chair has a clear rear approach from
// the aisle even though its occupant faces the computer, not the aisle.
export function officeCubicle() {
  const unit=assembleModules([
    {name:'pedestalDesk',id:'desk',z:-.60,options:{width:1.95,finish:'oak',frame:'zinc'}},
    {name:'computerTerminal',id:'terminal',z:-.60,options:{baseY:.80}},
    {name:'officeChair',id:'chair',z:.49,options:{finish:0x344650}}
  ],furniture)
  const seat=unit.interactions.find(o=>o.id==='chair/officeChair').slots[0]
  seat.approaches=[[0,0,1.27],[.50,0,1.23],[-.50,0,1.23]]
  for(const id of ['desk/pedestalDesk','terminal/computerTerminal'])
    unit.interactions.find(o=>o.id===id).slots[0].approaches=[[.58,0,1.18],[-.58,0,1.18]]
  for(const x of [-1.10,1.10]) {
    unit.solid('zinc',.10,1.47,2.02,x,.735,-.16)
    unit.box(0x647a82,.105,1.17,1.92,x,.79,-.16)
    unit.walls.push({x,z:-.16,hx:.0525,hz:1.01})
  }
  unit.solid('zinc',2.2,1.46,.1,0,.73,-1.15)
  unit.box(0x647a82,2.1,1.15,.105,0,.8,-1.15)
  unit.walls.push({x:0,z:-1.15,hx:1.10,hz:.0525})
  for(const p of unit.parts)p.interior=true
  return unit
}
export const workstation=()=>{const desk=assembleModules([
  {name:'pedestalDesk',id:'desk',options:{finish:'oak',frame:'zinc'}},
  {name:'computerTerminal',id:'terminal',options:{baseY:.80}},
  {name:'officeChair',id:'chair',z:.89}
],furniture)
  desk.interactions.find(o=>o.id==='chair/officeChair').slots[0].approaches=[[0,0,1.68],[.6,0,1.57]]
  return desk
}

function floorPlan(level) {
  return {width:officeWidth,depth:officeDepth,height:H,colors,slabs:false,walls:[
    wall('z',coreX-half,back,front),wall('z',coreX+half,back,front),
    wall('x',back,coreX-half,coreX+half),wall('z',coreX,front-run,front),
    ...(level===0?[wall('x',front,coreX,coreX+half)]:[]),
    ...(level===officeLevels-1?[wall('x',front,coreX-half,coreX)]:[])
  ],ceilingLights:[light(-5,3.2),light(-1.4,-3.6),light(1.4,-3.6),light(4.1,-3.6),
    light(-1.4,3.2),light(1.4,3.2),light(4.1,3.2)]}
}
// Actual tower is offset within the site to leave space for the parking lot.
// The broader plan bounds are used only for spatial query grids; contains()
// below excludes parking from the occupied floor and navigation.
export const officeBuilding1Plan={...floorPlan(0),width:officeLot.halfWidth*2}

function facade(level) {
  const out=assembly()
  const span=(a,b,z,turn,count)=>{
    const w=(b-a)/count
    for(let i=0;i<count;i++) {
      const p=steelGlassPanel({width:w,height:H,bottom:level?.28:.15,top:level?.24:.27})
      const t=a+w*(i+.5)
      if(turn===0||turn===2)out.add(p,t,z,turn,'panel-'+turn+'-'+i+'-'+a)
      else out.add(p,z,t,turn,'panel-'+turn+'-'+i+'-'+a)
    }
  }
  // Full-height bays all the way around each storey. Ground floor entry
  // leaves a true opening protected by the existing synchronized slider.
  span(-X,X,-Z,2,6)
  span(-Z,Z,-X,3,5)
  span(-Z,Z,X,1,5)
  if(level) span(-X,X,Z,0,6)
  else {
    span(-X,-.95,Z,0,3);span(.95,X,Z,0,3)
    out.doors.push({x:-.95,z:6.16,width:1.9,height:2.70,slide:1.96,leaf:'slider'})
    out.solid('brushed-steel',1.9,H-2.70,.2,0,(H+2.70)/2,Z)
    // Small steel pier for the lobby circuit switch beside entry.
    out.add(solidSteelPanel({width:.35,height:2.70}),-1.125,Z,0,'switch-pier')
  }
  return out
}
const floors=Array.from({length:officeLevels},(_,level)=>{
  const f=assembleModules([{name:'shell'},{name:'facade'},
    ...(level?[-1,1].flatMap((s,row)=>[-1.35,1.40,4.15].map((x,i)=>({
      name:'cubicle',id:'cubicle-'+(row*3+i+1),x,z:s*3.5,turn:s===1?2:0
    }))):[
      {name:'receptionCounter',id:'reception',x:2.6,z:1.4,options:{width:3.3,finish:'brushed-steel'}},
      {name:'computerTerminal',id:'reception-terminal',x:2.6,z:1.4,turn:2,options:{baseY:1.11}},
      {name:'workstation',id:'security',x:4.4,z:-2.6},
      {name:'waitingBench',id:'waiting-left',x:-5.65,z:4.5,turn:1},
      {name:'waitingBench',id:'waiting-rear',x:1,z:-5.2,turn:2}
    ])
  ],{shell:compilePlan(floorPlan(level)),facade:facade(level),...furniture,
    cubicle:officeCubicle,workstation})
  // All the shell and furnishing objects use the same world-relative offset.
  const shifted=assembly();shifted.add(f,C,0,0,'tower')
  return shifted
})

export const officeBuilding1=assembly()
const b=officeBuilding1
const slabs=(x0,x1,z0,z1,y,finish='porcelain')=>{
  b.solid(finish,x1-x0,.2,z1-z0,C+(x0+x1)/2,y-.1,(z0+z1)/2)
  b.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
}
for(let level=0;level<officeLevels;level++) {
  const f=floors[level],y=lift+level*H
  if(!level)b.walls.push(...f.walls)
  b.parts.push(...atHeight(f.parts,y))
  b.panes.push(...atHeight(f.panes,y))
  b.doors.push(...f.doors.map(d=>({...d,floorY:y,level})))
  b.interactions.push(...placeInteractions(f.interactions,{y,prefix:'floor-'+level}))
  if(!level)slabs(-X,X,-Z,Z,y)
  else {
    slabs(-X,coreX-half,-Z,Z,y)
    slabs(coreX+half,X,-Z,Z,y)
    slabs(coreX-half,coreX+half,-Z,back,y)
    slabs(coreX-half,coreX+half,front,Z,y)
  }
  // Light silver horizontal slab-edge fascias wrap the whole tower.
  if(level)for(const s of [-1,1]) {
    b.parts.push(...atHeight(steelBeam({width:2*X+.34,height:.30,depth:.36}).parts,y-.15)
      .map(p=>({...p,position:[p.position[0]+C,p.position[1],s*(Z+.08)]})))
    b.box('brushed-steel',.36,.30,2*Z+.34,C+s*(X+.08),y,0)
  }
}
const stairs=stairStack({halfWidth:half,run,depth:front-back,rise:H,steps:10,color:'concrete',rail:'steel'},officeLevels-1)
export const officeStairRoutes=stairs.routes.map(route=>route.map(([x,y,z])=>[x+C+coreX,y+lift,z+front]))
b.parts.push(...atHeight(stairs.parts,lift).map(p=>({...p,position:[p.position[0]+C+coreX,p.position[1],p.position[2]+front]})))
const top=lift+H*officeLevels
b.solid('dark-concrete',2*X+.25,.34,2*Z+.25,C,-.17,0)
slabs(-X-.17,X+.17,-Z-.17,Z+.17,top,'slate-metal')
for(const s of [-1,1]) {
  b.box('brushed-steel',2*X+.46,.37,.25,C,top+.08,s*(Z+.12))
  b.box('brushed-steel',.25,.37,2*Z+.46,C+s*(X+.12),top+.08,0)
}
b.box('brushed-steel',5.8,.42,1.03,C,2.88,Z+.44)
signText(b,'OFFICE BUILDING 1',C,2.88,Z+.98,.062,1,0x263840)
b.landing('paving',14.7,.10,1.65,C,-.027,Z+.825)

// Eight parallel-to-each-other stalls in two opposing rows with a
// central drive straight from the road; all are real, full-size painted bays.
b.landing('asphalt',15.5,.10,13.3,7.75,-.031,1.0)
for(const [x,spaces] of Map.groupBy(officeParking,p=>p.x)) {
  const {width,depth}=spaces[0],start=spaces[0].z-width/2,end=spaces.at(-1).z+width/2
  for(let i=0;i<=spaces.length;i++) b.paint(0xf5f5f0,depth,.012,.06,x,.026,start+i*width)
  b.paint(0xf5f5f0,.06,.012,end-start,x+(x<7.75?-depth/2:depth/2),.026,(start+end)/2)
}
const contains=(x,z)=>Math.abs(x-C)<X&&Math.abs(z)<Z
export const officeBuilding1Storeys={
  levelAt:y=>Math.max(0,Math.min(officeLevels-1,Math.round((y-lift)/H))),
  floorY(y){return lift+this.levelAt(y)*H},
  walls:floors.map(f=>f.walls),
  isStair:(x,z)=>Math.abs(x-C-coreX)<half&&z>=back&&z<front,
  contains,
  heightAt(x,z,y){return !contains(x,z)?0:this.isStair(x,z)?
    lift+stairs.elevation(x-C-coreX,z-front,y-lift):this.floorY(y)}
}
// Slider renderer supplies the thin metal frame and the moving glass pane.
export const officeBuilding1Door=[]
