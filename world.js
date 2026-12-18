import { catalogue } from './client/assets/catalogue.js'
import { settings } from './client/settings.js'
import { relief, carve, habitats } from './geography.js'
import { edge, grid, ground } from './client/ground.js'

function randomStream(seed) {
  let state = 2166136261
  for (const c of seed) state = Math.imul(state ^ c.codePointAt(0), 16777619)
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

export function generate(seed,options) {
  const config = settings(options)
  const random = randomStream(seed)
  const {heights,b,c} = relief(config,random)
  const {levels,rivers} = carve(heights,config,randomStream(seed+"-lakes"))
  // Keep river surfaces and beds aligned when setting the summit elevation.
  if (config.mountains) {
    const scale = config.mountains/heights.reduce((a,b)=>Math.max(a,b))
    for (let i=0;i<heights.length;i++) {
      if (levels[i]>0 && heights[i]<levels[i]) {
        const depth = Math.min(1,(levels[i]-heights[i])*scale)
        heights[i] = Math.fround(levels[i]*scale-depth)
      } else if (heights[i]>0) heights[i] = Math.fround(heights[i]*scale)
      levels[i] = Math.fround(levels[i]*scale)
    }
    for (const river of rivers) for (const sample of river.path)
      sample.level = Math.fround(sample.level*scale)
  }
  const biomes = habitats(heights,levels,b,c)
  const {stride,spacing} = grid(heights)
  const habitat = (x,z) => biomes[Math.round((z+edge)/spacing)*stride+Math.round((x+edge)/spacing)]
  const spawn = { x:0, z:32, y:ground(heights,0,32) }
  const props = []
  const appearance = randomStream(seed+"-appearance")
  function place(type,x,z,angle = appearance()*2*Math.PI) {
    const {size:[min,max],radius,halfLength} = catalogue[type]
    const size = min + appearance()*(max-min)
    const y = ground(heights,x,z)
    if (y<=ground(levels,x,z)) return
    const variant = ['boulder','granite','sandstone'].includes(type) ? Math.floor(appearance()*3) : 0
    const prop = {type,x,y,z,size,angle,variant,radius:radius*size}
    if (halfLength) {
      prop.halfLength = halfLength
      prop.slope = (ground(heights,x+halfLength,z)-ground(heights,x-halfLength,z))/(2*halfLength)
    }
    props.push(prop)
  }

  // Two short railings frame the spawn clearing.
  for (const side of [-1,1]) {
    place('streetlight',side*5,26,side===1 ? Math.PI : 0)
    for (const distance of [6.5,9.5,12.5]) place('fence',side*distance,24,0)
  }
  for (let i = -edge; i < edge; i += 10) {
    for (let j = -edge; j < edge; j += 10) {
      const x = i+2+random()*6, z = j+2+random()*6
      const y = ground(heights,x,z)
      const biome = habitat(x,z)
      const rocky = biome==='rock' || biome==='highland'
      const density = biome==='forest' ? .82 : biome==='meadow' ? .17 : .32
      const slope = Math.hypot(ground(heights,x+1,z)-y,ground(heights,x,z+1)-y)
      const clear = Math.abs(x)<18 && Math.abs(z-26)<14
      if (!clear && y>0.7) {
        const roll = random()
        const rock = random()<.13+slope*.65 || y<2 || rocky
        const type = rock
          ? (rocky ? 'granite' : y<6 ? 'sandstone' : slope>.29 || y>27 ? 'granite' : 'boulder')
          : (roll<.055 ? 'dead-tree' : y>23 || roll<.39 ? 'pine' : y<8 || roll<.63 ? 'birch' : 'oak')
        const rate = rock ? config.rocks/100 : config.forest*config[type]/10000
        if (random()<density*rate) place(type,x,z)
      }
      // Smaller plants occupy separate patches, including inside the clearing.
      const px = i+1+random()*8, pz = j+1+random()*8
      const h = ground(heights,px,pz)
      if (h<=0 || Math.hypot(px,pz-32)<2 || (Math.abs(px)<16 && Math.abs(pz-25)<2)) continue
      const patch = habitat(px,pz)
      if (patch==='rock' || patch==='highland' || patch==='beach') continue
      const chance = random(), roll = random()
      if (patch==='wetland' || h-ground(levels,px,pz)<.85) {
        if (chance<config.plants/100) place('reeds',px,pz)
      } else if (chance<.48*config.plants/100) {
        if (!clear && patch==='forest' && roll<.5) place('bush',px,pz)
        else place(h<18 && roll<.42 ? 'flowers' : 'grass',px,pz)
      }
    }
  }
  const world = {version:11, seed, config, biomes, levels, rivers, heights, water:0, spawn, props, walkers:[]}
  if (config.houses || config.cars) placeBuildings(world,randomStream(seed+'-lots'))
  if (config.walkers) placeWalkers(world,randomStream(seed+'-walkers'))
  return world
}

// Each lot fits a rotated house. Prefer flatter dry ground and leave the
// spawn clearing and the nearby walking routes open.
function placeBuildings(world,random) {
  const {config,spawn,heights,levels} = world
  const lots = []
  for (let x=-480;x<=480;x+=13) for (let z=-480;z<=480;z+=13) {
    if (Math.hypot(x-spawn.x,z-spawn.z)<55) continue
    const y = ground(heights,x,z)
    if (y<=ground(levels,x,z)) continue
    let slope = 0
    for (const dx of [-5,5]) for (const dz of [-5,5]) {
      const h = ground(heights,x+dx,z+dz)
      if (h<=ground(levels,x+dx,z+dz)) slope = Infinity
      slope = Math.max(slope,Math.abs(h-y))
    }
    if (Number.isFinite(slope)) lots.push({x,y,z,score:slope+random(),angle:random()*2*Math.PI})
  }
  lots.sort((a,b)=>a.score-b.score)
  const occupied = new Map()
  const key = (x,z)=>Math.round((x+480)/13)*100+Math.round((z+480)/13)
  const buildings = []
  for (const [type,count] of [['house',config.houses],['car',config.cars]]) {
    for (const {x,y,z,angle} of lots.slice(buildings.length,buildings.length+count)) {
      occupied.set(key(x,z),{x,z,clearance:type==='house'?6.4:3})
      buildings.push({type,x,y,z,angle,size:1,variant:0,radius:catalogue[type].radius})
    }
  }
  world.props = world.props.filter(p=>{
    const lot = occupied.get(key(p.x,p.z))
    return !lot || Math.hypot(p.x-lot.x,p.z-lot.z)>lot.clearance
  }).concat(buildings)
}

function placeWalkers({config,spawn,heights,levels,walkers},random) {
  for (let i=0;i<config.walkers*40 && walkers.length<config.walkers;i++) {
    const x = spawn.x+(random()*2-1)*43, z = spawn.z+(random()*2-1)*43
    const distance = Math.hypot(x-spawn.x,z-spawn.z)
    if (distance<7 || distance>43) continue
    let dry = true
    for (let j=0;j<12;j++) {
      const a = j*Math.PI/6, u = x+3*Math.cos(a), v = z-3*Math.sin(a)
      if (ground(heights,u,v)<=ground(levels,u,v)) { dry=false; break }
    }
    if (dry) walkers.push({x,z,angle:random()*2*Math.PI})
  }
}
