import { part } from '../shapes.js'
import { assembly,assembleModules,compilePlan,doorParts,ceilingFixture } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'

const X=13,Z=9,H=3.65
const colors={siding:'slate-metal',trim:'zinc',base:'dark-concrete',frame:'steel',
  wood:0x29425a,floor:'concrete',plaster:'ivory'}
const window=(center,width)=>({kind:'window',center,width,style:'ribbon'})

export const furnitureStorePlan={
  width:2*X,depth:2*Z,height:H,colors,slabs:false,
  walls:[
    {axis:'x',at:Z,start:-X,end:X,exterior:true,openings:[
      window(-8,6.6),{kind:'door',center:0,width:2.2},window(8,6.6)]},
    {axis:'x',at:-Z,start:-X,end:X,exterior:true},
    ...[-X,X].map(at=>({axis:'z',at,start:-Z,end:Z,exterior:true,
      openings:[window(-5.4,3.4),window(0,3.4),window(5.4,3.4)]}))
  ]
}

// One item per factory. Each row leaves walkable cross aisles and a
// continuous central shopping aisle. The large mounted fixtures and
// counters use the perimeter rather than consuming two ordinary bays.
const columns=[-11.25,-8.55,-5.85,-3.15,3.15,5.85,8.55,11.25]
const row=(z,items)=>items.map(([id,category,turn=0,stand],i)=>({id,category,turn,x:columns[i],z,stand}))
const stock=[
  ...row(-6.6,[
    ['domesticBed1','Bedroom',0],['domesticBed2','Bedroom',0],
    ['domesticBed3','Bedroom',0],['domesticBed4','Bedroom',0],
    ['bed','Medical',0],['examBed','Medical',0],
    ['medicalCart','Medical'],['backlessBench','Seating',1]
  ]),
  ...row(-3.85,[
    ['desk','Office'],['pedestalDesk','Office'],['chair','Seating'],['officeChair','Office'],
    ['bench','Seating'],['waitingBench','Seating'],['diningBooth','Commercial'],['refrigerator','Kitchen']
  ]),
  ...row(-1.45,[
    ['computerTerminal','Electronics',0,{width:1,depth:.85,height:.88}],
    ['cashRegister','Commercial',0,{width:1,depth:.85,height:.88}],
    ['cooktop','Kitchen',0,{width:1.1,depth:.8,height:.9}],
    ['windowCounter','Commercial',0,{width:2.42,depth:1.03,height:.95}]
  ]),
  ...['domesticDoubleBed1','domesticDoubleBed2','domesticDoubleBed3'].map((id,i)=>
    ({id,category:'Bedroom',x:[-8.55,-3.15,5.85][i],z:3.25,turn:1})),
  {id:'pew',category:'Seating',x:-11.25,z:.95,turn:0},
  {id:'television',category:'Electronics',x:-8.55,z:.95,turn:0},
  {id:'kitchenBin',category:'Kitchen',x:-5.85,z:.95,turn:0},
  {id:'outdoorBin',category:'Commercial',x:5.85,z:.95,turn:0},
  {id:'coffeeTable',category:'Living room',x:11.25,z:.95,turn:0},
  {id:'roundTable',category:'Commercial',x:3.15,z:.95,turn:0},
  {id:'diningChair',category:'Seating',x:8.55,z:.95,turn:0},
  {id:'rangeHood',category:'Kitchen',x:-7.6,z:-8.35,turn:0,
    stand:{width:4.6,depth:1.03,height:1.55}},
  {id:'chalkboard',category:'School',x:7.6,z:-8.55,turn:0,options:{baseY:1.15}},
  {id:'receptionCounter',category:'Commercial',x:-8.5,z:7.7,turn:2},
  {id:'serviceCounter',category:'Commercial',x:8.5,z:7.7,turn:2}
]
const displayName=id=>id==='bed' ? 'Hospital Bed' : id
  .replace(/([a-z])([A-Z0-9])/g,'$1 $2').replace(/^[a-z]/,c=>c.toUpperCase())

export const furnitureStore=assembleModules([
  {name:'shell'},
  {name:'awning',z:Z,options:{width:7.1,depth:1.3,clearance:2.8,finish:'slate-metal',lining:'cedar'}}
],{...components,shell:compilePlan(furnitureStorePlan)})
const p=furnitureStore

// Concealed foundation and a continuous level, open showroom floor.
p.solid('dark-concrete',26.28,.35,18.28,0,-.15,0)
p.landing('concrete',26,.055,18,0,.035,0)

// Metadata and opaque geometry derive from the same catalogue entries.
// Stable item IDs are the furniture factory keys; display stands are not stock.
export const showroomDisplays=stock.map(({id,category,x,z,turn,stand,options={}})=>{
  const out=assembly()
  if (stand) {
    const {width:w,depth:d,height:h}=stand
    out.box('zinc',w,h,d,0,h/2,0)
    out.walls.push({x:0,z:0,hx:w/2,hz:d/2})
    options={...options,baseY:h}
  }
  const item=furniture[id](options)
  out.add(item,0,0,0,'item')
  p.add(out,x,z,turn,'display-'+id)
  const top=Math.max(...item.parts.map(piece=>piece.position[1]+piece.scale[1]/2))
  return {id,name:displayName(id),category,x,z,turn,labelY:top+.24,
    // Use for layout checks and future shopping targets; not a second collider.
    bounds:out.walls.map(w=>({...w}))}
})

// Remaining compact-display bays, not
// duplicated furniture. The main aisle stays open as the catalogue grows.
export const showroomReserve=[.95,3.25,5.55].flatMap(z=>
  columns.filter(x=>(z!==3.25||![-8.55,-3.15,5.85].includes(x))&&(z!==.95||![-11.25,-8.55,-5.85,3.15,5.85,8.55,11.25].includes(x))).map(x=>({x,z,width:z===.95&&x===-8.55?2.3:2.5,depth:1.35})))
for (const {x,z,width,depth} of showroomReserve)
  p.paint(0xb2b3af,width,.01,depth,x,.069,z)

// Three closed sawtooth roof spans. The raised north faces are glazed
// between steel mullions; the triangular ends close the side walls.
const span=6,rise=1.8,pitch=Math.atan2(rise,span)
for (const start of [-Z,-Z+span,-Z+2*span]) {
  const mid=start+span/2
  for (const x of [-X,X])
    p.parts.push({...part('shed-gable','slate-metal',span,rise,.24,x,H,mid),yaw:-Math.PI/2})
  p.parts.push({...part('box','slate-metal',span/Math.cos(pitch)+.18,.22,26.5,
    0,H+rise/2+.11,mid,-pitch),yaw:-Math.PI/2,blocksLight:true})
  // Glazing closes the upright edge of each roof tooth.
  p.panes.push(part('box','glass',26,rise,.045,0,H+rise/2,start))
  for (const y of [H+.08,H+rise-.06]) p.box('steel',26.2,.16,.17,0,y,start)
  for (let i=0;i<=8;i++) p.box('steel',.12,rise,.18,-X+26*i/8,H+rise/2,start)
  // Long suspended beams support the interior strip lighting.
  p.box('steel',25.85,.22,.22,0,H+.12,mid)
  for (const x of [-8.8,-3.4,3.4,8.8])
    p.parts.push(...ceilingFixture(x,mid,H-.055,2.2,'steel','cool-light'))
}
p.box('slate-metal',26.5,.23,.25,0,H+.12,Z+.16)

// Warm timber entrance portal and an integrated geometric shop sign.
for (const x of [-3.45,3.45]) p.box('cedar',.65,3.65,.2,x,1.825,Z+.18)
p.box('cedar',7.55,.82,.22,0,3.24,Z+.18)
p.box('slate-metal',6.55,.73,.14,0,3.15,Z+1.35)
signText(p,'FURNITURE',0,3.15,Z+1.44,.105)
export const furnitureStoreDoor=doorParts(p.doors[0],colors)
