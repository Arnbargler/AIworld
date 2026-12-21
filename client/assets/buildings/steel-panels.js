import { assembly } from './kit.js'
import { part } from '../shapes.js'

// Shared curtain-wall modules. Origin at floor and panel centre; exterior
// faces +Z, rotate with assembly.add. Thin mullions, no residential sills.
// The whole window is physically solid even though the glass is translucent.
export function steelGlassPanel({width=2.4,height=3.25,bottom=.23,top=.24,bezel=.065,
  frame='steel',spandrel='brushed-steel',glass='office-glass'}={}) {
  if(![width,height,bottom,top,bezel].every(v=>Number.isFinite(v)&&v>0)||
    width<=2*bezel||height<=bottom+top+2*bezel) throw new RangeError('Invalid glass panel dimensions')
  const out=assembly(),h=height-bottom-top
  out.solid(spandrel,width,bottom,.20,0,bottom/2,0)
  out.solid(spandrel,width,top,.20,0,height-top/2,0)
  for(const x of [-width/2+bezel/2,width/2-bezel/2])
    out.solid(frame,bezel,h,.15,x,bottom+h/2,0)
  for(const y of [bottom+bezel/2,height-top-bezel/2])
    out.solid(frame,width-2*bezel,bezel,.15,0,y,0)
  out.panes.push({...part('box',glass,width-2*bezel,h-2*bezel,.025,0,bottom+h/2,0),
    windowFacing:[0,-1],windowHeight:bottom+h/2})
  out.walls.push({x:0,z:0,hx:width/2,hz:.10})
  return out
}
export function solidSteelPanel({width=2.4,height=3.25,finish='brushed-steel'}={}) {
  if(!(Number.isFinite(width)&&width>0&&Number.isFinite(height)&&height>0))throw new RangeError('Invalid steel panel dimensions')
  const out=assembly()
  out.solid(finish,width,height,.20,0,height/2,0)
  out.walls.push({x:0,z:0,hx:width/2,hz:.1})
  return out
}
export function steelBeam({width=2.4,height=.30,depth=.34,finish='brushed-steel'}={}) {
  const out=assembly()
  out.box(finish,width,height,depth,0,height/2,0)
  return out
}
