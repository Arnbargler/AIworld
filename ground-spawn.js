import { siteAt } from './client/buildings.js'
import { edge,ground } from './client/ground.js'

// Search concentric rings on the finished island, not an exclusive plot
// reserved before generation. Reject building envelopes, water, steep
// ground, solid scenery and other occupants. The centre is only a preference.
export function groundSpawn(world,{origin={x:0,z:0},clearance=.65,separation=2,occupied=[]}={}) {
  const {heights,levels,props}=world
  const originX=Math.round(origin.x),originZ=Math.round(origin.z)
  function valid(x,z) {
    if(Math.max(Math.abs(x),Math.abs(z))+clearance+1>=edge)return
    const y=ground(heights,x,z)
    if(y<=ground(levels,x,z)+.1||siteAt(world,x,z,clearance))return
    for(const [dx,dz] of [[clearance,0],[-clearance,0],[0,clearance],[0,-clearance]]) {
      const h=ground(heights,x+dx,z+dz)
      if(h<=ground(levels,x+dx,z+dz)+.1||Math.abs(h-y)>.7)return
    }
    if(occupied.some(o=>Math.abs(o.y-y)<3&&Math.hypot(o.x-x,o.z-z)<separation))return
    if(props.some(o=>o.radius&&Math.hypot(Math.max(0,Math.abs(x-o.x)-(o.halfLength??0)),z-o.z)<o.radius+clearance))return
    return {x,y,z}
  }
  for(let r=0;r<=edge*2;r+=2) {
    const n=Math.max(1,Math.ceil(2*Math.PI*r/2))
    for(let i=0;i<n;i++) {
      const angle=i*2*Math.PI/n
      const p=valid(originX+Math.round(r*Math.cos(angle)),originZ+Math.round(r*Math.sin(angle)))
      if(p)return p
    }
  }
  throw Error('No safe dry spawn location on the island')
}
