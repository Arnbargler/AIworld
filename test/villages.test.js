import { restaurantTypes } from '../client/assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from '../client/assets/buildings/small-house-specs.js'
import { mediumHouseKeys } from '../client/assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes,variantBedCounts } from '../client/assets/buildings/apartment-specs.js'
import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate,inSettlement } from '../world.js'
import { previousCityPreset } from '../fixtures/generation-presets.js'
import { Island } from '../session.js'
import { ground } from '../client/ground.js'
import { settings, buildingCategories, roadWidth, sidewalkWidth } from '../client/settings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { Vector3, Matrix4 } from 'three'
import { localPoint, siteAt, doorId, nearbyDoor } from '../client/buildings.js'
import { villageRoads } from '../client/assets/roads.js'
import { roadStrip } from '../client/assets/road-surface.js'
import { buildingLots } from '../lots.js'
import { roadLights } from '../villages.js'
import { buildingSites } from '../addresses.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { outdoorRoute } from '../navigation.js'

const config = {cities:5,citySize:2,houses:60,bungalows:15,apartments1:5,cars:36,island:435,coast:0,lakes:0}
const near = (a,b)=>Math.abs(a-b)<.0001
function project(road,x,z) {
  const dx = x-road.x, dz = z-road.z
  const c = Math.cos(road.angle), s = Math.sin(road.angle)
  return {along:dx*c+dz*s,across:dz*c-dx*s}
}
const residences = w=>[...w.houses,...w.bungalows,...w.apartments]

test('streetlights use the whole road network, regularly spaced and facing the road',()=>{
  const roads=[{x:0,z:0,length:100,angle:0},{x:0,z:0,length:80,angle:Math.PI/2}]
  const paths=[{x:-37.5,z:-6,length:3,angle:Math.PI/2,width:3}]
  const lamps=roadLights(roads,paths,[],[],8)
  assert.equal(lamps.length,8)
  assert.deepEqual(lamps,roadLights(roads,paths,[],[],8))
  const curb=roadWidth/2+sidewalkWidth
  for(const road of roads) {
    const onRoad=lamps.filter(l=>{
      const p=project(road,l.x,l.z)
      return near(Math.abs(p.across),curb+.35)&&Math.abs(p.along)<road.length/2
    })
    assert.equal(onRoad.length,4)
    const stations=onRoad.map(l=>project(road,l.x,l.z).along).sort((a,b)=>a-b)
    for(let i=1;i<stations.length;i++) assert.ok(Math.abs(stations[i]-stations[i-1]-road.length/4)<3)
    for(const lamp of onRoad) {
      const {across}=project(road,lamp.x,lamp.z)
      assert.ok(near(Math.cos(lamp.angle+road.angle),0))
      assert.equal(Math.sign(Math.sin(lamp.angle+road.angle)),Math.sign(across))
    }
  }
  for(const lamp of lamps) {
    assert.ok(roads.every(r=>{
      const p=project(r,lamp.x,lamp.z)
      return Math.abs(p.across)>=roadWidth/2+.17||Math.abs(p.along)>r.length/2
    }))
    const p=project(paths[0],lamp.x,lamp.z)
    assert.ok(Math.abs(p.across)>=paths[0].width/2+.17||Math.abs(p.along)>=paths[0].length/2+.17)
  }
})

test('generated streetlights retain 80 percent of the old frontage budget and clear access paths',()=>{
  const w=generate('Meadow',{spacing:4,cities:3,citySize:2,smallHouses:42,policeStations:3,
    policeStationsPerVillage:true,smallApartments:3,lakes:0,coast:0})
  assert.ok(w.villages.length>0)
  for(const v of w.villages) {
    // Previously each driveway had one light, and each odd-numbered
    // ordinary footpath had one. A driveway followed its entrance.
    const original=v.paths.filter(p=>!p.homeDriveway)
    let old=0
    for(let i=0;i<original.length;i++) {
      if(original[i].surface==='asphalt') {old++;continue}
      if(original[i+1]?.surface!=='asphalt'&&i%2===0) old++
    }
    assert.equal(v.lamps.length,Math.round(old*.8))
    for(const lamp of v.lamps) {
      assert.ok(w.props.some(p=>p.type==='streetlight'&&p.x===lamp.x&&p.z===lamp.z))
      for(const path of v.paths) {
        const p=project(path,lamp.x,lamp.z)
        assert.ok(Math.abs(p.across)>=(path.width??1.55)/2+.17||Math.abs(p.along)>=path.length/2+.17)
      }
    }
  }
})

test('city count and continuous size settings replace the old village tiers',()=>{
  assert.equal(settings().cities,0)
  assert.equal(settings({cities:'1',citySize:'10'}).citySize,10)
  assert.equal(settings({smallVillages:3}).cities,3)
  assert.equal(settings({smallVillages:3}).citySize,1)
  for (const c of [{cities:21},{cities:-1},{citySize:0},{citySize:11},{citySize:1.5},{citySize:true},
    {density:-1},{layoutRandomness:101}])
    assert.throws(()=>settings(c),RangeError)
  const build=options=>generate('Meadow',{spacing:4,cities:1,citySize:1,smallHouses:60,...options})
  assert.equal(build({cities:0}).villages.length,0)
  const [small]=build({}).villages
  assert.equal(small.roads.length,1)
  assert.ok(small.paths.filter(p=>p.surface!=='asphalt').length>0&&small.paths.filter(p=>p.surface!=='asphalt').length<20)
  assert.ok(small.span<=96)
  const [empty]=build({smallHouses:0}).villages
  assert.equal(empty.roads.length,1)
  assert.equal(empty.paths.length,0)
  assert.equal(empty.targetSpan,small.targetSpan)
  assert.ok(!Object.hasOwn(settings(),'roadRatio'))
  assert.ok(!Object.hasOwn(settings({roadRatio:'500'}),'roadRatio'))
})

test('Urban and Rural counts stay separate and only Urban can be Per village',()=>{
  const options = {spacing:4,island:435,coast:0,lakes:0,bungalowsRural:0,cities:2,citySize:2,
    apartments1:2,apartments1Rural:0,apartments1PerVillage:true,houses:1,housesRural:10,prisons:1,prisonsRural:1}
  const w = generate('Meadow',options)
  assert.equal(w.villages.length,2)
  assert.equal(w.apartments.length,4)
  for (const village of w.villages) assert.equal(w.apartments.filter(b=>b.village===village.id).length,2)
  assert.equal(w.houses.filter(b=>b.village!==undefined).length,1)
  assert.equal(w.houses.filter(b=>b.village===undefined).length,10)
  assert.equal(w.prisons.filter(b=>b.village!==undefined).length,1)
  assert.equal(w.prisons.filter(b=>b.village===undefined).length,1)

  const limited = generate('Meadow',{...options,cities:1,citySize:1,apartments1:20})
  assert.ok(limited.apartments.length>0 && limited.apartments.length<20)
  assert.ok(limited.apartments.every(b=>b.village===0))
  const ruralOnly = generate('Meadow',{...options,cities:0,apartments1Rural:2})
  assert.equal(ruralOnly.apartments.length,2)
  assert.ok(ruralOnly.apartments.every(b=>b.village===undefined))
  assert.equal(ruralOnly.houses.length,10)
  assert.equal(ruralOnly.prisons.length,1)

  assert.deepEqual(settings(w.config),w.config)
  for (const config of [{housesRural:1001},{apartments1Rural:-1},{prisonsRural:6},{bungalowsRural:true}])
    assert.throws(()=>settings(config),RangeError)
})

test('building categories share seeded designs and keep their Urban and Rural quotas',()=>{
  const options = {spacing:4,island:435,coast:0,lakes:0,cities:2,citySize:2,
    smallHouses:3,smallHousesPerVillage:true,smallHousesRural:15,
    mediumHouses:2,mediumHousesPerVillage:true,mediumHousesRural:12,
    smallApartments:2,smallApartmentsRural:0,restaurants:1,restaurantsPerVillage:true,
    schools:1,schoolsPerVillage:true,prisons:0,prisonsRural:1}
  const w = generate('Meadow',options)
  const small = [...w.houses,...w.houses2,...w.houses3,...w.houses4,...smallHouseKeys.flatMap(key=>w[key])], medium = [...w.mediumHouses1,...w.bungalows,...mediumHouseKeys.flatMap(key=>w[key])]
  assert.equal(w.villages.length,2)
  for (const {id} of w.villages) {
    assert.equal(small.filter(b=>b.village===id).length,3)
    assert.equal(medium.filter(b=>b.village===id).length,2)
    assert.equal([...w.burgerWorlds,...w.pubs,...restaurantTypes.flatMap(type=>w[type])].filter(b=>b.village===id).length,1)
    assert.equal([...w.schools,...w.highSchools].filter(b=>b.village===id).length,1)
  }
  assert.equal(small.filter(b=>b.village===undefined).length,15)
  assert.equal(medium.filter(b=>b.village===undefined).length,12)
  assert.ok(new Set(small.filter(b=>b.village===undefined).map(b=>b.type)).size>=4)
  assert.equal(w.apartments.length+w.apartments2.length+apartmentVariantTypes.reduce((n,type)=>n+w[type].length,0),2)
  assert.ok([...w.apartments,...w.apartments2,...apartmentVariantTypes.flatMap(type=>w[type])].every(b=>b.village!==undefined))
  assert.equal(w.prisons.length,1)
  assert.equal(w.prisons[0].village,undefined)
  assert.deepEqual(settings(w.config),w.config)
  const repeated = generate('Meadow',w.config)
  assert.deepEqual(small,[...repeated.houses,...repeated.houses2,...repeated.houses3,...repeated.houses4,...smallHouseKeys.flatMap(key=>repeated[key])])
  assert.deepEqual(medium,[...repeated.mediumHouses1,...repeated.bungalows,...mediumHouseKeys.flatMap(key=>repeated[key])])
  assert.throws(()=>settings({smallHouses:2001}),RangeError)
  assert.throws(()=>settings({smallApartmentsRural:51}),RangeError)
})

test('every building type can use a dry standalone lot outside the city',()=>{
  const w = generate('Meadow',{spacing:4,cities:2,citySize:2,housesRural:12,
    schoolsRural:2,prisonsRural:2,bungalowsRural:8,apartments1Rural:4,
    mediumHouses1Rural:4,houses2Rural:12,burgerWorldsRural:3})
  assert.equal(w.villages.length,2)
  for(const [key,count] of [['houses',12],['houses2',12],['apartments',4],['mediumHouses1',4],
    ['bungalows',8],['schools',2],['prisons',2],['burgerWorlds',3]]) {
    assert.equal(w[key].length,count,key)
    for(const site of w[key]) {
      assert.equal(site.village,undefined)
      assert.equal(siteAt(w,site.x,site.z),site)
      assert.equal(ground(w.levels,site.x,site.z),0)
      assert.ok(near(ground(w.heights,site.x,site.z),site.y))
      assert.ok(w.villages.every(v=>!inSettlement(v,site.x,site.z)))
    }
  }
})

test('explicit urban requests remain unfilled when a small city is full',()=>{
  const w=generate('Meadow',{spacing:4,cities:1,citySize:1,smallHouses:60,smallHousesRural:3})
  const houses=[...w.houses,...w.houses2,...w.houses3,...w.houses4,...smallHouseKeys.flatMap(key=>w[key])]
  assert.equal(houses.filter(h=>h.village===undefined).length,3)
  assert.ok(houses.filter(h=>h.village===0).length<60)
})

test('a city can shrink to fit a dry peninsula without spilling explicit urban requests',()=>{
  const stride=251
  const heights=Array.from({length:stride**2},(_,i)=>{
    const x=i%stride*4-500,z=Math.floor(i/stride)*4-500
    return x>=-400&&x<=-88&&Math.abs(z+120)<=36?8:-1
  })
  const opts=settings({spacing:4,cities:1,citySize:5,smallHouses:30,schools:2,schoolsPerVillage:true,layoutRandomness:0})
  const lots=buildingLots(heights,heights.map(()=>0),opts,()=>.5)
  assert.equal(lots.villages.length,1)
  assert.ok(lots.villages[0].span<lots.villages[0].targetSpan)
  assert.ok(lots.villages[0].paths.length>0)
})

test('per-village buildings still use standalone land when no village fits',()=>{
  const stride = 251
  // A strip wide enough for individual house pads and too narrow for a village.
  const heights = Array.from({length:stride**2},(_,i)=>{
    const x = i%stride*4-500, z = Math.floor(i/stride)*4-500
    return Math.abs(x)<=200 && z>=-164 && z<=-152 ? 8 : -1
  })
  const options = settings({spacing:4,cities:2,citySize:2,houses:6,housesPerVillage:true,bungalows:0})
  const lots = buildingLots(heights,new Array(heights.length).fill(0),options,()=>.5)
  assert.equal(lots.villages.length,0)
  assert.equal(lots.houses.length,6)
  assert.ok(lots.houses.every(site=>site.y===8 && site.village===undefined))
})

test('city roads, sidewalks and access paths stay level and dry on all terrain grids',()=>{
  for(const spacing of [1,2,4]) {
    const w=generate('Meadow',{...config,spacing})
    assert.equal(w.villages.length,5)
    for(const v of w.villages) {
      assert.ok(v.paths.every(p=>frontageServed(v.roads,p)))
      for(const r of v.roads)for(const [x,z] of roadStrip(r,roadWidth+2*sidewalkWidth)) {
        assert.ok(near(ground(w.heights,x,z),v.y))
        assert.equal(ground(w.levels,x,z),0)
      }
      for(const b of residences(w).filter(b=>b.village===v.id)) {
        assert.equal(siteAt(w,b.x,b.z),b)
        assert.ok(near(ground(w.heights,b.x,b.z),v.y))
      }
    }
    const mesh=villageRoads(w.villages)
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
    mesh.geometry.dispose();mesh.material.dispose()
  }
})

test('roads are graded while distant terrain is left undisturbed',()=>{
  const options={spacing:4,cities:1,citySize:4,cityShape:100,houses:60,bungalows:0,island:435,coast:0,lakes:0,hills:80,roughness:80}
  const w=generate('T',options),[v]=w.villages
  const original=generate('T',{...options,cities:0,houses:0}).heights
  for(const r of v.roads) assert.ok(near(ground(w.heights,r.x,r.z),v.y))
  const distant=[[-480,480],[480,-480],[-480,-480],[480,480]]
  for(const [x,z] of distant) assert.equal(ground(w.heights,x,z),ground(original,x,z))
})

test('legacy road ratio is ignored',()=>{
  const build=roadRatio=>generate('Meadow',{cities:1,citySize:1,houses:6,bungalows:0,roadRatio,spacing:4,island:435,coast:0,lakes:0}).villages[0]
  const base=build(100),max=build(500)
  assert.deepEqual(max,base)
  assert.ok(!Object.hasOwn(base,'roadRatio'))
})

// Project the intersection of two finite road centre lines onto the
// first road. A T junction counts as crossing exactly at its endpoint.
function intersection(road,other) {
  const offset = project(road,other.x,other.z)
  const angle = other.angle-road.angle
  const sin = Math.sin(angle)
  if (Math.abs(sin)<.0001) return
  const u = -offset.across/sin
  const t = offset.along+u*Math.cos(angle)
  if (Math.abs(t)<=road.length/2+.0001 && Math.abs(u)<=other.length/2+.0001) return t
}

function actualJunctionAngles(v) {
  const angles = []
  for (const [i,road] of v.roads.entries()) for (const other of v.roads.slice(i+1)) {
    if (road.street===other.street||intersection(road,other)===undefined) continue
    const cosine = Math.min(1,Math.abs(Math.cos(other.angle-road.angle)))
    angles.push(Math.round(Math.acos(cosine)*360/Math.PI)/2)
  }
  return angles
}

function serves(road,path) {
  const q = project(road,path.x,path.z)
  return near(Math.abs(Math.sin(path.angle-road.angle)),1) &&
    near(Math.abs(q.across)-path.length/2,roadWidth/2+sidewalkWidth) && Math.abs(q.along)<road.length/2
}

// A driveway can span connected short chords. Its entire road-end edge
// must meet the sidewalk (not merely one collinear centreline segment).
function frontageServed(roads,path) {
  if(path.surface!=='asphalt')return roads.some(r=>serves(r,path))
  const strips=roads.map(r=>roadStrip(r,roadWidth+2*sidewalkWidth))
  const inside=([x,z],poly)=>poly.every(([a,b],i)=>{
    const [u,v]=poly[(i+1)%poly.length]
    return (u-a)*(z-b)-(v-b)*(x-a)<=.0001
  })
  const c=Math.cos(path.angle),s=Math.sin(path.angle)
  const joined=[-1,1].some(end=>Array.from({length:17},(_,i)=>{
    const along=end*path.length/2,across=path.width*(i/16-.5)
    return [path.x+c*along-s*across,path.z+s*along+c*across]
  }).every(p=>strips.some(strip=>inside(p,strip))))
  return joined&&roads.every(r=>separatePolygons(roadStrip(path,path.width),roadStrip(r,roadWidth)))
}

function checkStreetEnds(v) {
  const ends=r=>[-1,1].map(d=>[r.x+d*r.length/2*Math.cos(r.angle),r.z+d*r.length/2*Math.sin(r.angle)])
  const linked=(a,b)=>intersection(a,b)!==undefined||ends(a).some(p=>ends(b).some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<.001))
  const connected=new Set([v.roads[0]])
  for(const a of connected)for(const b of v.roads)if(!connected.has(b)&&linked(a,b))connected.add(b)
  assert.equal(connected.size,v.roads.length)
}

test('small cities have a single street and larger cities share a connected network',()=>{
  const base={spacing:4,cities:1,smallHouses:25,island:435,lakes:0,coast:0}
  const [small]=generate('Meadow',{...base,citySize:1}).villages
  assert.equal(small.streetCount,1)
  for(const citySize of [2,4,6]) {
    const [city]=generate('Meadow',{...base,citySize}).villages
    assert.ok(city.streetCount>1)
    assert.ok(city.roads.length>small.roads.length)
    checkStreetEnds(city)
    assert.ok(city.paths.every(p=>frontageServed(city.roads,p)))
    assert.deepEqual(new Set(actualJunctionAngles(city)),new Set(city.junctionAngles))
  }
})

test('layout randomness changes seeded placement',()=>{
  const build=layoutRandomness=>generate('Meadow',{cities:1,citySize:1,houses:10,bungalows:0,spacing:4,layoutRandomness}).villages[0]
  assert.notDeepEqual(build(0).paths,build(100).paths)
  assert.deepEqual(build(100).paths,build(100).paths)
})

test('maximum density suppresses excess frontage gaps and setbacks even with full layout randomness',()=>{
  const build=density=>generate('Meadow',{spacing:4,cities:1,citySize:1,
    houses:10,bungalows:0,density,layoutRandomness:100}).villages[0]
  const metrics=v=>{
    const paths=v.paths.filter(p=>p.surface!=='asphalt'),road=v.roads[0], along=paths.map(p=>project(road,p.x,p.z))
    const gaps=[-1,1].flatMap(side=>{
      const xs=along.filter(p=>p.across*side>0).map(p=>p.along).sort((a,b)=>a-b)
      return xs.slice(1).map((x,i)=>x-xs[i])
    })
    return {gap:gaps.reduce((a,b)=>a+b,0)/gaps.length,
      setback:paths.reduce((a,p)=>a+p.length,0)/paths.length}
  }
  const normal=metrics(build(65)), high=metrics(build(85)), max=metrics(build(100))
  assert.ok(normal.gap>high.gap&&high.gap>max.gap,JSON.stringify({normal,high,max}))
  assert.ok(normal.setback>high.setback&&high.setback>max.setback)
  assert.ok(max.gap>=11 && max.setback>=1.2)
  assert.ok(max.gap<12.5,'randomness no longer adds several metres at maximum density')
})

test('city allocates 300 houses, apartments and mixed public services on a connected dry street grid',()=>{
  const config={spacing:4,lakes:0,cities:1,citySize:8,density:100,smallHouses:300,smallApartments:20,
    hospitals:1,restaurants:4,policeStations:1,prisons:1,population:800}
  const w=generate('Meadow',config),[city]=w.villages
  assert.equal(w.villages.length,1)
  assert.equal(city.size,'city')
  assert.equal(city.streetCount,new Set(city.roads.map(r=>r.street)).size)
  assert.deepEqual(city.junctionAngles,[90])
  assert.deepEqual(new Set(actualJunctionAngles(city)),new Set([90]))
  checkStreetEnds(city)
  const sites=[...buildingSites(w)]
  assert.equal(sites.length,327)
  assert.equal(w.apartments.length+w.apartments2.length+apartmentVariantTypes.reduce((n,type)=>n+w[type].length,0),20)
  const capacity=600+10*(w.apartments.length+w.apartments2.length)+apartmentVariantTypes.reduce((n,type)=>{const {singles,doubles}=variantBedCounts(type);return n+w[type].length*(singles+2*doubles)},0)
  assert.equal(w.population.residences.reduce((sum,r)=>sum+r.capacity,0),capacity)
  assert.equal(w.population.npcs.filter(n=>n.home).length,Math.min(capacity,800))
  assert.equal(w.hospitals.length,1)
  assert.equal(w.prisons.length,1)
  assert.equal(w.policeStations.length,1)
  assert.equal(w.burgerWorlds.length+w.pubs.length+restaurantTypes.reduce((n,type)=>n+w[type].length,0),4)
  for(const site of sites.map(s=>s.site)) {
    assert.equal(site.village,city.id)
    assert.match(site.address,/^City 1 · /)
    assert.equal(siteAt(w,site.x,site.z),site)
    assert.ok(near(ground(w.heights,site.x,site.z),city.y))
  }
  assert.ok(city.paths.every(path=>frontageServed(city.roads,path)))
  for(const road of city.roads) for(const side of [-1,0,1]) for(let u=-road.length/2;u<=road.length/2;u+=4) {
    const offset=side*(roadWidth/2+sidewalkWidth)
    const x=road.x+Math.cos(road.angle)*u-Math.sin(road.angle)*offset
    const z=road.z+Math.sin(road.angle)*u+Math.cos(road.angle)*offset
    assert.equal(ground(w.levels,x,z),0)
    assert.ok(near(ground(w.heights,x,z),city.y))
  }
  // A city uses a common orthogonal orientation. Compare the authored
  // full lot extents (including porches/parking) in that local grid.
  const bounds=sites.map(({type,site})=>{
    const d=lowRiseSites[type]??(type==='apartments1'?{halfWidth:11,front:11.8,back:8.3}:
      {halfWidth:17,front:14.25,back:13})
    const corners=[[-d.halfWidth,-d.back],[-d.halfWidth,d.front],[d.halfWidth,d.front],[d.halfWidth,-d.back]]
      .map(([x,z])=>project(city.roads[0],site.x+Math.cos(site.yaw)*x+Math.sin(site.yaw)*z,
        site.z-Math.sin(site.yaw)*x+Math.cos(site.yaw)*z))
    return [Math.min(...corners.map(p=>p.along)),Math.max(...corners.map(p=>p.along)),
      Math.min(...corners.map(p=>p.across)),Math.max(...corners.map(p=>p.across))]
  })
  for(const [i,a] of bounds.entries()) for(const b of bounds.slice(i+1))
    assert.ok(a[1]<b[0]||b[1]<a[0]||a[3]<b[2]||b[3]<a[2],'city building footprints do not overlap')
  const mesh=villageRoads(w.villages)
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
  mesh.geometry.dispose();mesh.material.dispose()
  assert.deepEqual(generate('Meadow',w.config).villages,w.villages)
})

// Convex footprint separating-axis test in world coordinates.
function separatePolygons(a,b) {
  return [a,b].some(poly=>poly.some(([x,z],i)=>{
    const [u,v]=poly[(i+1)%poly.length],nx=v-z,nz=x-u
    const one=a.map(p=>nx*p[0]+nz*p[1]),two=b.map(p=>nx*p[0]+nz*p[1])
    return Math.max(...one)<=Math.min(...two)+1e-6||Math.max(...two)<=Math.min(...one)+1e-6
  }))
}

test('city shape slider preserves regular orthogonal streets and creates connected mitred curves with safe junctions and lots',()=>{
  const options={spacing:2,lakes:0,cities:1,island:435,coast:0,density:100,smallHouses:120,
    smallApartments:12,restaurants:4,schools:1,hospitals:1,policeStations:1,population:0}
  const baseline=generate('Meadow',options)
  assert.deepEqual(baseline.villages,generate('Meadow',{...options,cityShape:0}).villages)
  const geometries=[]
  for(const cityShape of [35,100]) {
    const w=generate('Meadow',{...options,cityShape}),[city]=w.villages
    assert.equal(w.villages.length,1)
    assert.notDeepEqual(city.roads,baseline.villages[0].roads)
    assert.equal(city.paths.length,baseline.villages[0].paths.length)
    assert.equal(city.lamps.length,baseline.villages[0].lamps.length)
    const actual=[]
    for(const [i,road] of city.roads.entries()) for(const other of city.roads.slice(i+1)) {
      if(road.street===other.street||intersection(road,other)===undefined) continue
      actual.push(Math.round(Math.acos(Math.min(1,Math.abs(Math.cos(road.angle-other.angle))))*360/Math.PI)/2)
    }
    assert.deepEqual([...new Set(actual)].sort((a,b)=>a-b),city.junctionAngles)
    assert.ok(actual.every(angle=>angle>=45))
    const chains=new Map()
    for(const r of city.roads) {
      if(!chains.has(r.street)) chains.set(r.street,[])
      chains.get(r.street).push(r)
    }
    assert.equal(city.streetCount,chains.size)
    assert.ok(new Set([...chains.values()].map(chain=>Math.round(chain.reduce((sum,r)=>sum+r.length,0)))).size>1,
      'streets have different lengths')
    const directions=new Set(city.roads.map(r=>Math.round((r.angle-city.roads[0].angle)*180/Math.PI)%90))
    assert.ok(directions.size>5,'roads contain actual curved approaches')
    let maxTurn=0
    const turns=[]
    for(const chain of chains.values()) {
      let totalTurn=0
      for(let i=1;i<chain.length;i++) {
        const a=chain[i-1],b=chain[i]
        const turn=Math.abs(Math.atan2(Math.sin(b.angle-a.angle),Math.cos(b.angle-a.angle)))
        maxTurn=Math.max(maxTurn,turn);totalTurn+=turn
        assert.ok(turn<=Math.PI/9,'road bends advance by at most 20 degrees per chord')
        const aEnd=roadStrip(a,roadWidth+2*sidewalkWidth).slice(2)
        const bStart=roadStrip(b,roadWidth+2*sidewalkWidth).slice(0,2)
        assert.ok(aEnd.every(([x,z])=>bStart.some(([u,v])=>near(x,u)&&near(z,v))),'mitred edges meet')
      }
      turns.push(totalTurn)
    }
    assert.ok(turns.some(t=>t>Math.PI/2-.01),'the road network includes gradual right-angle turns')
    assert.ok(city.paths.every(path=>frontageServed(city.roads,path)))
    assert.ok(city.paths.some(path=>city.roads.some(road=>serves(road,path)&&
      Math.abs(Math.sin(2*(road.angle-city.roads[0].angle)))>.05)),'some lots directly serve curved roads')
    geometries.push(city.roads)
    const roads=city.roads.map(r=>roadStrip(r,roadWidth+2*sidewalkWidth))
    for(const r of roads) for(const [x,z] of r) {
      assert.equal(ground(w.levels,x,z),0)
      assert.ok(near(ground(w.heights,x,z),city.y),'graded road including mitred outside edge')
    }
    const lots=[...buildingSites(w)].filter(b=>b.site.village===city.id).map(({type,site})=>{
      const d=lowRiseSites[type]??(type==='apartments1'?{halfWidth:11,front:11.8,back:8.3}:
        {halfWidth:17,front:14.25,back:13})
      return [[-d.halfWidth,-d.back],[-d.halfWidth,d.front],[d.halfWidth,d.front],[d.halfWidth,-d.back]]
        .map(([x,z])=>[site.x+Math.cos(site.yaw)*x+Math.sin(site.yaw)*z,
          site.z-Math.sin(site.yaw)*x+Math.cos(site.yaw)*z])
    })
    for(const [i,lot] of lots.entries()) {
      assert.ok(roads.every(road=>separatePolygons(lot,road)),'no road overlaps a building')
      for(const other of lots.slice(i+1)) assert.ok(separatePolygons(lot,other),'no overlapping buildings')
    }
    const mesh=villageRoads(w.villages)
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
    assert.ok(mesh.geometry.index.count>0)
    mesh.geometry.dispose();mesh.material.dispose()
    const frontages=city.roads.filter(r=>r.length>8)
    const a=frontages[0],b=frontages.at(-1),curb=roadWidth/2+sidewalkWidth/2
    const sidewalk=r=>({x:r.x-Math.sin(r.angle)*curb,y:city.y,z:r.z+Math.cos(r.angle)*curb})
    const route=outdoorRoute(w,sidewalk(a),sidewalk(b),true)
    assert.ok(route?.length>2,'NPCs can navigate between angled streets')
    assert.ok(route.every(p=>near(p.y,city.y)))
    assert.deepEqual(generate('Meadow',w.config).villages,w.villages)
  }
  assert.notDeepEqual(geometries[0],geometries[1])
})

test('cul-de-sac slider produces connected circular dead ends, clear rotated lots and a tapered city footprint',()=>{
  const options={spacing:2,lakes:0,cities:1,island:435,coast:0,density:100,smallHouses:140,
    smallApartments:8,cityShape:100,population:0}
  const none=generate('Meadow',{...options,culDeSacs:0})
  assert.equal(none.villages[0].culDeSacs,0)
  assert.ok(none.villages[0].roads.every(r=>r.culDeSac===undefined))
  const w=generate('Meadow',{...options,culDeSacs:6}),[city]=w.villages
  assert.ok(city.culDeSacs>=1&&city.culDeSacs<=6)
  assert.equal(city.culDeSacs,new Set(city.roads.filter(r=>r.turnaround).map(r=>r.culDeSac)).size)
  const normal=city.roads.filter(r=>r.culDeSac===undefined)
  const paths=city.paths
  assert.ok(paths.every(path=>frontageServed(city.roads,path)))
  assert.ok(paths.some(path=>city.roads.some(road=>road.culDeSac!==undefined&&serves(road,path))),
    'at least one building faces a cul-de-sac access street or turnaround')
  for(let id=0;id<city.culDeSacs;id++) {
    const [spur]=city.roads.filter(r=>r.culDeSac===id&&!r.turnaround)
    const ring=city.roads.filter(r=>r.culDeSac===id&&r.turnaround)
    assert.equal(ring.length,24)
    const intersect=(a,b)=>intersection(a,b)!==undefined
    // A straight continuation can meet the spur at an endpoint without
    // a non-parallel line intersection after vacant side roads are pruned.
    const ends=r=>[-1,1].map(d=>[r.x+d*r.length/2*Math.cos(r.angle),r.z+d*r.length/2*Math.sin(r.angle)])
    const touches=(a,b)=>ends(a).some(([x,z])=>ends(b).some(([u,v])=>near(x,u)&&near(z,v)))
    assert.ok(normal.some(r=>intersect(r,spur)||touches(r,spur)),'single access from the main network')
    assert.ok(ring.every(r=>normal.every(n=>!intersect(r,n))),'turnaround has no second exit')
    assert.equal(ring.filter(r=>intersect(r,spur)).length,2)
    for(let i=0;i<ring.length;i++) {
      const a=roadStrip(ring[i],roadWidth+2*sidewalkWidth).slice(2)
      const b=roadStrip(ring[(i+1)%ring.length],roadWidth+2*sidewalkWidth).slice(0,2)
      assert.ok(a.every(([x,z])=>b.some(([u,v])=>near(x,u)&&near(z,v))))
    }
    const r=ring[6],curb=roadWidth/2+sidewalkWidth/2
    const sidewalk=r=>({x:r.x-Math.sin(r.angle)*curb,y:city.y,z:r.z+Math.cos(r.angle)*curb})
    const dest=normal.find(r=>r.length>8&&Math.hypot(r.x-spur.x,r.z-spur.z)>20)
    assert.ok(outdoorRoute(w,sidewalk(r),sidewalk(dest),true)?.length>2,'turnaround sidewalk is connected')
  }
  const roads=city.roads.map(r=>roadStrip(r,roadWidth+2*sidewalkWidth))
  for(const r of roads)for(const [x,z] of r) {
    assert.equal(ground(w.levels,x,z),0)
    assert.ok(near(ground(w.heights,x,z),city.y))
  }
  const occupied=[...buildingSites(w)].filter(b=>b.site.village===city.id).map(({type,site})=>{
    const d=lowRiseSites[type]??{halfWidth:11,front:11.8,back:8.3}
    return [[-d.halfWidth,-d.back],[-d.halfWidth,d.front],[d.halfWidth,d.front],[d.halfWidth,-d.back]]
      .map(([x,z])=>[site.x+Math.cos(site.yaw)*x+Math.sin(site.yaw)*z,site.z-Math.sin(site.yaw)*x+Math.cos(site.yaw)*z])
  })
  for(const [i,lot] of occupied.entries()){
    assert.ok(roads.every(r=>separatePolygons(lot,r)),'no building overlaps a turnaround or road')
    assert.ok(occupied.slice(i+1).every(r=>separatePolygons(lot,r)))
  }
  const mesh=villageRoads(w.villages)
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
  mesh.geometry.dispose();mesh.material.dispose()
  assert.deepEqual(generate('Meadow',w.config).villages,w.villages)
  // The footprint tapers in world-aligned slices and occupies substantially
  // less than its bounding rectangle, but remains broad in both directions.
  const {rows,step}=city.footprint
  const widths=rows.map(row=>row.length?row.at(-1)-row[0]:0)
  const area=rows.reduce((sum,row)=>sum+row.reduce((n,v,i)=>i%2?n+v-row[i-1]:n,0),0)*step
  assert.ok(Math.min(city.width,city.depth)>=city.diameter*.7)
  assert.ok(area/(4*city.hx*city.hz)<.85,'city has an organically rounded outer footprint')
  assert.ok(widths[Math.floor(widths.length*.12)]<Math.max(...widths)*.75,'outer road rows taper')

})

test('max Wonky Meadow preset fills its actual housing capacity, with foliage in the unoccupied corners',()=>{
  const w=generate('Meadow',{...previousCityPreset,cityShape:100,culDeSacs:10})
  assert.equal(w.villages.length,2)
  assert.equal(w.villages.reduce((n,v)=>n+v.paths.filter(p=>p.surface!=='asphalt').length,0),302)
  // A mixed seeded apartment catalogue can supply more or fewer than
  // its estimated bed count. Verify every available bed up to the target.
  const beds=w.population.residences.reduce((sum,r)=>sum+r.capacity,0)
  assert.ok(beds>=990,'the requested mix houses approximately 1000')
  assert.equal(w.population.npcs.filter(n=>n.home).length,Math.min(1000,beds))
  for(const city of w.villages) {
    assert.equal(city.culDeSacs,10)
    assert.ok(city.footprint.rows.some(row=>row.length===0||row.at(-1)-row[0]<city.hx*1.5))
    for(const road of city.roads) {
      assert.ok(inSettlement(city,road.x,road.z))
      for(const [x,z] of roadStrip(road,roadWidth+2*sidewalkWidth))
        assert.ok(near(ground(w.heights,x,z),city.y),'road grading does not overlap other city')
    }
  }
  assert.ok(w.props.some(p=>['pine','oak','birch','grass','flowers','bush'].includes(p.type)&&
    w.villages.some(v=>Math.abs(p.x-v.x)<v.hx&&Math.abs(p.z-v.z)<v.hz&&!inSettlement(v,p.x,p.z,p.radius))),
    'unoccupied parts of the city bounds retain natural scenery')
})

test('a populated city routes residents to mechanically usable workplaces',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:8,cityShape:65,density:100,smallHouses:300,
    smallApartments:20,hospitals:1,restaurants:4,policeStations:1,prisons:1,population:80})
  assert.equal(island.world.villages[0].size,'city')
  assert.equal(island.npcActors.size,80)
  const staff=[...island.npcActors.values()].filter(a=>a.record.job?.shift)
  const storeStaff=4*island.world.convenienceStore.length
  assert.equal(staff.length,22+storeStaff)
  assert.ok(staff.every(a=>a.opportunities[0].activity==='workShift'))
  joinGround(island)
  for(let i=0;i<120;i++) island.advance()
  assert.equal(island.snapshot().npcs.length,80)
  assert.equal(staff.filter(a=>a.work).length,11+storeStaff/2)
})

test('size scale grows physical city extent independently of inventory and reaches 90 percent of island diameter',()=>{
  const stride=251,heights=new Array(stride**2).fill(10),levels=heights.map(()=>0)
  const make=(citySize,n)=>buildingLots(heights,levels,settings({spacing:4,cities:1,citySize,island:435,
    smallHouses:n,smallHousesRural:0,density:100,layoutRandomness:0}),()=>.5).villages[0]
  const small=make(1,100),medium=make(5,100),largest=make(10,100)
  assert.ok(small.span<medium.span&&medium.span<largest.span)
  assert.equal(largest.targetSpan,783)
  assert.ok(largest.span<=783&&largest.span>=740)
  assert.ok(Math.min(largest.width,largest.depth)>=700,'a size-10 city on open land is broad in both axes')
  assert.ok(largest.roads.length>medium.roads.length)
  checkStreetEnds(largest)
  const empty=make(5,0)
  assert.equal(empty.targetSpan,medium.targetSpan)
  assert.ok(empty.span>medium.targetSpan*.8)
})

test('late join reuses the village plan and open doors',()=>{
  const island = new Island()
  island.build('Meadow',{...config,spacing:4,prisons:2})
  const w = island.world
  const plan = JSON.parse(island.json).villages
  assert.deepEqual(plan,generate('Meadow',w.config).villages)
  for (const prison of w.prisons) for (const v of plan)
    assert.ok(!inSettlement(v,prison.x,prison.z,40))
  const id = joinGround(island), b = w.houses[0]
  const p = island.members.get(id).p
  const angle = b.yaw
  Object.assign(p,{x:b.x+5*Math.sin(angle),y:b.y,z:b.z+5*Math.cos(angle)})
  assert.equal(nearbyDoor(w,p).id,doorId(b,0))
  const mesh = buildingScene(w).root.getObjectByName('house1')
  const matrix = new Matrix4()
  mesh.getMatrixAt(b.id,matrix)
  const door = new Vector3(0,0,4).applyMatrix4(matrix)
  const q = localPoint(b,door.x,door.z)
  assert.ok(near(q.x,0) && near(q.z,4))
  island.command(id,{type:'interact',revision:1})
  joinGround(island)
  assert.equal(w,island.world)
  assert.deepEqual(island.snapshot().openDoors,[doorId(b,0)])
})

test('large sparse city removes empty crossroads without losing buildings or navigable frontages',()=>{
  const options={spacing:4,cities:1,citySize:10,cityShape:65,smallHouses:36,smallApartments:6,
    restaurants:2,hospitals:1,culDeSacs:3,island:435,coast:0,lakes:0,population:0,cars:30}
  const w=generate('Meadow',options),[city]=w.villages
  assert.equal(city.paths.filter(p=>p.surface!=='asphalt').length,45)
  assert.ok(city.roadCleanup.removedLength>0)
  assert.ok(city.roadCleanup.crossroadsAfter<city.roadCleanup.crossroadsBefore/2)
  assert.equal(city.roadCleanup.deadEndsAfter,0)
  assert.ok(city.roadCleanup.deadEndsReconnected>0)
  assert.ok(city.roadCleanup.repairedCorners>0)
  assert.equal(city.culDeSacs,3)
  checkCornerJoints(city,w)
  checkStreetEnds(city)
  assert.ok(city.paths.every(p=>frontageServed(city.roads,p)))
  for(const lamp of city.lamps)assert.ok(city.roads.some(r=>{
    const q=project(r,lamp.x,lamp.z)
    return near(Math.abs(q.across),roadWidth/2+sidewalkWidth+.35)&&Math.abs(q.along)<=r.length/2
  }))
  const a=city.paths[0],b=city.paths.reduce((far,p)=>Math.hypot(p.x-a.x,p.z-a.z)>Math.hypot(far.x-a.x,far.z-a.z)?p:far)
  const sidewalk=path=>{
    const r=city.roads.find(r=>serves(r,path)),q=project(r,path.x,path.z)
    const offset=Math.sign(q.across)*(roadWidth/2+sidewalkWidth/2)
    return {x:r.x+q.along*Math.cos(r.angle)-offset*Math.sin(r.angle),y:city.y,z:r.z+q.along*Math.sin(r.angle)+offset*Math.cos(r.angle)}
  }
  assert.ok(outdoorRoute(w,sidewalk(a),sidewalk(b),true)?.length>2)
})

// Check the complete outer curb ends (not just centre-line connectivity).
function checkCornerJoints(city,world) {
  const at=new Map()
  for(const r of city.roads) {
    const strip=roadStrip(r,roadWidth+2*sidewalkWidth)
    assert.ok(r.length-(roadWidth/2+sidewalkWidth)*Math.abs((r.endMiter??0)-(r.startMiter??0))>0,'positive inner edge')
    for(const [x,z] of strip){
      assert.equal(ground(world.levels,x,z),0)
      assert.ok(near(ground(world.heights,x,z),city.y),'joined corners lie on the graded city surface')
    }
    for(const [i,d] of [-1,1].entries()) {
      const x=r.x+d*r.length/2*Math.cos(r.angle),z=r.z+d*r.length/2*Math.sin(r.angle)
      const key=Math.round(x*1e5)+','+Math.round(z*1e5)
      if(!at.has(key))at.set(key,[])
      at.get(key).push(strip.slice(i*2,i*2+2))
    }
  }
  for(const caps of at.values()) {
    assert.ok(caps.length>=2,'no unintended dead ends')
    if(caps.length===2)for(const [x,z] of caps[0])
      assert.ok(caps[1].some(([u,v])=>near(x,u)&&near(z,v)),'pavement and sidewalk meet at each two-way corner')
  }
}

test('sparse regular and fully wonky cities keep looped street networks and complete corners',()=>{
  for(const [seed,cityShape,culDeSacs] of [['Meadow',0,0],['Bends',100,6],['Meadow',100,0]]) {
    const w=generate(seed,{spacing:4,cities:1,citySize:10,cityShape,culDeSacs,smallHouses:36,smallApartments:6,
      restaurants:2,hospitals:1,island:435,coast:0,lakes:0,population:0})
    const [city]=w.villages
    assert.ok(city)
    assert.equal(city.paths.filter(p=>p.surface!=='asphalt').length,45)
    assert.equal(city.roadCleanup.deadEndsAfter,0)
    assert.ok(city.roadCleanup.crossroadsAfter<city.roadCleanup.crossroadsBefore/2)
    checkCornerJoints(city,w)
  }
})

test('dense size-10 city prunes additional empty blocks without sacrificing its frontage inventory',()=>{
  const w=generate('Meadow',{...previousCityPreset,cities:1,citySize:10,density:100,spacing:4,population:0})
  const [city]=w.villages
  assert.equal(city.paths.filter(p=>p.surface!=='asphalt').length,287)
  // Pitch/infill can avoid creating many of the old empty loops at all.
  // Demand-specific pruning is covered by the exact synthetic cleanup
  // fixture; here bound the actual retained network (old: 15,553 m).
  assert.ok(city.roadCleanup.emptyLoopLinksRemoved>0)
  assert.ok(city.roads.reduce((sum,r)=>sum+r.length,0)<15553,'retained road length may not regress')
  // Different apartment footprints change the candidate grid. Require actual
  // proportional pruning alongside retained road length and access checks.
  assert.ok(city.roadCleanup.crossroadsAfter<city.roadCleanup.crossroadsBefore*2/3)
  assert.equal(city.roadCleanup.deadEndsAfter,0)
  assert.equal(city.culDeSacs,3)
  assert.ok(city.paths.every(p=>frontageServed(city.roads,p)))
  checkCornerJoints(city,w)
  checkStreetEnds(city)
})


test('dense size-10 city preserves the original two-apartment road cleanup regression',()=>{
  // Freeze the v90 catalogue for this fixture; the six-design catalogue is
  // covered independently above. Restore the global catalogue even on failure.
  const category=buildingCategories.smallApartments,models=category.models,medium=buildingCategories.mediumHouses,mediumModels=medium.models
  const restaurants=buildingCategories.restaurants,restaurantModels=restaurants.models
  try {
    category.models=models.slice(0,2)
    medium.models=mediumModels.slice(0,2)
    restaurants.models=restaurantModels.filter(type=>type!=='convenienceStore')
    const [city]=generate('Meadow',{...previousCityPreset,cities:1,citySize:10,density:100,spacing:4,population:0}).villages
    assert.equal(city.paths.filter(p=>p.surface!=='asphalt').length,287)
    assert.ok(city.roadCleanup.emptyLoopLinksRemoved>0)
    assert.ok(city.roads.reduce((sum,r)=>sum+r.length,0)<12800,'retained road length may not regress')
    assert.ok(city.roadCleanup.crossroadsAfter<190)
    assert.equal(city.roadCleanup.deadEndsAfter,0)
    assert.equal(city.culDeSacs,3)
    assert.ok(city.paths.every(p=>frontageServed(city.roads,p)))
  } finally {category.models=models;medium.models=mediumModels;restaurants.models=restaurantModels}
})

test('seeded inland lakes can lie inside a large city; dry roads, lots and access stay connected',()=>{
  const options={spacing:4,lakes:3,island:435,coast:100,cities:1,citySize:10,houses:90,apartments1:12,density:100,cityShape:65,population:0}
  const w=generate('lake-city',options),v=w.villages[0]
  const natural=generate('lake-city',{...options,cities:0,houses:0,apartments1:0})
  assert.deepEqual(w.lakes,natural.lakes)
  assert.ok(v&&v.span>600)
  assert.ok(w.lakes.some(l=>Math.hypot(l.x-v.x,l.z-v.z)+l.radius<v.span/2))
  assert.equal(w.houses.length,90)
  const key=(x,z)=>Math.round(x*1e4)+','+Math.round(z*1e4),graph=new Map()
  function connect(a,b){if(!graph.has(a))graph.set(a,new Set());graph.get(a).add(b)}
  for(const r of v.roads) {
    const c=Math.cos(r.angle)*r.length/2,s=Math.sin(r.angle)*r.length/2
    const a=key(r.x-c,r.z-s),b=key(r.x+c,r.z+s)
    connect(a,b);connect(b,a)
    for(const [x,z] of roadStrip(r,roadWidth+2*sidewalkWidth)) {
      assert.equal(ground(w.levels,x,z),0)
      assert.ok(Math.abs(ground(w.heights,x,z)-v.y)<.001)
    }
  }
  const reached=new Set([graph.keys().next().value])
  for(const n of reached)for(const next of graph.get(n))reached.add(next)
  assert.equal(reached.size,graph.size)
  for(const path of v.paths)for(const [x,z] of roadStrip(path,path.width??1.55)){
    assert.equal(ground(w.levels,x,z),0)
    assert.ok(Math.abs(ground(w.heights,x,z)-v.y)<.001)
  }
  for(const home of [...w.houses,...w.apartments])assert.equal(ground(w.levels,home.x,home.z),0)
})
