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
  const {levels,rivers} = carve(heights,config.rivers,random)
  const biomes = habitats(heights,levels,b,c)
  const {stride,spacing} = grid(heights)
  const habitat = (x,z) => biomes[Math.round((z+edge)/spacing)*stride+Math.round((x+edge)/spacing)]
  const spawn = { x:0, z:32, y:ground(heights,0,32) }
  const props = []
  function place(type,x,z,angle = random()*2*Math.PI) {
    const {size:[min,max],radius,halfLength} = catalogue[type]
    const size = min + random()*(max-min)
    const y = ground(heights,x,z)
    if (y<=ground(levels,x,z)) return
    const variant = ['boulder','granite','sandstone'].includes(type) ? Math.floor(random()*3) : 0
    const prop = {type,x,y,z,size,angle,variant,radius:radius*size}
    if (halfLength) {
      prop.halfLength = halfLength
      prop.slope = (ground(heights,x+halfLength,z)-ground(heights,x-halfLength,z))/(2*halfLength)
    }
    props.push(prop)
  }

  // Two short railings frame a clear approach to the lake.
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
      if (!clear && y>0.7 && random()<density) {
        const roll = random()
        if (y<2 || rocky || random()<.13+slope*.65) {
          place(rocky ? 'granite' : y<6 ? 'sandstone' : slope>.29 || y>27 ? 'granite' : 'boulder',x,z)
        } else if (random()<config.forest/100) {
          if (roll<.055) place('dead-tree',x,z)
          else if (y>23 || roll<.39) place('pine',x,z)
          else place(y<8 || roll<.63 ? 'birch' : 'oak',x,z)
        }
      }
      // Smaller plants occupy separate patches, including inside the clearing.
      const px = i+1+random()*8, pz = j+1+random()*8
      const h = ground(heights,px,pz)
      if (h<=0 || Math.hypot(px,pz-32)<2 || (Math.abs(px)<16 && Math.abs(pz-25)<2)) continue
      const patch = habitat(px,pz)
      if (patch==='rock' || patch==='highland' || patch==='beach') continue
      if (patch==='wetland' || h-ground(levels,px,pz)<.85) place('reeds',px,pz)
      else if (random()<.48) {
        const roll = random()
        if (!clear && patch==='forest' && roll<.5) place('bush',px,pz)
        else place(h<18 && roll<.42 ? 'flowers' : 'grass',px,pz)
      }
    }
  }
  return {version:4, seed, config, biomes, levels, rivers, heights, water:0, spawn, props}
}
