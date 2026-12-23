import { part } from '../shapes.js'
import { assembly } from './kit.js'
import { finish } from './finishes.js'
import { furnitureInteraction } from './furniture-interactions.js'

const factoryDimensions=new WeakMap()

// Like structural components, furniture factories take plain placement options.
function furnishing(dimensions,materials,build) {
  const defaults = {...dimensions,...materials}
  const make=(options={})=>{
    for (const [key,value] of Object.entries(options)) {
      if (!Object.hasOwn(defaults,key)) throw new RangeError('Unknown furniture option '+key)
      if (Object.hasOwn(materials,key)) finish(value)
      else if (!Number.isFinite(value) || (key==='baseY' ? value<0 : value<=0))
        throw new RangeError('Invalid '+key)
    }
    const out = assembly()
    build(out,{...defaults,...options})
    return out
  }
  factoryDimensions.set(make,dimensions)
  return make
}

// Resize authored box details and their walking footprints around the same pivot.
function sized(width,height,depth,materials,build,{mounted=false}={}) {
  const dimensions = {width,height,depth}
  if (mounted) dimensions.baseY = 0
  return furnishing(dimensions,materials,(out,spec)=>{
    build(out,spec)
    const sx = spec.width/width, sy = spec.height/height, sz = spec.depth/depth
    for (const p of out.parts) {
      const [w,h,d] = p.scale, [x,y,z] = p.position
      p.scale = [w*sx,h*sy,d*sz]
      p.position = [x*sx,y*sy+(spec.baseY??0),z*sz]
    }
    for (const w of out.walls) {
      w.x *= sx
      w.z *= sz
      w.hx *= sx
      w.hz *= sz
    }
  })
}

function footprint(out,w,d,x=0,z=0) {
  out.walls.push({x,z,hx:w/2,hz:d/2})
}

const desk = furnishing({width:1.17,height:.81,depth:.52},{finish:'cedar',frame:'steel'},
  (out,{width:w,height,depth:d,finish,frame})=>{
    const h = height/.81
    out.box(finish,w,.08*h,d,0,.77*h,0)
    for (const x of [-w*.39,w*.39]) out.box(frame,.12,.74*h,d*.83,x,.37*h,0)
    footprint(out,w,d)
  })
const pedestalDesk = sized(1.77,.791,.85,{finish:'oak',frame:'dark-concrete'},(out,{finish,frame})=>{
  out.box(frame,1.65,.72,.76,0,.36,0)
  out.box(finish,1.77,.07,.85,0,.756,0)
  footprint(out,1.77,.85)
})

const chair = sized(.42,.78,.42,{finish:'blue-siding'},(out,{finish})=>{
  out.box(finish,.42,.45,.42,0,.225,0)
  out.box(finish,.42,.34,.08,0,.61,.2)
  footprint(out,.42,.48)
})
const officeChair = sized(.48,.93,.48,{finish:0x28466b},(out,{finish})=>{
  out.box(finish,.48,.48,.48,0,.24,0)
  out.box(finish,.48,.48,.09,0,.69,.195)
  footprint(out,.48,.48)
})

const bench = sized(2.45,.97,.6,{finish:'blue-siding',frame:'steel'},(out,{finish,frame})=>{
  out.box(frame,2.25,.32,.42,0,.16,0)
  out.box(finish,2.45,.15,.6,0,.4,0)
  out.box(finish,2.45,.56,.11,0,.69,-.25)
  footprint(out,2.45,.6)
})
// Open-front wooden church seating: all three positions can be approached
// directly from the aisle between rows, including the centre position.
const pew=sized(2.45,1.02,.66,{finish:'oak',frame:'cedar'},(out,{finish,frame})=>{
  out.box(finish,2.45,.12,.60,0,.415,.03)
  out.box(finish,2.38,.53,.11,0,.72,-.255)
  out.box(frame,2.45,.075,.13,0,1.0,-.255)
  for(const x of [-1.15,1.15]) {
    out.box(frame,.15,.83,.66,x,.415,0)
    out.box(finish,.18,.085,.66,x,.86,0)
  }
  out.box(frame,.15,.35,.43,0,.175,0)
  footprint(out,2.45,.66)
})
const waitingBench = sized(2.4,.92,.6,{finish:0x28466b,frame:'steel'},(out,{finish,frame})=>{
  out.box(frame,2.25,.34,.48,0,.17,0)
  out.box(finish,2.4,.12,.6,0,.4,0)
  out.box(finish,2.4,.5,.12,0,.67,.24)
  footprint(out,2.4,.6)
})
const backlessBench = sized(.8,.535,2.15,{finish:'zinc',frame:'dark-concrete'},(out,{finish,frame})=>{
  out.box(frame,.78,.46,2.12,0,.23,0)
  out.box(finish,.8,.09,2.15,0,.49,0)
  footprint(out,.78,2.12)
})

function hospitalBed(depth,height,headboard) {
  const width = 1.12
  return sized(width,height,depth,{frame:'steel',base:'zinc',mattress:'ivory',finish:'blue-siding',pillow:'plaster'},
    (out,{frame,base,mattress,finish,pillow})=>{
      out.box(frame,width*.84,.46,depth*.85,0,.23,0)
      out.box(base,width,.13,depth,0,.525,0)
      out.box(mattress,width,.15,depth,0,.665,0)
      out.box(finish,width,.055,depth*.61,0,.765,depth*.18)
      out.box(pillow,width*.72,.11,.43,0,.795,-depth*.32)
      if (headboard) out.box(frame,width,1,.09,0,.5,-depth/2)
      footprint(out,width,depth)
    })
}
const bed = hospitalBed(2.22,1,true)
const examBed = hospitalBed(2.05,.85,false)

// Domestic single beds share a 1.05 × 2.10 m footprint. The headboard
// is at -Z, like the hospital bed. Each style uses the same options and
// solid walking footprint, so layouts can swap styles without moving them.
function domesticBedding(out,{mattress,finish,pillow},bottom) {
  out.box(mattress,.94,.18,1.85,0,bottom+.09,0)
  out.box(finish,.95,.075,1.34,0,bottom+.2175,.235)
  out.box(pillow,.69,.115,.39,0,bottom+.2375,-.69)
}
function domesticBed(height,frame,base,finish,build) {
  return sized(1.05,height,2.1,{frame,base,mattress:'ivory',finish,pillow:'plaster'},(out,spec)=>{
    build(out,spec)
    footprint(out,1.05,2.1)
  })
}

// 1: Traditional square-post wooden frame with a solid head and footboard.
const domesticBed1 = domesticBed(1.1,'oak','oak',0x91b5d7,(out,spec)=>{
  const {frame,base}=spec
  for (const x of [-.475,.475]) for (const z of [-1,1]) {
    const h=z<0 ? 1.1 : .57
    out.box(frame,.1,h,.1,x,h/2,z)
  }
  out.box(frame,.85,.47,.09,0,.815,-1)
  out.box(frame,.85,.30,.09,0,.38,1)
  out.box(base,.95,.15,1.9,0,.345,0)
  domesticBedding(out,spec,.42)
})

// 2: Low, upholstered platform bed with a wide block headboard.
const domesticBed2 = domesticBed(.98,0x93908c,0xe1d8bf,0x8eaa93,(out,spec)=>{
  const {frame,base}=spec
  for (const x of [-.41,.41]) for (const z of [-.88,.88])
    out.box(frame,.12,.05,.12,x,.025,z)
  out.box(base,1.05,.22,2.1,0,.16,0)
  out.box(frame,1.02,.72,.12,0,.62,-.99)
  domesticBedding(out,spec,.27)
})

// 3: Metal bed with open square-section head and foot rails.
const domesticBed3 = domesticBed(1.12,0x343638,0x343638,0x903b49,(out,spec)=>{
  const {frame,base}=spec
  for (const x of [-.4925,.4925]) for (const z of [-1.0175,1.0175]) {
    const h=z<0 ? 1.12 : .68
    out.box(frame,.065,h,.065,x,h/2,z)
  }
  out.box(frame,.92,.065,.065,0,1.0875,-1.0175)
  out.box(frame,.92,.065,.065,0,.6475,1.0175)
  out.box(frame,.92,.065,.065,0,.28,1.0175)
  for (const x of [-.17,.17]) {
    out.box(frame,.045,.65,.045,x,.77,-1.0175)
    out.box(frame,.045,.34,.045,x,.465,1.0175)
  }
  out.box(base,.95,.13,1.97,0,.335,0)
  domesticBedding(out,spec,.4)
})

// 4: White divan with two decorative storage drawers on its +X side.
// Small zinc pulls stay inside the common footprint.
const domesticBed4 = domesticBed(1.02,0xf6f3eb,0xe6e0d5,0x4e628a,(out,spec)=>{
  const {frame,base}=spec
  out.box(base,.98,.42,2.1,0,.21,0)
  out.box(frame,1.02,.6,.12,0,.71,-.99)
  out.box(frame,1.05,.05,.15,0,.995,-.975)
  for (const z of [-.48,.48]) {
    out.box(frame,.014,.30,.87,.497,.21,z)
    out.box('zinc',.026,.048,.18,.512,.235,z)
  }
  domesticBedding(out,spec,.42)
})

// Double beds share a 1.65 × 2.10 m footprint and two pillows.
function domesticDoubleBed(height,frame,base,finish,build) {
  return sized(1.65,height,2.1,{frame,base,mattress:'ivory',finish,pillow:'plaster'},(out,spec)=>{
    build(out,spec)
    footprint(out,1.65,2.1)
  })
}
function doubleBedding(out,{mattress,finish,pillow},bottom) {
  out.box(mattress,1.55,.18,1.85,0,bottom+.09,0)
  out.box(finish,1.56,.075,1.34,0,bottom+.2175,.235)
  for (const x of [-.39,.39]) out.box(pillow,.67,.115,.39,x,bottom+.2375,-.69)
}
// Traditional solid timber panels with square posts.
const domesticDoubleBed1 = domesticDoubleBed(1.1,'oak','oak',0x91b5d7,(out,spec)=>{
  const {frame,base}=spec
  for (const x of [-.775,.775]) for (const z of [-1,1]) {
    const h=z<0?1.1:.57
    out.box(frame,.1,h,.1,x,h/2,z)
  }
  out.box(frame,1.45,.47,.09,0,.815,-1)
  out.box(frame,1.45,.30,.09,0,.38,1)
  out.box(base,1.55,.15,1.9,0,.345,0)
  doubleBedding(out,spec,.42)
})
// Low modern platform with a floating timber base.
const domesticDoubleBed2 = domesticDoubleBed(.95,'cedar','slate-metal',0x8eaa93,(out,spec)=>{
  const {frame,base}=spec
  out.box(base,1.32,.12,1.76,0,.06,0)
  out.box(frame,1.65,.15,2.1,0,.195,0)
  out.box(frame,1.65,.68,.12,0,.61,-.99)
  doubleBedding(out,spec,.27)
})
// Upholstered divan with a segmented padded headboard and small feet.
const domesticDoubleBed3 = domesticDoubleBed(1.18,0x776e7a,0xc4b9b0,0x4e628a,(out,spec)=>{
  const {frame,base}=spec
  for (const x of [-.68,.68]) for (const z of [-.88,.88])
    out.box('steel',.12,.09,.12,x,.045,z)
  out.box(base,1.6,.33,2.1,0,.255,0)
  out.box(base,1.65,.76,.12,0,.8,-.99)
  for (const x of [-.54,0,.54]) out.box(frame,.51,.65,.055,x,.825,-.91)
  doubleBedding(out,spec,.42)
})

const medicalCart = sized(.74,1.51,.66,{finish:'zinc',top:'blue-siding',drawers:'ivory',frame:'steel',screen:0x61b6aa},
  (out,{finish,top,drawers,frame,screen})=>{
    out.box(finish,.72,.77,.62,0,.49,0)
    out.box(top,.74,.09,.64,0,.92,0)
    for (const y of [.28,.52,.75]) out.box(drawers,.61,.19,.035,0,y,.315)
    for (const x of [-.24,.24]) for (const z of [-.19,.19])
      out.box(frame,.12,.13,.12,x,.065,z)
    out.box(frame,.12,.2,.12,0,1.06,-.08)
    out.box(frame,.55,.36,.13,0,1.33,-.08)
    out.box(screen,.47,.27,.025,0,1.33,0)
    footprint(out,.74,.66)
  })

const diningBooth = sized(2.59,1.05,1.45,{finish:'red-siding',frame:'steel',top:'ivory'},(out,{finish,frame,top})=>{
  for (const x of [-1.02,1.02]) {
    out.box(finish,.52,.51,1.45,x,.51/2,0)
    footprint(out,.52,1.45,x)
    out.box(finish,.17,.56,1.45,x+Math.sign(x)*.19,.77,0)
  }
  out.box(frame,.14,.75,.14,0,.75/2,0)
  footprint(out,.14,.14)
  out.box(top,.84,.07,1.33,0,.79,0)
  footprint(out,.84,1.33)
})

function counter(width,finish) {
  return furnishing({width,height:1.11,depth:.85},{finish,top:'slate-metal',trim:'zinc'},
    (out,{width:w,height,depth:d,finish,top,trim})=>{
      const h = height/1.11
      out.box(finish,w,1.03*h,d,0,1.03*h/2,0)
      out.box(top,w+.1,.08*h,d+.12,0,1.07*h,0)
      out.box(trim,w,.12*h,.03,0,.2*h,d/2)
      footprint(out,w,d)
    })
}
const serviceCounter = counter(3,'red-siding')
const receptionCounter = counter(4.5,'sage-siding')

// Surface- and wall-mounted fittings use the supporting fixture's walking
// bounds. Their visible parts still contribute to aircraft collision.
const mounted = {mounted:true}
const computerTerminal = sized(.54,.49,.395,{frame:'steel',screen:0x547d8e,keyboard:'zinc'},
  (out,{frame,screen,keyboard})=>{
    out.box(frame,.36,.05,.31,0,.03,0)
    out.box(frame,.08,.19,.09,0,.14,-.09)
    out.box(frame,.54,.34,.09,0,.32,-.09)
    out.box(screen,.47,.27,.02,0,.32,-.035)
    out.box(keyboard,.39,.035,.14,0,.025,.17)
  },mounted)
const cashRegister = sized(.42,.37,.435,{finish:'steel',display:'slate-metal'},(out,{finish,display})=>{
  out.box(finish,.42,.12,.37,0,.06,0)
  out.box(display,.37,.28,.1,0,.23,-.2)
},mounted)
const rangeHood = sized(4.6,.92,1.03,{finish:'zinc'},(out,{finish})=>{
  out.box(finish,4.6,.41,1.03,0,.205,0)
  out.box(finish,.75,.55,.55,0,.645,-.21)
},mounted)
const cooktop = sized(.53,.035,.52,{finish:'steel'},(out,{finish})=>{
  out.box(finish,.53,.035,.52,0,.0175,0)
},mounted)
const refrigerator = sized(1.66,2.35,.98,{finish:'zinc',trim:'steel'},(out,{finish,trim})=>{
  // Hollow cabinet. The movable leaf and its independently lit interior
  // are rendered by the shared instanced fixture batch.
  out.box(finish,1.66,2.35,.12,0,1.175,-.43)
  for(const x of [-.77,.77]) out.box(finish,.12,2.35,.86,x,1.175,.06)
  for(const y of [.075,2.275]) out.box(finish,1.42,.15,.86,0,y,.06)
  for(const y of [.65,1.23,1.8]) out.box('ivory',1.4,.045,.76,0,y,.01)
  footprint(out,1.66,.98)
})
const chalkboard = sized(3.75,1.17,.285,{frame:'cedar',finish:0x32604e},(out,{frame,finish})=>{
  out.box(frame,3.75,1.17,.12,0,.585,0)
  out.box(finish,3.55,1,.13,0,.585,.07)
  out.box(frame,3.74,.065,.23,0,.095,.11)
},mounted)
const windowCounter = sized(2.42,.13,1.03,{finish:'steel'},(out,{finish})=>{
  out.box(finish,2.42,.13,1.03,0,.065,0)
},mounted)

// A compact pedestal table and upholstered, gilt-trim dining chair.
const roundTable=sized(1.35,.81,1.35,{finish:'oak',frame:'steel',detail:0xc8a56b},(out,{finish,frame,detail})=>{
  out.parts.push(part('round',finish,1.35,.075,1.35,0,.7725,0),
    part('round',detail,1.24,.045,1.24,0,.718,0),
    part('round',frame,.21,.68,.21,0,.36,0),
    part('round',detail,.52,.075,.52,0,.045,0))
  footprint(out,1.35,1.35)
})
const diningChair=sized(.55,.95,.56,{finish:0x426d60,frame:'cedar',detail:0xc8a56b},(out,{finish,frame,detail})=>{
  for(const x of [-.21,.21])for(const z of [-.21,.21])out.box(frame,.065,.41,.065,x,.205,z)
  out.box(frame,.55,.075,.56,0,.405,0)
  out.box(finish,.50,.075,.51,0,.4425,-.015)
  for(const x of [-.225,.225])out.box(frame,.065,.50,.07,x,.70,.245)
  out.box(finish,.43,.36,.105,0,.731,.235)
  out.box(detail,.53,.065,.12,0,.9175,.245)
  out.box(detail,.42,.027,.115,0,.568,.235)
  footprint(out,.55,.56)
})

// Compact domestic bin, municipal litter bin and low-profile TV.
const kitchenBin=sized(.34,.58,.34,{finish:0x8b9699,trim:0x343d41},(out,{finish,trim})=>{
  out.box(finish,.32,.49,.32,0,.245,0)
  out.box(trim,.35,.065,.35,0,.525,0)
  out.box(trim,.12,.035,.12,0,.035,.21)
  footprint(out,.34,.34)
})
const outdoorBin=sized(.53,.92,.49,{finish:0x456451,trim:0x283931},(out,{finish,trim})=>{
  out.box(trim,.48,.07,.46,0,.035,0)
  out.box(finish,.47,.70,.44,0,.42,0)
  out.box(trim,.54,.12,.5,0,.81,0)
  out.box(0x171f1c,.36,.11,.018,0,.70,.226)
  out.box(finish,.48,.06,.47,0,.9,0)
  footprint(out,.53,.49)
})
const television=sized(.94,1.25,.28,{finish:0x202527,trim:0x53595b},(out,{finish,trim})=>{
  out.box(trim,.72,.05,.28,0,.025,0)
  out.box(finish,.15,.73,.12,0,.39,0)
  out.box(finish,.94,.57,.078,0,.955,0)
  out.box(0x101619,.87,.49,.015,0,.955,.043)
  out.box(trim,.03,.016,.018,.38,.69,.045)
  footprint(out,.72,.28)
})
const coffeeTable=sized(.70,.43,.50,{finish:'oak',frame:'cedar'},(out,{finish,frame})=>{
  out.box(finish,.70,.07,.50,0,.395,0)
  for(const x of [-.28,.28])for(const z of [-.18,.18])out.box(frame,.075,.36,.075,x,.18,z)
  footprint(out,.70,.50)
})
const models = {
  desk,pedestalDesk,chair,officeChair,bench,pew,waitingBench,backlessBench,bed,examBed,
  domesticBed1,domesticBed2,domesticBed3,domesticBed4,
  domesticDoubleBed1,domesticDoubleBed2,domesticDoubleBed3,medicalCart,
  diningBooth,roundTable,diningChair,serviceCounter,receptionCounter,computerTerminal,cashRegister,rangeHood,cooktop,
  refrigerator,chalkboard,windowCounter,television,kitchenBin,outdoorBin,coffeeTable
}

// The existing factories and geometry remain unchanged. Attach semantic
// slots after geometry construction, using the same validated dimensions.
export const furniture=Object.fromEntries(Object.entries(models).map(([name,make])=>[name,(options={})=>{
  const out=make(options)
  for(const p of out.parts) p.interior=true
  out.interactions.push(furnitureInteraction(name,factoryDimensions.get(make),options))
  return out
}]))
