import { edge, grid } from './client/ground.js'

export function relief({spacing,mountains,roughness,island,coast,lakes},random) {
  const [a,b,c,d] = Array.from({length:4}, () => random()*6.28)
  const basins = [[0,-100,110,95], [-290,220,75+random()*45,95], [300,160,90,65]].slice(0,lakes)
  const peaks = Array.from({length:5},(_,i)=>{
    const angle = a+i*1.26+random()*.65
    const r = 182+random()*83
    return [r*Math.cos(angle),r*Math.sin(angle),.73+random()*.27]
  })
  const heights = []
  for (let z=-edge; z<=edge; z+=spacing) {
    for (let x=-edge; x<=edge; x+=spacing) {
      const t = Math.atan2(z,x)
      const variation = 48*Math.sin(3*t+a) + 32*Math.sin(5*t+b)
        + 20*Math.cos(8*t+c) + 12*Math.sin(13*t+d) + 6*Math.cos(23*t+a+b)
      const radius = island + Math.min(78,478-island)*Math.tanh(variation/68)*coast/100
      const inland = radius - Math.hypot(x,z)
      const cliffs = Math.max(0,Math.sin(t*4+d)+.35*Math.cos(t*9+a))
      const shore = inland*(.18+cliffs*1.15) + .004*Math.max(0,inland-42)**2 + coast/100*(1.5*Math.sin(x/17+b)*Math.cos(z/21+c)
        + .65*Math.sin(x/6+d)*Math.cos(z/7+a))
      let ridge = 0
      for (const [px,pz,scale] of peaks) {
        const dx = x-px+9*Math.sin(z/24+b), dz = z-pz+12*Math.cos(x/28+c)
        ridge = Math.max(ridge,scale-Math.sqrt(dx*dx+dz*dz)/135)
      }
      const detail = 2.5*Math.sin(x/28+d)*Math.cos(z/23+a) + 1.3*Math.cos(z/16+b+x/31)
        + .55*Math.sin(x/9+c)*Math.sin(z/7+d)
      let h = 24 + 13*Math.sin(x/91+a)*Math.cos(z/80+b) + 8*Math.cos((x+z)/68+c)
        + ridge*mountains + Math.min(1,Math.max(0,70-inland)/40)*cliffs*12
      for (const [cx,cz,rx,rz] of basins) {
        const r = Math.hypot((x-cx)/rx,(z-cz)/rz)
        h = Math.min(h, (r-1)*24 + Math.max(0,r-1)**2*16)
      }
      h += detail*roughness/55*(1+ridge*2)
      heights.push(Math.fround(Math.max(-7,Math.min(shore,Math.max(-1,h)))))
    }
  }
  return {heights,b,c}
}

// Follow winding transects towards the central lake and the coast. Stop at
// the first submerged sample. Each cross-section has a single water level.
export function carve(heights,count,random) {
  const {stride,spacing} = grid(heights)
  const levels = new Array(heights.length).fill(0)
  const rivers = []
  // Along-axis start, direction, transverse offset, axis swap.
  const routes = [[-292,1,-24,true],[120,1,0,true],[284,-1,-108,false],[-148,-1,56,false]]
  for (const [start,sign,offset,swap] of routes.slice(0,count)) {
    const phase = random()*6.28
    const path = []
    const width = rivers.length%2 ? 4 : 7
    for (let u=start;Math.abs(u)<=edge;u+=sign*spacing) {
      const v = offset+19*Math.sin(u/42+phase)+5*Math.sin(u/16+phase)
      const [x,z] = swap ? [v,u] : [u,v]
      const index = Math.round((z+edge)/spacing)*stride + Math.round((x+edge)/spacing)
      // A small island may put the proposed spring offshore.
      if (!path.length && heights[index]<=0) continue
      path.push({index,v})
      if (heights[index]<=0) break
    }
    // Start at the highest sample in the headwaters. Bound the gradient
    // from downstream first to avoid a sudden step at the lake.
    let spring = 0
    for (let i=1;i<Math.min(48/spacing,path.length/3);i++) {
      if (heights[path[i].index]>heights[path[spring].index]) spring = i
    }
    path.splice(0,spring)
    let limit = 0
    for (let i=path.length-1;i>=0;i--) {
      path[i].level = Math.min(limit,Math.max(0,heights[path[i].index]*.88))
      limit = path[i].level+spacing*.34
    }
    let level = path[0].level+spacing*.018
    for (const [i,sample] of path.entries()) {
      const {index,v} = sample
      const remaining = path.length-1-i
      const fall = Math.min(spacing*.018,level/(remaining+1))
      level = Math.min(level-fall,sample.level)
      sample.level = Math.fround(level)
      const across = swap ? 1 : stride
      const center = ((swap ? index%stride : Math.floor(index/stride))*spacing-edge)
      for (let j=-32/spacing;j<=32/spacing;j++) {
        const k = index+j*across
        const distance = Math.abs(center+j*spacing-v)
        if (distance>32) continue
        const bed = level + .85*((distance/width)**2-1)
        const valley = Math.min(bed,level+Math.max(0,distance-width)*.64)
        const blend = Math.min(1,(32-distance)/15, .3+i*spacing/16)
        const original = heights[k]
        const target = distance<=width+spacing ? bed : Math.min(original,valley)
        const carved = original+(target-original)*blend
        heights[k] = Math.fround(distance<=width ? Math.min(bed,carved) : carved)
        if (distance<=width+spacing) levels[k] = sample.level
      }
    }
    rivers.push({width,path,dx:swap?0:sign,dz:swap?sign:0})
  }
  return {levels,rivers}
}

export function habitats(heights,levels,b,c) {
  const {stride,spacing} = grid(heights)
  return heights.map((y,i)=>{
    if (y<=levels[i]) return 'water'
    const x = i%stride*spacing-edge, z = Math.floor(i/stride)*spacing-edge
    const slope = Math.hypot(heights[i+1]-y,heights[i+stride]-y)/spacing
    if (slope>.72) return 'rock'
    if (y<1.6 && Math.hypot(x,z)>270) return 'beach'
    if (y-levels[i]<2.6 && slope<.35) return 'wetland'
    if (y>40) return 'highland'
    const moisture = Math.sin(x/64+b+Math.cos(z/38))*Math.cos(z/57+c+Math.sin(x/45))
      + .36*Math.cos(x/21+z/32+b) + .18*Math.sin(z/11-x/15+c)
    return moisture>.12 ? 'forest' : 'meadow'
  })
}
