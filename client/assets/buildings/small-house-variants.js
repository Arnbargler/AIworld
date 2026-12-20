import { assembly,assembleModules,atHeight,compilePlan,doorParts,switchback,wallFixture } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { smallHouseSpecs,smallHouseTypes,smallLift as lift,smallRise as rise,smallStair } from './small-house-specs.js'

const across=(at,start,end,openings=[],exterior=false)=>({axis:'x',at,start,end,openings,exterior})
const along=(at,start,end,openings=[],exterior=false)=>({axis:'z',at,start,end,openings,exterior})
const passage=center=>({kind:'passage',center,width:1.6})

function compileSmallHouse(type) {
  const {X,Z,levels,style,siding,trim,frame}=smallHouseSpecs[type]
  const two=levels===2,colors={siding,trim,frame,wood:'cedar',base:'dark-concrete',floor:'oak',plaster:'plaster'}
  const {center:core,halfWidth:half,front,run,depth}=smallStair
  const boundary=core+half,back=front-depth
  const window=(center,width,kind=style==='deco'?'deco-bay':style==='modern'?'ribbon':'double-hung')=>({kind:'window',center,width,style:kind})
  const lamp=(x,z,light='warm-light',width=.82)=>({x,z,height:rise-.13,light,width})
  const plan=level=>({width:2*X,depth:2*Z,height:rise,colors,slabs:!two,
    ...((style==='cottage'||style==='townhouse'&&level===1)?{roof:{rise:style==='cottage'?1.45:1.1,overhang:.36,color:'slate-metal'}}:{}),
    walls:[
      across(Z,-X,X,level?[window(-2.6,1.65),window(.1,1.5),window(2.65,1.5)]:
        [window(-2.5,1.7),{kind:'door',center:0,width:1.6},window(2.5,1.7)],true),
      across(-Z,-X,X,two?[window(-2.4,1.25),window(1.4,2.1)]:[window(-1.55,2.4),window(2.65,1.05)],true),
      along(-X,-Z,Z,[window(-2.3,1.5),window(2.45,1.45)],true),
      along(X,-Z,Z,[window(-2.4,1.25),window(1.9,1.8)],true),
      ...(two?[
        along(core-half,-Z,front),along(boundary,-Z,front),across(back,core-half,boundary),
        along(core,front-run,front),level?across(front,core-half,core):across(front,core,boundary),
        across(level?-.05:-1.2,boundary,X,[passage(1.5)])
      ]:[
        across(0,-X,X,[passage(-1.45),passage(2.5)]),along(1.15,-Z,0)
      ])
    ],
    ceilingLights:two?[lamp(-.2,2.6),lamp(1.7,-2.45,level?'warm-light':'cool-light')]:
      [lamp(-1.65,2.15),lamp(2.25,1.6),lamp(-1.45,-2.1),lamp(2.5,-2.1,'cool-light',.65)]
  })
  function furnish(level) {
    const shell=compilePlan(plan(level))
    if(two)shell.parts.push(...wallFixture(core,back+.1,2.74,.7,frame))
    const bench={name:'bench',id:'bench',x:-X+1.2,z:Z-.58,turn:2,options:{width:1.7,finish:style==='deco'?0x547e79:'sage-siding',frame}}
    const chair={name:'chair',id:'chair',x:X-.65,z:two?1.95:1.05,turn:1,options:{finish:trim}}
    const fittings=level?[bench,chair]:[bench,chair,
      {name:'serviceCounter',id:'counter',x:X-.65,z:Z-1.1,turn:3,options:{width:1.5,depth:.58,finish:'oak'}},
      {name:'refrigerator',id:'fridge',x:X-.95,z:Z-.53,turn:2,options:{width:.73,height:1.65,depth:.62}}]
    // Keep a clear circulation aisle on both levels of the stair house.
    if(two&&level===0) fittings.splice(1,1)
    if(!two) fittings.splice(1,1,{...chair,x:-X+.65,z:1.05,turn:3})
    // Counter and fridge share a wall without overlapping.
    if(level===0) fittings.find(f=>f.id==='counter').z=1.05
    return assembleModules([{name:'shell'},...fittings],{...components,...furniture,shell})
  }
  const ground=furnish(0),model=assembly()
  model.add(ground)
  let storeys,stairRoutes
  if(two) {
    const upper=furnish(1),deck=lift+rise,flight=switchback({halfWidth:half,run,depth,rise,steps:9,color:'oak',rail:'cedar'})
    model.parts.push(...atHeight(upper.parts,deck),...atHeight(flight.parts,lift).map(p=>({...p,
      position:[p.position[0]+core,p.position[1],p.position[2]+front]})))
    model.panes.push(...atHeight(upper.panes,deck))
    model.interactions.push(...placeInteractions(upper.interactions,{y:deck,prefix:'upper'}))
    model.solid(colors.base,2*X+.28,.35,2*Z+.28,0,-.15,0)
    model.solid('oak',2*X,.055,2*Z,0,.035,0)
    model.solid('plaster',2*X,.13,2*Z,0,deck+rise+.055,0)
    for(const [a,b,c,d] of [[-X,core-half,-Z,Z],[boundary,X,-Z,Z],[core-half,boundary,-Z,back],[core-half,boundary,front,Z]]) {
      model.solid('oak',b-a,.18,d-c,(a+b)/2,deck-.09,(c+d)/2)
      model.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
    }
    stairRoutes=[flight.route.map(([x,y,z])=>[x+core,y+lift,z+front])]
    storeys={levelAt:y=>Number(y>=lift+rise/2),floorY:y=>y>=lift+rise/2?deck:lift,
      walls:[ground.walls,upper.walls],contains:(x,z)=>Math.abs(x)<X&&Math.abs(z)<Z,
      isStair:(x,z)=>Math.abs(x-core)<half&&z>=back&&z<front,
      heightAt(x,z,y){return this.isStair(x,z)?lift+flight.elevation(x-core,z-front):this.floorY(y)}}
    for(const z of [-Z,Z]) model.box(trim,2*X+.25,.24,.24,0,deck+.16,z)
  }
  if(style==='deco'||style==='modern') {
    model.solid('slate-metal',2*X+.58,.21,2*Z+.58,0,rise+.2,0)
    if(style==='deco'){
      for(const x of [-X+.42,X-.42]) model.box(trim,.26,3.4,.25,x,1.72,Z+.14)
      model.box(trim,2*X+.62,.35,.29,0,rise+.38,Z+.12)
      model.box('ivory',3.1,.5,.48,0,rise+.7,Z-.1)
      model.box(trim,2.1,.27,.48,0,rise+1.08,Z-.1)
    }else{
      model.box('cedar',2*X+.55,.33,.24,0,rise+.22,Z+.16)
      for(const x of [-2.95,-2.65,-2.35]) model.box('cedar',.12,2.42,.17,x,1.45,Z+.15)
      model.box('slate-metal',3.4,.18,2.8,1.6,rise+.49,-1.4)
    }
  }
  if(style==='cottage'){
    model.box('cedar',.32,2.85,.19,-1.18,1.5,Z+.13)
    model.box('cedar',.32,2.85,.19,1.18,1.5,Z+.13)
  }
  model.add(components.awning({width:style==='deco'?2.8:2.4,depth:.85,clearance:2.62,finish:style==='cottage'?'cedar':'slate-metal'}),0,Z,0,'porch')
  return {model,plan:plan(0),door:doorParts(model.doors[0],colors),...(two?{storeys,stairRoutes}:{})}
}
export const smallHouseDesigns=Object.fromEntries(smallHouseTypes.map(type=>[type,compileSmallHouse(type)]))
