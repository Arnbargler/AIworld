import { edge, grid } from './client/ground.js'

export function relief({spacing,mountains,hills,roughness,island,coast},random) {
  const [a,b,c,d] = Array.from({length:4}, () => random()*6.28)
  function coastline(t) {
    const variation = 48*Math.sin(3*t+a) + 32*Math.sin(5*t+b)
      + 20*Math.cos(8*t+c) + 12*Math.sin(13*t+d) + 6*Math.cos(23*t+a+b)
    return island + Math.min(78,478-island)*Math.tanh(variation/68)*coast/100
  }
  const peaks = Array.from({length:5},(_,i)=>{
    const angle = a+i*1.26+random()*.65
    const r = 182+random()*83
    return [r*Math.cos(angle),r*Math.sin(angle),.73+random()*.27]
  })
  const heights = []
  for (let z=-edge; z<=edge; z+=spacing) {
    for (let x=-edge; x<=edge; x+=spacing) {
      const t = Math.atan2(z,x)
      const radius = coastline(t)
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
      let h = 24 + hills/50*(13*Math.sin(x/91+a)*Math.cos(z/80+b) + 8*Math.cos((x+z)/68+c))
        + ridge*mountains*.8 + Math.min(1,Math.max(0,70-inland)/40)*cliffs*12
      h += detail*roughness/55*(1+ridge*2)
      h = Math.max(h,3-Math.hypot(x,z-32)*.15)
      heights.push(Math.fround(Math.max(-7,Math.min(shore,Math.max(1,h)))))
    }
  }
  // Level the parking spot and blend its edges into the spawn clearing.
  const stride = 2*edge/spacing+1
  const pad = heights[(edge+28)/spacing*stride+edge/spacing]
  for (let x=-12;x<=12;x+=spacing) for (let z=16;z<=40;z+=spacing) {
    const i = (z+edge)/spacing*stride+(x+edge)/spacing
    const blend = Math.min(1,Math.max(0,(12-Math.hypot(x,z-28))/6))
    heights[i] = Math.fround(heights[i]+blend*(pad-heights[i]))
  }
  return {heights,b,c}
}

// Extend the clearing behind spawn after carving, where a large lake can
// otherwise lower the edge of the lineup. Blend into the surrounding slope.
export function gradeSpawnLineup(heights,levels) {
  const {spacing,stride} = grid(heights)
  const index = (x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  const pad = heights[index(0,32)]
  for (let x=-24;x<=24;x+=spacing) for (let z=32;z<=56;z+=spacing) {
    const i = index(x,z)
    if (levels[i]>0) continue
    const blend = 1-Math.max(0,Math.abs(x)-16,40-z,z-48)/8
    heights[i] = Math.fround(heights[i]+blend*(pad-heights[i]))
  }
}

// Reserve separate drainage directions. Compare low sites on the same
// 4 m lattice at every resolution so changing grid detail keeps the lakes.
function lakeSites(heights,{island,lakes,lakeSize},random) {
  const {stride,spacing} = grid(heights)
  const directions = [[0,-1],[1,0],[0,1],[-1,0]]
  const sites = []
  for (let n=0;n<lakes;n++) {
    const [[dx,dz]] = directions.splice(Math.floor(random()*directions.length),1)
    // The five caps roughly scale lake area, not diameter.
    const cap = [60,84,104,120,136][lakeSize-1]
    const requested = 40+4*Math.floor(random()*(1+(cap-40)/4))
    const aspect = 1+random()*.32
    const phase = random()*Math.PI*2
    let site
    // Shrink oversized lakes until they fit. The original 40–60 m range
    // always fits inside the guaranteed dry core, even on small islands.
    for (let radius=requested;!site;radius-=4) {
      const reach = radius*1.12
      const large = radius>60
      const limit = (large ? island : island-90)-40-reach
      // Keep neighbouring drainage sectors apart, including their banks.
      const margin = Math.max(132,Math.SQRT2*(reach+16))
      const min = Math.max(140,4*Math.ceil(margin/4))
      if (limit<min) continue
      let best = Infinity
      for (let i=0;i<16;i++) {
        const center = min+4*Math.floor(random()*(limit-min)/4)
        const span = Math.min(center-margin,Math.sqrt(limit**2-center**2))
        const offset = 4*Math.trunc((random()*2-1)*span/4)
        const x = dx ? dx*center : offset
        const z = dz ? dz*center : offset
        const score = heights[(z+edge)/spacing*stride+(x+edge)/spacing]+random()*12
        if (score>=best) continue
        if (large && !drySite(x,z,reach+44)) continue
        best = score
        site = {dx,dz,center,offset,radius,aspect,phase}
      }
    }
    sites.push(site)
  }
  return sites

  // Sample the uncarved terrain on the common 4 m grid, including a
  // one-cell allowance around the 40 m coastal buffer.
  function drySite(x,z,r) {
    const extent = 4*Math.floor(r/4)
    for (let j=-extent;j<=extent;j+=4) {
      const half = 4*Math.floor(Math.sqrt(r*r-j*j)/4)
      const row = (z+j+edge)/spacing*stride
      for (let i=-half;i<=half;i+=4) {
        if (heights[row+(x+i+edge)/spacing]<=0) return false
      }
    }
    return true
  }
}

export function carve(heights,config,random) {
  const levels = new Array(heights.length).fill(0)
  const rivers = lakeSites(heights,config,random).map(site=>basinOutlet(heights,levels,site))
  return {levels,rivers}
}

// Build a shallow lake with a continuous dry rim, then cut one spillway
// through its seaward bank. u runs downstream and v runs across the channel.
function basinOutlet(heights,levels,{dx,dz,center,offset,radius,aspect,phase}) {
  const {stride,spacing} = grid(heights)
  const index = (u,v) => {
    const x = dx ? dx*u : v
    const z = dz ? dz*u : v
    return (z+edge)/spacing*stride+(edge+x)/spacing
  }
  const elevation = 7, width = 7
  const extent = Math.ceil((radius*1.12+52)/spacing)*spacing
  const start = center+radius-spacing
  for (let u=center-extent;u<=center+extent;u+=spacing) {
    for (let z=offset-extent;z<=offset+extent;z+=spacing) {
      const i = index(u,z)
      const across = (z-offset)*aspect
      const angle = Math.atan2(across,u-center)
      // Keep the zero-angle shoreline anchored at the spillway.
      const lobe = .08*Math.sin(3*angle)*Math.cos(phase)+.04*Math.sin(5*angle)
      const bank = Math.hypot(u-center,across)-radius*(1+lobe)
      const blend = Math.min(1,Math.max(0,(52-bank)/44))
      const bed = elevation+Math.max(-.9,bank*.26)
      heights[i] = Math.fround(heights[i]+blend*(bed-heights[i]))
      if (bank<=8) levels[i] = elevation
    }
  }

  // Search from open ocean so inland depressions cannot end the river.
  const bend = u => offset+12*Math.sin((u-start)/32+phase)*Math.min(1,(u-start)/48)
  const snap = u => Math.round(bend(u)/spacing)*spacing
  let mouth = edge
  while (mouth>start+32) {
    const u = mouth-spacing, z = snap(u)
    // Adjacent cross-sections can shift by one row on a bend.
    if ([-spacing,0,spacing].some(dz=>heights[index(u,z+dz)]>=0)) break
    mouth = u
  }
  const path = []
  for (let u=start;u<=mouth;u+=spacing) {
    const level = Math.fround(elevation*(mouth-u)/(mouth-start))
    const v = bend(u), z = snap(u)
    path.push({index:index(u,z),v,level})
    for (let j=-32;j<=32;j+=spacing) {
      const i = index(u,z+j)
      const distance = Math.abs(z+j-v)
      const bed = level+.85*((distance/width)**2-1)
      const bank = level+Math.max(0,distance-width)*.48
      const blend = Math.min(1,Math.max(0,(32-distance)/20))
      const target = distance<=width+spacing ? bed : Math.min(bank,Math.max(level+1,heights[i]))
      heights[i] = Math.fround(heights[i]+blend*(target-heights[i]))
      if (distance<=width+spacing) levels[i] = level
    }
  }
  return {width,path,dx,dz,basin:index(center,offset)}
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
