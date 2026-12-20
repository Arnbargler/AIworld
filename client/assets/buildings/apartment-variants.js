import { assembly,assembleModules,atHeight,compilePlan,doorParts,stairStack,wallFixture } from './kit.js'
import { furniture } from './furniture.js'
import { lightSwitch } from './light-switch.js'
import { placeInteractions } from './interaction-kit.js'
import { signText } from './restaurant-kit.js'
import { apartmentVariants,variantUnits,variantRise as rise,variantLift as lift } from './apartment-specs.js'

const win=(center,width,style='standard')=>({kind:'window',center,width,style})
const door=center=>({kind:'door',center,width:1.6})
const passage=center=>({kind:'passage',center,width:1.55})
const across=(at,start,end,openings=[],exterior=false)=>({axis:'x',at,start,end,openings,exterior})
const along=(at,start,end,openings=[],exterior=false)=>({axis:'z',at,start,end,openings,exterior})

// One side-mounted switchback stair core. Four distinct envelopes, unit
// layouts and facade treatments share the same storey / navigation contract.
export function compileApartmentVariant(type) {
  const spec=apartmentVariants[type],{X,Z,levels,trim,frame,style}=spec
  const boundary=-X+4,coreX=-X+2,front=.5,depth=6.25,back=front-depth,run=4.65,split=(boundary+X)/2
  const unitCenter=split,unitWidth=X-boundary,bedroomZ=-2.1
  const colors={siding:spec.siding,base:spec.siding,trim,frame,wood:frame,floor:'oak',plaster:'plaster'}
  const units=variantUnits(type),unitAt=level=>units.find(u=>u.level===level)
  const lamp=(x,z,width=1.1)=>({x,z,width,height:rise-.14,light:'warm-light'})
  function floorPlan(level) {
    const unit=unitAt(level),studio=unit&&spec.studio
    return {width:2*X,depth:2*Z,height:rise,colors,slabs:false,walls:[
      across(Z,-X,boundary,[level?win(coreX,1.55):door(coreX)],true),
      across(Z,boundary,X,style==='deco'?[win(unitCenter,unitWidth-1.25,'deco-bay')]:
        [win(boundary+unitWidth*.25,Math.min(2.3,unitWidth*.35)),win(boundary+unitWidth*.75,Math.min(2.3,unitWidth*.35))],true),
      across(-Z,-X,X,[win(coreX,1.5),win((boundary+split)/2,1.55),win((split+X)/2,2.35)],true),
      along(-X,-Z,Z,[win(-3.6,1.45),win(3.5,1.55)],true),
      along(X,-Z,Z,[win(-4,2.35),win(.6,2.4),win(4.5,2.2)],true),
      along(boundary,-Z,Z,unit?[door(3.1)]:[passage(3.1)]),
      across(back,-X,boundary),along(coreX,front-run,front),
      ...(level===0?[across(front,coreX,boundary)]:[]),
      ...(level===levels-1?[across(front,-X,coreX)]:[]),
      ...(unit?[...(studio?[across(bedroomZ,boundary,split,[passage((boundary+split)/2)])]:
        [across(bedroomZ,boundary,X,[passage((boundary+split)/2),passage((split+X)/2)])]),
        along(split,-Z,bedroomZ)]:[])
    ],ceilingLights:[lamp(coreX,3.6),lamp(unitCenter,3.8),lamp((split+X)/2,-4.3),lamp((boundary+split)/2,-4.3,.8)]}
  }
  const floors=Array.from({length:levels},(_,level)=>{
    const unit=unitAt(level),shell=compilePlan(floorPlan(level))
    shell.parts.push(...wallFixture(coreX,back+.08,2.95,.8,frame))
    if(unit) {
      shell.panes=shell.panes.map(p=>p.position[0]>boundary?{...p,circuitUnit:unit.index}:p)
      shell.parts=shell.parts.map(p=>p.interior&&p.position[0]>boundary&&p.position[1]>rise-.25?{...p,circuitUnit:unit.index}:p)
    }
    const modules=[{name:'shell'},
      {name:'bench',id:'front-seat',x:X-1.9,z:Z-.85,turn:2,options:{finish:trim,frame}},
      {name:'bench',id:'side-seat',x:X-.65,z:2.2,turn:3,options:{width:1.8,finish:trim,frame}},
      ...(unit?[{name:'lightSwitch',id:'unit-switch',x:boundary+.08,z:4.65,turn:3}]:
        [{name:'bench',id:'lobby-seat',x:unitCenter,z:-Z+.85,options:{frame,finish:trim}}])]
    const f=assembleModules(modules,{shell,...furniture,lightSwitch})
    if(unit) {
      f.interactions=f.interactions.map(o=>({...o,unit:unit.number,...(o.model==='lightSwitch'?{circuitUnit:unit.index}:{})}))
      f.parts=f.parts.map(p=>p.color==='switch-rocker'?{...p,circuitUnit:unit.index}:p)
    }
    return f
  })
  const stairs=stairStack({halfWidth:2,run,depth,rise,steps:10,color:'concrete',rail:frame},levels-1)
  const stairRoutes=stairs.routes.map(route=>route.map(([x,y,z])=>[x+coreX,y+lift,z+front]))
  const model=assembly(),top=lift+levels*rise
  for(let level=0;level<levels;level++) {
    const f=floors[level],unit=unitAt(level),y=lift+level*rise
    model.parts.push(...atHeight(f.parts,y));model.panes.push(...atHeight(f.panes,y))
    model.doors.push(...f.doors.map(d=>({...d,floorY:y,level,...(d.turn===3&&unit?{unit:unit.number}:{})})))
    model.interactions.push(...placeInteractions(f.interactions,{y,prefix:'floor-'+level}))
    const slab=(x0,x1,z0,z1,finish='oak')=>{
      model.solid(finish,x1-x0,.2,z1-z0,(x0+x1)/2,y-.1,(z0+z1)/2)
      model.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
    }
    if(!level) slab(-X,X,-Z,Z,'porcelain')
    else {
      slab(boundary,X,bedroomZ,Z)
      slab(split,X,-Z,bedroomZ)
      slab(boundary,split,-Z,bedroomZ,unit?.rooms===2?'oak':'porcelain')
      slab(-X,boundary,-Z,back,'porcelain')
      slab(-X,boundary,front,Z,'porcelain')
    }
    if(unit) {
      const label=assembly();signText(label,String(unit.number),0,2.86,.025,.055,1,frame)
      const shifted=assembly();shifted.add(label,boundary-.14,3.1,3)
      model.parts.push(...atHeight(shifted.parts,y).map(p=>({...p,interior:true})))
    }
    // Individual architectural treatments; never raise trim past the slab.
    if(style==='brick'||style==='deco') {
      model.box(trim,2*X+.26,.15,.25,0,y+rise-.16,Z+.10)
      model.box(trim,2*X+.26,.15,.25,0,y+rise-.16,-Z-.10)
    }
    if(style==='modern') {
      model.box(trim,unitWidth+.15,.18,.42,unitCenter,y+.64,Z+.15)
      model.box(trim,.35,.18,2*Z+.15,X+.12,y+.64,0)
    }
    if(style==='tower'&&level%2===0) model.box(trim,unitWidth,.40,.28,unitCenter,y+.50,Z+.12)
  }
  model.parts.push(...atHeight(stairs.parts,lift).map(p=>({...p,position:[p.position[0]+coreX,p.position[1],p.position[2]+front]})))
  model.solid('dark-concrete',2*X+.24,.32,2*Z+.24,0,-.17,0)
  model.solid('slate-metal',2*X+.35,.24,2*Z+.35,0,top-.12,0)
  for(const s of [-1,1]) {
    model.box(frame,2*X+.55,.4,.28,0,top+.12,s*(Z+.14))
    model.box(frame,.28,.4,2*Z+.55,s*(X+.14),top+.12,0)
  }
  if(style==='brick') {
    for(const x of [-X+.23,boundary+.13,X-.23]) model.box(trim,.24,top-.3,.3,x,top/2,Z+.15)
    model.box(frame,2*X+.55,.25,2*Z+.45,0,top+.42,0)
  } else if(style==='deco') {
    for(const x of [boundary-.35,boundary-.58,boundary-.81]) model.box(trim,.14,top-3, .30,x,(top+3)/2,Z+.22)
    model.box(trim,4.4,.74,1.05,coreX,top+.67,Z-.35)
    model.box(frame,3.3,.42,1.1,coreX,top+1.24,Z-.35)
  } else if(style==='modern') {
    model.box(frame,.28,top-2.9,.35,boundary+.12,(top+2.9)/2,Z+.22)
    model.box(trim,2*X+.5,.14,.42,0,top+.4,Z+.18)
  } else {
    for(const x of [boundary+.25,unitCenter,X-.25]) model.box(trim,.24,top-3,.35,x,(top+3)/2,Z+.2)
    for(const x of [coreX,unitCenter]) model.box(frame,2.2,.85,2,x,top+.43,-2)
  }
  model.box(frame,3.6,.24,1.25,coreX,2.83,Z+.58)
  signText(model,'APARTMENTS',coreX,3.08,Z+.20,.055,1,trim)
  const storeys={
    levelAt:y=>Math.max(0,Math.min(levels-1,Math.round((y-lift)/rise))),
    floorY(y){return lift+this.levelAt(y)*rise},
    walls:floors.map(f=>f.walls),
    isStair:(x,z)=>x>-X&&x<boundary&&z>=back&&z<front,
    contains:(x,z)=>Math.abs(x)<X&&Math.abs(z)<Z,
    heightAt(x,z,y){return this.isStair(x,z)?lift+stairs.elevation(x-coreX,z-front,y-lift):this.floorY(y)}
  }
  return {model,plan:floorPlan(0),door:doorParts(model.doors[0],colors),storeys,stairRoutes,units,boundary}
}
export const apartmentVariantDesigns=Object.fromEntries(Object.keys(apartmentVariants).map(type=>[type,compileApartmentVariant(type)]))
