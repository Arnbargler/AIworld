import { assembly } from './kit.js'
import { furniture } from './furniture.js'
import { part } from '../shapes.js'

// Flat outdoor lots. Paths and their navigable rectangles share dimensions;
// all seating uses the same size-aware bench factory as the indoor furniture.
function park(width,depth,paths,benches,trees,feature) {
  const plan={width,depth,height:0,outdoor:true,paths}
  const model=assembly()
  model.paint(0x759552,width,.04,depth,0,.02,0)
  for(const [x,z,w,d] of paths) model.paint(0xd3c6a7,w,.0225,d,x,.05125,z)
  for(const [i,[x,z,turn]] of benches.entries())
    model.add(furniture.bench({finish:'cedar',frame:'steel'}),x,z,turn,'park-bench-'+i)
  for(const [i,[x,z]] of trees.entries()) {
    model.parts.push(part('pole',0x77563b,.36,2.4,.36,x,1.24,z))
    model.parts.push(part('crown',i%2?0x648d43:0x4e783d,2.9,3,2.9,x,3.3,z))
    model.parts.push(part('crown',0x83a94d,1.7,1.75,1.7,x+.45,4.1,z-.3))
    model.walls.push({x,z,hx:.18,hz:.18})
  }
  feature?.(model)
  return {model,plan}
}
export const pocketPark=park(12,12,[
  [0,2.625,2.5,6.75],[0,-2,10,2.5]
],[
  [-3,-3.9,0],[3,-3.9,0],[-3,-.1,2],[3,-.1,2]
],[[-4.5,3.8],[4.5,3.8],[0,-5]])

export const townSquare=park(32,28,[
  [0,10.25,3,7.5],[0,5,24,3],[0,-5,24,3],[-5,0,3,7],[5,0,3,7],
  [0,-10.25,3,7.5]
],[-1,1].flatMap(s=>[-9,-3,3,9].map(x=>[x,s*6.9,s>0?2:0])),
  [-1,1].flatMap(s=>[-10.5,10.5].flatMap(z=>[[s*13,z],[s*5,z]])),model=>{
    // A faceted stone fountain, water surface and centre pedestal. No
    // animated water, emitters or special runtime objects.
    model.parts.push(part('pole',0xaba99b,4.6,.42,4.6,0,.25,0))
    model.parts.push(part('pole',0x5d9ca6,3.8,.025,3.8,0,.47,0))
    model.parts.push(part('pole',0xd4cbb6,.64,1.42,.64,0,.94,0))
    model.parts.push(part('pole',0xd4cbb6,1.65,.18,1.65,0,1.63,0))
    model.walls.push({x:0,z:0,hx:2.3,hz:2.3})
    for(const x of [-10,10]) {
      model.box(0xb9ad93,3.5,.18,3, x,.13,0)
      model.box(0x5c7940,3.25,.15,2.75,x,.28,0)
      model.walls.push({x,z:0,hx:1.75,hz:1.5})
      for(let i=0;i<5;i++) for(let j=0;j<3;j++)
        model.parts.push(part('bud',[0xd7a549,0xc15e75,0xf0dfba][(i+j)%3],.24,.35,.24,x-1.2+i*.6,.5,j*.8-.8))
    }
  })
