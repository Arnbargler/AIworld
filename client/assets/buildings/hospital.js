import { assembly, assembleModules, atHeight, compilePlan, doorParts, stairStack } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { placeInteractions } from './interaction-kit.js'
import { signText } from './restaurant-kit.js'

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

const ground = assembleModules([
  {name:'shell'},
  {name:'awning',x:-1.5,z:Z,options:{width:6.2,depth:1.65,clearance:2.8,finish:'slate-metal',lining:'ivory'}},
  {name:'receptionCounter',id:'reception',x:-7.6,z:3.45},
  {name:'bench',id:'waiting-west',x:-8.8,z:6.7,turn:2},
  {name:'bench',id:'waiting-east',x:7,z:6.7,turn:2},
  {name:'bench',id:'waiting-side',x:-10.85,z:5.05,turn:1},
  {name:'bench',id:'waiting-midwest',x:-5.6,z:6.7,turn:2},
  {name:'bench',id:'waiting-mideast',x:3.5,z:6.7,turn:2},
  {name:'examBed',id:'exam-1',x:-8.5,z:-5.5},
  {name:'examBed',id:'exam-2',x:-8.5,z:-.5},
  {name:'examBed',id:'exam-3',x:10.2,z:2.2}
],{...components,...furniture,shell:compilePlan(hospitalPlan)})

const floors = [ground]
for (let level=1;level<hospitalLevels;level++) {
  floors.push(assembleModules([{name:'shell'},
    ...[1.05,10.7].map((x,i)=>({name:'bed',id:'ward-'+(i+1)+'-bed',x,z:-4.8})),
    ...[3.15,8.8].map((x,i)=>({name:'medicalCart',id:'ward-'+(i+1)+'-cart',x,z:-5.7}))
  ],{...furniture,shell:compilePlan(wardPlan(level))}))
}
const stairs = stairStack({halfWidth:coreHalf,run,depth:stairDepth,rise:hospitalRise,steps:10,
  color:'concrete',rail:'steel'},hospitalLevels-1)

export const hospitalStairRoutes=stairs.routes.map(route=>route.map(([x,y,z])=>[x+coreX,y+lift,z+stairFront]))

export const hospital = assembly()
hospital.add(ground,0,0,0,'ground')
for (let level=1;level<hospitalLevels;level++) {
  const f=floors[level], y=level*hospitalRise+lift
  hospital.parts.push(...atHeight(f.parts,y))
  hospital.panes.push(...atHeight(f.panes,y))
  hospital.doors.push(...f.doors.map(d=>({...d,floorY:y})))
  hospital.interactions.push(...placeInteractions(f.interactions,{y,prefix:'floor-'+level}))
}
hospital.parts.push(...atHeight(stairs.parts,lift).map(p=>
  ({...p,position:[p.position[0]+coreX,p.position[1],p.position[2]+stairFront]})))

// Flat floor slabs: only the actual tower has upper floors, and each
// slab has an open stairwell. The ground wing's roof is not walkable.
function slab(x0,x1,z0,z1,y,color='porcelain',thickness=.2) {
  hospital.solid(color,x1-x0,thickness,z1-z0,(x0+x1)/2,y-thickness/2,(z0+z1)/2)
  hospital.parts.at(-1).face={normal:[0,-1,0],finish:'plaster'}
}
hospital.solid('dark-concrete',2*X+.3,.35,2*Z+.3,0,-.15,0)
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
