import { assembly, assembleModules, atHeight, compilePlan, doorParts, stairStack } from './kit.js'
import { components } from './components.js'
import { serviceCounter, signText } from './restaurant-kit.js'

// One-storey clinic occupies the full ground plan; the right-rear ward
// tower rises three more storeys. Keep the foundation within the 24 m pads.
export const hospitalRise = 3.4, hospitalLevels = 4
const lift = .0625, X = 11.75, Z = 8
const towerLeft = 0, towerRight = X, towerFront = 4.5
const coreX = 6, coreHalf = 1.8, stairFront = 0, stairDepth = 6.2, run = 4
const stairBack = stairFront-stairDepth, wardFront = .65
const colors = {siding:'ivory',trim:'ivory',frame:'steel',wood:'blue-siding',
  base:'buff-brick',floor:'porcelain',plaster:'plaster'}
const window = (center,width)=>({kind:'window',center,width})
const door = center=>({kind:'door',center,width:1.8})
const across = (at,start,end,openings=[],exterior=false,finish)=>
  ({axis:'x',at,start,end,openings,exterior,finish})
const along = (at,start,end,openings=[],exterior=false,finish)=>
  ({axis:'z',at,start,end,openings,exterior,finish})
const light = (x,z)=>({x,z,height:hospitalRise-.13,width:1.5,light:'cool-light'})

// Extend the upper side walls all the way to the ward fronts so the
// rooms cannot be seen or entered around the stairwell corners.
const stairWalls = (sideEnd=stairFront)=>[
  along(coreX-coreHalf,-Z,sideEnd),along(coreX+coreHalf,-Z,sideEnd),
  across(stairBack,coreX-coreHalf,coreX+coreHalf),
  along(coreX,-run,stairFront)
]

export const hospitalPlan = {
  width:2*X,depth:2*Z,height:hospitalRise,colors,slabs:false,
  walls:[
    across(Z,-X,X,[window(-9,3),window(-5,2.8),door(-1.5),window(3.6,3),window(8.7,3.4)],true,'buff-brick'),
    across(-Z,-X,X,[window(-8.5,3.2),window(-2,2.2),window(2.1,2.2),window(9.8,2.2)],true,'buff-brick'),
    along(-X,-Z,Z,[window(-5.5,2.4),window(-.5,2.4),window(5,3.2)],true,'buff-brick'),
    // Exam rooms and a clear corridor from the lobby to the ward stairs.
    along(-4,-Z,2,[door(-5.5),door(-.5)]),
    across(-3,-X,-4),across(2,-X,-4),
    // Separate side entrance into the treatment area.
    along(X,-Z,Z,[window(-5.3,2.5),window(-.8,2.5),door(5)],true,'buff-brick'),
    ...stairWalls(),
    // No descending staircase at ground level.
    across(stairFront,coreX,coreX+coreHalf)
  ],
  ceilingLights:[light(-8,-5.5),light(-8,-.5),light(-8,5),light(-1.5,5),
    light(-1.5,-3),light(2,2),light(9.8,2),light(9.8,-4),light(2,-4)]
}

function wardPlan(level) {
  return {
    width:towerRight-towerLeft,depth:towerFront+Z,height:hospitalRise,colors,slabs:false,
    walls:[
      across(towerFront,towerLeft,4.1,[window(2.1,2.4)],true),
      across(towerFront,4.1,7.9,[window(6,2.3)],true,'sage-siding'),
      across(towerFront,7.9,towerRight,[window(9.85,2.4)],true),
      across(-Z,towerLeft,towerRight,[window(2.1,2.4),window(6,2.1),window(9.8,2.4)],true),
      along(towerLeft,-Z,towerFront,[window(-5,2.5),window(-1,2.5),window(2.7,2.1)],true),
      along(towerRight,-Z,towerFront,[window(-5,2.5),window(-1,2.5),window(2.7,2.1)],true),
      ...stairWalls(wardFront),
      across(wardFront,towerLeft,coreX-coreHalf,[door(2.1)]),
      across(wardFront,coreX+coreHalf,towerRight,[door(9.85)]),
      // No ascending staircase above the final floor.
      ...(level===hospitalLevels-1 ? [across(stairFront,coreX-coreHalf,coreX)] : [])
    ],
    ceilingLights:[light(2,-5),light(2,-1.4),light(10,-5),light(10,-1.4),light(6,2.75)]
  }
}

// Low-poly shared fixture definitions. A bed is solid for walking, but
// the mattress and pillow are simple coloured boxes.
function bed(exam=false) {
  const out = assembly()
  const w = 1.12, d = exam ? 2.05 : 2.22
  out.box('steel',w*.84,.46,d*.85,0,.23,0)
  out.box('zinc',w,.13,d,0,.525,0)
  out.box('ivory',w,.15,d,0,.665,0)
  out.box('blue-siding',w,.055,d*.61,0,.765,d*.18)
  out.box('plaster',w*.72,.11,.43,0,.795,-d*.32)
  if (!exam) out.box('steel',w,1,.09,0,.5,-d/2)
  out.walls.push({x:0,z:0,hx:w/2,hz:d/2})
  return out
}
// Compact bedside crash cart/terminal: cabinet, drawer fronts, casters
// and a small monitor. Keep it in the shared opaque building batch.
function medicalCart() {
  const out = assembly()
  out.box('zinc',.72,.77,.62,0,.49,0)
  out.box('blue-siding',.74,.09,.64,0,.92,0)
  for (const y of [.28,.52,.75]) out.box('ivory',.61,.19,.035,0,y,.315)
  for (const x of [-.24,.24]) for (const z of [-.19,.19])
    out.box('steel',.12,.13,.12,x,.065,z)
  out.box('steel',.12,.2,.12,0,1.06,-.08)
  out.box('steel',.55,.36,.13,0,1.33,-.08)
  out.box(0x61b6aa,.47,.27,.025,0,1.33,0)
  out.walls.push({x:0,z:0,hx:.37,hz:.33})
  return out
}
function bench() {
  const out = assembly()
  out.box('steel',2.25,.32,.42,0,.16,0)
  out.box('blue-siding',2.45,.15,.6,0,.4,0)
  out.box('blue-siding',2.45,.56,.11,0,.69,-.25)
  out.walls.push({x:0,z:0,hx:1.225,hz:.3})
  return out
}

const ground = assembleModules([
  {name:'shell'},
  {name:'awning',x:-1.5,z:Z,options:{width:6.2,depth:1.65,clearance:2.8,finish:'slate-metal',lining:'ivory'}},
  {name:'reception',x:-7.6,z:3.45},
  {name:'bench',x:-8.8,z:6.7,turn:2},
  {name:'bench',x:7,z:6.7,turn:2},
  {name:'exam',x:-8.5,z:-5.5},
  {name:'exam',x:-8.5,z:-.5},
  {name:'exam',x:10.2,z:2.2}
],{...components,shell:compilePlan(hospitalPlan),reception:serviceCounter(4.5,.85,'sage-siding'),
  bench:bench(),exam:bed(true)})

const floors = [ground]
for (let level=1;level<hospitalLevels;level++) {
  floors.push(assembleModules([{name:'shell'},
    ...[1.05,10.7].map(x=>({name:'bed',x,z:-4.8})),
    ...[3.15,8.8].map(x=>({name:'cart',x,z:-5.7}))
  ],{shell:compilePlan(wardPlan(level)),bed:bed(),cart:medicalCart()}))
}
const stairs = stairStack({halfWidth:coreHalf,run,depth:stairDepth,rise:hospitalRise,steps:10,
  color:'concrete',rail:'steel'},hospitalLevels-1)

export const hospital = assembly()
hospital.add(ground)
for (let level=1;level<hospitalLevels;level++) {
  const f=floors[level], y=level*hospitalRise+lift
  hospital.parts.push(...atHeight(f.parts,y))
  hospital.panes.push(...atHeight(f.panes,y))
  hospital.doors.push(...f.doors.map(d=>({...d,floorY:y})))
}
hospital.parts.push(...atHeight(stairs.parts,lift).map(p=>
  ({...p,position:[p.position[0]+coreX,p.position[1],p.position[2]+stairFront]})))

// Flat floor slabs: only the actual tower has upper floors, and each
// slab has an open stairwell. The ground wing's roof is not walkable.
function slab(x0,x1,z0,z1,y,color='porcelain',thickness=.2) {
  hospital.box(color,x1-x0,thickness,z1-z0,(x0+x1)/2,y-thickness/2,(z0+z1)/2)
  hospital.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
}
hospital.box('dark-concrete',2*X+.3,.35,2*Z+.3,0,-.15,0)
slab(-X,X,-Z,Z,lift)
for (let level=1;level<hospitalLevels;level++) {
  const y=level*hospitalRise+lift
  slab(towerLeft,coreX-coreHalf,-Z,towerFront,y)
  slab(coreX+coreHalf,towerRight,-Z,towerFront,y)
  slab(coreX-coreHalf,coreX+coreHalf,-Z,stairBack,y)
  slab(coreX-coreHalf,coreX+coreHalf,stairFront,towerFront,y)
}
slab(-X-.15,0,-Z-.15,Z+.15,hospitalRise+.18,'slate-metal')
slab(0,X+.15,towerFront,Z+.15,hospitalRise+.18,'slate-metal')
const top=hospitalLevels*hospitalRise+lift
slab(towerLeft-.15,towerRight+.15,-Z-.15,towerFront+.15,top+.18,'slate-metal')

// Ground-level geometric lettering and separate high blue illuminated H.
hospital.box('slate-metal',6.4,.84,.2,-1.5,3.28,Z+1.63)
signText(hospital,'HOSPITAL',-1.5,3.28,Z+1.75,.105)
const emergency=assembly()
emergency.box('steel',3.9,.5,.08,0,2.92,.04)
signText(emergency,'EMERGENCY',0,2.92,.1,.066)
hospital.add(emergency,X+.13,5,1)
hospital.box('sage-siding',3.85,2.2,.8,coreX,top+1.1,towerFront-.17)
hospital.box('slate-metal',4.1,.22,1.05,coreX,top+2.3,towerFront-.17)
for (const dx of [-.68,.68]) {
  hospital.box('blue-light',.34,1.74,.09,coreX+dx,top+1.05,towerFront+.29)
  hospital.parts.at(-1).lamp={kind:'sign',aim:[0,0,1]}
}
hospital.box('blue-light',1.02,.34,.09,coreX,top+1.05,towerFront+.29)
hospital.parts.at(-1).lamp={kind:'sign',aim:[0,0,1]}

const towerContains = (x,z)=>x>towerLeft && x<towerRight && z>-Z && z<towerFront
export const hospitalStoreys = {
  levelAt:y=>Math.max(0,Math.min(hospitalLevels-1,Math.round((y-lift)/hospitalRise))),
  floorY(y) {return lift+this.levelAt(y)*hospitalRise},
  walls:floors.map(f=>f.walls),
  isStair:(x,z)=>Math.abs(x-coreX)<coreHalf && z>=stairBack && z<stairFront,
  contains(x,z,y) {return this.levelAt(y)===0 ? Math.abs(x)<X && Math.abs(z)<Z : towerContains(x,z)},
  heightAt(x,z,y) {
    if (this.isStair(x,z)) return lift+stairs.elevation(x-coreX,z-stairFront,y-lift)
    return towerContains(x,z) ? this.floorY(y) : lift
  }
}
export const hospitalDoor=doorParts(hospital.doors[0],colors)
