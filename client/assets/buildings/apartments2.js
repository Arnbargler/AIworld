import { assembly,assembleModules,atHeight,compilePlan,doorParts,stairStack,wallFixture } from './kit.js'
import { furniture } from './furniture.js'
import { lightSwitch } from './light-switch.js'
import { placeInteractions } from './interaction-kit.js'
import { signText } from './restaurant-kit.js'

// Compact Art Deco tower: one common stair core and five private homes.
export const apartments2Rise=3.5, apartments2Levels=6, apartments2Lift=.0625
const X=6,Z=6.5,coreX=-4,coreHalf=2,front=.5,depth=6.25,run=4.65,back=front-depth
const green=0x45675b, dark=0x294a41, cream=0xe2d0ae, brass=0xb69456
const colors={siding:'buff-brick',base:'buff-brick',trim:green,frame:dark,wood:dark,floor:'oak',plaster:'plaster'}
export const apartments2Units=Object.freeze(Array.from({length:5},(_,i)=>Object.freeze({
  index:i+1,level:i+1,number:(i+2)*100+1
})))
const window=(center,width,style='standard')=>({kind:'window',center,width,style})
const door=center=>({kind:'door',center,width:1.6})
const passage=center=>({kind:'passage',center,width:1.55})
const across=(at,start,end,openings=[],exterior=false,finish)=>({axis:'x',at,start,end,openings,exterior,finish})
const along=(at,start,end,openings=[],exterior=false)=>({axis:'z',at,start,end,openings,exterior})
const light=(x,z,width=1.2)=>({x,z,width,height:apartments2Rise-.14,light:'warm-light'})
function floorPlan(level) {
  return {width:2*X,depth:2*Z,height:apartments2Rise,colors,slabs:false,
    walls:[
      across(Z,-X,-5.1,[],true),
      across(Z,-5.1,-2.9,[window(-4,1.45)],true,green),
      across(Z,-2.9,-2,[],true),
      across(Z,-2,X,level?[window(2.05,6.85,'deco-bay')]:
        [window(-1.4,.85,'deco-lobby'),door(.2),window(3.5,4.4,'deco-lobby')],true),
      across(-Z,-X,X,[window(-4,1.4),window(-.3,1.7),window(3.9,2.8)],true),
      along(-X,-Z,Z,[window(-3.9,1.35),window(2.9,1.6)],true),
      along(X,-Z,Z,[window(-4,2.55),window(.6,2.65),window(4.65,2.95,level?'deco-bay':'deco-lobby')],true),
      along(-2,-Z,level?Z:front,level?[door(3.1)]:[]),
      across(back,-X,-2),
      along(coreX,front-run,front),
      ...(level===0?[across(front,coreX,-2)]:[]),
      ...(level===apartments2Levels-1?[across(front,-X,coreX)]:[]),
      ...(level?[
        across(-2.1,-2,X,[passage(-.2),passage(3.65)]),
        along(1.5,-Z,-2.1)
      ]:[])
    ],
    ceilingLights:level?[light(-4,3.6),light(1.5,2.8),light(3.7,-4.1),light(-.25,-4.4,.8)]:
      [light(-4,3.6),light(.6,3.3),light(3.8,-2.8)]
  }
}
export const apartments2Plan=floorPlan(0)
const floors=Array.from({length:apartments2Levels},(_,level)=>{
  const shell=compilePlan(floorPlan(level))
  // The rear wall is solid even where the stairwell has no ceiling slab.
  // The small sconce projects only 14 cm into the stairwell.
  shell.parts.push(...wallFixture(-4,back+.08,2.95,.8,dark))
  // Stairwell/common windows and fixtures never use a private circuit.
  if(level) {
    shell.panes= shell.panes.map(p=>p.position[0]>-2?{...p,circuitUnit:level}:p)
    shell.parts= shell.parts.map(p=>p.interior&&p.position[0]>-2&&p.position[1]>apartments2Rise-.25?
      {...p,circuitUnit:level}:p)
  }
  const f=assembleModules([{name:'shell'},...(level?[
    {name:'bench',id:'living-seat',x:3.85,z:5.55,turn:2,options:{finish:green,frame:dark}},
    {name:'bench',id:'living-wall-seat',x:1.72,z:-1.70,options:{width:1.85,finish:green,frame:dark}},
    {name:'serviceCounter',id:'kitchen-counter',x:5.36,z:1.85,turn:3,options:{width:2.25,depth:.75,finish:green}},
    {name:'refrigerator',id:'kitchen-fridge',x:5.25,z:-.95,turn:3,options:{width:.85,height:1.85,depth:.7}},
    {name:'lightSwitch',id:'unit-switch',x:-1.92,z:4.65,turn:3}
  ]:[
    {name:'bench',id:'lobby-east',x:3.9,z:5.55,turn:2,options:{finish:green,frame:dark}},
    {name:'bench',id:'lobby-rear',x:3.9,z:-5.35,options:{finish:green,frame:dark}}
  ])],{shell,...furniture,lightSwitch})
  if(level) {
    f.interactions=f.interactions.map(o=>({...o,unit:apartments2Units[level-1].number,
      ...(o.model==='lightSwitch'?{circuitUnit:level}:{})}))
    // The switch rocker shares the apartment's circuit selector.
    f.parts=f.parts.map(p=>p.color==='switch-rocker'?{...p,circuitUnit:level}:p)
  }
  return f
})
const stairs=stairStack({halfWidth:coreHalf,run,depth,rise:apartments2Rise,steps:10,color:'concrete',rail:dark},apartments2Levels-1)
export const apartments2StairRoutes=stairs.routes.map(route=>route.map(([x,y,z])=>[x+coreX,y+apartments2Lift,z+front]))
export const apartments2=assembly()
const building=apartments2
for(let level=0;level<apartments2Levels;level++) {
  const f=floors[level],y=apartments2Lift+level*apartments2Rise
  building.parts.push(...atHeight(f.parts,y))
  building.panes.push(...atHeight(f.panes,y))
  building.doors.push(...f.doors.map(d=>({...d,floorY:y,level})))
  building.interactions.push(...placeInteractions(f.interactions,{y,prefix:'floor-'+level}))
  // Slabs meet at their edges instead of overlapping finished surfaces.
  const slab=(x0,x1,z0,z1,finish='oak')=>{
    building.solid(finish,x1-x0,.2,z1-z0,(x0+x1)/2,y-.1,(z0+z1)/2)
    building.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
  }
  if(!level) slab(-X,X,-Z,Z,'porcelain')
  else {
    slab(-2,X,-2.1,Z)
    slab(1.5,X,-Z,-2.1)
    slab(-2,1.5,-Z,-2.1,'porcelain')
    slab(-X,-2,-Z,back,'porcelain')
    slab(-X,-2,front,Z,'porcelain')
  }
  if(level) {
    // Door number visible from the common lobby; no additional texture.
    const plaque=assembly()
    signText(plaque,String(apartments2Units[level-1].number),0,2.89,.025,.055,1,dark)
    const shifted=assembly();shifted.add(plaque,-2.14,3.1,3)
    building.parts.push(...atHeight(shifted.parts,y).map(p=>({...p,interior:true})))
  }
  // Green sill bands and cream lintels wrap the corners continuously.
  if(level) {
    building.box(green,7.65,.29,.34,2.45,y+.68,Z+.1)
    building.box(green,.34,.29,3.65,X+.1,y+.68,4.675)
    for(const h of [.475,.885,3.01]) {
      building.box(cream,7.65,.12,.38,2.45,y+h,Z+.1)
      building.box(cream,.38,.12,3.65,X+.1,y+h,4.675)
    }
  }
}
building.parts.push(...atHeight(stairs.parts,apartments2Lift).map(p=>({...p,position:[p.position[0]+coreX,p.position[1],p.position[2]+front]})))
const top=apartments2Lift+apartments2Rise*apartments2Levels
building.solid('dark-concrete',2*X+.25,.32,2*Z+.25,0,-.17,0)
building.solid('slate-metal',2*X+.34,.24,2*Z+.34,0,top-.12,0)
for(const side of [-1,1]) {
  building.box(dark,2*X+.48,.48,.3,0,top+.17,side*(Z+.12))
  building.box(dark,.3,.48,2*Z+.48,side*(X+.12),top+.17,0)
  for(const x of [-5.78,-2.45,5.78])
    building.box(cream,.18,top-3.3,.22,x,(top+3.3)/2,side*(Z+.17))
}
for(const x of [-2.85,-2.62,-2.39])
  building.box(green,.14,top-3.3,.33,x,(top+3.3)/2,Z+.21)
// Crown: stepped parapet and thin contrasting metal cap, not extra storeys.
let crownY=top+.4
for(const [w,h] of [[4.2,.65],[3.4,.48],[2.6,.35]]) {
  building.box(cream,w,h,1.1,-3.65,crownY+h/2,Z-.35)
  crownY+=h
  building.box(dark,w+.14,.09,1.22,-3.65,crownY,Z-.35)
  crownY+=.045
}
building.box(green,8.6,.3,1.45,2.0,2.83,Z+.7)
building.box(brass,8.62,.06,.08,2.0,2.7,Z+1.43)
signText(building,'APARTMENTS',.2,3.02,Z+.22,.063,1,dark)
for(const x of [-1,1.4]) {
  building.box(dark,.22,.65,.24,x,1.78,Z+.2)
  building.box('warm-light',.16,.52,.14,x,1.78,Z+.36)
  building.parts.at(-1).lamp={kind:'porch',aim:[0,-1,.4]}
}
// Front entrance remains flat and accessible beneath the canopy.
export const apartments2Storeys={
  levelAt:y=>Math.max(0,Math.min(apartments2Levels-1,Math.round((y-apartments2Lift)/apartments2Rise))),
  floorY(y){return apartments2Lift+this.levelAt(y)*apartments2Rise},
  walls:floors.map(f=>f.walls),
  isStair:(x,z)=>x>-X&&x<-2&&z>=back&&z<front,
  contains:(x,z)=>Math.abs(x)<X&&Math.abs(z)<Z,
  heightAt(x,z,y){return this.isStair(x,z)?apartments2Lift+stairs.elevation(x-coreX,z-front,y-apartments2Lift):this.floorY(y)}
}
export const apartments2Door=doorParts(building.doors[0],colors)
