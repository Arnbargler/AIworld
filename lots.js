import { houseSites } from './client/assets/buildings/low-rise-sites.js'
import { placeVillages } from './villages.js'
import { perVillageKey, villageSizes } from './client/settings.js'
import { grid,edge } from './client/ground.js'

// Grade dry lots before sampling biomes or placing props. Pad edges align
// with every supported grid. The outer four metres blend into the terrain.
export function buildingLots(heights,levels,config,random) {
  const result = {villages:[],houses:[],houses2:[],mediumHouses1:[],burgerWorlds:[],schools:[],bungalows:[],apartments:[],prisons:[]}
  const count = config.bungalows+config.apartments1+config.mediumHouses1+config.burgerWorlds+config.schools
  const compact = Object.entries(houseSites).filter(([,design])=>config[design.key]>0)
  if (!count && !config.prisons && !compact.length) return result
  const {stride,spacing} = grid(heights)
  const index = (x,z)=>(z+edge)/spacing*stride+(x+edge)/spacing
  function candidates(radius,preferred,needed) {
    const list = []
    function consider(x,z,first=false) {
      if (result.prisons.some(p=>Math.max(Math.abs(x-p.x),Math.abs(z-p.z))<radius+24)) return
      const y = heights[index(x,z)]
      let slope = 0
      for (let i=-radius;i<=radius;i+=spacing) for (let j=-radius;j<=radius;j+=spacing) {
        const k = index(x+i,z+j)
        if (levels[k]!==0 || heights[k]<=0) return
        slope = Math.max(slope,Math.abs(y-heights[k]))
      }
      list.push({x,y,z,turn:first?0:Math.floor(random()*4),score:first?-1:slope+random()*3})
    }
    for (const [x,z] of preferred) consider(x,z,true)
    if (needed>list.length) {
      const pitch = 2*radius, limit = Math.floor(448/pitch)*pitch
      for (let x=-limit;x<=limit;x+=pitch) for (let z=-limit;z<=limit;z+=pitch)
        if (Math.hypot(x,z-32)>70 && preferred.every(([u,v])=>Math.max(Math.abs(x-u),Math.abs(z-v))>=pitch))
          consider(x,z)
    }
    return list.sort((a,b)=>a.score-b.score).slice(0,needed).map(({x,y,z,turn})=>{
      for (let i=-radius;i<=radius;i+=spacing) for (let j=-radius;j<=radius;j+=spacing) {
        const k = index(x+i,z+j)
        const blend = Math.min(1,(radius-Math.max(Math.abs(i),Math.abs(j)))/4)
        heights[k] = Math.fround(heights[k]+blend*(y-heights[k]))
      }
      return {x,y,z,turn}
    })
  }
  const {bungalows,apartments,mediumHouses1,burgerWorlds,schools,prisons} = result
  const villagesEnabled = villageSizes.some(size=>config[size.key])
  if (config.prisons && !(villagesEnabled && config[perVillageKey('prisons')])) {
    for (const lot of candidates(24,[[-40,0]],config.prisons))
      prisons.push({...lot,id:prisons.length,type:'prison'})
  }
  if (villagesEnabled) {
    placeVillages(result,heights,levels,config,random)
    return result
  }
  const large = [
    {sites:bungalows,count:config.bungalows},
    {sites:apartments,count:config.apartments1,type:'apartments1'},
    {sites:mediumHouses1,count:config.mediumHouses1,type:'mediumHouse1'},
    {sites:burgerWorlds,count:config.burgerWorlds,type:'burgerWorld'},
    {sites:schools,count:config.schools,type:'school'}
  ].filter(design=>design.count>0)
  const preferred = large.map((_,i)=>[i*32,4])
  for (const lot of candidates(16,preferred,count)) {
    const index = preferred.findIndex(([x,z])=>lot.x===x && lot.z===z)
    const design = large[index] ?? [...large].reverse().find(d=>d.sites.length<d.count)
    const {sites,type} = design
    sites.push({...lot,id:sites.length,...(type && {type})})
  }
  if (compact.length) {
    // A 12 m pitch leaves a full terrain cell between adjacent 8 m pads
    // even at the coarsest grid. Grade only the samples inside each pad.
    const reserved = [...bungalows,...apartments,...mediumHouses1,...burgerWorlds,...schools,...prisons]
    const choices = []
    function consider(x,z,type) {
      // A compact lot can meet the outer edge of a bungalow pad.
      // Match its height so the shared row of vertices stays level.
      let shared
      for (const b of reserved) {
        const distance = Math.max(Math.abs(x-b.x),Math.abs(z-b.z))
        if (distance>=(b.type==='prison'?28:20)) continue
        if (b.type || distance<16 || shared) return
        shared = b
      }
      const y = shared?.y ?? heights[index(x,z)]
      let slope = 0
      for (let i=-4;i<=4;i+=spacing) for (let j=-4;j<=4;j+=spacing) {
        const k = index(x+i,z+j)
        if (levels[k]!==0 || heights[k]<=0) return
        slope = Math.max(slope,Math.abs(y-heights[k]))
      }
      choices.push({x,z,y,type,turn:type?0:Math.floor(random()*4),score:type?-1:slope+random()+(shared?3:0)})
    }
    const firstX = preferred.length ? preferred.at(-1)[0]+24 : 0
    compact.forEach(([type],i)=>consider(firstX+i*16,4,type))
    const previews = [...choices]
    // Scan each row at grid-aligned offsets to fit around larger pads.
    for (let z=-480;z<=480;z+=12) for (let x=-480;x<=480;x+=4) {
      if (Math.hypot(x,z-32)<56 || previews.some(p=>Math.max(Math.abs(x-p.x),Math.abs(z-p.z))<12)) continue
      const before = choices.length
      consider(x,z)
      if (choices.length>before) x+=8
    }
    for (const {x,z,y,turn,type} of choices.sort((a,b)=>a.score-b.score)) {
      // Allocate scarce lots in proportion to the two requested counts.
      const available = compact.filter(([,d])=>result[d.key].length<config[d.key])
      if (!available.length) break
      const [design,info] = available.find(([name])=>name===type) ??
        available.reduce((a,b)=>result[a[1].key].length/config[a[1].key]<=
          result[b[1].key].length/config[b[1].key] ? a : b)
      const sites = result[info.key]
      for (let i=-4;i<=4;i+=spacing) for (let j=-4;j<=4;j+=spacing)
        heights[index(x+i,z+j)] = y
      sites.push({x,y,z,turn,id:sites.length,type:design})
    }
  }
  return result
}
