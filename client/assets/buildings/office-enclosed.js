import { assembly,assembleModules,atHeight,compilePlan,stairStack,doorParts,wallFixture } from './kit.js'
import { furniture } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { signText } from './restaurant-kit.js'
import { officeCubicle,workstation } from './office-building1.js'
import { officeWidth,officeDepth,officeCenter,officeRise,officeLift,officeParking,officeLot,enclosedOfficeLevels as levels,officeElevator as lift } from './office-specs.js'

const X=officeWidth/2,Z=officeDepth/2,H=officeRise,C=officeCenter
const coreX=-5,half=1.8,front=.5,back=-5.5,run=4.55
const stair=stairStack({halfWidth:half,run,depth:front-back,rise:H,steps:10,color:'concrete',rail:'steel'},levels-1)
const wall=(axis,at,start,end,openings=[],exterior=false)=>({axis,at,start,end,openings,exterior})
const windows=(centers,width)=>centers.map(center=>({center,width,kind:'window',style:'ribbon'}))
const palettes=[
  {siding:0xd6c5a7,base:0xbab099,trim:0xe3d6bc,frame:0x494b40,wood:0x746750,floor:'porcelain',plaster:'plaster',glass:'office-glass'},
  {siding:0x343c43,base:0x222a31,trim:0x8e9ba3,frame:0x202830,wood:0x61717d,floor:'porcelain',plaster:'plaster',glass:'office-glass'}
]
function build(style) {
  const colors=palettes[style],number=style+2,model=assembly(),floorWalls=[]
  const floorPlan=level=>({width:officeWidth,depth:officeDepth,height:H,colors,slabs:false,
    walls:[
      wall('x',-Z,-X,X,windows([-1.35,1.4,4.15],1.55),true),
      wall('z',-X,-Z,Z,windows([-3.3,3.8],1.1),true),
      wall('z',X,-Z,Z,windows([-3.5,0,3.5],1.6),true),
      wall('x',Z,-X,X,level?windows([-4.9,-1.7,1.4,4.15],1.45):
        [...windows([-4.9],1.45),{center:0,width:1.9,kind:'door'},...windows([3.6],2)],true),
      wall('z',coreX-half,back,front),wall('z',coreX+half,back,front),
      wall('x',back,coreX-half,coreX+half),wall('z',coreX,front-run,front),
      ...(level===0?[wall('x',front,coreX,coreX+half)]:[]),
      ...(level===levels-1?[wall('x',front,coreX-half,coreX)]:[]),
      // Static enclosed cabin on every storey, with an opaque interlocked slider.
      wall('z',coreX-half,lift.z,lift.back),wall('z',coreX+half,lift.z,lift.back),
      wall('x',lift.back,coreX-half,coreX+half),
      wall('x',lift.z,coreX-half,coreX+half,[{center:coreX,width:lift.doorWidth,kind:'passage'}])
    ],ceilingLights:[[-5,3.8],[-1.4,-3.3],[1.4,-3.3],[4.15,-3.3],[1.4,3.3],[4.15,3.3]].map(([x,z])=>({x,z,height:H-.12,width:1.25,light:'cool-light'}))})
  const slab=(a,b,c,d,y,finish='porcelain')=>{
    model.solid(finish,b-a,.2,d-c,C+(a+b)/2,y-.1,(c+d)/2)
    model.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
  }
  for(let level=0;level<levels;level++) {
    const plan=floorPlan(level),shell=compilePlan(plan)
    // The stair void has no ceiling at this storey. Mount the fixture on
    // the inner face of the rear stairwell wall, aimed into the landing.
    shell.parts.push(...wallFixture(coreX,back+.08,H-.4,.72,colors.frame,'cool-light'))
    shell.doors.push({x:coreX+lift.doorWidth/2,z:lift.z+.09,width:lift.doorWidth,height:2.55,turn:2,slide:lift.doorWidth+.06,leaf:'elevator',elevator:true,label:'elevator'})
    const f=assembleModules([{name:'shell'},...(level?[
      ...[-1.35,1.4,4.15].map((x,i)=>({name:'cubicle',id:'cubicle-'+(i+1),x,z:-3.5})),
      ...[1.4,4.15].map((x,i)=>({name:'cubicle',id:'cubicle-'+(i+4),x,z:3.5,turn:2}))
    ]:[
      {name:'receptionCounter',id:'reception',x:2.6,z:1.4,options:{width:3.3,finish:'brushed-steel'}},
      {name:'computerTerminal',id:'reception-terminal',x:2.6,z:1.4,turn:2,options:{baseY:1.11}},
      {name:'workstation',id:'security',x:4.4,z:-2.6},
      {name:'waitingBench',id:'waiting-rear',x:1,z:-5.2,turn:2}
    ])],{shell,...furniture,cubicle:officeCubicle,workstation})
    const shifted=assembly();shifted.add(f,C,0,0,'tower')
    const y=officeLift+level*H
    floorWalls.push(shifted.walls)
    model.parts.push(...atHeight(shifted.parts,y))
    model.panes.push(...atHeight(shifted.panes,y))
    model.doors.push(...shifted.doors.map(d=>({...d,floorY:y,level})))
    model.interactions.push(...placeInteractions(shifted.interactions,{y,prefix:'floor-'+level}))
    if(!level)slab(-X,X,-Z,Z,y)
    else {
      slab(-X,coreX-half,-Z,Z,y);slab(coreX+half,X,-Z,Z,y)
      slab(coreX-half,coreX+half,-Z,back,y);slab(coreX-half,coreX+half,front,Z,y)
    }
    // Faceted Deco vertical pilasters versus restrained charcoal grid.
    for(const side of [-1,1]) {
      const z=side*(Z+.13)
      for(const x of [-6.85,-3.3,-.05,3.0,6.85])
        model.box(colors.trim,style?.19:.43,H+.015,style?.15:.23,C+x,y+H/2,z)
      model.box(colors.trim,2*X+.35,style?.15:.23,.22,C,y+.13,z)
      model.box(colors.trim,.22,style?.15:.23,2*Z+.35,C+side*(X+.12),y+.13,0)
    }
    // Cabin control panel and landing call button, visible on every floor.
    model.box('steel',.20,.38,.05,lift.x+1.18,y+1.22,lift.z-.12)
    model.box('cool-light',.09,.09,.06,lift.x+1.18,y+1.31,lift.z-.15)
    model.box('steel',.32,.52,.065,lift.x+1.12,y+1.3,lift.z+.13)
    signText(model,String(level+1),lift.x+1.25,y+2.12,lift.z-.14,.063, -1,0x344650)
  }
  model.walls.push(...floorWalls[0])
  const stairRoutes=stair.routes.map(route=>route.map(([x,y,z])=>[x+C+coreX,y+officeLift,z+front]))
  model.parts.push(...atHeight(stair.parts,officeLift).map(p=>({...p,position:[p.position[0]+C+coreX,p.position[1],p.position[2]+front]})))
  const top=officeLift+H*levels
  model.solid(colors.base,2*X+.25,.34,2*Z+.25,C,-.17,0)
  slab(-X-.17,X+.17,-Z-.17,Z+.17,top,'slate-metal')
  for(const s of [-1,1]) {
    model.box(colors.trim,2*X+.45,.50,.25,C,top+.15,s*(Z+.12))
    model.box(colors.trim,.25,.50,2*Z+.45,C+s*(X+.12),top+.15,0)
  }
  if(!style) {
    model.box(colors.siding,9,.60,7,C,top+.35,0)
    model.box(colors.trim,6,.45,5,C,top+.85,0)
    for(const x of [-4.3,4.3])model.box(colors.trim,.65,.95,.4,C+x,top+.45,Z-.2)
  } else model.box(colors.siding,7,.65,4.5,C,top+.33,0)
  model.box(colors.trim,5.8,.40,.86,C,2.9,Z+.39)
  signText(model,'OFFICE BUILDING '+number,C,2.9,Z+.84,.062,1,style?0x202830:0x51483d)
  model.landing('paving',14.7,.10,1.65,C,-.027,Z+.825)
  model.landing('asphalt',15.5,.10,13.3,7.75,-.031,1)
  for(const [x,spaces] of Map.groupBy(officeParking,p=>p.x)) {
    const {width,depth}=spaces[0],start=spaces[0].z-width/2,end=spaces.at(-1).z+width/2
    for(let i=0;i<=spaces.length;i++)model.paint(0xf5f5f0,depth,.012,.06,x,.026,start+i*width)
    model.paint(0xf5f5f0,.06,.012,end-start,x+(x<7.75?-depth/2:depth/2),.026,(start+end)/2)
  }
  const contains=(x,z)=>Math.abs(x-C)<X&&Math.abs(z)<Z
  const storeys={levelAt:y=>Math.max(0,Math.min(levels-1,Math.round((y-officeLift)/H))),
    floorY(y){return officeLift+this.levelAt(y)*H},walls:floorWalls,contains,
    isStair:(x,z)=>Math.abs(x-C-coreX)<half&&z>=back&&z<front,
    heightAt(x,z,y){return !contains(x,z)?0:this.isStair(x,z)?officeLift+stair.elevation(x-C-coreX,z-front,y-officeLift):this.floorY(y)}}
  return {model,plan:{...floorPlan(0),width:officeLot.halfWidth*2},door:doorParts(model.doors[0],colors),storeys,stairRoutes,elevator:lift}
}
export const enclosedOfficeDesigns=Object.freeze({officeBuilding2:build(0),officeBuilding3:build(1)})
