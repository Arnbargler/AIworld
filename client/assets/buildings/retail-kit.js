import { assembly } from './kit.js'
import { interactionObject } from './interaction-kit.js'

// Stock is decorative geometry only. A stock fixture has an ordinary inspect
// contact and walking bounds, so it can also be used by future retail jobs.
const packs=[0xe5b84e,0xe57659,0x6aa99c,0x6f89af,0xece4ce]
function fixture(name,width,depth,build) {
  const out=assembly()
  build(out)
  out.walls.push({x:0,z:0,hx:width/2,hz:depth/2})
  out.interactions.push(interactionObject(name,name,[{id:'inspect',actions:['inspect'],
    pose:'standing',anchor:[0,1.16,depth/2],approaches:[[0,.0625,depth/2+.65]],
    facing:[0,0,-1]}]))
  for(const p of out.parts) p.interior=true
  return out
}
export function stockShelf() {
  return fixture('stockShelf',2.55,.85,out=>{
    const steel=0x405d61
    out.box(steel,2.55,1.6,.09,0,.86,0)
    for(const x of [-1.23,1.23])out.box(steel,.09,1.6,.85,x,.86,0)
    for(const [i,y] of [.24,.68,1.12,1.62].entries()) {
      out.box('ivory',2.55,.08,.85,0,y,0)
      if(i===3)continue
      for(const s of [-1,1])for(let j=0;j<5;j++)
        out.box(packs[(j+2*i+(s>0?1:0))%packs.length],.37,.26,.29,(j-2)*.45,y+.17,s*.23)
    }
  })
}
export function drinkCooler() {
  return fixture('drinkCooler',1.7,.86,out=>{
    const steel=0x34545e
    out.box(steel,1.7,2.22,.15,0,1.17,-.355)
    for(const x of [-.79,.79])out.box(steel,.12,2.22,.86,x,1.17,0)
    for(const [i,y] of [.29,.75,1.21,1.67,2.25].entries()){
      out.box('zinc',1.7,.085,.86,0,y,0)
      if(i===4)continue
      for(let j=0;j<5;j++)out.box(packs[(j+i)%packs.length],.22,.31,.28,(j-2)*.29,y+.2,.04)
    }
    out.box(0x7ca8b0,1.7,.13,.1,0,2.13,.42)
    out.box(steel,.055,1.83,.07,0,1.22,.41)
  })
}
