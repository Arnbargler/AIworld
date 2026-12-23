import { restaurantTypes } from './assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './assets/buildings/small-house-specs.js'
import { mediumHouseTypes,mediumHouseKeys } from './assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './assets/buildings/apartment-specs.js'
import { lowRiseDesigns } from './assets/buildings/low-rise-designs.js'
import { houseSites, lowRiseSites } from './assets/buildings/low-rise-sites.js'
import { aircraftHit, flightGeometry, sightBox } from './assets/buildings/collision.js'
import { prison, prisonLift,prisonYard,guardPost,tower } from './assets/buildings/prison.js'
import { onBalcony, apartmentModel, slab, apartmentDoors, apartmentInteractions, apartmentCircuit, apartmentUnitsFor, apartmentResidenceId, floors, rise, levels, halfWidth, halfDepth, stairs, core } from './assets/buildings/apartments.js'
import { bungalow, bungalowPlan, entry } from './assets/buildings/bungalow.js'
import { interactionObject, placeInteractions } from './assets/buildings/interaction-kit.js'
import { homeBedBlocked,homeBedInteractions,homeBedFlightBlocked,homeBeds } from './assets/buildings/residential-beds.js'
import { curtainInteractions } from './assets/buildings/curtains.js'
import { attachJobStations } from './assets/buildings/job-stations.js'
import { furniture } from './assets/buildings/furniture.js'
import { buildingSwitch, buildingCircuit } from './assets/buildings/light-switch.js'

const cos = [1,0,-1,0], sin = [0,1,0,-1]
export function localPoint(b,x,z) {
  const c = b.yaw===undefined ? cos[b.turn??0] : Math.cos(b.yaw)
  const s = b.yaw===undefined ? sin[b.turn??0] : Math.sin(b.yaw)
  return {x:(x-b.x)*c-(z-b.z)*s,z:(x-b.x)*s+(z-b.z)*c}
}

// Index immutable sites once per island. A rotor can overlap two lots.
const indexes = new WeakMap()
const cell = value=>Math.floor(value/16)
const key = (i,j)=>i*128+j
function buildingLists(world) {
  return [world.houses,world.houses2,world.houses3,world.houses4,...smallHouseKeys.map(key=>world[key]),world.mediumHouses1,...mediumHouseKeys.map(key=>world[key]),
    world.burgerWorlds,world.pubs,...restaurantTypes.map(type=>world[type]),world.schools,world.highSchools,world.homelessShelters,world.hospitals,world.policeStations,world.fireStations,
    world.furnitureStores,world.pocketParks,world.busStops,world.gyms,world.churches,world.officeBuildings1,world.officeBuildings2,world.officeBuildings3,world.prisons,world.apartments,world.apartments2,...apartmentVariantTypes.map(type=>world[type]),world.bungalows]
}
function nearbySites(world,x,z) {
  let index = indexes.get(world)
  if (!index) {
    index = new Map()
    for (const sites of buildingLists(world)) {
      for (const site of sites??[]) {
        const radius = siteRadius(site)*(site.yaw===undefined ? 1 : Math.SQRT2)+3.6
        for (let i=cell(site.x-radius);i<=cell(site.x+radius);i++)
          for (let j=cell(site.z-radius);j<=cell(site.z+radius);j++) {
            const id = key(i,j)
            if (!index.has(id)) index.set(id,[])
            index.get(id).push(site)
          }
      }
    }
    indexes.set(world,index)
  }
  return index.get(key(cell(x),cell(z)))
}

function siteRadius(site) {
  return site.type?.startsWith("officeBuilding")?22:site.type==="fireStation"?lowRiseSites.fireStation.oldRadius:site.type==="church"?lowRiseSites.church.oldRadius:site.type==="gym"?13:site.type==="pocketPark"?9:site.type==="busStop"?lowRiseSites.busStop.oldRadius:houseSites[site.type] ? 6 : site.type==='prison' ? 20 : (site.type==='hospital'||site.type==='homelessShelter'||site.type==='furnitureStore') ? 16 : 12
}

export function siteAt(world,x,z,margin=0) {
  let nearest, best = Infinity
  for (const site of nearbySites(world,x,z)??[]) {
    const q = localPoint(site,x,z)
    if (Math.max(Math.abs(q.x),Math.abs(q.z))>=siteRadius(site)+margin) continue
    // Prefer the building whose footprint contains the point when their
    // interaction ranges overlap on a street.
    const [width,front,back] = lowRiseSites[site.type]?.footprint ?? (site.type==='apartments1' ? [10.4,11.8,8.3] :
      site.type==='prison' ? [16,12,12] : [8,8.4,6])
    const distance = Math.max(Math.abs(q.x)-width,q.z-front,-q.z-back)
    if (distance<best) {
      nearest = site
      best = distance
    }
  }
  return nearest
}

export function inside(x,z,plan=bungalowPlan) {
  return Math.abs(x)<plan.width/2 && Math.abs(z)<plan.depth/2
}

// Exact enclosed footprint rather than the broader lot/interaction range.
// For junction closures only, secure prison grounds and the dedicated
// bus waiting lot also count as sheltered. Sidewalks and roads never do.
function shelteredAt(world,p,trafficShelter=false) {
  if(!world)return false
  for(const site of nearbySites(world,p.x,p.z)??[]){
    const feet=p.y-site.y
    if(feet<-.15)continue
    const {x,z}=localPoint(site,p.x,p.z)
    if(site.type==='prison'){
      const {halfWidth,halfDepth,gateZ,gateHalfWidth}=prisonYard
      if(trafficShelter&&Math.abs(x)<halfWidth&&z>-halfDepth&&
        z<(Math.abs(x)<gateHalfWidth?gateZ:halfDepth))return true
      const u=x-guardPost.x,v=z-guardPost.z,y=feet-prisonLift
      // Enclosed stair core and elevated checkpoint, not the open court.
      if(y>=-.15&&y<tower.top&&(
        Math.abs(u)<2.4&&v>-5&&v<(y>=3.5?4:0)||
        y>=3&&y<6.4&&Math.abs(u)<3&&Math.abs(v)<3))return true
      continue
    }
    if(site.type==='apartments1'){
      if(Math.abs(x)<halfWidth&&Math.abs(z)<halfDepth&&feet<slab+levels*rise)return true
      continue
    }
    const design=lowRiseDesigns[site.type],plan=design?.plan??bungalowPlan
    if(trafficShelter&&site.type==='busStop'&&feet<1.5&&inside(x,z,plan))return true
    if(plan.outdoor||!(design?.storeys?.contains?.(x,z,feet)??inside(x,z,plan)))continue
    const floor=design?.storeys?.floorY(feet)??0
    if(feet<floor+plan.height)return true
  }
  return false
}
export const insideBuilding=(world,p)=>shelteredAt(world,p)
export const shelteredFromTraffic=(world,p)=>shelteredAt(world,p,true)

export function floorOffset(x,z) {
  if (inside(x,z)) return .0625
  const porch = bungalowPlan.porch
  return Math.abs(x-porch.center)<porch.width/2 && z>=bungalowPlan.depth/2 && z<bungalowPlan.depth/2+porch.depth ? .075 : 0
}

// Door swings inward around its left jamb. Keep both poses solid.
export function doorHit(x,z,open,radius=.3,door=entry) {
  const {x:u,z:v} = localPoint(door,x,z)
  if (door.rollup) return !open && u>-radius && u<door.width+radius && Math.abs(v)<radius+.09
  if (door.slide) {
    const start = open?door.slide:0
    return u>start-radius && u<start+door.width+radius && Math.abs(v)<radius+.09
  }
  const along = open ? -v : u
  const across = open ? u : v
  return Math.abs(across)<radius+.045 && along>-radius && along<door.width+radius
}

export function blockedAt(x,z,open,radius=.3) {
  return doorHit(x,z,open,radius) || bungalow.walls.some(w=>
    Math.abs(x-w.x)<w.hx+radius && Math.abs(z-w.z)<w.hz+radius)
}

export function doorId(site,index) {
  if (site.type==='house') return 'h'+site.id+':'+index
  if (site.type==='mediumHouse1'||mediumHouseTypes.includes(site.type)) return 'mh'+site.type.slice(-1)+'/'+site.id+':'+index
  if (houseSites[site.type]) return 'h'+site.type.slice(5)+'/'+site.id+':'+index
  if (site.type?.startsWith('officeBuilding')) return 'office'+site.type.slice(-1)+'/'+site.id+':'+index
  if (site.type==='fireStation') return 'fire/'+site.id+':'+index
  if (site.type==='church') return 'church/'+site.id+':'+index
  if (site.type==='pub') return 'pub/'+site.id+':'+index
  if (site.type==='furnitureStore') return 'furniture/'+site.id+':'+index
  if (site.type==='policeStation') return 'police/'+site.id+':'+index
  if (site.type==='apartments2') return 'a2/'+site.id+':'+index
  if(apartmentVariantTypes.includes(site.type)) return 'a'+site.type.slice(10)+'/'+site.id+':'+index
  if (site.type==='hospital') return 'hospital/'+site.id+':'+index
  if (site.type==='highSchool'||site.type==='homelessShelter') return site.type+'/'+site.id+':'+index
  if (site.type==='school') return 's'+site.id+':'+index
  if (restaurantTypes.includes(site.type)) return site.type+'/'+site.id+':'+index
  if (site.type==='burgerWorld') return 'bw'+site.id+':'+index
  if (site.type==='prison') return 'p'+site.id+':'+index
  return site.type==='apartments1' ? 'a'+site.id+':'+index : site.id
}

export function doorElevation(door) {
  return door.floorY??(door.level??0)*rise
}

export function storey(y) {
  return Math.max(0,Math.min(levels-1,Math.round(y/rise)))
}

// Select the nearest copy of a repeating stair tread at the player's height.
// Opposing flights meet at the half-storey landing behind the divider.
export function walkingHeight(site,x,z,y) {
  if (site.type==='prison') {
    if (Math.abs(x)>16 || Math.abs(z)>12) return 0
    return prisonLift+prison.elevation(x,z,y-prisonLift)
  }
  const design = lowRiseDesigns[site.type]
  if (design) return inside(x,z,design.plan) ? (design.storeys?.heightAt(x,z,y)??.0625) : 0
  if (site.type!=='apartments1') return floorOffset(x,z)
  if (storey(y-slab)>0 && onBalcony(x,z)) return slab+storey(y-slab)*rise
  if (Math.abs(x)>halfWidth || Math.abs(z)>halfDepth) return 0
  if (Math.abs(x)<core && z<0) return slab+stairs.elevation(x,z,y-slab)
  return slab+storey(y-slab)*rise
}

function authoredBlocked(site,x,z,y,open,radius=.3) {
  if (site.type==='prison') {
    const feet = y-prisonLift
    // Allow the last 17.5 cm stair riser to meet the slab over a wall.
    return prison.walls.some(w=>feet>=(w.bottom??0)-.5 && feet<(w.top??Infinity)-.22 &&
      Math.abs(x-w.x)<w.hx+radius && Math.abs(z-w.z)<w.hz+radius) ||
      feet<3.4 && prison.doors.some((d,i)=>doorHit(x,z,open?.has(doorId(site,i)),radius,d))
  }
  const design = lowRiseDesigns[site.type]
  if (homeBedBlocked(site,x,z,site.type==='apartments1'?storey(y-slab):design?.storeys?.levelAt(y)??0,radius)) return true
  if (design) {
    const storeys = design.storeys
    const walls = storeys ? storeys.walls[storeys.levelAt(y)] : design.model.walls
    return walls.some(w=>Math.abs(x-w.x)<w.hx+radius && Math.abs(z-w.z)<w.hz+radius) ||
      design.model.doors.some((d,i)=>(!storeys || storeys.levelAt(doorElevation(d))===storeys.levelAt(y)) &&
        doorHit(x,z,open?.has(doorId(site,i)),radius,d))
  }
  if (site.type!=='apartments1') return blockedAt(x,z,open?.has(site.id),radius)
  const level = storey(y)
  if (floors[level].walls.some(w=>
    Math.abs(x-w.x)<w.hx+radius && Math.abs(z-w.z)<w.hz+radius)) return true
  return apartmentDoors.some((d,i)=>d.level===level &&
    doorHit(x,z,open?.has(doorId(site,i)),radius,d))
}

// All approved slots are reserved for navigation from generation onward.
// Physical collision only includes the installed prop (or its reserved
// source while carried). A relocation cannot introduce a new route blocker.
export function furnitureSlotHit(slot,x,z,y,radius=0) {
  return Math.abs(y-slot.y)<.22&&Math.abs(x-slot.x)<slot.hx+radius&&Math.abs(z-slot.z)<slot.hz+radius
}
const movableFloors=new WeakMap(),emptyFurniture=[]
function floorFurniture(site,y) {
  const items=site.amenities
  if(!items?.length)return emptyFurniture
  let floors=movableFloors.get(items)
  if(!floors){
    floors=new Map()
    for(const a of items)if(a.slots){
      const k=Math.round(a.slots[0].y*4)
      for(const n of [k-1,k,k+1]){
        if(!floors.has(n))floors.set(n,[])
        floors.get(n).push(a)
      }
    }
    movableFloors.set(items,floors)
  }
  return floors.get(Math.round(y*4))??emptyFurniture
}
export function siteBlocked(site,x,z,y,open,radius=.3) {
  return authoredBlocked(site,x,z,y,open,radius)||floorFurniture(site,y).some(a=>furnitureSlotHit(a.slots[a.choice??0],x,z,y,radius))
}
export function siteRouteBlocked(site,x,z,y,open,radius=.3) {
  return authoredBlocked(site,x,z,y,open,radius)||floorFurniture(site,y).some(a=>a.slots.some(p=>furnitureSlotHit(p,x,z,y,radius)))
}
export function setFurnitureChoice(site,amenity,choice) {
  const slot=amenity.slots?.[choice]
  if(!slot)return false
  Object.assign(amenity,slot,{choice})
  site.furnitureVersion=(site.furnitureVersion??0)+1
  return true
}
export const furnitureId=(site,a)=>(site.type??'bungalow')+'/'+site.id+'/'+a.kind+'-'+(a.unit??'home')

export function nearbyDoor(world,p,wantedId) {
  if (p.vehicleId) return
  const site = siteAt(world,p.x,p.z)
  if (!site) return
  const {x,z} = localPoint(site,p.x,p.z)
  const doors = lowRiseDesigns[site.type]?.model.doors ??
    (site.type==='prison' ? prison.doors : site.type==='apartments1' ? apartmentDoors : [entry])
  let nearest, range = 2.6
  doors.forEach((door,index)=>{
    if(wantedId!==undefined&&wantedId!==doorId(site,index))return
    const point = localPoint(door,x,z)
    const dx = Math.abs(point.x-door.width/2)
    const distance = Math.hypot((door.slide||door.rollup) ? Math.max(0,dx-door.width/2) : dx,point.z)
    if (distance<range && Math.abs(p.y-site.y-doorElevation(door))<1.3) {
      nearest = {site,door,id:doorId(site,index)}
      range = distance
    }
  })
  return nearest
}

// Build once per design on first use, independent of the number of sites.
const flightDesigns = new Map()
function flightDesign(site) {
  if (!flightDesigns.has(site.type)) {
    const model = lowRiseDesigns[site.type]?.model ?? (site.type==='prison' ? prison :
      site.type==='apartments1' ? apartmentModel() : bungalow)
    const lift = site.type==='prison' ? prisonLift : site.type==='apartments1' ? slab : 0
    flightDesigns.set(site.type,{...flightGeometry(model),lift,doors:model.doors??[]})
  }
  return flightDesigns.get(site.type)
}

export function landingHeight(world,x,z,terrain) {
  const site = siteAt(world,x,z)
  if (!site) return terrain
  const q = localPoint(site,x,z)
  const design = flightDesign(site)
  const pad = design.landing(q.x,q.z)
  return pad===undefined ? terrain : Math.max(terrain,site.y+design.lift+pad)
}

// Curtain reach is evaluated at eye height, unlike walking collision.
// Reuse the existing opaque architectural boxes so a bed below a window
// cannot block a look at the glass, but an intervening wall or door can.
const sightDesigns=new Map()
export function curtainSightBlocked(site,origin,end,openDoors) {
  const type=site.type??'bungalow'
  if(!sightDesigns.has(type)) {
    const model=lowRiseDesigns[type]?.model??(type==='apartments1'?apartmentModel():type==='prison'?prison:bungalow)
    const lift=type==='apartments1'?slab:type==='prison'?prisonLift:0
    const boxes=model.parts.filter(p=>p.blocksLight).map(p=>sightBox({...p,
      position:[p.position[0],p.position[1]+lift,p.position[2]]}))
    const doors=model.doors.flatMap((door,i)=>{
      if(door.rollup) {
        const turn=(door.turn??0)*Math.PI/2
        const pose=(height,bottom)=>sightBox({position:[door.x+Math.cos(turn)*door.width/2,lift+doorElevation(door)+bottom+height/2,door.z-Math.sin(turn)*door.width/2],scale:[door.width,height,.12],yaw:turn})
        return [{i,closed:pose(door.height,0),opened:pose(door.rollup,door.height-door.rollup)}]
      }
      if(door.slide&&!door.elevator||door.leaf&&door.leaf!=='door'&&!door.elevator) return []
      const turn=(door.turn??0)*Math.PI/2
      const pose=yaw=>sightBox({position:[door.x+Math.cos(yaw)*door.width/2,
        lift+doorElevation(door)+(door.height+.07)/2,door.z-Math.sin(yaw)*door.width/2],
        scale:[door.width,door.height-.07,.09],yaw})
      return [{i,closed:pose(turn),opened:door.elevator?sightBox({position:[door.x+Math.cos(turn)*(door.width/2+door.slide),lift+doorElevation(door)+door.height/2,door.z-Math.sin(turn)*(door.width/2+door.slide)],scale:[door.width,door.height,.09],yaw:turn}):pose(turn+Math.PI/2)}]
    })
    sightDesigns.set(type,{boxes,doors})
  }
  const {boxes,doors}=sightDesigns.get(type)
  const vec=([x,y,z])=>{const q=localPoint(site,x,z);return [q.x,y-site.y,q.z]}
  const a=vec(origin),b=vec(end)
  return boxes.some(blocked=>blocked(a,b))||doors.some(({i,closed,opened})=>
    (openDoors?.has(doorId(site,i))?opened:closed)(a,b))
}

export function blocksAircraft(world,x,y,z,openDoors) {
  return nearbySites(world,x,z)?.some(site=>hitsBuilding(site,x,y,z,openDoors)) ?? false
}

function hitsBuilding(site,x,y,z,openDoors) {
  const q = localPoint(site,x,z)
  const design = flightDesign(site)
  const height = y-site.y-design.lift
  if (design.blocks(q.x,height,q.z) || homeBedFlightBlocked(site,q.x,y-site.y,q.z)) return true
  return design.doors.some((door,i)=>{
    if(door.rollup){
      const point=localPoint(door,q.x,q.z),open=openDoors?.has(doorId(site,i))
      return aircraftHit({x:door.width/2,z:0,hx:door.width/2,hz:.09,bottom:open?door.height-door.rollup:0,top:door.height},point.x,height-doorElevation(door),point.z)
    }
    if (!door.slide) return false
    const shift = openDoors?.has(doorId(site,i)) ? door.slide : 0
    const point = localPoint(door,q.x,q.z)
    return aircraftHit({x:door.width/2+shift,z:0,hx:door.width/2,hz:.09,
      bottom:0,top:door.height},point.x,height-doorElevation(door),point.z)
  })
}

// Shared queries: templates are shared by all identical buildings. Resolve
// world positions on demand; do not transmit the catalogue in each snapshot.
function doorInteractions(site,doors,lift=0) {
  return doors.flatMap((d,i)=>{
    if(d.elevator)return []
    const y=doorElevation(d)+lift
    const object=interactionObject('door-'+i,'door',[{
      id:'handle',actions:['open','close'],pose:'standing',
      anchor:[d.width/2,1.2,0],facing:[0,0,-1],
      approaches:[[d.width/2,0,.85],[d.width/2,0,-.85]]
    }],{open:false})
    return {...placeInteractions([object],{x:d.x,y,z:d.z,turn:d.turn??0})[0],
      legacyDoorId:doorId(site,i)}
  })
}

// Residence geometry and bed footprints are identical across site copies.
// Choose visible, collision-clear window approaches once per building type,
// including the reachable part of a tall stairwell pane.
const curtainDesigns=new Map()
function siteCurtains(site) {
  const type=site.type??'bungalow'
  if(!curtainDesigns.has(type)) {
    const local={type,id:0,x:0,y:0,z:0,turn:0},design=lowRiseDesigns[type]
    const curtains=curtainInteractions(local)
    for(const object of curtains) {
      const slot=object.slots[0],original=slot.anchor
      const candidates=[]
      for(const [x,y,z] of slot.approaches) {
        if(design&&(!inside(x,z,design.plan)||design.storeys?.contains?.(x,z,y)===false)) continue
        if(type==='apartments1'&&(Math.abs(x)>=halfWidth||Math.abs(z)>=halfDepth)) continue
        const floor=walkingHeight(local,x,z,y+.0625)
        if(!siteBlocked(local,x,z,floor,undefined,.325)) candidates.push([x,floor,z])
      }
      let best=[],anchor=original
      for(const dy of [0,object.windowHalfHeight*.83,-object.windowHalfHeight*.83]) {
        const target=[original[0],original[1]+dy,original[2]],valid=[]
        for(const p of candidates) {
          const eye=[p[0],p[1]+1.7,p[2]]
          if(Math.hypot(...eye.map((v,i)=>v-target[i]))>3.4||
            curtainSightBlocked(local,eye,target,new Set())) continue
          valid.push(p)
          if(valid.length>=6) break
        }
        if(valid.length>best.length) {best=valid;anchor=target}
        if(best.length>=6) break
      }
      slot.anchor=anchor
      // A pane can sit above an inaccessible void; keep its state and
      // interaction ID even if there is no legal standing approach.
      slot.approaches=best.length?best:candidates.filter(p=>Math.abs(p[1]+1.7-anchor[1])<2).slice(0,6)
    }
    curtainDesigns.set(type,curtains)
  }
  return curtainDesigns.get(type).map(object=>({...object,
    ...(object.residenceId?{residenceId:type+':'+site.id+':'+object.residenceId.split(':').at(-1)}:{})}))
}

// Layouts use the real authored furniture, floor and wall checks, once per
// design. Per-site ownership is then an independent seeded generation choice.
// Small fixtures get optional alternative placements in reserved dead space.
const amenityLayouts=new Map(),amenityModules=new Map()
export function amenityModule(kind) {
  if(!amenityModules.has(kind))amenityModules.set(kind,furniture[kind]())
  return amenityModules.get(kind)
}
// Compare local walkable components before/after reserving a slot. The
// 4-neighbour grid is conservative; endpoints and door passages are
// separately protected above. It runs only once per building design.
function safeFurnitureConnectivity(site,p,reserved) {
  const n=17,step=.25,half=(n-1)/2,r=.37
  const before=new Uint8Array(n*n),after=new Uint8Array(n*n)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++) {
    const x=p.x+(i-half)*step,z=p.z+(j-half)*step,k=j*n+i
    if(Math.abs(walkingHeight(site,x,z,p.y)-p.y)>.08||
      authoredBlocked(site,x,z,p.y,undefined,r)||reserved.some(q=>furnitureSlotHit(q,x,z,p.y,r)))continue
    before[k]=1
    if(!furnitureSlotHit(p,x,z,p.y,r))after[k]=1
  }
  const neighbors=k=>[k%n>0?k-1:-1,k%n<n-1?k+1:-1,k>=n?k-n:-1,k<n*(n-1)?k+n:-1].filter(i=>i>=0)
  const flood=(mask,k,seen)=>{
    const queue=[k];seen[k]=1
    for(let i=0;i<queue.length;i++)for(const q of neighbors(queue[i]))if(mask[q]&&!seen[q]){seen[q]=1;queue.push(q)}
    return queue
  }
  const seen=new Uint8Array(n*n),remaining=new Uint8Array(n*n)
  for(let k=0;k<before.length;k++)if(before[k]&&!seen[k]) {
    const component=flood(before,k,seen).filter(i=>after[i])
    if(component.length){flood(after,component[0],remaining);if(component.some(i=>!remaining[i]))return false}
  }
  return true
}
export function homeAmenityCandidates(site) {
  const type=site.type??'bungalow',beds=homeBeds(site)
  if(!beds.length)return []
  if(!amenityLayouts.has(type)) {
    const local={type,id:0,x:0,y:0,z:0,turn:0},objects=siteInteractions(local),layout=[]
    for(const unit of new Set(beds.map(b=>b.unit??null))) {
      const privateObjects=objects.filter(o=>unit===null||o.unit===unit)
      const kitchen=privateObjects.filter(o=>['refrigerator','cooktop','windowCounter','serviceCounter'].includes(o.model))
      const bedObjects=privateObjects.filter(o=>o.model.startsWith('domestic'))
      const points=list=>list.flatMap(o=>o.slots.flatMap(s=>s.approaches))
      const all=points(privateObjects),used=[],reserved=layout.flatMap(p=>p.slots??[])
      const apt=apartmentUnitsFor(type)?.find(u=>u.number===unit)
      const plan=lowRiseDesigns[type]?.plan??bungalowPlan
      const inRoom=(x,z)=>type==='apartments1'?Math.abs(x)<halfWidth-.2&&Math.abs(z)<halfDepth-.2&&apt.side*x>(z>4.5?5:core)+.2:
        inside(x,z,plan)&&(!apt||x>4-plan.width/2+.2)
      const pick=(kind,refs)=>{
        const [width,depth]=kind==='television'?[.48,.16]:kind==='chair'?[.23,.25]:kind==='diningChair'?[.28,.29]:kind==='coffeeTable'?[.35,.25]:[.18,.22]
        let best;const possible=[]
        // Probe narrow strips beside real wall/furniture boundaries, on the
        // same floor and in sight of an existing unit-specific approach.
        for(const r of refs.slice(0,16))for(const turn of [0,1,2,3]) {
          const c=[1,0,-1,0][turn],s=[0,1,0,-1][turn]
          for(let along=-2;along<=2;along++)for(let dist=.65;dist<=2.15;dist+=.25) {
            const x=r[0]+along*.35*c-dist*s,z=r[2]-along*.35*s-dist*c,y=r[1]
            const sign=['chair','diningChair'].includes(kind)?-1:1,reach=kind==='coffeeTable'?.85:.75
            const a=[x+sign*s*reach,y,z+sign*c*reach]
            if(!inRoom(x,z)||!inRoom(a[0],a[2])||Math.abs(walkingHeight(local,x,z,y)-y)>.12||Math.abs(walkingHeight(local,a[0],a[2],y)-y)>.12||
                siteBlocked(local,a[0],a[2],y,undefined,.32)||
                [-1,1].some(n=>siteBlocked(local,x+n*width*c,z-n*width*s,y,undefined,depth))||
                curtainSightBlocked(local,[r[0],y+1.3,r[2]],[a[0],y+1.3,a[2]],new Set()))continue
            if(used.some(p=>Math.hypot(x-p.x,z-p.z)<.65&&Math.abs(y-p.y)<.2))continue
            const nearWall=siteBlocked(local,x-s*.42,z-c*.42,y,undefined,.12)
            const clearance=Math.min(...all.filter(q=>Math.abs(q[1]-y)<.2).map(q=>Math.hypot(q[0]-x,q[2]-z)),5)
            if(clearance<.45)continue
            const rank=(nearWall?0:5)+dist+Math.abs(along)*.2+Math.max(0,1-clearance)
            const candidate={kind,x,y,z,turn,unit,approach:a,hx:turn%2?depth:width,hz:turn%2?width:depth}
            if(clearance>.50)possible.push({...candidate,rank})
          }
        }
        // Validate alternatives against existing approaches, door swings,
        // other reserved zones and local walkable connectivity. No unsafe
        // furniture is added merely to make every floor look different.
        const fixed=objects.flatMap(o=>o.slots.flatMap(s=>[...s.approaches,...(s.exit?[s.exit]:[])]))
        const doors=objects.filter(o=>o.model==='door').flatMap(o=>o.slots.map(s=>s.anchor))
        // Preserve the natural straight walking aisle from each usable
        // doorway, not solely the endpoints used by generated commutes.
        const aisles=objects.filter(o=>o.model==='door').flatMap(o=>o.slots.flatMap(s=>{
          const [x,h,z]=s.anchor,y=h-1.2,[dx,,dz]=s.facing,points=[]
          for(const direction of [-1,1])for(let d=.65;d<6.5;d+=.17){
            const u=x+direction*dx*d,v=z+direction*dz*d
            if(!inRoom(u,v)||Math.abs(walkingHeight(local,u,v,y)-y)>.2||
              authoredBlocked(local,u,v,y,undefined,.30))break
            points.push([u,y,v])
          }
          return points
        }))
        const safe=p=>{
          if(fixed.some(q=>furnitureSlotHit(p,q[0],q[2],q[1],.43))||aisles.some(q=>furnitureSlotHit(p,q[0],q[2],q[1],.39))||
            doors.some(q=>Math.abs(q[1]-p.y)<2&&Math.hypot(q[0]-p.x,q[2]-p.z)<.95)||
            reserved.some(q=>Math.abs(q.y-p.y)<.22&&(Math.abs(q.x-p.x)<q.hx+p.hx+.1&&Math.abs(q.z-p.z)<q.hz+p.hz+.1||
              furnitureSlotHit(q,p.approach[0],p.approach[2],p.y,.4)||furnitureSlotHit(p,q.approach[0],q.approach[2],q.y,.4))))return false
          if(used.some(q=>Math.abs(q.y-p.y)<.22&&Math.abs(q.x-p.x)<p.hx+.5&&Math.abs(q.z-p.z)<p.hz+.5))return false
          // All four corners must be clear, including beds and wall/door
          // footprints. The front approach must be clear of the object.
          return [-1,1].every(i=>[-1,1].every(j=>inRoom(p.x+i*p.hx,p.z+j*p.hz)&&!authoredBlocked(local,p.x+i*p.hx,p.z+j*p.hz,p.y,undefined,.035)&&Math.abs(walkingHeight(local,p.x+i*p.hx,p.z+j*p.hz,p.y)-p.y)<.1))&&
            !furnitureSlotHit(p,p.approach[0],p.approach[2],p.y,.38)&&
            !curtainSightBlocked(local,[p.approach[0],p.y+.55,p.approach[2]],[p.x,p.y+.55,p.z],new Set())&&
            safeFurnitureConnectivity(local,p,reserved)
        }
        const first=possible.sort((a,b)=>a.rank-b.rank).find(safe)
        if(first) {
          reserved.push(first)
          const second=!(kind==='kitchenBin'&&!kitchen.length)&&possible.find(q=>Math.hypot(q.x-first.x,q.z-first.z)>.45&&
            Math.hypot(q.x-first.x,q.z-first.z)<3.2&&Math.abs(q.y-first.y)<.1&&safe(q))
          if(second) reserved.push(second)
          const slots=[first,...(second?[second]:[])].map(({rank,kind,unit,...p})=>p)
          best={...first,slots,choice:0}
          delete best.rank
          used.push(best);layout.push(best)
        }
      }
      const bedRefs=points(bedObjects),livingRefs=[...points(privateObjects.filter(o=>o.model==='lightSwitch')),...points(kitchen),...bedRefs]
      pick('kitchenBin',kitchen.length?points(kitchen):livingRefs.filter(r=>unit!==null||r[1]<.2))
      pick('television',unit===null?livingRefs.filter(r=>r[1]<.2):livingRefs)
      pick('chair',bedRefs.concat(livingRefs))
      pick('coffeeTable',livingRefs)
      pick('diningChair',bedRefs.concat(livingRefs))
    }
    amenityLayouts.set(type,layout)
  }
  return amenityLayouts.get(type).map(p=>({...p}))
}
// Each dwelling starts with a bin and at most two nonessential items.
// Keep the independently seeded 50% TV roll; choose remaining furniture
// without replacement from validated candidates.
export function chooseHomeAmenities(site,random,candidates=homeAmenityCandidates(site)) {
  const result=[]
  for(const items of Map.groupBy(candidates,a=>a.unit).values()){
    const bin=items.find(a=>a.kind==='kitchenBin'),tv=items.find(a=>a.kind==='television')
    if(bin)result.push({...bin})
    const hasTV=random()<.5&&tv
    if(hasTV)result.push({...tv})
    const other=items.filter(a=>a.kind!=='kitchenBin'&&a.kind!=='television')
    // Prefer one usable chair so a resident can rest at home; the second
    // item (when there is no TV) is another independent furnishing choice.
    const seats=other.filter(a=>a.kind==='chair'||a.kind==='diningChair')
    let remaining=hasTV?1:2
    if(seats.length){
      const a=seats[Math.floor(random()*seats.length)]
      result.push({...a});other.splice(other.indexOf(a),1);remaining--
    }
    while(remaining-->0&&other.length){
      const [a]=other.splice(Math.floor(random()*other.length),1)
      result.push({...a})
    }
  }
  return result
}
// A public cleaner's base is also a disposal stop. Use the same small bin
// model near a validated work approach; parks already have outdoor bins.
const workplaceBins=new Map()
export function chooseWorkplaceBins(site) {
  const type=site.type,plan=lowRiseDesigns[type]?.plan
  if(!plan||plan.outdoor||type==='pocketPark'||type==='furnitureStore')return []
  if(!workplaceBins.has(type)) {
    const local={type,id:0,x:0,y:0,z:0,turn:0}
    const objects=siteInteractions(local)
    const slot=objects.flatMap(o=>o.slots).find(s=>/janitor|custodian/i.test(s.jobRole??''))
    const r=slot?.approaches[0]
    let best,rank=Infinity
    if(r)for(let i=0;i<16;i++)for(const dist of [.68,.85,1.05]) {
      const angle=i*Math.PI/8,x=r[0]+Math.cos(angle)*dist,z=r[2]+Math.sin(angle)*dist,y=r[1]
      if(!inside(x,z,plan)||siteBlocked(local,x,z,y,undefined,.25)||
        curtainSightBlocked(local,[r[0],y+.45,r[2]],[x,y+.45,z],new Set()))continue
      const wall=[[-.45,0],[.45,0],[0,-.45],[0,.45]].some(([dx,dz])=>siteBlocked(local,x+dx,z+dz,y,undefined,.08))
      const score=(wall?0:2)+dist
      if(score<rank){rank=score;best={kind:'kitchenBin',x,y,z,turn:0,unit:null,approach:[...r]}}
    }
    workplaceBins.set(type,best?[best]:[])
  }
  return workplaceBins.get(type).map(b=>({...b,approach:[...b.approach]}))
}
export function homeAmenityInteractions(site) {
  return (site.amenities??[]).filter(p=>!p.carrier).flatMap(p=>placeInteractions(amenityModule(p.kind).interactions,p).map(o=>({
    ...o,movable:p.slots?.length>1,id:p.kind+'-'+(p.unit??'home'),unit:p.unit??undefined,
    ...(p.unit!==null&&p.unit!==undefined?{residenceId:apartmentResidenceId(site,apartmentUnitsFor(site.type).find(u=>u.number===p.unit).index)}:{}),
    slots:o.slots.map(s=>({...s,approaches:[p.approach]}))
  })))
}
export function siteInteractions(site) {
  const type=site.type??'bungalow'
  const design=lowRiseDesigns[type]
  const model=design?.model??(type==='prison'?prison:type==='apartments1'?null:bungalow)
  const doors=model?.doors??apartmentDoors
  const lift=type==='prison'?prisonLift:type==='apartments1'?slab:0
  const installed=placeInteractions(model?.interactions??(type==='apartments1'?apartmentInteractions:[]),{y:lift})
    .map(o=>{
      if(apartmentUnitsFor(type)&&o.model==='lightSwitch')
        return {...o,circuit:apartmentCircuit(site,o.circuitUnit),residenceId:apartmentResidenceId(site,o.circuitUnit)}
      // Private apartment furniture is explicitly unit-scoped. Shared
      // lobby seats have no unit and cannot become in-home opportunities.
      if(apartmentUnitsFor(type)&&o.unit!==undefined) {
        const unit=apartmentUnitsFor(type).find(u=>u.number===o.unit)
        if(unit) return {...o,residenceId:apartmentResidenceId(site,unit.index)}
      }
      return o
    })
  const objects=[...attachJobStations(type,installed),...homeBedInteractions(site),...homeAmenityInteractions(site),
    ...placeInteractions(buildingSwitch(type)?.interactions,{y:lift}).map(o=>({...o,circuit:buildingCircuit(site)})),
    ...doorInteractions(site,doors,lift)]
  const siteId=type+'/'+site.id
  for (const object of objects) for (const slot of object.slots) {
    // Endpoints must fit the same walking collision as a player on this
    // storey. This is not pathfinding or a reach/animation guarantee.
    const clear=([x,y,z])=>{
      if(object.model!=='door' && design &&
          (!inside(x,z,design.plan) || design.storeys?.contains?.(x,z,y)===false)) return []
      if(object.model!=='door' && type==='apartments1' && (Math.abs(x)>=halfWidth || Math.abs(z)>=halfDepth)) return []
      const floor=walkingHeight(site,x,z,y+.0625)
      if(Math.abs(floor-y)>.22 || siteRouteBlocked(site,x,z,floor,undefined,.3)) return []
      return [[x,floor,z]]
    }
    slot.approaches=slot.approaches.flatMap(clear)
    if(slot.exit) slot.exit=clear(slot.exit)[0]??null
  }
  objects.push(...siteCurtains(site))
  return placeInteractions(objects,{x:site.x,y:site.y,z:site.z,
    turn:site.turn??0,yaw:site.yaw,prefix:siteId}).map(o=>({...o,siteId}))
}

export function* worldInteractions(world) {
  for(const sites of buildingLists(world)) for(const site of sites??[])
    yield* siteInteractions(site)
}
