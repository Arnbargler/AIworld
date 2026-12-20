import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { celestialDirection, dayClock, clockText, clockAngle, dayLight, daySeconds, nightSeconds, cycleSeconds } from '../client/day-cycle.js'
import { atmosphere } from '../client/assets/atmosphere.js'
import { flightCeiling } from '../client/settings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { generate } from '../world.js'
import { emitters, lightCellWidth, lightGrid, placeEmitters } from '../client/night-lighting.js'
import streetlight from '../client/assets/structures/streetlight.js'

test('each cycle fits 50 minutes of day and 10 minutes of night, including twilight',()=>{
  assert.equal(daySeconds,50*60)
  assert.equal(nightSeconds,10*60)
  assert.equal(cycleSeconds,60*60)
  assert.equal(clockAngle(daySeconds),300)
  assert.equal(clockAngle(daySeconds+nightSeconds/2),330)
  assert.equal(clockAngle(cycleSeconds+daySeconds),300)
  assert.equal(clockText(0),'Day 1 · 06:00')
  assert.equal(clockText(daySeconds/2),'Day 1 · 13:00')
  assert.deepEqual(dayClock(daySeconds),{day:1,minute:1200,night:true})
  assert.equal(clockText(daySeconds+240),'Day 1 · 00:00')
  assert.equal(clockText(cycleSeconds),'Day 2 · 06:00')
  assert.equal(dayLight(daySeconds/2).lamps,0)
  assert.equal(dayLight(daySeconds+150).lamps,1)
  assert.ok(Math.abs(dayLight(daySeconds-1e-4).daylight-dayLight(daySeconds).daylight)<1e-6)
  assert.ok(Math.abs(dayLight(cycleSeconds-1e-4).daylight-dayLight(cycleSeconds).daylight)<1e-6)
})

test('sun and moon rise and set with the shared clock and fade at the horizon',()=>{
  for (const [start,duration,night] of [[0,daySeconds,false],[daySeconds,nightSeconds,true]]) {
    const rise = dayLight(start), high = dayLight(start+duration/2), nearSet = dayLight(start+duration-.01)
    assert.equal(rise.night,night)
    assert.equal(rise.celestialVisibility,0)
    assert.equal(high.celestialVisibility,1)
    assert.ok(nearSet.celestialVisibility<1e-6)
    const [east] = celestialDirection(rise.progress,night)
    const peak = celestialDirection(high.progress,night)
    const [west,low] = celestialDirection(nearSet.progress,night)
    assert.ok(east>.9 && west<-.9)
    assert.ok(peak[1]>.75 && low<1e-4)
    assert.ok(Math.abs(Math.hypot(...peak)-1)<1e-10)
  }
})

test('clouds drift by shared time in one batch above the flight ceiling',()=>{
  const sky = atmosphere('Cloud test',new T.Color('blue'),new T.Color('white'))
  const clouds = sky.root.getObjectByName('Drifting clouds')
  const mat = new T.Matrix4(), center = new T.Vector3(), scale = new T.Vector3()
  const rotation = new T.Quaternion()
  assert.ok(clouds.isInstancedMesh)
  assert.ok(clouds.count*clouds.geometry.attributes.position.count/3<9000)
  clouds.geometry.computeBoundingBox()
  const minimum = clouds.geometry.boundingBox.min.y
  function at(time) {
    const state = dayLight(time)
    sky.update(time,state,new T.Vector3(...celestialDirection(state.progress,state.night)))
  }
  at(1000)
  for (let i=0;i<clouds.count;i++) {
    clouds.getMatrixAt(i,mat)
    mat.decompose(center,rotation,scale)
    assert.ok(center.y+minimum*scale.y>flightCeiling)
  }
  clouds.getMatrixAt(0,mat)
  const initial = new T.Vector3().setFromMatrixPosition(mat)
  at(1060)
  clouds.getMatrixAt(0,mat)
  center.setFromMatrixPosition(mat)
  assert.ok(Math.abs(center.x-initial.x-16.8)<.001)
  assert.equal(center.y,initial.y)
  at(1000)
  clouds.getMatrixAt(0,mat)
  assert.deepEqual(center.setFromMatrixPosition(mat).toArray(),initial.toArray())
})

test('island time is shared, pauses when empty, and starts at dusk on regeneration',()=>{
  let now = 100
  const island = new Island(()=>now)
  const a = island.join()
  island.build('Lights',{spacing:4})
  assert.equal(island.snapshot().worldTime,daySeconds)
  assert.equal(clockText(island.snapshot().worldTime),'Day 1 · 20:00')
  now += 240_000
  const b = island.join()
  assert.equal(island.snapshot().worldTime,daySeconds+240)
  island.leave(a)
  now += 60_000
  assert.equal(island.snapshot().worldTime,daySeconds+300)
  island.leave(b)
  now += 500_000
  assert.equal(island.snapshot().worldTime,daySeconds+300)
  island.join()
  now += 300_000
  assert.equal(island.snapshot().worldTime,cycleSeconds)
  island.build('Evening',{spacing:4})
  assert.equal(island.snapshot().worldTime,daySeconds)
})

test('all building types and streetlights contribute fixtures to the world light grid',()=>{
  const w = generate('Meadow',{
    spacing:4,cities:1,citySize:3,bungalows:1,houses:1,houses2:1,houses3:1,houses4:1,apartments1:1,prisons:1,burgerWorlds:1,pubs:1,
    mediumHouses1:1,schools:1
  })
  const homes = buildingScene(w)
  for (const list of [w.bungalows,w.apartments,w.prisons,w.houses,w.houses2,w.houses3,w.houses4,w.burgerWorlds,w.pubs,w.mediumHouses1,w.schools]) {
    assert.equal(list.length,1)
    const lights = homes.fixtures.filter(f=>f.site===list[0])
    assert.ok(lights.some(f=>f.kind==='room'))
    assert.ok(lights.some(f=>f.kind==='porch'))
  }
  const floodlights = homes.fixtures.filter(f=>f.kind==='flood')
  assert.equal(floodlights.length,4)
  const site = w.prisons[0]
  for (const f of floodlights) {
    assert.ok((site.x-f.position.x)*f.direction.x+(site.z-f.position.z)*f.direction.z>0)
    assert.ok(f.direction.y<0)
  }
  const props = w.props.filter(p=>p.type==='streetlight')
    .flatMap(p=>placeEmitters(emitters(streetlight.parts),p,p.angle,0,p.size))
  assert.ok(props.length>0 && props.every(f=>f.kind==='street'))
  const fixtures = [...homes.fixtures,...props]
  const grid = lightGrid(fixtures)
  for (const [i,light] of fixtures.entries()) assert.ok(cellLights(grid,light.position).includes(i))
})

function cellLights({origin,size,cells},point) {
  const {x,y,z} = point.clone().divideScalar(lightCellWidth).floor().sub(origin)
  assert.ok(x>=0 && y>=0 && z>=0 && x<size.x && y<size.y && z<size.z)
  return cells[(y*size.z+z)*size.x+x]??[]
}

test('distant and densely packed lights share one grid without a global fixture limit',()=>{
  const bulbs = emitters(streetlight.parts)
  const sites = Array.from({length:32},(_,i)=>-400+i*.5).concat(400)
  const fixtures = sites.flatMap(x=>placeEmitters(bulbs,{x,y:0,z:0}))
  const grid = lightGrid(fixtures)
  assert.deepEqual(cellLights(grid,new T.Vector3(0,0,0)),[])
  assert.equal(cellLights(grid,new T.Vector3(-390,0,0)).length,32)
  assert.deepEqual(cellLights(grid,new T.Vector3(400,0,0)),[32])
  assert.deepEqual(cellLights(grid,new T.Vector3(380,0,0)),[32])
  assert.deepEqual(cellLights(grid,new T.Vector3(373,0,0)),[])
})
