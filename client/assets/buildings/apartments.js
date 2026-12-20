import { variantUnits } from './apartment-specs.js'
import { components } from './components.js'
import { part } from '../shapes.js'
import { assembleModules, compilePlan, atHeight, doorParts, stairStack } from './kit.js'
import { placeInteractions } from './interaction-kit.js'
import { lightSwitch } from './light-switch.js'
import { apartments2Units } from './apartments2.js'

const colors = {siding:'red-brick',base:'brown-brick',plaster:'plaster',trim:0xf4e6cb,
  frame:'steel',wood:'cedar',floor:'oak'}
export const slab = .065, levels = 5, rise = 3.5, halfWidth = 10, halfDepth = 8, core = 2
// Unit index 1..10 is also the per-vertex circuit selector. Zero is common
// space, which is always powered. Numbers match the existing door signage
// and population residence assignments.
export const apartmentUnits=Object.freeze(Array.from({length:levels*2},(_,i)=>Object.freeze({
  index:i+1,level:Math.floor(i/2),side:i%2===0?-1:1,number:(Math.floor(i/2)+1)*100+i%2+1
})))
export function apartmentUnitIndex(level,x) {return level*2+(x<0?1:2)}
export function apartmentUnitsFor(type) {
  return type==='apartments2'?apartments2Units:type==='apartments1'?apartmentUnits:variantUnits(type)
}
export function apartmentCircuit(site,index) {
  const unit=apartmentUnitsFor(site.type??'apartments1')?.[index-1]
  return unit?(site.type??'apartments1')+'/'+site.id+'/unit-'+unit.number:null
}
export function apartmentResidenceId(site,index) {
  const unit=apartmentUnitsFor(site.type??'apartments1')?.[index-1]
  return unit?(site.type??'apartments1')+':'+site.id+':'+unit.number:null
}
const run = 5, steps = 10
export const stairs = stairStack({halfWidth:core,run,depth:halfDepth,rise,steps,
  color:0xa39e96,rail:colors.wood},levels-1)
const windowAt = (center,width)=>({kind:'window',center,width})
const door = center=>({kind:'door',center,width:1.6})
const passage = center=>({kind:'passage',center,width:1.55})
const xWall = (at,start,end,openings=[],exterior=false)=>({axis:'x',at,start,end,openings,exterior})
const zWall = (at,start,end,openings=[],exterior=false)=>({axis:'z',at,start,end,openings,exterior})

// Two mirrored units wrap around the lobby. The rear strip holds a
// 3.4 m bathroom and a 4.6 m kitchen, both opening onto the main room.
export function storeyPlan(level) {
  const bay = x=>level ? [{kind:'sliding',center:x-.9,width:1.6},windowAt(x+.9,1.6)] : [windowAt(x,3.4)]
  const walls = [
    xWall(8,-10,10,[...bay(-7.5),windowAt(-3,2.1),
      level ? windowAt(0,2.6) : door(0),windowAt(3,2.1),...bay(7.5)],true),
    xWall(-8,-10,10,[windowAt(-7.7,2.5),windowAt(-3.7,1.25),
      windowAt(0,2.3),windowAt(3.7,1.25),windowAt(7.7,2.5)],true),
    xWall(4.5,-5,5,[door(-3.5),{kind:'passage',center:0,width:3.6},door(3.5)]),
    zWall(0,-run,0)
  ]
  for (const s of [-1,1]) {
    const a = s*core, b = s*halfWidth
    const openings = [passage(s*3.7),passage(s*7.6)].sort((l,r)=>l.center-r.center)
    walls.push(zWall(a,-8,4.5),zWall(s*5,4.5,8),zWall(s*5.4,-8,-3),
      xWall(-3,Math.min(a,b),Math.max(a,b),openings),
      zWall(b,-8,8,[windowAt(-5.5,2.5),windowAt(.5,3.3),windowAt(5.6,2.5)],true))
  }
  // Close off the unused ends of the stairwell.
  if (!level) walls.push(xWall(0,0,core))
  if (level===levels-1) walls.push(xWall(0,-core,0))
  return {width:20,depth:16,height:rise,slabs:false,colors,walls}
}

const decks = [-7.5,7.5].map(x=>({name:'balcony',x,z:halfDepth,options:{width:4.3,depth:2.2}}))
export function onBalcony(x,z) {
  return decks.some(d=>Math.abs(x-d.x)<=d.options.width/2 && z>=d.z && z<=d.z+d.options.depth)
}
export const floors = Array.from({length:levels},(_,i)=>{
  const floor = compilePlan(storeyPlan(i))
  const fixtures = assembleModules([
    {name:'ceilingLight',z:2},
    ...[-1,1].flatMap(s=>[
      {name:'ceilingLight',x:s*6.85,z:1.8},
      {name:'ceilingLight',x:s*7.55,z:-5.2},
      {name:'ceilingLight',x:s*3.7,z:-5.2,options:{width:.7,light:'cool-light'}}
    ]),
    ...(i ? decks : [
      {name:'awning',z:8},
      {name:'sidewalk',z:9.9,options:{width:5,depth:3.8}}
    ])
  ],components)
  // Assign the existing three private fixtures per unit, and leave the
  // lobby fixture and entrance canopy on the permanently powered circuit.
  floor.parts.push(...fixtures.parts.map(p=>Math.abs(p.position[0])>core
    ? {...p,circuitUnit:apartmentUnitIndex(i,p.position[0])}:p))
  floor.panes=floor.panes.map(p=>{
    const [x,,z]=p.position
    const privateUnit=Math.abs(x)>(z>4.5?5:core)
    return privateUnit?{...p,circuitUnit:apartmentUnitIndex(i,x)}:p
  })
  floor.walls.push(...fixtures.walls)
  floor.interactions=[...fixtures.interactions]
  for(const unit of apartmentUnits.filter(u=>u.level===i)) {
    // Entry partition is 16 cm thick. Mount the switch on the inside,
    // outside the door swing, next to the outer jamb of the unit's door.
    const sw=assembleModules([{name:'lightSwitch',id:'unit-'+unit.number,x:unit.side*4.75,z:4.5-.08}],
      {lightSwitch})
    floor.parts.push(...sw.parts.map(p=>({...p,circuitUnit:unit.index})))
    floor.interactions.push(...sw.interactions.map(o=>({...o,circuitUnit:unit.index,unit:unit.number})))
  }
  return floor
})
export const apartmentInteractions=floors.flatMap((floor,level)=>
  placeInteractions(floor.interactions,{y:level*rise,prefix:'floor-'+level}))
// Keep the original entrance and apartment numbers stable in shared sessions.
const openings = floors.flatMap((floor,level)=>floor.doors.map(d=>({...d,level})))
export const apartmentDoors = [...openings.filter(d=>!d.slide),...openings.filter(d=>d.slide)]
export const unitDoor = doorParts(apartmentDoors[0],colors)

// Small geometric numerals keep the lobby signs in the opaque batch.
function sign(parts,number,x,y,z) {
  const digits = String(number)
  parts.push(part('box',colors.frame,.17*digits.length+.15,.38,.05,x,y,z))
  const strokes = ['abcdef','bc','abdeg','abcdg','bcfg','acdfg']
  const segments = {a:[0,.1],b:[.05,.05],c:[.05,-.05],d:[0,-.1],
    e:[-.05,-.05],f:[-.05,.05],g:[0,0]}
  for (let i=0;i<digits.length;i++) {
    const center = x+(i-(digits.length-1)/2)*.17
    for (const key of strokes[digits[i]]) {
      const [dx,dy] = segments[key]
      parts.push(part('box',colors.trim,dx ? .023 : .12,dx ? .105 : .023,.012,center+dx,y+dy,z+.03))
    }
  }
}

export function apartmentModel() {
  const parts = [], panes = []
  function box(color,...dimensions) { parts.push(part('box',color,...dimensions)) }
  function solid(color,...dimensions) { parts.push({...part('box',color,...dimensions),blocksLight:true}) }
  const {frame,trim,wood} = colors
  const top = levels*rise
  // Top touches the underside of the ground slab, never its visible face.
  solid('dark-concrete',20.4,.4,16.4,0,-.4,0)
  for (const [i,floor] of floors.entries()) {
    const y = i*rise
    const start=parts.length
    sign(parts,i+1,0,y+1.65,.13)
    for(let j=start;j<parts.length;j++) parts[j].interior=true
    parts.push(...atHeight(floor.parts,y))
    panes.push(...atHeight(floor.panes,y))
    // The floor slab doubles as the ceiling below. Leave the stair void open.
    for (const s of [-1,1]) {
      const start=parts.length
      sign(parts,apartmentUnits[apartmentUnitIndex(i,s)-1].number,s*3.5,y+2.94,4.62)
      for(let j=start;j<parts.length;j++) parts[j].interior=true
      solid(colors.floor,8,.2,16,s*6,y-.1,0)
      parts.at(-1).face = {normal:[0,-1,0],finish:colors.plaster}
      box('porcelain',3.3,.015,4.8,s*3.7,y+.0075,-5.5)
      parts.at(-1).interior=true
      box('sandstone',4.5,.015,4.8,s*7.7,y+.0075,-5.5)
      parts.at(-1).interior=true
      box(0xa6a49d,3,.02,3.5,s*3.5,y+.01,6.25)
      parts.at(-1).interior=true
      // Projecting frames around the paired front bays.
      if (!i) box(trim,5.2,.24,.8,s*7.5,y+.12,8.26)
      box(frame,3.8,.13,.6,s*7.5,y+2.91,8.31)
      // Keep facade trim just below the next storey's finished slab/deck.
      box(trim,20.45,.18,.36,0,y+rise-.12,s*8)
      box(trim,.36,.18,16,s*10,y+rise-.12,0)
    }
    solid(0xa6a49d,4,.2,8,0,y-.1,4)
  }
  parts.push(...stairs.parts)
  for (const s of [-1,1]) {
    box(frame,.44,top,.66,s*5,top/2,8.31)
    box(trim,.46,top,.46,s*9.91,top/2,8)
    box(frame,.42,top,.42,s*1.61,top/2,8.16)
    box(frame,20.8,.62,.38,0,top+.22,s*8.2)
    box(frame,.38,.62,16.4,s*10.2,top+.22,0)
    box(0x97a1a2,3,.94,2,s*5,top+.55,-2)
    box(frame,3.12,.14,2.14,s*5,top+1.04,-2)
    for (let j=0;j<4;j++) box(wood,.12,top-3.3,.35,s*(4.3+j*.15),(top+3.3)/2,8.2)
  }
  solid(0x626d72,20.5,.25,16.5,0,top,0)
  for (const s of [-1,1]) {
    box('warm-light',.18,1,.19,s*1.2,1.68,8.22)
    parts.at(-1).lamp = {kind:'porch',aim:[0,-1,.45]}
  }
  return {parts,panes,doors:apartmentDoors,interactions:apartmentInteractions}
}
