import { restaurantTypes } from './assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './assets/buildings/small-house-specs.js'
import { mediumHouseTypes,mediumHouseKeys } from './assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './assets/buildings/apartment-specs.js'
import { lowRiseDesigns } from './assets/buildings/low-rise-designs.js'
import { houseSites, lowRiseSites } from './assets/buildings/low-rise-sites.js'
import { aircraftHit, flightGeometry, sightBox } from './assets/buildings/collision.js'
import { prison, prisonLift } from './assets/buildings/prison.js'
import { onBalcony, apartmentModel, slab, apartmentDoors, apartmentInteractions, apartmentCircuit, apartmentUnitsFor, apartmentResidenceId, floors, rise, levels, halfWidth, halfDepth, stairs, core } from './assets/buildings/apartments.js'
import { bungalow, bungalowPlan, entry } from './assets/buildings/bungalow.js'
import { interactionObject, placeInteractions } from './assets/buildings/interaction-kit.js'
import { homeBedBlocked,homeBedInteractions,homeBedFlightBlocked } from './assets/buildings/residential-beds.js'
import { curtainInteractions } from './assets/buildings/curtains.js'
import { attachJobStations } from './assets/buildings/job-stations.js'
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
    world.furnitureStores,world.pocketParks,world.gyms,world.churches,world.officeBuildings1,world.officeBuildings2,world.officeBuildings3,world.prisons,world.apartments,world.apartments2,...apartmentVariantTypes.map(type=>world[type]),world.bungalows]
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
  return site.type?.startsWith("officeBuilding")?22:site.type==="fireStation"?lowRiseSites.fireStation.oldRadius:site.type==="church"?lowRiseSites.church.oldRadius:site.type==="gym"?13:site.type==="pocketPark"?9:houseSites[site.type] ? 6 : site.type==='prison' ? 20 : (site.type==='hospital'||site.type==='homelessShelter'||site.type==='furnitureStore') ? 16 : 12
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

export function siteBlocked(site,x,z,y,open,radius=.3) {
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
  const objects=[...attachJobStations(type,installed),...homeBedInteractions(site),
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
      if(Math.abs(floor-y)>.22 || siteBlocked(site,x,z,floor,undefined,.3)) return []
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
