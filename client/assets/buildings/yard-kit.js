import { assembly, ceilingFixture, compilePlan, stairStack } from './kit.js'
import { furniture } from './furniture.js'

// Horizontal runs use the same increasing X/Z convention as plan walls.
function run(target,{axis,at,start,end},bottom,top,depth) {
  const alongX = axis==='x', length = end-start, center = (start+end)/2
  function beam(color,y,h,d,w=length,t=center,solid=false) {
    const draw=solid?target.solid:target.box
    draw(color,alongX?w:d,h,alongX?d:w,alongX?t:at,y,alongX?at:t)
  }
  target.walls.push({x:alongX?center:at,z:alongX?at:center,
    hx:(alongX?length:depth)/2,hz:(alongX?depth:length)/2,bottom,top})
  return {beam,length}
}

export function perimeter(line,height,colors) {
  const result = assembly()
  const {beam,length} = run(result,line,0,height,.54)
  const panels = Math.ceil(length/4)
  beam(colors.siding,height/2,height,.44,length,undefined,true)
  beam(colors.base,.4,.8,.5)
  beam(colors.trim,height-.25,.16,.48)
  beam(colors.frame,height,.18,.62)
  for (let i=0;i<=panels;i++) {
    const t = line.start+i*length/panels
    beam(colors.base,height/2,height,.65,.28,t)
    beam(colors.frame,height+.4,.85,.08,.08,t)
  }
  for (const y of [.28,.54,.79]) beam(colors.frame,height+y,.035,.035)
  return result
}

export function railing(line,y,color) {
  const result = assembly()
  const {beam,length} = run(result,line,y,y+1.15,.12)
  for (const h of [.18,.65,1.12]) beam(color,y+h,.08,.1)
  const n = Math.ceil(length/1.6)
  for (let i=0;i<=n;i++) beam(color,y+.58,1.16,.09,.09,line.start+i*length/n)
  return result
}

export function slidingGate(width,height,colors) {
  const gate = assembly()
  gate.doors.push({x:-width/2,z:0,width,height,slide:-width-.3,label:'gate'})
  for (const s of [-1,1]) {
    const x = s*(width/2+.2)
    gate.box(colors.frame,.4,height+.45,.86,x,height/2+.2,0)
    gate.box(colors.trim,.44,.48,.91,x,1.25,0)
    gate.box(colors.light,.24,.28,.24,x,height+.57,0)
    gate.parts.at(-1).lamp = {kind:'signal',aim:[-s*.5,-1,.35]}
    gate.walls.push({x,z:0,hx:.2,hz:.43})
  }
  gate.box(colors.frame,width+.9,.33,.9,0,height+.17,0)
  gate.box(colors.trim,width,.12,.93,0,height+.19,0)
  const leaf = assembly()
  const bars = Math.ceil(width/.26)
  for (let i=0;i<=bars;i++) leaf.box(colors.frame,.09,height,.12,width*i/bars,height/2,0)
  for (const h of [.17,1.24,height-.16]) leaf.box(colors.frame,width,.21,.18,width/2,h,0)
  leaf.box(colors.base,width,.9,.13,width/2,.7,0)
  for (let i=0;i<8;i++) leaf.box(colors.trim,.23,.65,.16,width*(i+.5)/8,.7,0,-.45)
  return {gate,leaf:leaf.parts}
}

// In a tower the rear opening leads directly to the first flight.
// The yard exit moves to the left wall, facing the gate.
export function checkpoint(colors,{stairAccess=false}={}) {
  const window = (center,width)=>({kind:'window',center,width})
  const passage = (center,width)=>({kind:'passage',center,width})
  const room = compilePlan({width:6,depth:6,height:stairAccess ? 3.16 : 3.4,colors,walls:[
    {axis:'x',at:3,start:-3,end:3,exterior:true,openings:[
      window(-1.6,2),{kind:'door',center:1.2,width:1.6}]},
    {axis:'x',at:-3,start:-3,end:3,exterior:true,openings:stairAccess
      ? [passage(-1.2,2.2)] : [window(-1.6,2),passage(1.2,1.6)]},
    ...[-3,3].map(at=>({axis:'z',at,start:-3,end:3,exterior:true,
      openings:[stairAccess && at<0 ? passage(0,1.9) : window(0,3.7)]}))
  ]})
  const result = assembly()
  result.add(room)
  for (const wall of result.walls) wall.top = 3.4
  // Only the exposed canopy projects beyond the stair tower above.
  if (stairAccess) {
    for (const s of [-1,1]) result.solid(colors.frame,.9,.24,4.25,s*2.87,3.39,-1.1)
    result.solid(colors.frame,6.65,.24,.4,0,3.39,-3.12)
    result.solid(colors.frame,6.65,.2,2.45,0,3.39,2.2)
  }
  const canopy = stairAccess ? 2.45 : 6.85
  const z = (6.85-canopy)/2
  result.solid(colors.frame,6.65,.36,canopy,0,3.65,z)
  result.box(colors.trim,6.68,.08,canopy+.03,0,3.65,z)
  result.add(furniture.windowCounter({finish:colors.frame,baseY:.775}),-1.6,3.24,0,'window-counter')
  // The existing checkpoint counter stays; the desk faces the street window.
  // Keep the two entrances and the central stair approach clear.
  result.add(furniture.pedestalDesk(),-1.5,1.5,2,'guard-desk')
  result.add(furniture.computerTerminal({baseY:.8}),-1.5,1.5,2,'guard-terminal')
  result.add(furniture.officeChair(),-1.5,.64,2,'guard-chair')
  result.box(colors.light,.38,.13,.17,1.2,2.95,3.22)
  result.parts.at(-1).lamp = {kind:'porch',aim:[0,-1,.35]}
  result.parts.push(...ceilingFixture(0,0,3.02,1.05,colors.frame,colors.light))
  result.elevation = (x,z)=>Math.abs(x)<3 && Math.abs(z)<3 ? .0625 : 0
  result.cameraBlocked = (x,z,y,feet)=>feet<3.4 && Math.abs(x)<3.2 && Math.abs(z)<3.2 && y>3.2
  return result
}

// A stair core with a walk-around deck. Rectangles carry height limits
// so the yard below the projecting deck remains accessible.
export function watchtower(colors,{withCheckpoint=false}={}) {
  const result = assembly()
  const {box,solid,add} = result
  const {base,frame,trim,light} = colors
  const rise = 3.5, flights = 3, top = flights*rise
  const stairs = stairStack({halfWidth:2.4,run:3,depth:5,rise,steps:10,
    color:0xabb0ae,rail:trim},flights)
  result.parts.push(...stairs.parts)
  const across = (at,start,end)=>({axis:'x',at,start,end})
  const along = (at,start,end)=>({axis:'z',at,start,end})
  function wall(line,bottom,height,color) {
    const {beam,length}=run(result,line,bottom,bottom+height,.2)
    beam(color,bottom+height/2,height,.2,length,undefined,true)
  }
  const start = withCheckpoint ? rise : 0
  if (withCheckpoint) add(checkpoint(colors,{stairAccess:true}),0,3,0,'checkpoint')
  for (const s of [-1,1]) {
    if (withCheckpoint) {
      wall(along(s*2.4,-5,0),0,rise,base)
    } else {
      wall(across(4,s<0?-2.4:1.2,s<0?-1.2:2.4),0,rise,base)
      box(trim,.28,2.6,.24,s*1.25,1.3,4)
    }
    wall(along(s*2.4,-5,4),start,top-start,base)
    box(frame,.28,top-start,.25,s*2.34,(top+start)/2,4)
    box(frame,.32,top,.32,s*2.36,top/2,-5)
  }
  wall(across(-5,-2.4,2.4),0,top,base)
  wall(across(4,-2.4,2.4),rise,top-rise,base)
  wall(along(0,-3,0),0,top,colors.siding)
  if (!withCheckpoint) {
    wall(across(0,0,2.4),0,rise,colors.siding)
    box(trim,2.75,.24,.33,0,2.65,4)
  }
  for (let i=0;i<flights;i++) {
    if (withCheckpoint && !i) continue
    solid(colors.floor,4.8,.2,4,0,i*rise-.1,2)
    box(frame,5,.2,.3,0,i*rise+3.25,4)
    if (i) box(0x20363c,2.1,.54,.12,0,i*rise+1.6,4.1)
    result.parts.push(...ceilingFixture(0,2,i*rise+3.08,.8,frame,light))
  }

  // Upper slab wraps the stair opening on all four sides.
  solid(base,9,.3,5.5,0,top-.15,2.75)
  solid(base,9,.3,1.5,0,top-.15,-5.75)
  for (const s of [-1,1]) {
    solid(base,2.1,.3,5,s*3.45,top-.15,-2.5)
    add(railing(along(s*4.4,-6.4,5.4),top,frame))
    add(railing(along(s*2.4,-5,0),top,trim))
    const z = s*5.9-.5
    add(railing(across(z,-4.4,4.4),top,frame))
    box(trim,9.1,.18,.3,0,top-.2,z)
    box(frame,.32,.32,12.2,s*4.42,top-.19,-.5)
    for (const t of [-1,1]) {
      box(frame,.19,3.3,.19,t*4.28,top+1.65,z)
      box(frame,.85,.48,.43,t*3.4,top+2.85,z)
      box(light,.7,.31,.45,t*3.4,top+2.85,z)
      result.parts.at(-1).lamp = {kind:'porch',aim:[-t*.3,-1,-s*.45]}
    }
  }
  add(railing(across(-5,-2.4,2.4),top,trim))
  add(railing(across(0,-2.4,0),top,trim))
  add(railing(along(0,-3,0),top,trim))
  solid(frame,9.55,.35,12.7,0,top+3.3,-.5)
  box(colors.accent,9.61,.19,12.76,0,top+3.33,-.5)
  box(frame,.12,2.5,.12,-3,top+4.65,-4)
  box('warning-light',.23,.27,.23,-3,top+5.93,-4)
  result.parts.at(-1).lamp = {kind:'signal'}

  function elevation(x,z,y) {
    if (Math.abs(x)<2.4 && z<0 && z>-5) return stairs.elevation(x,z,y)
    if (withCheckpoint && y<rise/2 && z>=0) return result.elevation(x,z,y)
    if (Math.abs(x)<2.4 && z>=0 && z<4) return Math.max(0,Math.min(flights,Math.round(y/rise)))*rise
    if (Math.abs(x)<4.5 && z>=-6.5 && z<=5.5 && y>top-rise/2) return top
    return 0
  }
  function cameraBlocked(x,z,y,feet) {
    if (feet>=top) return y<top+.2 || y>top+3
    return result.cameraBlocked(x,z,y,feet) || (Math.abs(x)<2.6 && z>-5.2 && z<4.2)
  }
  return {...result,elevation,cameraBlocked,top}
}
