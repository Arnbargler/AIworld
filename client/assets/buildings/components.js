import { assembly, ceilingFixture } from './kit.js'
import { railing } from './yard-kit.js'
import { finish } from './finishes.js'

// Factories accept JSON options in metres. Centred on X/Z unless noted.
function component(defaults,build) {
  return (options={})=>{
    for (const key of Object.keys(options))
      if (!Object.hasOwn(defaults,key)) throw new RangeError('Unknown component option '+key)
    const spec = {...defaults,...options}
    for (const [key,value] of Object.entries(spec)) {
      if (typeof defaults[key]==='number') {
        if (!Number.isFinite(value) || value<=0) throw new RangeError('Invalid '+key)
      } else finish(value)
    }
    const out = assembly()
    build(out,spec)
    return out
  }
}

function solid(out,{width:w,height:h,depth:d,finish:f},bottom=0) {
  out.box(f,w,h,d,0,bottom+h/2,0)
  out.walls.push({x:0,z:0,hx:w/2,hz:d/2,bottom,top:bottom+h})
}

const column = component({width:.32,height:3,depth:.32,finish:'concrete'},solid)
const retainingWall = component({width:4,height:1.2,depth:.35,finish:'concrete'},solid)
const beam = component({width:4,height:.28,depth:.28,clearance:2.8,finish:'cedar'},
  (out,spec)=>solid(out,spec,spec.clearance))
const slab = (width,height,depth,material)=>component({width,height,depth,finish:material},
  (out,{width:w,height:h,depth:d,finish:f})=>out.landing(f,w,h,d,0,-h/2,0))
const marking = component({width:3,depth:.1,finish:'yellow'},(out,{width,depth,finish})=>
  out.paint(finish,width,.01,depth,0,.006,0))

// Starts at the origin and climbs toward +Z. Offset the centre so the top
// face, including both ends, matches the walkable surface exactly.
const ramp = component({width:2,depth:4,height:.4,finish:'concrete'},(out,{width:w,depth:d,height:h,finish:f})=>{
  const pitch = Math.atan2(h,d)
  out.box(f,Math.hypot(d,h),.16,w,0,h/2-.08*Math.cos(pitch),d/2+.08*Math.sin(pitch),pitch)
  out.parts[0].yaw = -Math.PI/2
  out.elevation = (x,z)=>Math.abs(x)<=w/2 && z>=0 && z<=d ? h*z/d : 0
})

// The rear edge sits on the facade. The slab extends outward toward +Z.
const balcony = component({width:4.3,depth:2.2,finish:'paving',rail:'steel'},(out,{width:w,depth:d,finish:f,rail})=>{
  out.box(f,w,.2,d,0,-.1,d/2)
  out.add(railing({axis:'x',at:d,start:-w/2,end:w/2},0,rail))
  for (const x of [-w/2,w/2]) out.add(railing({axis:'z',at:x,start:0,end:d},0,rail))
})

const awning = component({width:5.4,depth:2.7,clearance:2.9,finish:'steel',lining:'cedar'},
  (out,{width:w,depth:d,clearance:y,finish:f,lining})=>{
    out.box(f,w,.22,d,0,y+.2,d/2)
    out.box(lining,w*.97,.1,d*.97,0,y+.05,d/2)
    for (const s of [-1,1]) {
      out.box('warm-light',.35,.025,.35,s*w*.29,y,d*.68)
      out.parts.at(-1).lamp = {kind:'porch'}
    }
  })
const barrier = component({width:3,finish:'concrete',stripe:'yellow'},(out,{width:w,finish:f,stripe})=>{
  solid(out,{width:w,height:.32,depth:.65,finish:f})
  out.box(f,w,.65,.34,0,.63,0)
  out.box(stripe,w,.14,.36,0,.81,0)
  out.walls[0].top = .955
})
const streetlight = component({height:5,finish:'steel',light:'street-light'},(out,{height:h,finish:f,light})=>{
  solid(out,{width:.21,height:h,depth:.21,finish:f})
  out.box(f,.18,.15,1.25,0,h,.53)
  out.box(f,.52,.16,.9,0,h,1.28)
  out.box(light,.44,.08,.78,0,h-.1,1.28)
  out.parts.at(-1).lamp = {kind:'street',aim:[0,-1,.18]}
})
const ceilingLight = component({height:3.25,width:1.2,finish:'steel',light:'warm-light'},
  (out,{height:h,width:w,finish:f,light})=>{
    out.parts.push(...ceilingFixture(0,0,h,w,f,light))
  })

// Clip both diagonals of a diamond mesh to a rectangular fence bay.
const chainLink = component({width:3,height:2.4,finish:'zinc'},(out,{width:w,height:h,finish:f})=>{
  const n = Math.ceil(w/3)
  for (let i=0;i<=n;i++) out.box(f,.09,h,.09,w*(i/n-.5),h/2,0)
  for (const y of [.04,h-.04]) out.box(f,w,.07,.07,0,y,0)
  for (let k=.3;k<w+h;k+=.3) {
    const lo = Math.max(0,k-h), hi = Math.min(w,k), mid = (lo+hi)/2
    for (const s of [-1,1]) out.box(f,(hi-lo)*Math.SQRT2,.018,.018,
      s*(mid-w/2),k-mid,0,-s*Math.PI/4)
  }
  out.walls.push({x:0,z:0,hx:w/2,hz:.045,bottom:0,top:h})
})

export const components = {
  chainLink,
  column,beam,retainingWall,ramp,balcony,awning,barrier,streetlight,ceilingLight,marking,
  foundation:slab(8,.4,6,'dark-concrete'),sidewalk:slab(4,.15,2,'paving'),
  pavement:slab(6,.12,6,'asphalt'),curb:slab(4,.22,.18,'concrete')
}
