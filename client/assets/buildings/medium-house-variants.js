import { assembly,assembleModules,atHeight,compilePlan,doorParts,switchback,wallFixture } from './kit.js'
import { components } from './components.js'
import { furniture as furnitureModules } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { mediumHouseSpecs,mediumHouseTypes,mediumRooms,mediumLift as lift,mediumRise as rise,mediumStair } from './medium-house-specs.js'

const window=(center,width,style='standard')=>({kind:'window',center,width,style})
const passage=center=>({kind:'passage',center,width:1.6})
const across=(at,start,end,openings=[],exterior=false)=>({axis:'x',at,start,end,openings,exterior})
const along=(at,start,end,openings=[],exterior=false)=>({axis:'z',at,start,end,openings,exterior})

// These homes share the wall/slab/stair compiler, not a duplicated model
// or special NPC routine. Rear bedroom divisions come from one room list.
function compileMediumHouse(type) {
  const spec=mediumHouseSpecs[type],{X,Z,levels,style,siding,trim,frame,wood}=spec
  const colors={siding,trim,frame,wood,base:'dark-concrete',floor:'oak',plaster:'plaster'}
  const two=levels===2,coreX=-X+1.9,half=mediumStair.halfWidth,front=mediumStair.front,back=front-mediumStair.depth
  const boundary=coreX+half,rooms=mediumRooms(type),partition=-.5
  const windowStyle=style==='deco'?'deco-bay':style==='modern'?'ribbon':'double-hung'
  const lamp=(x,z,light='warm-light',width=1)=>({x,z,height:rise-.13,light,width})
  function floorPlan(level) {
    const rear=rooms.filter(r=>r.level===level)
    const windows=rear.map(r=>window((r.left+r.right)/2,r.kind==='bath'?1.25:Math.min(2.4,r.right-r.left-.7),windowStyle))
    const upper=level===levels-1
    return {width:2*X,depth:2*Z,height:rise,colors,slabs:!two,
      ...(upper&&(style==='cottage'||style==='brick')?{roof:{rise:style==='cottage'?1.65:1.25,overhang:.43,color:'slate-metal'}}:{}),
      walls:[
        across(Z,-X,X,level?[window(-X+1.7,1.7,windowStyle),window(0,1.8,windowStyle),window(X-1.7,1.7,windowStyle)]:
          [window(-X+1.8,2.25,windowStyle),{kind:'door',center:0,width:1.6},window(X-1.8,2.25,windowStyle)],true),
        across(-Z,-X,X,[...(two?[window(coreX,1.3)]:[]),...windows],true),
        along(-X,-Z,Z,[window(-2.6,1.5),window(2.65,1.65,windowStyle)],true),
        along(X,-Z,Z,[window(-2.65,1.65),window(2.65,1.65,windowStyle)],true),
        ...(two?[along(coreX-half,-Z,front),along(boundary,-Z,front),
          across(back,coreX-half,boundary),along(coreX,front-mediumStair.run,front),
          level?across(front,coreX-half,coreX):across(front,coreX,boundary)]:[]),
        ...rear.flatMap((r,i)=>[
          across(partition,r.left,r.right,[passage((r.left+r.right)/2)]),
          ...(i?[along(r.left,-Z,partition)]:[])
        ]),
        // Three-bedroom bungalow has a separate bathroom in its front wing.
        ...(!two&&!spec.double?[along(3.7,.85,Z,[passage(2.85)]),across(.85,3.7,X)]:[])
      ],
      ceilingLights:[lamp(two?1.3:-2.5,2.6),lamp(two?-2:1.7,2.5),
        ...rear.map(r=>lamp((r.left+r.right)/2,-2.7,r.kind==='bath'?'cool-light':'warm-light',r.kind==='bath'?.7:1)),
        ...(!two&&!spec.double?[lamp(5.2,2.9,'cool-light',.7)]:[])]
    }
  }
  function furnish(level) {
    const shell=compilePlan(floorPlan(level))
    if(two) shell.parts.push(...wallFixture(coreX,back+.12,2.85,.8,frame))
    const furniture=level===0?[
      {name:'bench',id:'living-bench',x:-X+1.45,z:Z-.65,turn:2,options:{finish:style==='deco'?0x597a75:'sage-siding',frame}},
      {name:'serviceCounter',id:'kitchen-counter',x:!two&&!spec.double?-X+.65:X-.65,z:two?2.15:(!spec.double?1.0:2.35),turn:3,options:{width:!two&&!spec.double?1.2:2.2,depth:.65,finish:'oak'}},
      {name:'refrigerator',id:'kitchen-fridge',x:two?X-2.1:!spec.double?2.8:X-2.25,z:Z-.6,turn:2,options:{width:.83,height:1.85,depth:.7}},
      {name:'chair',id:'reading-chair',x:!two&&!spec.double?-2.45:-X+.8,z:two?2.25:!spec.double?3:1.1,turn:3,options:{finish:trim}}
    ]:[
      {name:'bench',id:'landing-bench',x:X-1.45,z:Z-.65,turn:2,options:{finish:'sage-siding',frame}},
      {name:'chair',id:'landing-chair',x:X-.7,z:1.6,turn:1,options:{finish:trim}}
    ]
    // Single-storey plans use the compiler's floor height; upper floor
    // furniture and action slots are lifted together with their floor.
    return assembleModules([{name:'shell'},...furniture],{...components,...furnitureModules,shell})
  }
  const ground=furnish(0),model=assembly()
  model.add(ground)
  let storeys,stairRoutes
  if(two) {
    const upper=furnish(1),deck=lift+rise,flight=switchback({...mediumStair,rise,steps:9,color:'oak',rail:wood})
    model.parts.push(...atHeight(upper.parts,deck),...atHeight(flight.parts,lift).map(p=>({...p,
      position:[p.position[0]+coreX,p.position[1],p.position[2]+front]})))
    model.panes.push(...atHeight(upper.panes,deck))
    model.interactions.push(...placeInteractions(upper.interactions,{y:deck,prefix:'upper'}))
    model.solid(colors.base,2*X+.28,.35,2*Z+.28,0,-.15,0)
    model.solid('oak',2*X,.055,2*Z,0,.035,0)
    model.solid('plaster',2*X,.13,2*Z,0,deck+rise+.055,0)
    const slab=(a,b,c,d)=>{
      model.solid('oak',b-a,.18,d-c,(a+b)/2,deck-.09,(c+d)/2)
      model.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
    }
    slab(-X,coreX-half,-Z,Z);slab(boundary,X,-Z,Z)
    slab(coreX-half,boundary,-Z,back);slab(coreX-half,boundary,front,Z)
    stairRoutes=[flight.route.map(([x,y,z])=>[x+coreX,y+lift,z+front])]
    storeys={levelAt:y=>Number(y>=lift+rise/2),floorY:y=>y>=lift+rise/2?deck:lift,
      walls:[ground.walls,upper.walls],contains:(x,z)=>Math.abs(x)<X&&Math.abs(z)<Z,
      isStair:(x,z)=>Math.abs(x-coreX)<half&&z>=back&&z<front,
      heightAt(x,z,y){return this.isStair(x,z)?lift+flight.elevation(x-coreX,z-front):this.floorY(y)}}
  }
  const top=levels*rise+(two?lift:0)
  if(style==='deco'||style==='modern') {
    model.solid('slate-metal',2*X+.5,.22,2*Z+.5,0,top+.18,0)
    for(const z of [-Z,Z]) model.box(trim,2*X+.43,.38,.25,0,top+.42,z)
    for(const x of [-X,X]) model.box(trim,.25,.38,2*Z+.43,x,top+.42,0)
    if(style==='deco') {
      for(const x of [-1.3,1.3]) model.box(trim,.22,top-2.6,.22,x,(top+2.6)/2,Z+.13)
      model.box(trim,3.5,.5,.55,0,top+.72,Z-.15)
      model.box(frame,2.5,.32,.55,0,top+1.1,Z-.15)
    } else {
      model.box('cedar',3.8,.49,.19,-X+2.2,top-.44,Z+.13)
      model.box(frame,2*X+.65,.16,.35,0,top+.69,Z+.17)
    }
  }
  if(style==='brick') {
    model.box(trim,2*X+.2,.23,.26,0,rise+.12,Z+.12)
    model.box(trim,2*X+.2,.23,.26,0,rise+.12,-Z-.12)
  }
  model.add(components.awning({width:style==='deco'?3.45:2.7,depth:1,clearance:2.66,finish:style==='cottage'?'cedar':'slate-metal'}),0,Z,0,'porch')
  return {model,plan:floorPlan(0),door:doorParts(model.doors[0],colors),...(two?{storeys,stairRoutes}:{})}
}
export const mediumHouseDesigns=Object.fromEntries(mediumHouseTypes.map(type=>[type,compileMediumHouse(type)]))
