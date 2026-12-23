import { part } from '../shapes.js'
import { placeInteractions, placementId } from './interaction-kit.js'

export const windowStyles = Object.freeze({
  standard:{bottom:.86,top:2.62,transom:.42},
  'double-hung':{bottom:.74,top:2.72,dividedUpper:true},
  ribbon:{bottom:1.28,top:2.35,columns:3},
  'deco-bay':{bottom:.9,top:2.92,columns:4},
  'deco-lobby':{bottom:.28,top:2.65,columns:2},
  'church-window':{bottom:1.15,top:3.75,columns:2},
  'security-slit':{bottom:2.12,top:2.72,columns:1,bars:true}
})

export function ceilingFixture(x,z,height,width=1.2,frame='steel',light='warm-light') {
  return [
    part('box',frame,width,.08,.36,x,height,z),
    part('box',light,width*.95,.05,.32,x,height-.055,z)
  ].map(p=>({...p,interior:true}))
}

// Mount on a wall face pointing toward +Z; the backplate touches the wall.
export function wallFixture(x,z,height,width=.8,frame='steel',light='warm-light') {
  return [
    {...part('box',frame,width,.22,.08,x,height,z+.04),interior:true},
    {...part('box',light,width*.88,.15,.06,x,height,z+.11),interior:true,
      lamp:{kind:'room',aim:[0,-.75,1]}}
  ]
}

// Runs go in increasing X or Z. Cut visible panels and collision rectangles
// from the same ordered list of openings, all in local metres.
export function compilePlan(plan) {
  const {width,depth,height,colors,roof,porch} = plan
  const parts = [], panes = [], walls = [], doors = []
  const {siding,trim,frame,wood,plaster} = colors
  function box(color,w,h,d,x,y,z,tilt=0,yaw=0) {
    parts.push({...part('box',color,w,h,d,x,y,z,tilt),yaw})
  }
  const X = width/2, Z = depth/2
  if (plan.slabs!==false) {
    box(colors.base,width+.28,.35,depth+.28,0,-.15,0)
    box(colors.floor,width,.055,depth,0,.035,0)
    box(plaster,width+.2,.14,depth+.2,0,height+.07,0)
    for(const slab of parts) slab.blocksLight=true
  }

  function wall({axis,at,start,end,openings=[],exterior=false,finish,interior=plaster}) {
    const alongX = axis==='x'
    const thickness = exterior ? .24 : .16
    const color = finish ?? (exterior ? siding : plaster)
    const position = t=>alongX ? [t,at] : [at,t]
    function panel(t,w,y,h,d,tint,lining=false) {
      const [x,z] = position(t)
      box(tint,alongX?w:d,h,alongX?d:w,x,y+h/2,z)
      if (!exterior) parts.at(-1).interior=true
      if (lining) parts.at(-1).blocksLight=true
      if (lining && exterior && at!==0) {
        const inward = -Math.sign(at)
        parts.at(-1).face = {normal:alongX?[0,0,inward]:[inward,0,0],finish:interior}
      }
    }
    function solid(t,w) {
      const [x,z] = position(t)
      walls.push({x,z,hx:(alongX?w:thickness)/2,hz:(alongX?thickness:w)/2})
    }
    function span(a,b,h=height) {
      if (a===b) return
      const t = (a+b)/2, w = b-a
      panel(t,w,0,h,thickness,color,true)
      panel(t,w,.065,.13,thickness+.034,trim)
      if (exterior) panel(t,w,.2,.36,thickness+.025,colors.base)
      solid(t,w)
    }
    let cursor = start
    for (const {center:t,width:w,kind,style='standard',height:openingHeight} of openings) {
      const a = t-w/2,b = t+w/2
      if (!(w>0 && a>=cursor && b<=end)) throw new RangeError('Invalid opening')
      const window = kind==='window'
      if (window && !Object.hasOwn(windowStyles,style)) throw new RangeError('Unknown window style')
      const sash = window ? windowStyles[style] : null
      const top = sash?.top??openingHeight??2.55, bottom = sash?.bottom??.065
      if(!(top>bottom&&top<=height)) throw new RangeError('Invalid opening height')
      span(cursor,a)
      if (window) {
        const [x,z] = position(t)
        panes.push({...part('box',colors.glass??'glass',alongX?w:.02,top-bottom,alongX ? .02 : w,x,(top+bottom)/2,z),windowHeight:(top+bottom)/2,
          windowFacing:alongX?[0,at>0?-1:1]:[at>0?-1:1,0]})
        span(a,b,bottom)
        panel(t,w+.24,bottom-.08,.11,thickness+.19,trim)
        if (sash.dividedUpper) {
          const middle = (top+bottom)/2
          for (const u of [a,b]) {
            panel(u,.108,bottom,top-bottom,thickness+.085,trim)
            panel(u,.05,bottom,top-bottom,thickness+.114,frame)
          }
          for (const y of [bottom,middle,top-.075]) panel(t,w,y,.075,thickness+.085,frame)
          panel(t,.035,middle,top-middle,thickness+.075,frame)
          panel(t,w,(middle+top)/2,.034,thickness+.075,frame)
        } else if (sash.columns) {
          // Recessed ribbon glazing: equal bays and no horizontal transom.
          for (let i=0;i<=sash.columns;i++)
            panel(a+w*i/sash.columns,.075,bottom,top-bottom,.12,frame)
          for (const y of [bottom,top-.075]) panel(t,w,y,.075,.12,frame)
          if (sash.bars) {
            const n=Math.ceil(w/.19)
            for (let i=1;i<n;i++) panel(a+w*i/n,.045,bottom,top-bottom,thickness+.035,frame)
          }
        } else {
          for (const u of [a,b,t]) panel(u,.075,bottom,top-bottom,thickness+.04,frame)
          for (const y of [bottom,top-.07,top-sash.transom]) panel(t,w,y,.07,thickness+.04,frame)
        }
      } else if (kind==='door' || kind==='sliding' || kind==='rollup') {
        const [x,z] = position(a)
        const door = {x,z,width:w,height:top}
        if (!alongX) door.turn = 3
        if (kind==='sliding') {
          door.slide = w+.06
          door.leaf = 'slider'
          door[alongX?'z':'x'] += thickness/2+.12
          panel(t+w/2,w*2,.02,.04,thickness+.32,frame)
        }
        if(kind==='rollup') {door.leaf='rollup';door.rollup=.18}
        doors.push(door)
      } else if (kind!=='passage') throw new RangeError('Unknown opening')
      panel(t,w,top,height-top,thickness,color,true)
      for (const u of [a-.055,b+.055]) panel(u,.11,bottom,top-bottom,thickness+.09,trim)
      panel(t,w+.22,top,.13,thickness+.09,trim)
      cursor = b
    }
    span(cursor,end)
  }
  for (const run of plan.walls) wall(run)
  for (const {x,z,height:y,width,light} of plan.ceilingLights??[])
    parts.push(...ceilingFixture(x,z,y,width,frame,light))

  if (!roof) return {parts,panes,walls,doors}
  const slope = Math.atan2(roof.rise,Z), run = Z+roof.overhang
  for (const s of [-1,1]) {
    parts.push({...part('gable',siding,depth,roof.rise,.19,s*X,height,0),yaw:Math.PI/2})
    box(roof.color,run/Math.cos(slope),.19,width+2*roof.overhang,0,
      height+roof.rise-run*Math.tan(slope)/2+.13,s*run/2,-s*slope,-Math.PI/2)
    box(trim,width+2*roof.overhang,.2,.12,0,height-roof.overhang*Math.tan(slope)+.08,s*run)
    for (const t of [-1,1]) {
      box(trim,.32,height,.32,s*X,height/2,t*Z)
      box(trim,run/Math.cos(slope),.18,.13,t*(X+roof.overhang),
        height+roof.rise-run*Math.tan(slope)/2+.05,s*run/2,-s*slope,-Math.PI/2)
    }
  }
  box(frame,width+2*roof.overhang,.15,.28,0,height+roof.rise+.21,0)
  if (roof.chimney) {
    const {x,z} = roof.chimney, top = height+roof.rise+.78
    box('red-brick',.94,top-height,.78,x,(top+height)/2,z)
    box(colors.base,1.12,.15,.96,x,top,z)
    box(frame,.48,.22,.4,x,top+.17,z)
  }
  if (porch) {
    const {width:w,depth:d,center:x} = porch
    box(colors.base,w,.23,d,x,-.04,Z+d/2)
    for (let i=0;i<3;i++) box(0xbab4aa,1.85,.065,.94,x,0,Z+d+.5+i)
    const rise = 1.06, reach = w/2+.24, angle = Math.atan2(rise,reach)
    const gableZ = Z+d-.22
    parts.push(part('gable',wood,2*reach,rise,.2,x,2.89,gableZ))
    parts.push(part('gable',siding,2*reach,rise,.14,x,2.89,Z))
    box(wood,w,.1,d,x,2.93,Z+d/2)
    for (const s of [-1,1]) {
      box(roof.color,Math.hypot(reach,rise),.16,d+.38,x+s*reach/2,2.97+rise/2,Z+d/2+.08,-s*angle)
      box(trim,Math.hypot(reach,rise),.15,.12,x+s*reach/2,2.96+rise/2,Z+d+.27,-s*angle)
    }
    box(wood,w+.16,.22,.22,x,2.78,Z+d-.23)
    for (const s of [-1,1]) {
      const px = x+s*(w/2-.3), z = Z+d-.23
      box(wood,.22,2.8,.22,px,1.42,z)
      box(colors.base,.4,.64,.4,px,.38,z)
      walls.push({x:px,z,hx:.2,hz:.2})
      box(frame,.19,.44,.23,x+s*1.31,1.91,Z+.2)
      box('warm-light',.15,.29,.12,x+s*1.31,1.91,Z+.29)
      parts.at(-1).lamp = {kind:'porch',aim:[0,-1,.35]}
    }
  }
  return {parts,panes,walls,doors}
}

// Sectional garage leaf; the retracted pose is compressed into its
// overhead housing, not through a neighbouring wall or above the roof.
export function rollupParts({width:w,height:h}) {
  const red=0x922f2c,parts=[part('box',red,w,h,.12,w/2,h/2,0)]
  for(let i=1;i<5;i++)for(const s of [-1,1])
    parts.push(part('box',0x6c2521,w-.09,.035,.014,w/2,h*i/5,s*.064))
  for(let i=0;i<4;i++)for(const s of [-1,1]){
    const x=w*(i+.5)/4
    parts.push(part('box','steel',w/4-.13,.55,.035,x,h*.7,s*.074),
      part('box',0x384956,w/4-.23,.43,.024,x,h*.7,s*.097))
  }
  return parts
}

export function sliderParts({width:w,height:h},frame='steel') {
  const parts = []
  for (const x of [.045,w-.045]) parts.push(part('box',frame,.09,h,.09,x,h/2,0))
  for (const y of [.08,1,h-.08]) parts.push(part('box',frame,w,.16,.09,w/2,y,0))
  parts.push(part('box',frame,.06,.42,.2,.16,1.24,0))
  return parts
}

// Bars use a left-jamb origin, like other door leaves. Reused for the
// fixed holding-cell panels and the matching interactive barred leaf.
export function barParts({width:w,height:h},frame='steel') {
  const parts = [], n=Math.ceil(w/.19)
  for (let i=0;i<=n;i++) parts.push(part('box',frame,.05,h,.07,w*i/n,h/2,0))
  for (const y of [.075,h-.075]) parts.push(part('box',frame,w,.1,.09,w/2,y,0))
  return parts
}
export function barredDoorParts(door) {
  return [...barParts(door),part('box','zinc',.24,.22,.14,door.width-.14,1.12,0)]
}

export function doorParts({width:w,height:h},colors) {
  const parts = [part('box',colors.wood,w,h-.07,.09,w/2,(h+.07)/2,0)]
  for (const s of [-1,1]) {
    for (const y of [.5,.97,1.44,1.91,2.38])
      parts.push(part('box',0x784430,w-.08,.017,.012,w/2,y,s*.046))
    parts.push(part('box',colors.frame,.05,.52,.09,w-.17,1.2,s*.085))
  }
  return parts
}

// Repeat a module at a vertical offset without mutating its source parts.
export function atHeight(parts,y) {
  return parts.map(({position:[x,h,z],...piece})=>({...piece,position:[x,h+y,z]}))
}

// Local origin at the foot of the centre divider. Up the left flight,
// around the far landing, back along the right flight to the next storey.
export function switchback({halfWidth,run,depth,rise,steps,color,rail}) {
  const parts = []
  const tread = run/steps, riser = rise/(2*steps)
  for (const side of [-1,1]) {
    for (let i=0;i<steps;i++) {
      const y = (side<0 ? i+1 : 2*steps-i)*riser
      parts.push({...part('box',color,halfWidth,.25,tread,side*halfWidth/2,y-.125,-(i+.5)*tread),blocksLight:true})
    }
    const pitch = Math.atan2(rise/2,run)
    parts.push({...part('box',rail,run/Math.cos(pitch),.09,.09,
      side*(halfWidth-.22),1.05+(side<0 ? .25 : .75)*rise,-run/2,side*pitch),yaw:-Math.PI/2})
  }
  parts.push({...part('box',color,halfWidth*2,.2,depth-run,0,rise/2-.1,-(run+depth)/2),blocksLight:true})
  function elevation(x,z) {
    const i = Math.min(steps-1,Math.floor(-z/tread))
    if (z<=-run) return rise/2
    return (x<0 ? i+1 : 2*steps-i)*riser
  }
  // Centre-line route from bottom lobby to top lobby. The same rise,
  // tread run and landing geometry drive navigation and player elevation.
  const lane=halfWidth/2,landing=-(run+Math.min(.8,(depth-run)/2)),route=[[-lane,0,.6]]
  for(let i=0;i<steps;i++) route.push([-lane,(i+1)*riser,-(i+.5)*tread])
  route.push([-lane,rise/2,landing],[lane,rise/2,landing])
  for(let i=steps-1;i>=0;i--) route.push([lane,(2*steps-i)*riser,-(i+.5)*tread])
  route.push([lane,rise,.6])
  return {parts,elevation,route}
}

// Combine modules in plan space. A placement moves the render parts,
// collision rectangles and interactive openings together.
export function assembly() {
  const parts = [], panes = [], walls = [], doors = []
  const placements = [], interactions = []
  function add(module,x=0,z=0,turn=0,id=placementId('module',x,z,turn)) {
    if (![x,z].every(Number.isFinite) || ![0,1,2,3].includes(turn)) throw new RangeError('Invalid placement')
    const next=placeInteractions(module.interactions,{x,z,turn,prefix:id})
    const ids=new Set(interactions.map(item=>item.id))
    for (const item of next) {
      if (ids.has(item.id)) throw new RangeError('Duplicate interaction ID '+item.id)
      ids.add(item.id)
    }
    const c = [1,0,-1,0][turn], s = [0,1,0,-1][turn]
    if (module.elevation || module.cameraBlocked) placements.push({module,x,z,c,s})
    function place({position:[u,y,v],...piece}) {
      if (turn) piece.yaw = (piece.yaw??0)+turn*Math.PI/2
      if (piece.windowFacing) {
        const [nx,nz]=piece.windowFacing
        piece.windowFacing=[c*nx+s*nz,c*nz-s*nx]
      }
      return {...piece,position:[x+c*u+s*v,y,z+c*v-s*u]}
    }
    parts.push(...module.parts.map(place))
    panes.push(...module.panes.map(place))
    interactions.push(...next)
    for (const [target,list] of [[walls,module.walls],[doors,module.doors]]) {
      for (const item of list) {
        const copy = {...item,x:x+c*item.x+s*item.z,z:z+c*item.z-s*item.x}
        if (target===walls && s) Object.assign(copy,{hx:item.hz,hz:item.hx})
        if (target===doors && turn) copy.turn = ((item.turn??0)+turn)%4
        target.push(copy)
      }
    }
  }
  function local(p,x,z) {
    return [(x-p.x)*p.c-(z-p.z)*p.s,(x-p.x)*p.s+(z-p.z)*p.c]
  }
  function box(...args) { parts.push(part('box',...args)) }
  function solid(...args) { parts.push({...part('box',...args),blocksLight:true}) }
  function landing(...args) { parts.push({...part('box',...args),flight:'landing'}) }
  function paint(...args) { parts.push({...part('box',...args),flight:'paint'}) }
  function elevation(x,z,y) {
    let h = 0
    for (const p of placements) {
      if (p.module.elevation) h = Math.max(h,p.module.elevation(...local(p,x,z),y))
    }
    return h
  }
  function cameraBlocked(x,z,y,feet) {
    return placements.some(p=>p.module.cameraBlocked?.(...local(p,x,z),y,feet))
  }
  return {parts,panes,walls,doors,interactions,add,box,solid,landing,paint,elevation,cameraBlocked}
}

// Repeated stairs share the same tread sampling for any tower height.
export function stairStack(options,flights) {
  const {rise} = options
  const flight = switchback(options)
  const parts = []
  for (let i=0;i<flights;i++) parts.push(...atHeight(flight.parts,i*rise))
  function elevation(x,z,y) {
    const h = flight.elevation(x,z)
    const index = Math.max(0,Math.min(flights-1,Math.round((y-h)/rise)))
    return index*rise+h
  }
  return {parts,elevation,routes:Array.from({length:flights},(_,i)=>flight.route.map(([x,y,z])=>[x,y+i*rise,z]))}
}

// Only the placement list needs to be stored. The same named module can be
// placed more than once or sourced from a different building's palette.
export function assembleModules(placements,modules) {
  const result = assembly()
  for (const {name,x=0,z=0,turn=0,options,id=placementId(name,x,z,turn)} of placements) {
    if (!Object.hasOwn(modules,name)) throw new RangeError('Unknown building module '+name)
    const source = modules[name]
    result.add(typeof source==='function' ? source(options) : source,x,z,turn,id)
  }
  return result
}
