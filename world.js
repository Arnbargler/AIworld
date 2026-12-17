import { edge, spacing, ground } from './client/ground.js'

function randomStream(seed) {
  let state = 2166136261
  for (const c of seed) state = Math.imul(state ^ c.codePointAt(0), 16777619)
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

export function generate(seed) {
  const random = randomStream(seed)
  const [a,b,c,d] = Array.from({length:4}, () => random()*6.28)
  const basins = [[0,-100,110,95], [-290,220,75+random()*45,95], [300,160,90,65]]
  const heights = []
  for (let z = -edge; z <= edge; z += spacing) {
    for (let x = -edge; x <= edge; x += spacing) {
      const hills = 24 + 13*Math.sin(x/91+a)*Math.cos(z/80+b)
        + 8*Math.cos((x+z)/68+c)
      let h = hills
      for (const [cx,cz,rx,rz] of basins) {
        const r = Math.hypot((x-cx)/rx,(z-cz)/rz)
        h = Math.min(h, (r-1)*24 + Math.max(0,r-1)**2*8)
      }
      h += 2.5*Math.sin(x/28+d)*Math.cos(z/23+a) + 1.3*Math.cos(z/16+b+x/31)
        + 0.4*Math.sin(x/9+c)*Math.sin(z/7+d)
      heights.push(Math.fround(Math.max(-1,h)))
    }
  }
  const spawn = { x:0, z:32, y:ground(heights,0,32) }
  const props = []
  // One candidate per inset plot keeps solid volumes disjoint.
  for (let i = -edge; i < edge; i += 10) {
    for (let j = -edge; j < edge; j += 10) {
      const x = i+2+random()*6, z = j+2+random()*6
      const y = ground(heights,x,z)
      const grove = Math.sin(x/43+b)*Math.cos(z/35+c)
      if (y < 0.6 || random() > 0.38+grove*0.47 || (Math.abs(x)<9 && Math.abs(z-32)<26)) continue
      const tree = random() < 0.72 && y > 1.6
      const size = tree ? 4+random()*7 : 0.5+random()*1.4
      props.push({type:tree?'tree':'rock', x,y,z,size, radius:size*(tree?0.045:1), angle:random()*6.28})
    }
  }
  return {version:1, seed, heights, water:0, spawn, props}
}
