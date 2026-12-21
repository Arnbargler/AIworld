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
      heights.push(Math.fround(Math.max(-7,Math.min(shore,Math.max(1,h)))))
    }
  }
  return {heights,b,c}
}

// Choose independent seeded positions on the common 4 m lattice. No
// settlement information or drainage direction influences lake placement.
function lakeSites(heights,{island,lakes,lakeSize},random) {
  const {stride,spacing}=grid(heights),sites=[]
  const index=(x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  function dry(x,z,r) {
    for(let j=-4*Math.floor(r/4);j<=r;j+=4) {
      const half=4*Math.floor(Math.sqrt(r*r-j*j)/4)
      for(let i=-half;i<=half;i+=4)if(!(heights[index(x+i,z+j)]>0))return false
    }
    return true
  }
  for(let n=0;n<lakes;n++) {
    const cap=[60,84,104,120,136][lakeSize-1]
    const requested=40+4*Math.floor(random()*(1+(cap-40)/4))
    const aspect=1+random()*.32,phase=random()*Math.PI*2
    let site
    for(let radius=requested;radius>=24&&!site;radius-=4) {
      const reach=radius*1.12+28
      for(let i=0;i<180;i++) {
        const t=random()*Math.PI*2,r=Math.sqrt(random())*(island-reach)
        const x=4*Math.round(r*Math.cos(t)/4),z=4*Math.round(r*Math.sin(t)/4)
        if(sites.some(s=>Math.hypot(x-s.x,z-s.z)<reach+s.radius*1.12+28)||!dry(x,z,reach))continue
        // Follow local terrain rather than digging every lake down to
        // the same absolute height. The whole basin has one water level.
        const elevation=Math.fround(Math.max(2,heights[index(x,z)]-2.5))
        site={x,z,radius,aspect,phase,elevation}
        break
      }
    }
    if(site)sites.push(site)
  }
  return sites
}

export function carve(heights,config,random) {
  const levels=new Array(heights.length).fill(0)
  const lakes=lakeSites(heights,config,random)
  const {stride,spacing}=grid(heights)
  for(const {x,z,radius,aspect,phase,elevation} of lakes) {
    const extent=Math.ceil((radius*1.12+28)/spacing)*spacing
    const c=Math.cos(phase),s=Math.sin(phase)
    for(let dz=-extent;dz<=extent;dz+=spacing)for(let dx=-extent;dx<=extent;dx+=spacing) {
      const i=(z+dz+edge)/spacing*stride+(x+dx+edge)/spacing
      const u=dx*c+dz*s,v=(-dx*s+dz*c)*aspect
      const angle=Math.atan2(v,u)
      const bank=Math.hypot(u,v)-radius*(1+.08*Math.sin(3*angle)+.04*Math.sin(5*angle+phase))
      if(bank>=28)continue
      const blend=Math.min(1,(28-bank)/20)
      const bed=elevation+Math.max(-.9,bank*.26)
      heights[i]=Math.fround(heights[i]+blend*(bed-heights[i]))
      if(bank<=8)levels[i]=Math.fround(elevation)
    }
  }
  return {levels,lakes}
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
