import test from 'node:test'
import assert from 'node:assert/strict'
import { generate,inSettlement } from '../world.js'
import { generateDefaults } from '../client/generation.js'
import { Island } from '../session.js'
import { ground } from '../client/ground.js'
import { settings, roadWidth, sidewalkWidth } from '../client/settings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { Vector3, Matrix4, Color } from 'three'
import { localPoint, siteAt, doorId, nearbyDoor } from '../client/buildings.js'
import { villageRoads } from '../client/assets/roads.js'
import { roadStrip } from '../client/assets/road-surface.js'
import { buildingLots } from '../lots.js'
import { villageApron, roadLights } from '../villages.js'
import { buildingSites } from '../addresses.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { outdoorRoute } from '../navigation.js'

const config = {mediumVillages:5,houses:60,bungalows:15,apartments1:5,cars:36,island:435,coast:0,lakes:0}
const frontOf = b=>b.type==='apartments1' ? 11.8 : b.type==='house' ? 4 : 8.4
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
  const w=generate('Meadow',{spacing:4,mediumVillages:3,smallHouses:42,policeStations:3,
    policeStationsPerVillage:true,smallApartments:3,roadRatio:150,lakes:0,coast:0})
  assert.ok(w.villages.length>0)
  for(const v of w.villages) {
    // Previously each driveway had one light, and each odd-numbered
    // ordinary footpath had one. A driveway followed its entrance.
    let old=0
    for(let i=0;i<v.paths.length;i++) {
      if(v.paths[i].surface==='asphalt') {old++;continue}
      if(v.paths[i+1]?.surface!=='asphalt'&&i%2===0) old++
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

test('village options respect inventory, size, density and random variation',()=>{
  assert.equal(settings().smallVillages,0)
  assert.equal(settings({villages:3,villageSize:2}).largeVillages,3)
  assert.equal(settings({smallVillages:'2',mediumVillages:'3',largeVillages:'4'}).mediumVillages,3)
  assert.equal(settings({hugeVillages:'2'}).hugeVillages,2)
  assert.equal(settings().cities,0)
  assert.equal(settings({cities:'1'}).cities,1)
  for (const c of [{smallVillages:21},{mediumVillages:-1},{largeVillages:21},{hugeVillages:21},{cities:21},{density:-1},{layoutRandomness:101},{roadRatio:95},{roadRatio:505}])
    assert.throws(()=>settings(c),RangeError)
  const build = options=>generate('Meadow',{spacing:4,smallVillages:1,houses:60,bungalows:0,...options})
  assert.equal(build({houses:0}).villages.length,0)
  const overflow = build({})
  assert.equal(overflow.houses.length,60)
  assert.equal(overflow.houses.filter(b=>b.village!==undefined).length,10)
  const dense = build({density:100,layoutRandomness:0}).villages[0]
  const sparse = build({density:0,layoutRandomness:0}).villages[0]
  assert.ok(sparse.hx*sparse.hz>dense.hx*dense.hz)
  assert.notDeepEqual(build({density:100,layoutRandomness:100}).villages[0].paths,dense.paths)
  assert.equal(build({smallVillages:0}).houses.length,60)
  assert.equal(settings().roadRatio,100)
  assert.equal(settings({roadRatio:'500'}).roadRatio,500)
})

test('Urban and Rural counts stay separate and only Urban can be Per village',()=>{
  const options = {spacing:4,island:435,coast:0,lakes:0,bungalowsRural:0,smallVillages:2,
    apartments1:2,apartments1Rural:0,apartments1PerVillage:true,houses:1,housesRural:10,prisons:1,prisonsRural:1}
  const w = generate('Meadow',options)
  assert.equal(w.villages.length,2)
  assert.equal(w.apartments.length,4)
  for (const village of w.villages) assert.equal(w.apartments.filter(b=>b.village===village.id).length,2)
  assert.equal(w.houses.filter(b=>b.village!==undefined).length,1)
  assert.equal(w.houses.filter(b=>b.village===undefined).length,10)
  assert.equal(w.prisons.filter(b=>b.village!==undefined).length,1)
  assert.equal(w.prisons.filter(b=>b.village===undefined).length,1)

  const limited = generate('Meadow',{...options,smallVillages:1,apartments1:20})
  assert.ok(limited.apartments.length>0 && limited.apartments.length<20)
  assert.ok(limited.apartments.every(b=>b.village===0))
  const ruralOnly = generate('Meadow',{...options,smallVillages:0,apartments1Rural:2})
  assert.equal(ruralOnly.apartments.length,2)
  assert.ok(ruralOnly.apartments.every(b=>b.village===undefined))
  assert.equal(ruralOnly.houses.length,10)
  assert.equal(ruralOnly.prisons.length,1)

  assert.deepEqual(settings(w.config),w.config)
  for (const config of [{housesRural:1001},{apartments1Rural:-1},{prisonsRural:6},{bungalowsRural:true}])
    assert.throws(()=>settings(config),RangeError)
})

test('building categories share seeded designs and keep their Urban and Rural quotas',()=>{
  const options = {spacing:4,island:435,coast:0,lakes:0,smallVillages:2,
    smallHouses:3,smallHousesPerVillage:true,smallHousesRural:15,
    mediumHouses:2,mediumHousesPerVillage:true,mediumHousesRural:12,
    smallApartments:2,smallApartmentsRural:0,restaurants:1,restaurantsPerVillage:true,
    schools:1,schoolsPerVillage:true,prisons:0,prisonsRural:1}
  const w = generate('Meadow',options)
  const small = [...w.houses,...w.houses2,...w.houses3,...w.houses4], medium = [...w.mediumHouses1,...w.bungalows]
  assert.equal(w.villages.length,2)
  for (const {id} of w.villages) {
    assert.equal(small.filter(b=>b.village===id).length,3)
    assert.equal(medium.filter(b=>b.village===id).length,2)
    assert.equal([...w.burgerWorlds,...w.pubs].filter(b=>b.village===id).length,1)
    assert.equal(w.schools.filter(b=>b.village===id).length,1)
  }
  assert.equal(small.filter(b=>b.village===undefined).length,15)
  assert.equal(medium.filter(b=>b.village===undefined).length,12)
  for (const designs of [w.houses,w.houses2,w.houses3,w.houses4,w.mediumHouses1,w.bungalows])
    assert.ok(designs.some(b=>b.village===undefined))
  assert.equal(w.apartments.length+w.apartments2.length,2)
  assert.ok([...w.apartments,...w.apartments2].every(b=>b.village!==undefined))
  assert.equal(w.prisons.length,1)
  assert.equal(w.prisons[0].village,undefined)
  assert.deepEqual(settings(w.config),w.config)
  const repeated = generate('Meadow',w.config)
  assert.deepEqual(small,[...repeated.houses,...repeated.houses2,...repeated.houses3,...repeated.houses4])
  assert.deepEqual(medium,[...repeated.mediumHouses1,...repeated.bungalows])
  assert.throws(()=>settings({smallHouses:2001}),RangeError)
  assert.throws(()=>settings({smallApartmentsRural:51}),RangeError)
})

test('every building type can use a dry standalone lot outside the village apron',()=>{
  const w = generate('Meadow',{spacing:4,smallVillages:2,houses:12,housesPerVillage:true,
    schools:2,schoolsPerVillage:true,prisons:2,prisonsPerVillage:true,
    bungalows:8,apartments1:4,mediumHouses1:4,houses2:12,burgerWorlds:3})
  assert.equal(w.villages.length,2)
  assert.ok(w.villages.every(v=>v.paths.length===10))
  const expected = [
    ['houses',24,4],['houses2',12,4],['apartments',4,16],['mediumHouses1',4,16],
    ['bungalows',8,16],['schools',4,16],['prisons',4,24],['burgerWorlds',3,16]
  ]
  for (const [key,count,radius] of expected) {
    assert.equal(w[key].length,count,key)
    const standalone = w[key].filter(site=>site.village===undefined)
    assert.ok(standalone.length>0,key)
    for (const site of standalone) {
      const {x,y,z,id} = site
      assert.equal(w[key][id],site)
      assert.equal(siteAt(w,x,z),site)
      assert.ok(w.villages.every(v=>Math.abs(x-v.x)>=v.hx+villageApron+radius ||
        Math.abs(z-v.z)>=v.hz+villageApron+radius))
      const flat = radius===4 ? radius : radius-4
      for (let u=-flat;u<=flat;u+=4) for (let v=-flat;v<=flat;v+=4) {
        assert.equal(ground(w.levels,x+u,z+v),0)
        assert.ok(near(ground(w.heights,x+u,z+v),y))
      }
    }
  }
})

test('standalone lots absorb buildings dropped by smaller village layouts',()=>{
  const w = generate('Meadow',{spacing:4,largeVillages:5,houses:30,bungalows:0,
    roadRatio:500,island:350,lakeSize:5})
  assert.equal(w.villages.length,5)
  const villageLots = w.villages.reduce((sum,v)=>sum+v.paths.length,0)
  assert.ok(villageLots<30)
  assert.equal(w.houses.filter(site=>site.village===undefined).length,30-villageLots)
  assert.equal(w.houses.length,30)
})

test('a village can shrink its per-village reservation and scatter the rest',()=>{
  const stride = 251
  const heights = Array.from({length:stride**2},(_,i)=>{
    const x = i%stride*4-500, z = Math.floor(i/stride)*4-500
    return x>=-400 && x<=-88 && Math.abs(z+120)<=36 ? 8 : -1
  })
  const options = settings({spacing:4,smallVillages:1,houses:8,housesPerVillage:true,
    schools:2,schoolsPerVillage:true,bungalows:0,layoutRandomness:0})
  const lots = buildingLots(heights,heights.map(()=>0),options,()=>.5)
  assert.equal(lots.villages.length,1)
  assert.ok(lots.villages[0].paths.length>0 && lots.villages[0].paths.length<10)
  assert.equal(lots.houses.length,8)
  assert.equal(lots.schools.length,2)
})

test('per-village buildings still use standalone land when no village fits',()=>{
  const stride = 251
  // A strip wide enough for individual house pads and too narrow for a village.
  const heights = Array.from({length:stride**2},(_,i)=>{
    const x = i%stride*4-500, z = Math.floor(i/stride)*4-500
    return Math.abs(x)<=200 && z>=-164 && z<=-152 ? 8 : -1
  })
  const options = settings({spacing:4,smallVillages:2,houses:6,housesPerVillage:true,bungalows:0})
  const lots = buildingLots(heights,new Array(heights.length).fill(0),options,()=>.5)
  assert.equal(lots.villages.length,0)
  assert.equal(lots.houses.length,6)
  assert.ok(lots.houses.every(site=>site.y===8 && site.village===undefined))
})

test('villages share dry level ground, clear roads and street-facing entrances',()=>{
  for (const spacing of [1,2,4]) {
    const w = generate('Meadow',{...config,spacing})
    assert.equal(w.villages.length,5)
    assert.equal(w.houses.length,60)
    assert.equal(w.bungalows.length,15)
    assert.equal(w.apartments.length,5)
    assert.equal(w.props.filter(p=>p.type==='car').length,36)
    assert.deepEqual(new Set(w.villages.flatMap(v=>v.junctionAngles)),new Set([45,60,75,90]))
    assert.ok(new Set(w.villages.map(v=>v.roads[0].angle%(Math.PI/2))).size>1)
    for (const v of w.villages) {
      assert.equal(v.parking,undefined)
      assert.ok(Math.abs(Math.sin(v.roads[0].angle*2))>1e-6)
      for (const p of w.props) {
        if (Math.abs(p.x-v.x)>=v.hx || Math.abs(p.z-v.z)>=v.hz) continue
        assert.ok(['streetlight','birch'].includes(p.type))
        for (const road of v.roads) {
          const q = project(road,p.x,p.z)
          assert.ok(Math.abs(q.across)>=roadWidth/2+p.radius || Math.abs(q.along)>road.length/2)
        }
      }
      for (const r of v.roads) {
        const c = Math.cos(r.angle), s = Math.sin(r.angle)
        const halfWidth = roadWidth/2+sidewalkWidth
        for (const offset of [-halfWidth,0,halfWidth]) {
          for (let i=-r.length/2;i<=r.length/2;i+=2) {
            const x = r.x+c*i-s*offset, z = r.z+s*i+c*offset
            assert.ok(near(ground(w.heights,x,z),v.y))
            assert.equal(ground(w.levels,x,z),0)
          }
        }
      }
    }
    for (const b of residences(w)) {
      const v = w.villages[b.village]
      assert.equal(siteAt(w,b.x,b.z),b)
      for (const road of v.roads) {
        const angle = b.yaw+road.angle
        const hw = b.type==='house' ? 4.45 : b.type==='apartments1' ? 10.4 : 8.7
        const hd = b.type==='house' ? 5.1 : b.type==='apartments1' ? 11.8 : 8.4
        const q = project(road,b.x,b.z)
        const across = hw*Math.abs(Math.sin(angle))+hd*Math.abs(Math.cos(angle))
        const along = hw*Math.abs(Math.cos(angle))+hd*Math.abs(Math.sin(angle))
        assert.ok(Math.abs(q.across)>=across+roadWidth/2 ||
          Math.abs(q.along)>=along+road.length/2)
      }
      const path = v.paths.find(p=>{
        const q = localPoint(b,p.x,p.z)
        return near(q.x,0) && near(q.z-p.length/2,frontOf(b))
      })
      assert.ok(path)
      const x = path.x+Math.sin(b.yaw)*path.length/2
      const z = path.z+Math.cos(b.yaw)*path.length/2
      assert.ok(v.roads.some(road=>{
        const q = project(road,x,z)
        return near(Math.abs(q.across),roadWidth/2+sidewalkWidth) && Math.abs(q.along)<road.length/2
      }))
    }
    const mesh = villageRoads(w.villages)
    const {position:pos,color} = mesh.geometry.attributes
    assert.ok(pos.array.every(Number.isFinite))
    const asphalt = new Color(0x51585b)
    const roads = w.villages.flatMap(v=>v.roads)
    let roadCount = 0
    for (let i=0;i<pos.count;i++) {
      if (!near(color.getX(i),asphalt.r) || !near(color.getY(i),asphalt.g)) continue
      const road = roads[roadCount]
      const a = project(road,pos.getX(i),pos.getZ(i))
      const b = project(road,pos.getX(i+1),pos.getZ(i+1))
      assert.ok(near(b.across-a.across,roadWidth))
      roadCount++
      i+=3
    }
    assert.equal(roadCount,roads.length)
  }
})

test('an angled huge village stays level along its roads while the empty corners keep their slopes',()=>{
  const options = {spacing:4,hugeVillages:1,houses:60,bungalows:0,island:435,coast:0,lakes:0,hills:80,roughness:80}
  const w = generate('T',options), [v] = w.villages
  const original = generate('T',{...options,houses:0}).heights
  const side = v.roads[Math.ceil(v.roads.length/2)]
  assert.ok(Math.abs(Math.sin(2*side.angle))>.5)
  for (const dx of [-v.hx,v.hx]) for (const dz of [-v.hz,v.hz]) {
    const x = v.x+dx, z = v.z+dz
    const height = ground(w.heights,x,z)
    assert.ok(Math.abs(height-ground(original,x,z))<.05)
    assert.ok(Math.abs(height-v.y)>1)
  }

  const x = side.x-24*Math.sin(side.angle), z = side.z+24*Math.cos(side.angle)
  assert.ok(Math.abs(x-v.x)<v.hx && Math.abs(z-v.z)<v.hz)
  assert.ok(ground(original,x,z)<ground(w.heights,x,z) && ground(w.heights,x,z)<v.y)

  const mesh = villageRoads(w.villages)
  const positions = mesh.geometry.getAttribute('position')
  for (let i=0;i<positions.count;i++) {
    if (!near(positions.getY(i),v.y)) continue // Paint is lifted slightly above the road.
    assert.ok(near(ground(w.heights,positions.getX(i),positions.getZ(i)),v.y))
  }
})

test('extra paving length spreads lots and extends the small village street',()=>{
  const build = (houses,roadRatio)=>generate('Meadow',{
    smallVillages:1,houses,bungalows:0,roadRatio,spacing:4,island:435,coast:0,lakes:0
  })
  const length = v=>v.roads.reduce((total,r)=>total+r.length,0)
  const base = build(6,100).villages[0]
  const stretched = build(6,200).villages[0]
  assert.equal(stretched.roadRatio,200)
  assert.equal(stretched.paths.length,6)
  assert.ok(Math.abs(length(stretched)-2*length(base))<.05)
  function frontage(v) {
    const street = v.roads[0]
    const along = v.paths.filter(path=>serves(street,path)).map(p=>project(street,p.x,p.z).along)
    return Math.max(...along)-Math.min(...along)
  }
  assert.ok(frontage(stretched)>frontage(base))
  assert.ok(stretched.roads[0].length-frontage(stretched)>base.roads[0].length-frontage(base))

  const max = build(4,500)
  const village = max.villages[0]
  assert.equal(village.roadRatio,500)
  assert.ok(Math.abs(length(village)-5*length(build(4,100).villages[0]))<.05)
  assert.equal(village.roads.length,1)
  assert.deepEqual(village.junctionAngles,[])
  for (const road of village.roads) {
    for (const [x,z] of roadStrip(road,roadWidth+2*sidewalkWidth)) {
      assert.ok(near(ground(max.heights,x,z),village.y))
      assert.equal(ground(max.levels,x,z),0)
    }
  }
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
    if (intersection(road,other)===undefined) continue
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

function checkStreetEnds(v) {
  const links = new Map()
  for (const road of v.roads) {
    const crossings = v.roads.map(other=>({other,at:intersection(road,other)}))
    for (const end of [-road.length/2,road.length/2]) {
      const crossing = crossings.find(({at})=>near(at,end))
      assert.ok(crossing,'each road end reaches another centreline')
      const otherEnd = intersection(crossing.other,road)
      if (!near(Math.abs(otherEnd),crossing.other.length/2)) continue
      const width = roadWidth+2*sidewalkWidth
      const corners = roadStrip(road,width).slice(end<0 ? 0 : 2,end<0 ? 2 : 4)
      const otherCorners = roadStrip(crossing.other,width)
      assert.ok(corners.every(([x,z])=>otherCorners.some(([u,v])=>near(x,u) && near(z,v))),
        'the sidewalk edges join across each corner')
    }
    links.set(road,crossings.filter(({at})=>Number.isFinite(at)).map(({other})=>other))
  }
  const connected = new Set([v.roads[0]])
  for (const road of connected) for (const other of links.get(road)) connected.add(other)
  assert.equal(connected.size,v.roads.length)
}

test('small villages have an open-ended street and larger villages have connected loops',()=>{
  const options = {spacing:4,smallVillages:1,mediumVillages:1,largeVillages:1,hugeVillages:1,
    houses:120,bungalows:0,island:435,lakes:0,coast:0}
  for (const [seed,roadRatio] of [['Meadow',100],['Forest',100],['Birch',100],['Plain',500]]) {
    const w = generate(seed,{...options,roadRatio})
    const bySize = Object.fromEntries(w.villages.map(v=>[v.size,v]))
    assert.equal(w.villages.length,4)
    assert.equal(bySize.small.streetCount,1)
    assert.equal(bySize.small.roads.length,1)
    assert.ok(bySize.medium.streetCount>=2 && bySize.medium.streetCount<=5)
    assert.ok(bySize.large.roads.length>=6 && bySize.large.roads.length<=10)
    assert.ok(bySize.huge.roads.length>=11 && bySize.huge.roads.length<=20)
    for (const village of w.villages) {
      assert.ok(village.paths.every(path=>village.roads.some(road=>serves(road,path))))
      const angles = new Set(actualJunctionAngles(village))
      assert.deepEqual(angles,new Set(village.junctionAngles))
      if (village.size==='small') assert.equal(angles.size,0)
      else {
        checkStreetEnds(village)
        assert.ok(angles.size>1)
        assert.ok([...angles].every(angle=>angle>=45))
      }
      const homes = w.houses.filter(b=>b.village===village.id)
      for (const [i,a] of homes.entries()) for (const b of homes.slice(i+1)) {
        // Separating-axis check for the two rotated 8.9 m roof outlines.
        const separated = [a.yaw,a.yaw+Math.PI/2,b.yaw,b.yaw+Math.PI/2].some(angle=>{
          const distance = Math.abs((b.x-a.x)*Math.cos(angle)-(b.z-a.z)*Math.sin(angle))
          const extent = yaw=>4.45*(Math.abs(Math.cos(yaw-angle))+Math.abs(Math.sin(yaw-angle)))
          return distance>=extent(a.yaw)+extent(b.yaw)
        })
        assert.ok(separated)
      }
    }
  }
  for (const [seed,count] of [['T',11],['C',20]]) {
    const [village] = generate(seed,{...options,smallVillages:0,mediumVillages:0,largeVillages:0,houses:60}).villages
    assert.equal(village.roads.length,count)
    assert.ok(village.junctionAngles.includes(82.5))
    checkStreetEnds(village)
  }
  const [sparse] = generate('Meadow',{spacing:4,hugeVillages:1,bungalows:1,bungalowsRural:0}).villages
  assert.ok(sparse.roads.length>=11 && sparse.roads.length<=20)
  assert.equal(sparse.paths.length,1)
})

test('layout randomness creates a wider spread of gaps along a residential street',()=>{
  const build = layoutRandomness=>generate('Meadow',{
    smallVillages:1,houses:10,bungalows:0,spacing:4,layoutRandomness
  }).villages[0]
  function gaps(v) {
    return v.roads.flatMap(road=>{
      const points = v.paths.filter(path=>serves(road,path)).map(p=>project(road,p.x,p.z))
      return [-1,1].flatMap(side=>{
        const row = points.filter(p=>p.across*side>0).map(p=>p.along).sort((a,b)=>a-b)
        return row.slice(1).map((p,i)=>p-row[i])
      })
    })
  }
  const regular = gaps(build(0)), standard = gaps(build(50)), varied = gaps(build(100))
  assert.ok(near(Math.max(...regular),Math.min(...regular)))
  assert.ok(Math.max(...standard)-Math.min(...standard)>4)
  assert.ok(Math.max(...varied)-Math.min(...varied)>4)
  assert.ok(Math.min(...standard,...varied)>=11)
})

test('maximum density suppresses excess frontage gaps and setbacks even with full layout randomness',()=>{
  const build=density=>generate('Meadow',{spacing:4,smallVillages:1,
    houses:10,bungalows:0,density,layoutRandomness:100}).villages[0]
  const metrics=v=>{
    const road=v.roads[0], along=v.paths.map(p=>project(road,p.x,p.z))
    const gaps=[-1,1].flatMap(side=>{
      const xs=along.filter(p=>p.across*side>0).map(p=>p.along).sort((a,b)=>a-b)
      return xs.slice(1).map((x,i)=>x-xs[i])
    })
    return {gap:gaps.reduce((a,b)=>a+b,0)/gaps.length,
      setback:v.paths.reduce((a,p)=>a+p.length,0)/v.paths.length}
  }
  const normal=metrics(build(65)), high=metrics(build(85)), max=metrics(build(100))
  assert.ok(normal.gap>high.gap&&high.gap>max.gap,JSON.stringify({normal,high,max}))
  assert.ok(normal.setback>high.setback&&high.setback>max.setback)
  assert.ok(max.gap>=11 && max.setback>=1.2)
  assert.ok(max.gap<12.5,'randomness no longer adds several metres at maximum density')
})

test('city allocates 300 houses, apartments and mixed public services on a connected dry street grid',()=>{
  const config={spacing:4,lakes:0,cities:1,density:100,smallHouses:300,smallApartments:20,
    hospitals:1,restaurants:4,policeStations:1,prisons:1,population:800}
  const w=generate('Meadow',config),[city]=w.villages
  assert.equal(w.villages.length,1)
  assert.equal(city.size,'city')
  assert.equal(city.streetCount,city.roads.length)
  assert.deepEqual(city.junctionAngles,[90])
  assert.deepEqual(new Set(actualJunctionAngles(city)),new Set([90]))
  checkStreetEnds(city)
  const sites=[...buildingSites(w)]
  assert.equal(sites.length,327)
  assert.equal(w.apartments.length+w.apartments2.length,20)
  assert.equal(w.population.residences.reduce((sum,r)=>sum+r.capacity,0),800)
  assert.equal(w.population.npcs.filter(n=>n.home).length,800)
  assert.equal(w.hospitals.length,1)
  assert.equal(w.prisons.length,1)
  assert.equal(w.policeStations.length,1)
  assert.equal(w.burgerWorlds.length+w.pubs.length,4)
  for(const site of sites.map(s=>s.site)) {
    assert.equal(site.village,city.id)
    assert.match(site.address,/^City 1 · /)
    assert.equal(siteAt(w,site.x,site.z),site)
    assert.ok(near(ground(w.heights,site.x,site.z),city.y))
  }
  assert.ok(city.paths.every(path=>city.roads.some(road=>serves(road,path))))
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

test('city shape slider preserves rectangular mode and creates connected mitred curves with safe junctions and lots',()=>{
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
    assert.ok(city.paths.every(path=>city.roads.some(road=>serves(road,path))))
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
  const villageOptions={spacing:4,lakes:0,mediumVillages:1,houses:12}
  assert.deepEqual(generate('Meadow',villageOptions).villages,
    generate('Meadow',{...villageOptions,cityShape:100}).villages)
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
  assert.ok(paths.every(path=>city.roads.some(road=>serves(road,path))))
  assert.ok(paths.some(path=>city.roads.some(road=>road.turnaround&&serves(road,path))),
    'at least one building faces a turnaround directly')
  for(let id=0;id<city.culDeSacs;id++) {
    const [spur]=city.roads.filter(r=>r.culDeSac===id&&!r.turnaround)
    const ring=city.roads.filter(r=>r.culDeSac===id&&r.turnaround)
    assert.equal(ring.length,24)
    const intersect=(a,b)=>intersection(a,b)!==undefined
    assert.ok(normal.some(r=>intersect(r,spur)),'single access from the main network')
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
  // Project into the settlement's grid axis to quantify its whole silhouette.
  // The outer cross-section near each end is much narrower than the widest.
  const local=normal.map(r=>project(normal[0],r.x,r.z))
  const measure=axis=>{
    const other=axis==='along'?'across':'along'
    const min=Math.min(...local.map(p=>p[axis])),max=Math.max(...local.map(p=>p[axis]))
    const widths=Array.from({length:5},(_,i)=>{
      const span=local.filter(p=>p[axis]>=min+(max-min)*i/5&&p[axis]<=min+(max-min)*(i+1)/5).map(p=>p[other])
      return span.length?Math.max(...span)-Math.min(...span):0
    })
    return Math.min(widths[0],widths.at(-1))/Math.max(...widths)
  }
  assert.ok(Math.min(measure('along'),measure('across'))<.78,'max Wonky tapers complete street rows')
})

test('max Wonky Meadow preset fits 1000 residents, with foliage in the unoccupied corners',()=>{
  const w=generate('Meadow',{...generateDefaults,cityShape:100,culDeSacs:10})
  assert.equal(w.villages.length,2)
  assert.equal(w.villages.reduce((n,v)=>n+v.paths.filter(p=>p.surface!=='asphalt').length,0),302)
  assert.equal(w.population.npcs.filter(n=>n.home).length,1000)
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
  island.build('Meadow',{spacing:4,lakes:0,cities:1,cityShape:65,density:100,smallHouses:300,
    smallApartments:20,hospitals:1,restaurants:4,policeStations:1,prisons:1,population:80})
  assert.equal(island.world.villages[0].size,'city')
  assert.equal(island.npcActors.size,80)
  const staff=[...island.npcActors.values()].filter(a=>a.record.job?.shift)
  assert.equal(staff.length,22)
  assert.ok(staff.every(a=>a.opportunities[0].activity==='workShift'))
  island.join()
  for(let i=0;i<120;i++) island.advance()
  assert.equal(island.snapshot().npcs.length,80)
  assert.equal(staff.filter(a=>a.work).length,11)
})

test('city road and lot counts grow beyond huge village limits; explicit rural inventory stays separate',()=>{
  const stride=251,heights=new Array(stride**2).fill(10),levels=heights.map(()=>0)
  const make=n=>buildingLots(heights,levels,settings({spacing:4,cities:1,
    smallHouses:n,smallHousesRural:0,density:100,layoutRandomness:0}),()=>.5)
  const smaller=make(100),larger=make(1000)
  const [city]=larger.villages
  assert.equal(city.paths.length,1000)
  assert.ok(city.roads.length>20)
  assert.ok(city.roads.length>smaller.villages[0].roads.length)
  checkStreetEnds(city)
  // A mix of City and Village uses the same Per village and Urban quotas;
  // the small settlement keeps its original maximum of ten lots.
  const mixed=generate('Meadow',{spacing:4,lakes:0,island:435,coast:0,cities:1,smallVillages:1,
    smallHouses:100,smallHousesRural:3,smallApartments:1,smallApartmentsPerVillage:true,density:100})
  assert.equal(mixed.villages.length,2)
  const town=mixed.villages.find(v=>v.size==='city'),village=mixed.villages.find(v=>v.size==='small')
  const houses=[...mixed.houses,...mixed.houses2,...mixed.houses3,...mixed.houses4]
  assert.ok(town.paths.length>60)
  assert.ok(village.paths.length<=10)
  assert.equal(houses.filter(h=>h.village!==undefined).length,100)
  assert.equal(houses.filter(h=>h.village===undefined).length,3)
  for(const v of mixed.villages) assert.equal([...mixed.apartments,...mixed.apartments2].filter(a=>a.village===v.id).length,1)
})

test('late join reuses the village plan and open doors',()=>{
  const island = new Island()
  island.build('Meadow',{...config,spacing:4,prisons:2})
  const w = island.world
  const plan = JSON.parse(island.json).villages
  assert.deepEqual(plan,generate('Meadow',w.config).villages)
  for (const prison of w.prisons) for (const v of plan)
    assert.ok(Math.abs(prison.x-v.x)>v.hx+24 || Math.abs(prison.z-v.z)>v.hz+24)
  const id = island.join(), b = w.houses[0]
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
  island.join()
  assert.equal(w,island.world)
  assert.deepEqual(island.snapshot().openDoors,[doorId(b,0)])
})
