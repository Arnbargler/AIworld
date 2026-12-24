// Serializable, renderer-independent manual city geometry. The editor and
// generation worker validate the very same footprints, road strips and access.
import { roadWidth,sidewalkWidth,controls,buildingCategories,requestedResidentialBeds } from './settings.js'
import { lowRiseSites,siteDriveways,bungalowSite } from './assets/buildings/low-rise-sites.js'
import { roadStrip } from './assets/road-surface.js'
import { cornerChamfers,nearRoadPolygon } from './road-corners.js'
import { jobCapacity,workplaceRoles } from './workplace-shifts.js'
import { buildTrafficNetwork } from './traffic-network.js'
import { busNetwork,busDocks,compileBusRoute,routePoints,maxBusRoutes } from './bus-routes.js'
import { busStopBoarding } from './assets/buildings/bus-stop-specs.js'
import { signalJunctions,signalKey } from './traffic-signal-layout.js'
import { homeDrivewayGap } from './assets/buildings/home-driveways.js'

export const curb=roadWidth/2+sidewalkWidth
export const blueprintVersion=1
export const cityLimits=Object.freeze({roads:500,segments:2400,buildings:1200,lamps:1200,busRoutes:maxBusRoutes,trafficSignals:1200})
export const cityModels=Object.freeze({
  bungalow:bungalowSite,
  apartments1:{key:'apartments1',halfWidth:11,front:11.8,back:8.3,oldRadius:12},
  prison:{key:'prisons',halfWidth:17,front:14.25,back:13,doorZ:11.52,oldRadius:20},
  ...lowRiseSites
})
export const modelLabel=model=>controls[cityModels[model]?.key]?.[0]??model
export const modelGroups=Object.entries(buildingCategories).map(([category,{label,models}])=>({category,label,
  models:models.map(key=>Object.keys(cityModels).find(model=>cityModels[model].key===key)).filter(Boolean)}))
const fail=message=>{throw new RangeError(message)}
const finitePoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=500&&Math.abs(p.z)<=500
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const cross=(a,b)=>a.x*b.z-a.z*b.x
const sub=(a,b)=>({x:a.x-b.x,z:a.z-b.z})
const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
export const emptyBlueprint=()=>({version:blueprintVersion,roads:[],buildings:[],lamps:[],busRoutes:[],trafficSignals:[]})
function bounds(poly) {
  return [Math.min(...poly.map(p=>p[0])),Math.min(...poly.map(p=>p[1])),Math.max(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[1]))]
}
function shape(poly) {return {poly,bounds:bounds(poly)}}
const boxesOverlap=(a,b)=>a[0]<b[2]-.001&&a[2]>b[0]+.001&&a[1]<b[3]-.001&&a[3]>b[1]+.001
function overlaps(a,b) {
  if(!boxesOverlap(a.bounds,b.bounds))return false
  for(const poly of [a.poly,b.poly])for(let i=0;i<poly.length;i++) {
    const p=poly[i],q=poly[(i+1)%poly.length],x=q[1]-p[1],z=p[0]-q[0]
    const A=a.poly.map(p=>p[0]*x+p[1]*z),B=b.poly.map(p=>p[0]*x+p[1]*z)
    if(Math.max(...A)<=Math.min(...B)+.001||Math.max(...B)<=Math.min(...A)+.001)return false
  }
  return true
}
const inPad=(a,pad)=>a.bounds[0]>=pad.x-pad.hx+.01&&a.bounds[2]<=pad.x+pad.hx-.01&&
  a.bounds[1]>=pad.z-pad.hz+.01&&a.bounds[3]<=pad.z+pad.hz-.01
function pointIn(p,poly) {
  let sign=0
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],s=Math.sign((b[0]-a[0])*(p.z-a[1])-(b[1]-a[1])*(p.x-a[0]))
    if(s&&sign&&s!==sign)return false
    if(s)sign=s
  }
  return true
}
export function cityPoint(site,x,z) {
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw)
  return {x:site.x+x*c+z*s,z:site.z-x*s+z*c}
}
export function buildingPolygon(site,margin=0) {
  const d=cityModels[site.model],w=d.halfWidth+margin,f=d.front+margin,b=d.back+margin
  return [[-w,-b],[-w,f],[w,f],[w,-b]].map(([x,z])=>{const p=cityPoint(site,x,z);return [p.x,p.z]})
}
function segment(a,b,street) {
  return {x:(a.x+b.x)/2,z:(a.z+b.z)/2,length:dist(a,b),angle:Math.atan2(b.z-a.z,b.x-a.x),street}
}
function chain(points,street,closed=false) {
  const pieces=points.slice(1).map((p,i)=>segment(points[i],p,street))
  if(pieces.some(p=>p.length<.2))fail('Road points are too close together.')
  for(let i=0;i<pieces.length-(closed?0:1);i++) {
    const a=pieces[i],b=pieces[(i+1)%pieces.length],m=-Math.tan((b.angle-a.angle)/2)
    if(!Number.isFinite(m)||Math.abs(m)*curb>=Math.min(a.length,b.length)*.95)fail('Road bend is too tight.')
    a.endMiter=m;b.startMiter=-m
  }
  return pieces
}
export function roadPieces(road) {
  const {kind,points,id}=road
  if(!Array.isArray(points)||!points.every(finitePoint))fail('Invalid road points.')
  if(kind==='straight'&&points.length===2) {
    if(dist(...points)<2)fail('Road must be at least 2 m long.')
    return chain(points,id)
  }
  if(kind==='curve'&&points.length===3) {
    const [a,c,b]=points
    if(dist(a,c)<4||dist(c,b)<4||dist(a,b)<5)fail('Curve needs longer leads.')
    const steps=Math.max(6,Math.ceil((dist(a,c)+dist(c,b))/5))
    const line=Array.from({length:steps+1},(_,i)=>lerp(lerp(a,c,i/steps),lerp(c,b,i/steps),i/steps))
    return chain(line,id)
  }
  if(kind==='turnaround'&&points.length===2) {
    const [a,c]=points,r=12,d=dist(a,c)
    if(d<r+2)fail('Allow 14 m or more for the turnaround.')
    const angle=Math.atan2(a.z-c.z,a.x-c.x)
    const ring=Array.from({length:25},(_,i)=>({x:c.x+r*Math.cos(angle+i*2*Math.PI/24),z:c.z+r*Math.sin(angle+i*2*Math.PI/24)}))
    return [...chain([a,ring[0]],id+'-access'),...chain(ring,id,true).map(p=>({...p,turnaround:true,culDeSac:id}))]
  }
  fail('Unknown road type.')
}
const endpoints=r=>[{x:r.x-Math.cos(r.angle)*r.length/2,z:r.z-Math.sin(r.angle)*r.length/2},
  {x:r.x+Math.cos(r.angle)*r.length/2,z:r.z+Math.sin(r.angle)*r.length/2}]
const belongsTo=(road,id)=>id!==undefined&&(road.street===id||road.street===id+'-access')
export function projectRoad(point,roads,ignoreId) {
  let best
  for(const road of roads) {
    if(belongsTo(road,ignoreId))continue
    const c=Math.cos(road.angle),s=Math.sin(road.angle),dx=point.x-road.x,dz=point.z-road.z
    const along=clamp(dx*c+dz*s,-road.length/2,road.length/2),side=dx*(-s)+dz*c<0?-1:1
    const p={x:road.x+c*along,z:road.z+s*along},distance=dist(point,p)
    if(!best||distance<best.distance)best={road,p,along,side,distance}
  }
  return best
}
// Split road centre lines at actual crossings. Preserve the outer miters of
// authored curves and reject duplicate/overlapping centre lines.
function junctions(pieces) {
  const lines=pieces.map(r=>{const [a,b]=endpoints(r);return {a,b,d:sub(b,a),cuts:[0,1],bounds:bounds([[a.x,a.z],[b.x,b.z]])}})
  for(let i=0;i<lines.length;i++)for(let j=0;j<i;j++) {
    const A=lines[i],B=lines[j],a=A.bounds,b=B.bounds
    if(a[0]>b[2]+.001||a[2]<b[0]-.001||a[1]>b[3]+.001||a[3]<b[1]-.001)continue
    const d=sub(B.a,A.a),v=cross(A.d,B.d)
    if(Math.abs(v)<1e-6) {
      if(Math.abs(cross(d,A.d))>1e-5)continue
      const t=p=>((p.x-A.a.x)*A.d.x+(p.z-A.a.z)*A.d.z)/(pieces[i].length**2)
      const x=t(B.a),y=t(B.b)
      if(Math.min(1,Math.max(x,y))-Math.max(0,Math.min(x,y))>1e-5)fail('Overlapping road centre lines.')
      continue
    }
    const t=cross(d,B.d)/v,u=cross(d,A.d)/v
    if(t>=-1e-7&&t<=1+1e-7&&u>=-1e-7&&u<=1+1e-7) {
      if(t>1e-5&&t<1-1e-5)A.cuts.push(t)
      if(u>1e-5&&u<1-1e-5)B.cuts.push(u)
    }
  }
  const roads=pieces.flatMap((r,i)=>{
    const {a,b,cuts}=lines[i],ts=cuts.sort((x,y)=>x-y).filter((t,j,arr)=>!j||t-arr[j-1]>1e-6)
    return ts.slice(1).map((t,j)=>({...r,...segment(lerp(a,b,ts[j]),lerp(a,b,t),r.street),
      startMiter:j?0:r.startMiter,endMiter:j===ts.length-2?r.endMiter:0}))
  })
  if(roads.length>cityLimits.segments||roads.some(r=>r.length<.05))fail('Too many or too closely spaced road segments.')
  return roads
}
// A centreline connection is not yet a surface connection. Match both
// asphalt and sidewalk caps at degree-two bends, keeping the authored axes.
// For acute angles/short leads a bounded bevel fills the outside wedge.
function endpointNodes(roads) {
  const nodes=new Map()
  for(const road of roads)for(const [end,point] of endpoints(road).entries()){
    const key=Math.round(point.x*1e5)+'/'+Math.round(point.z*1e5)
    if(!nodes.has(key))nodes.set(key,{point,edges:[]})
    nodes.get(key).edges.push({road,end,angle:road.angle+end*Math.PI})
  }
  return [...nodes.values()]
}
const miterKey=edge=>edge.end?'endMiter':'startMiter'
const positiveStrip=road=>road.length-curb*Math.abs((road.endMiter??0)-(road.startMiter??0))>.01
function fitRoadCorners(roads) {
  const nodes=endpointNodes(roads),atRoad=new Map()
  for(const node of nodes){
    if(node.edges.length!==2)continue
    const [a,b]=node.edges
    // Both ends of a pre-authored curve already meet at a shared miter.
    if(Math.abs(a.road[miterKey(a)]??0)>1e-7||Math.abs(b.road[miterKey(b)]??0)>1e-7)continue
    const delta=b.angle-a.angle,m=Math.sin(delta)/(1-Math.cos(delta))
    if(!Number.isFinite(m)||Math.abs(m)>2||Math.abs(m)*curb>=.95*Math.min(a.road.length,b.road.length))continue
    const repair={edges:node.edges}
    for(const [edge,value] of [[a,m],[b,-m]]){
      edge.road[miterKey(edge)]=value
      if(!atRoad.has(edge.road))atRoad.set(edge.road,[])
      atRoad.get(edge.road).push(repair)
    }
  }
  // Combined miters at opposite ends can invert a short internal road.
  // Remove both matching pairs atomically; the bevels below fill their gaps.
  const rejected=new Set([...atRoad].filter(([road])=>!positiveStrip(road)).flatMap(([,list])=>list))
  for(const repair of rejected)for(const edge of repair.edges)edge.road[miterKey(edge)]=0
  const roadJoins=[]
  const cap=(edge,width,left)=>{
    const corners=roadStrip(edge.road,width)
    return corners[edge.end?(left?3:2):(left?1:0)]
  }
  for(const {point,edges} of nodes){
    if(edges.length<2)continue
    const sorted=edges.map(e=>({...e,heading:(e.angle%(2*Math.PI)+2*Math.PI)%(2*Math.PI)})).sort((a,b)=>a.heading-b.heading)
    for(let i=0;i<sorted.length;i++){
      const a=sorted[i],b=sorted[(i+1)%sorted.length],gap=(b.heading-a.heading+2*Math.PI)%(2*Math.PI)
      // A gap >180 degrees between successive arms is the only outside
      // wedge left by their strips. Ordinary T/X junctions need no patch.
      if(gap<=Math.PI+1e-6)continue
      const patch=width=>{
        const p=cap(a,width,true),q=cap(b,width,false),origin=[point.x,point.z]
        if(Math.hypot(p[0]-q[0],p[1]-q[1])<1e-6)return null // shared miter
        const area=(p[0]-origin[0])*(q[1]-origin[1])-(p[1]-origin[1])*(q[0]-origin[0])
        if(Math.abs(area)<1e-7)return null
        return area<0?[origin,p,q]:[origin,q,p] // clockwise convex triangles
      }
      const asphalt=patch(roadWidth),outer=patch(2*curb)
      if(asphalt&&outer)roadJoins.push({asphalt,outer})
    }
  }
  return {roads,roadJoins}
}
// Cache topology for immutable compiled road arrays. Curve tessellation
// vertices aren't junctions; authored endpoints and connected streets are.
const roadNodeCache=new WeakMap()
export function roadSnapNodes(roads,ignoreId) {
  let nodes=roadNodeCache.get(roads)
  if(!nodes){
    nodes=endpointNodes(roads).map(({point,edges})=>({point,edges:edges.map(e=>e.road)}))
    roadNodeCache.set(roads,nodes)
  }
  const result=[]
  for(const {point,edges} of nodes){
    const live=ignoreId===undefined?edges:edges.filter(r=>!belongsTo(r,ignoreId))
    if(live.length===1)result.push({point,kind:'end'})
    else if(live.length>2||live.length===2&&live[0].street!==live[1].street)
      result.push({point,kind:'junction'})
  }
  return result
}
export function roadSnapTarget(point,roads,radius=5,ignoreId) {
  let best
  for(const node of roadSnapNodes(roads,ignoreId)){
    const distance=dist(point,node.point)
    if(distance<=radius&&(!best||distance<best.distance))best={...node,distance}
  }
  if(best)return best
  const nearest=projectRoad(point,roads,ignoreId)
  return nearest&&nearest.distance<=radius?{point:nearest.p,kind:'centre',distance:nearest.distance}:null
}
export function snapRoadPoint(point,roads,radius=5) {
  return roadSnapTarget(point,roads,radius)?.point??point
}
export function snapBuilding(model,point,roads) {
  const d=cityModels[model],nearest=projectRoad(point,roads)
  if(!d||!nearest)return null
  const {road,p,side}=nearest
  const setback=d.front+curb+(d.homeParking?homeDrivewayGap:Math.max(.8,d.frontGap??1.5))
  return {model,x:p.x-Math.sin(road.angle)*side*setback,z:p.z+Math.cos(road.angle)*side*setback,
    yaw:(side<0?0:Math.PI)-road.angle}
}
export function snapLamp(point,roads) {
  const near=projectRoad(point,roads)
  if(!near)return null
  const {road,p,side}=near
  return {x:p.x-Math.sin(road.angle)*side*(curb+.55),z:p.z+Math.cos(road.angle)*side*(curb+.55),angle:side*Math.PI/2-road.angle}
}
function frontagePath(site,d,roads,entry,front,width,surface,roadShapes) {
  const start=cityPoint(site,entry,front),dir=cityPoint({...site,x:0,z:0},0,1)
  let best
  for(const road of roads) {
    const c=Math.cos(road.angle),s=Math.sin(road.angle),dx=start.x-road.x,dz=start.z-road.z
    const across=-s*dx+c*dz,side=Math.sign(across),slope=-s*dir.x+c*dir.z
    if(!side||side*slope>(site.model==='busStop'?-.95:-.65)||Math.abs(across)<curb-.01)continue
    const length=(side*curb-across)/slope
    if(length<.05||length>35||best&&length>=best.length)continue
    const end={x:start.x+dir.x*length,z:start.z+dir.z*length}
    const t=(end.x-road.x)*c+(end.z-road.z)*s
    if(Math.abs(t)>road.length/2+.01)continue
    const path={...segment(start,end),width,...(surface?{surface}:{})}
    // A driveway must meet sidewalk across its entire width, not hang off
    // a road end. Connected curve chords may provide the extra support.
    if(surface) {
      const sideVec={x:Math.cos(site.yaw),z:-Math.sin(site.yaw)}
      const supported=[-.49,0,.49].every(f=>{
        const p={x:end.x+sideVec.x*width*f+dir.x*.35,z:end.z+sideVec.z*width*f+dir.z*.35}
        return roadShapes?roadShapes.some(s=>pointIn(p,s.poly)):roads.some(r=>pointIn(p,roadStrip(r,2*curb)))
      })
      if(!supported)continue
    }
    best=path
  }
  return best
}
export function buildingGeometry(site,roads,roadShapes) {
  const d=cityModels[site.model]
  if(!d||!finitePoint(site)||!Number.isFinite(site.yaw))fail('Invalid building.')
  const footprint=shape(buildingPolygon(site,.25))
  const entrance=frontagePath(site,d,roads,d.entryX??0,d.doorZ??d.front,1.55)
  if(!entrance)fail(modelLabel(site.model)+' needs a clear road-facing entrance within 35 m.')
  if(site.model==='busStop'&&entrance.length>2)fail('Bus Stop must face and be within 2 m of the sidewalk.')
  const paths=[entrance]
  for(const drive of siteDriveways(d)) {
    const path=frontagePath(site,d,roads,drive.x,d.front,drive.width,'asphalt',roadShapes)
    if(!path)fail(modelLabel(site.model)+' driveway needs full sidewalk contact.')
    paths.push(d.homeParking?{...path,homeDriveway:true}:path)
  }
  return {site,footprint,paths,pathShapes:paths.map(p=>shape(roadStrip(p,p.width)))}
}
export function validateBuilding(site,scene,pad,ignoreId) {
  const g=buildingGeometry(site,scene.roads,scene.roadShapes)
  if(!inPad(g.footprint,pad)||g.pathShapes.some(p=>!inPad(p,pad)))fail('Building or access lies outside the prepared area.')
  if(scene.roadShapes.some(r=>overlaps(r,g.footprint)))fail('Building overlaps a road or sidewalk.')
  if(scene.roadSurfaces.some(r=>g.pathShapes.some(p=>overlaps(r,p))))fail('Entrance crosses a roadway.')
  for(const b of scene.buildings) {
    if(b.site.id===ignoreId)continue
    if(overlaps(g.footprint,b.footprint)||g.pathShapes.some(p=>overlaps(p,b.footprint))||
       b.pathShapes.some(p=>overlaps(p,g.footprint)))fail('Building or entrance overlaps another lot.')
  }
  for(const lamp of scene.lamps??[])if(pointIn(lamp,g.footprint.poly)||g.pathShapes.some(p=>pointIn(lamp,p.poly)))fail('Building or access overlaps a streetlight.')
  return g
}
export function validateLamp(lamp,scene,pad) {
  if(!finitePoint(lamp)||!Number.isFinite(lamp.angle))fail('Invalid streetlight.')
  const s=shape([[lamp.x-.25,lamp.z-.25],[lamp.x-.25,lamp.z+.25],[lamp.x+.25,lamp.z+.25],[lamp.x+.25,lamp.z-.25]])
  if(!inPad(s,pad)||scene.roadShapes.some(p=>overlaps(s,p))||scene.buildings.some(b=>overlaps(s,b.footprint)||b.pathShapes.some(p=>overlaps(s,p))))fail('Streetlight is obstructing a road, sidewalk, building or entrance.')
  if(scene.lamps.some(p=>dist(p,lamp)<1))fail('Streetlights are too close.')
}
export function compileCity(blueprint,pad) {
  if(blueprint?.version!==blueprintVersion)fail('Unsupported city blueprint version.')
  const ids=new Set()
  for(const key of ['roads','buildings','lamps','busRoutes','trafficSignals']) {
    const list=['busRoutes','trafficSignals'].includes(key)&&blueprint[key]===undefined?[]:blueprint[key]
    if(!Array.isArray(list)||list.length>cityLimits[key])fail('Invalid or excessive '+key+'.')
    for(const item of list) {
      if(!item||typeof item.id!=='string'||!/^[-a-zA-Z0-9_]{1,64}$/.test(item.id)||ids.has(item.id))fail('Invalid or duplicate design ID.')
      ids.add(item.id)
    }
  }
  const pieces=blueprint.roads.flatMap(roadPieces)
  if(pieces.length>cityLimits.segments)fail('Too many road segments.')
  const {roads,roadJoins}=fitRoadCorners(junctions(pieces))
  const roadShapes=[...roads.map(r=>shape(roadStrip(r,2*curb))),...roadJoins.map(j=>shape(j.outer))]
  if(roadShapes.some(s=>!inPad(s,pad)))fail('Road or sidewalk lies outside the prepared area.')
  const scene={roads,roadJoins,roadShapes,roadSurfaces:[...roads.map(r=>shape(roadStrip(r,roadWidth))),...roadJoins.map(j=>shape(j.asphalt))],buildings:[],lamps:[]}
  for(const site of blueprint.buildings)scene.buildings.push(validateBuilding(site,scene,pad))
  for(const lamp of blueprint.lamps){validateLamp(lamp,scene,pad);scene.lamps.push(lamp)}
  // Form the same inside chamfers as a generated city, but never invalidate
  // a previously valid authored building, entrance, lamp or pad boundary.
  const chamfers=cornerChamfers(roads,j=>{
    const outer=shape(j.outer)
    return inPad(outer,pad)&&!scene.buildings.some(b=>overlaps(outer,b.footprint)||b.pathShapes.some(p=>overlaps(outer,p)))&&
      !scene.lamps.some(l=>nearRoadPolygon([l.x,l.z],j.outer,.35))
  })
  for(const join of chamfers){
    roadJoins.push(join);roadShapes.push(shape(join.outer));scene.roadSurfaces.push(shape(join.asphalt))
  }
  scene.signalCandidates=signalJunctions(roads)
  scene.trafficSignals=[]
  const signalKeys=new Set()
  for(const light of blueprint.trafficSignals??[]){
    if(!finitePoint(light))fail('Invalid traffic light position.')
    const junction=scene.signalCandidates.find(n=>dist(n,light)<.01)
    if(!junction)fail('Traffic lights must be on an actual road intersection. Remove the lights before changing its roads.')
    const key=signalKey(junction.x,junction.z)
    if(signalKeys.has(key))fail('Only one traffic light set per intersection.')
    signalKeys.add(key)
    scene.trafficSignals.push({id:light.id,x:junction.x,z:junction.z})
  }
  scene.busRoutes=[]
  if(blueprint.busRoutes?.length){
    const {net,docks}=cityBusNetwork(scene,pad)
    const served=new Set()
    for(const design of blueprint.busRoutes){
      const route=compileBusRoute(net,design,docks)
      route.stops=route.stops.filter(s=>!served.has(s.stop))
      if(!route.stops.length)fail('A bus route needs at least one bus stop not already served by another route.')
      route.requested=route.stops.length*2
      route.stops.forEach(s=>served.add(s.stop))
      scene.busRoutes.push({...route,points:routePoints(net,route)})
    }
  }
  return scene
}
// Lazy editor cache. Normal road/building edits do not build a bus graph
// until a route is authored or the route tool is selected.
export function cityBusNetwork(scene,pad){
  if(scene.busNetwork)return scene.busNetwork
  const net=busNetwork(buildTrafficNetwork([{roads:scene.roads,roadJoins:scene.roadJoins,y:pad.y??0}],new Set([0])))
  const stops=scene.buildings.filter(b=>b.site.model==='busStop').map(({site,paths})=>({...site,y:pad.y??0,village:0,
    boarding:busStopBoarding({...site,y:pad.y??0},paths[0].length,sidewalkWidth)}))
  return scene.busNetwork={net,stops,docks:busDocks(net,stops)}
}
export function cityCapacity(blueprint) {
  const config={cities:1}
  let jobs=0,students=0,hospitalBeds=0,shelterBeds=0
  for(const b of blueprint.buildings) {
    const d=cityModels[b.model]
    if(!d)continue
    config[d.key]=(config[d.key]??0)+1
    const capacity=jobCapacity(workplaceRoles[b.model]??[])
    jobs+=capacity.jobs;students+=capacity.students
    if(b.model==='hospital')hospitalBeds+=6
    if(b.model==='homelessShelter')shelterBeds+=24
  }
  return {beds:requestedResidentialBeds(config).spaces,jobs,students,hospitalBeds,shelterBeds}
}
