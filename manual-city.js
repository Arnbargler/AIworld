// Authoritative dry area selection and conversion of a city blueprint into the
// same site, road, access and lamp records used by procedural generation.
import { grid,edge,ground } from './client/ground.js'
import { settings,buildingCountKeys,categoryKeys,usesBuildingCategories,ruralKey,perVillageKey } from './client/settings.js'
import { busStopBoarding } from './client/assets/buildings/bus-stop-specs.js'
import { sidewalkWidth } from './client/settings.js'
import { compileCity,cityModels } from './client/city-blueprint.js'
import { gradeBuildingTerrain } from './grading.js'

export function designSettings(values) {
  const config=settings(values)
  const rural={...config,cities:1}
  for(const key of usesBuildingCategories(config)?categoryKeys:buildingCountKeys) {
    rural[key]=0
    rural[ruralKey(key)]=config[ruralKey(key)]??0
    rural[perVillageKey(key)]=false
  }
  return rural
}
export function designSize(size) {
  if(!Number.isInteger(size)||size<100||size>600||size%20!==0)throw new RangeError('City width must be 100–600 m in 20 m steps (start at 100 m).')
  return size
}
export function selectDesignPad(heights,levels,width) {
  designSize(width)
  const {stride,spacing}=grid(heights),half=Math.floor(width/2/spacing),margin=Math.ceil(12/spacing),r=half+margin
  // Summed-area table: each candidate's complete footprint and dry margin
  // can be checked in constant time, even for a one-metre terrain grid.
  const N=stride+1,bad=new Uint32Array(N*N)
  for(let j=0;j<stride;j++){
    let row=0
    for(let i=0;i<stride;i++) {
      const k=j*stride+i
      row+=Number(heights[k]<=.7||levels[k]>0)
      bad[(j+1)*N+i+1]=bad[j*N+i+1]+row
    }
  }
  const invalid=(i,j)=>bad[(j+r+1)*N+i+r+1]-bad[(j-r)*N+i+r+1]-bad[(j+r+1)*N+i-r]+bad[(j-r)*N+i-r]
  const step=Math.max(1,Math.round(12/spacing))
  let best
  for(let j=r;j<stride-r;j+=step)for(let i=r;i<stride-r;i+=step) {
    if(invalid(i,j))continue
    const x=i*spacing-edge,z=j*spacing-edge,y=heights[j*stride+i]
    let relief=0
    for(const dx of [-half,0,half])for(const dz of [-half,0,half])
      relief=Math.max(relief,Math.abs(heights[(j+dz)*stride+i+dx]-y))
    const score=relief+Math.hypot(x,z)*.025
    if(!best||score<best.score)best={x,y,z,hx:half*spacing,hz:half*spacing,score}
  }
  if(!best)throw new RangeError('No dry area fits this city width. Try a smaller width, fewer lakes or a different seed.')
  const {score,...pad}=best
  return pad
}
function rectangularMask(pad,spacing,margin=0) {
  const hx=pad.hx+margin,hz=pad.hz+margin
  return {step:spacing,firstZ:-hz,rows:Array.from({length:Math.round(2*hz/spacing)+1},()=>[-hx,hx])}
}
export function designTerrainPreview(heights,levels,width) {
  const pad=selectDesignPad(heights,levels,width)
  gradeBuildingTerrain(heights,levels,[{...pad,apron:24}])
  // A modest north-up raster for the blueprint editor; the simulation uses
  // the original full-resolution graded terrain, not this sampled preview.
  const size=126,colors=[]
  for(let row=0;row<size;row++)for(let col=0;col<size;col++){
    const x=-edge+1000*col/(size-1),z=-edge+1000*row/(size-1)
    const y=ground(heights,x,z),water=ground(levels,x,z)
    colors.push(y<=.7?0:water>0&&y<water?1:Math.min(15,2+Math.max(0,Math.floor(y/5))))
  }
  return {pad,size,colors,width}
}
export function placeManualCity(result,heights,levels,pads,manual) {
  const pad=selectDesignPad(heights,levels,manual.width)
  const scene=compileCity(manual.blueprint,pad)
  const {spacing}=grid(heights)
  const id=result.villages.length
  for(const {site,paths} of scene.buildings) {
    const d=cityModels[site.model],key=site.model==='apartments1'?'apartments':d.key
    const list=result[key]
    list.push({x:site.x,y:pad.y,z:site.z,yaw:site.yaw,id:list.length,village:id,
      ...(site.model!=='bungalow'?{type:site.model}:{}),designId:site.id})
    if(site.model==='busStop')list.at(-1).boarding=busStopBoarding(list.at(-1),paths[0].length,sidewalkWidth)
  }
  const paths=scene.buildings.flatMap(b=>b.paths)
  const roads=scene.roads
  const lamps=scene.lamps.map(({x,z,angle})=>({x,z,angle}))
  const {x,y,z,hx,hz}=pad
  // Entire prepared rectangle is reserved, including unbuilt green lots.
  // No procedural urban building, tree or streetlight is inserted.
  pads.push({...pad,apron:24,village:id,fitMask:rectangularMask(pad,spacing,12)})
  result.villages.push({id,x,y,z,hx,hz,roads,roadJoins:scene.roadJoins,paths,lamps,trees:[],size:'city',manual:true,
    trafficSignals:scene.trafficSignals,busRoutes:manual.blueprint.busRoutes??[],span:2*hx,diameter:2*hx,targetSpan:manual.width,width:2*hx,depth:2*hz,
    footprint:rectangularMask(pad,spacing),streetCount:new Set(roads.map(r=>r.street)).size,
    culDeSacs:manual.blueprint.roads.filter(r=>r.kind==='turnaround').length})
}
