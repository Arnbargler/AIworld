import { assembly } from './kit.js'
import { finish } from './finishes.js'

// Like structural components, furniture factories take plain placement options.
function furnishing(dimensions,materials,build) {
  const defaults = {...dimensions,...materials}
  return (options={})=>{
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
  out.box(finish,1.66,2.35,.98,0,1.175,0)
  out.box(trim,1.58,.035,.035,0,1.66,.504)
  out.box(trim,.05,.62,.08,-.53,1.3,.526)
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

export const furniture = {
  desk,pedestalDesk,chair,officeChair,bench,waitingBench,backlessBench,bed,examBed,medicalCart,
  diningBooth,serviceCounter,receptionCounter,computerTerminal,cashRegister,rangeHood,cooktop,
  refrigerator,chalkboard,windowCounter
}
