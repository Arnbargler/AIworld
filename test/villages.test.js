import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { ground } from '../client/ground.js'
import { settings, roadWidth, sidewalkWidth } from '../client/settings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { Vector3, Matrix4, Color } from 'three'
import { localPoint, siteAt, doorId, nearbyDoor } from '../client/buildings.js'
import { villageRoads } from '../client/assets/roads.js'

const config = {mediumVillages:5,houses:60,bungalows:15,apartments1:5,cars:36,island:435,coast:0,lakes:0}
const frontOf = b=>b.type==='apartments1' ? 11.8 : b.type==='house' ? 4 : 8.4
const near = (a,b)=>Math.abs(a-b)<.0001
function project(road,x,z) {
  const dx = x-road.x, dz = z-road.z
  const c = Math.cos(road.angle), s = Math.sin(road.angle)
  return {along:dx*c+dz*s,across:dz*c-dx*s}
}
const residences = w=>[...w.houses,...w.bungalows,...w.apartments]

test('village options respect inventory, size, density and random variation',()=>{
  assert.equal(settings().smallVillages,0)
  assert.equal(settings({villages:3,villageSize:2}).largeVillages,3)
  assert.equal(settings({smallVillages:'2',mediumVillages:'3',largeVillages:'4'}).mediumVillages,3)
  for (const c of [{smallVillages:21},{mediumVillages:-1},{largeVillages:21},{density:-1},{layoutRandomness:101},{roadRatio:95},{roadRatio:505}])
    assert.throws(()=>settings(c),RangeError)
  const build = options=>generate('Meadow',{spacing:4,smallVillages:1,houses:60,bungalows:0,...options})
  assert.equal(build({houses:0}).villages.length,0)
  assert.equal(build({}).houses.length,10)
  const dense = build({density:100,layoutRandomness:0}).villages[0]
  const sparse = build({density:0,layoutRandomness:0}).villages[0]
  assert.ok(sparse.hx*sparse.hz>dense.hx*dense.hz)
  assert.notDeepEqual(build({density:100,layoutRandomness:100}).villages[0].paths,dense.paths)
  assert.equal(build({smallVillages:0}).houses.length,60)
  assert.equal(settings().roadRatio,100)
  assert.equal(settings({roadRatio:'500'}).roadRatio,500)
})

test('villages share dry level ground, clear roads and street-facing entrances',()=>{
  for (const spacing of [1,2,4]) {
    const w = generate('Meadow',{...config,spacing})
    assert.equal(w.villages.length,5)
    assert.equal(w.houses.length,60)
    assert.equal(w.bungalows.length,15)
    assert.equal(w.apartments.length,5)
    assert.equal(w.props.filter(p=>p.type==='car').length,36)
    assert.deepEqual(new Set(w.villages.flatMap(v=>v.junctionAngles)),new Set([30,45,60,75,90]))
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
    let roadCount = 0
    for (let i=0;i<pos.count;i++) {
      if (!near(color.getX(i),asphalt.r) || !near(color.getY(i),asphalt.g)) continue
      assert.ok(near(Math.hypot(pos.getX(i+1)-pos.getX(i),pos.getZ(i+1)-pos.getZ(i)),roadWidth))
      roadCount++
      i+=3
    }
    assert.equal(roadCount,w.villages.reduce((count,v)=>count+v.roads.length,0))
  }
})

test('extra paving length creates vacant frontage and road extensions',()=>{
  const build = (houses,roadRatio)=>generate('Meadow',{
    smallVillages:1,houses,bungalows:0,roadRatio,spacing:4,island:435,coast:0,lakes:0
  })
  const length = v=>v.roads.reduce((total,r)=>total+r.length,0)
  const base = build(6,100).villages[0]
  const stretched = build(6,200).villages[0]
  assert.equal(stretched.roadRatio,200)
  assert.equal(stretched.paths.length,6)
  assert.ok(near(length(stretched),2*length(base)))
  function frontage(v) {
    const street = v.roads[0]
    const along = v.paths.map(p=>project(street,p.x,p.z).along)
    return Math.max(...along)-Math.min(...along)
  }
  assert.ok(frontage(stretched)>frontage(base))
  assert.ok(stretched.roads[0].length-frontage(stretched)>base.roads[0].length-frontage(base))

  const max = build(4,500)
  const village = max.villages[0]
  assert.equal(village.roadRatio,500)
  assert.ok(near(length(village),5*length(build(4,100).villages[0])))
  for (const road of village.roads) {
    const c = Math.cos(road.angle), s = Math.sin(road.angle)
    for (const end of [-road.length/2,road.length/2]) {
      for (const side of [-1,1]) {
        const offset = side*(roadWidth/2+sidewalkWidth)
        const x = road.x+c*end-s*offset, z = road.z+s*end+c*offset
        assert.ok(near(ground(max.heights,x,z),village.y))
        assert.equal(ground(max.levels,x,z),0)
      }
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
    angles.push(Math.round(Math.acos(cosine)*180/Math.PI))
  }
  return angles
}

function checkStreetEnds(v) {
  for (const road of v.roads) {
    assert.ok(road.length>1)
    const crossings = v.roads.map(other=>intersection(road,other)).filter(Number.isFinite)
    if (v.roads.length===1) {
      assert.equal(crossings.length,0)
      continue
    }
    assert.ok(crossings.length>0)
    for (const side of [-1,1]) {
      const lastCrossing = Math.max(...crossings.map(t=>t*side))
      if (near(lastCrossing,road.length/2)) continue
      // Any open end must serve a house beyond the outermost junction.
      assert.ok(v.paths.some(path=>{
        if (!near(Math.abs(Math.sin(path.angle-road.angle)),1)) return false
        const q = project(road,path.x,path.z)
        return near(Math.abs(q.across)-path.length/2,roadWidth/2+sidewalkWidth) &&
          q.along*side>lastCrossing && Math.abs(q.along)<=road.length/2
      }))
    }
  }
}

test('each village size gets its own street count and crossing ends stop at the junction',()=>{
  const options = {spacing:4,smallVillages:1,mediumVillages:1,largeVillages:1,
    houses:60,bungalows:0,island:435,lakes:0,coast:0}
  const mediumCounts = new Set(), largeCounts = new Set()
  for (const [seed,roadRatio] of [['Meadow',100],['Forest',100],['Birch',100],['Plain',500]]) {
    const w = generate(seed,{...options,roadRatio})
    const bySize = Object.fromEntries(w.villages.map(v=>[v.size,v]))
    assert.equal(w.villages.length,3)
    assert.equal(bySize.small.roads.length,1)
    assert.ok(bySize.medium.roads.length>=2 && bySize.medium.roads.length<=5)
    assert.ok(bySize.large.roads.length>=6 && bySize.large.roads.length<=10)
    mediumCounts.add(bySize.medium.roads.length)
    largeCounts.add(bySize.large.roads.length)
    for (const village of w.villages) {
      checkStreetEnds(village)
      const crossings = actualJunctionAngles(village)
      const angles = new Set(crossings)
      const expected = village.size==='large' ? 2*(village.roads.length-2) : village.roads.length-1
      assert.equal(crossings.length,expected)
      assert.deepEqual(angles,new Set(village.junctionAngles))
      if (village.roads.length>2) assert.ok(angles.size>1)
      if (village.size==='large') assert.deepEqual(angles,new Set([60,75,90]))
    }
    for (const v of w.villages.filter(v=>v.roads.length===2)) {
      const homes = w.houses.filter(b=>b.village===v.id)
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
  assert.ok(mediumCounts.has(2))
  assert.ok(largeCounts.has(6) && largeCounts.has(10))
  const sparse = generate('Meadow',{...options,houses:7})
  assert.deepEqual(sparse.villages.map(v=>[v.size,v.paths.length]),[['large',4],['medium',2],['small',1]])
})

test('layout randomness creates a wider spread of gaps along a residential street',()=>{
  const build = layoutRandomness=>generate('Meadow',{
    smallVillages:1,houses:10,bungalows:0,spacing:4,layoutRandomness
  }).villages[0]
  function gaps(v) {
    const road = v.roads[0], points = v.paths.map(p=>project(road,p.x,p.z))
    return [-1,1].flatMap(side=>{
      const row = points.filter(p=>p.across*side>0).map(p=>p.along).sort((a,b)=>a-b)
      return row.slice(1).map((p,i)=>p-row[i])
    })
  }
  const regular = gaps(build(0)), standard = gaps(build(50)), varied = gaps(build(100))
  assert.ok(near(Math.max(...regular),Math.min(...regular)))
  assert.ok(Math.max(...standard)-Math.min(...standard)>4)
  assert.ok(Math.max(...varied)-Math.min(...varied)>4)
  assert.ok(Math.min(...standard,...varied)>=11)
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
