import { assembly } from './kit.js'
import { furniture } from './furniture.js'
import { part } from '../shapes.js'

// Flat outdoor lots. Paths and their navigable rectangles share dimensions;
// all seating uses the same size-aware bench factory as the indoor furniture.
function park(width,depth,paths,benches,trees) {
  const plan={width,depth,height:0,outdoor:true,paths}
  const model=assembly()
  model.paint(0x759552,width,.04,depth,0,.02,0)
  for(const [x,z,w,d] of paths) model.paint(0xd3c6a7,w,.0225,d,x,.05125,z)
  for(const [i,[x,z,turn]] of benches.entries())
    model.add(furniture.bench({finish:'cedar',frame:'steel'}),x,z,turn,'park-bench-'+i)
  for(const [i,x] of [-4.8,4.8].entries()) model.add(furniture.outdoorBin(),x,-.85,0,'park-bin-'+i)
  for(const [i,[x,z]] of trees.entries()) {
    model.parts.push(part('pole',0x77563b,.36,2.4,.36,x,1.24,z))
    model.parts.push(part('crown',i%2?0x648d43:0x4e783d,2.9,3,2.9,x,3.3,z))
    model.parts.push(part('crown',0x83a94d,1.7,1.75,1.7,x+.45,4.1,z-.3))
    model.walls.push({x,z,hx:.18,hz:.18})
  }
  return {model,plan}
}
export const pocketPark=park(12,12,[
  [0,2.625,2.5,6.75],[0,-2,10,2.5]
],[
  [-3,-3.9,0],[3,-3.9,0],[-3,-.1,2],[3,-.1,2]
],[[-4.5,3.8],[4.5,3.8],[0,-5]])
