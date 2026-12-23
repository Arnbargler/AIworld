import { apartmentVariantTypes,variantBedCounts } from '../client/assets/buildings/apartment-specs.js'
import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { apartmentDoors, levels, rise, slab } from '../client/assets/buildings/apartments.js'
import { blocksAircraft, doorId, siteBlocked } from '../client/buildings.js'
import { settings,categoryControls,requestedResidentialBeds } from '../client/settings.js'

test('Apartments 1 uses shared lots, batches and distinct hinges on all five floors',()=>{
  assert.equal(settings().apartments1,0)
  assert.throws(()=>settings({apartments1:51}),RangeError)
  const config = {spacing:4,apartments1:20,bungalows:100,houses:1000,cars:100,island:350,coast:100,lakeSize:5}
  const w = generate('hill',config)
  assert.deepEqual(generate('hill',config).apartments,w.apartments)
  assert.equal(w.apartments.length,20)
  assert.equal(w.bungalows.length,100)
  assert.ok(w.houses.length>=500&&w.houses.length<config.houses,'driveway pads now need more dry land')
  assert.equal(w.props.filter(p=>p.type==='car').length,config.cars)
  assert.equal(levels,5)
  assert.equal(apartmentDoors.length,19)
  const site = w.apartments[0]
  assert.equal(site.x,32)
  assert.equal(blocksAircraft(w,site.x,site.y+15,site.z),true)
  assert.equal(blocksAircraft(w,site.x,site.y+25,site.z),false)
  const scene = buildingScene(w)
  assert.equal(scene.root.children.filter(mesh=>!mesh.name.startsWith('home-')&&mesh.name!=='television screens').length,14)
  assert.equal(scene.root.getObjectByName('patio-door').count,160)
  const doors = scene.root.children.find(mesh=>mesh.count===220)
  assert.equal(doors.count,220)
  const before = doors.instanceMatrix.array.slice()
  const top = doorId(site,10)
  scene.sync([top])
  const m = new T.Matrix4()
  doors.getMatrixAt(10,m)
  assert.ok(Math.abs(m.elements[13]-site.y-slab-4*rise)<.001)
  assert.deepEqual(doors.instanceMatrix.array.slice(0,160),before.slice(0,160))
  assert.notDeepEqual(doors.instanceMatrix.array.slice(160,176),before.slice(160,176))
  assert.deepEqual(doors.instanceMatrix.array.slice(176),before.slice(176))
  for (let i=0;i<levels;i++) for (const side of [-1,1]) {
    assert.equal(siteBlocked(site,side*3.7,-3,i*rise),false)
    assert.equal(siteBlocked(site,side*7.6,-3,i*rise),false)
    assert.equal(siteBlocked(site,side*5.4,-5,i*rise),true)
    assert.equal(siteBlocked(site,0,8,i*rise,new Set([doorId(site,0)])),i!==0)
  }
})

test('apartment counts accept 50 per Urban and Rural slider, with mixed design capacity',()=>{
  assert.equal(categoryControls.smallApartments[2],50)
  for(const key of ['smallApartments','smallApartmentsRural','apartments1','apartments1Rural','apartments2','apartments2Rural']) {
    assert.equal(settings({[key]:'50'})[key],50)
    assert.throws(()=>settings({[key]:51}),RangeError)
  }
  const config={spacing:4,lakes:0,cities:1,island:435,coast:0,density:100,
    smallApartments:50,smallApartmentsRural:50,population:0}
  assert.equal(requestedResidentialBeds(config).spaces,1000)
  const w=generate('Meadow',config)
  assert.equal([...w.apartments,...w.apartments2,...apartmentVariantTypes.flatMap(type=>w[type])].filter(a=>a.village!==undefined).length,50)
  assert.equal([...w.apartments,...w.apartments2,...apartmentVariantTypes.flatMap(type=>w[type])].filter(a=>a.village===undefined).length,50)
  const expected=10*(w.apartments.length+w.apartments2.length)+apartmentVariantTypes.reduce((n,type)=>{const {singles,doubles}=variantBedCounts(type);return n+w[type].length*(singles+2*doubles)},0)
  assert.equal(w.population.residences.reduce((sum,r)=>sum+r.capacity,0),expected)
})

test('walk in, climb four storeys, enter a fifth-floor unit and return to ground level',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,apartments1:1})
  const id = joinGround(island), p = island.members.get(id).p
  const b = island.world.apartments[0]
  const use = ()=>island.command(id,{revision:1,type:'interact'})
  function move(key,metres) {
    for (let i=0;i<Math.round(metres*24);i++) {
      if (i%24===0) island.command(id,{revision:1,type:'input',keys:[key],pitch:0,yaw:0})
      const prev = p.y
      island.advance()
      assert.ok(Math.abs(p.y-prev)<.2,'no abrupt floor changes')
    }
  }
  function at(x,z,h) {
    const actual = [p.x-b.x,p.z-b.z,p.y-b.y-(z>8?0:slab)]
    assert.ok(Math.hypot(actual[0]-x,actual[1]-z,actual[2]-h)<.05,JSON.stringify(actual))
  }
  Object.assign(p,{x:b.x,z:b.z+9,y:b.y})
  use()
  move('KeyW',8)
  move('KeyA',1)
  at(-1,1,0)
  for (let i=0;i<4;i++) {
    move('KeyW',7)
    at(-1,-6,(i+.5)*rise)
    move('KeyD',2)
    move('KeyS',7)
    at(1,1,(i+1)*rise)
    if (i<3) move('KeyA',2)
  }
  move('KeyS',5)
  move('KeyD',2.5)
  at(3.5,6,14)
  use()
  move('KeyW',4)
  at(3.5,2,14)
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(b,0),doorId(b,10)])
  move('KeyS',4)
  use()
  move('KeyA',2.5)
  move('KeyW',5)
  for (let i=4;i>0;i--) {
    move('KeyW',7)
    move('KeyA',2)
    move('KeyS',7)
    at(-1,1,(i-1)*rise)
    if (i>1) move('KeyD',2)
  }
  move('KeyD',1)
  move('KeyS',8)
  at(0,9,0)
})

test('a running jump down the stairs stays on the descending flight',()=>{
  const island = new Island()
  island.build('Jump',{spacing:4,bungalows:0,apartments1:1})
  const id = joinGround(island), p = island.members.get(id).p
  const b = island.world.apartments[0]
  Object.assign(p,{x:b.x+1,y:b.y+rise+slab,z:b.z+.1})
  island.command(id,{revision:1,type:'input',keys:['ShiftLeft','KeyW'],jump:true,pitch:0,yaw:0})
  for (let i=0;i<120;i++) {
    if (i===48) island.command(id,{revision:1,type:"input",keys:["ShiftLeft","KeyW"],pitch:0,yaw:0})
    const y = p.y
    island.advance()
    assert.ok(Math.abs(y-p.y)<.25)
  }
  assert.ok(p.grounded)
  assert.ok(Math.abs(p.y-b.y-slab-rise/2)<.001)
})

test('upper patio doors share state and open onto guarded walkable decks',()=>{
  const island = new Island()
  island.build('Patio',{spacing:4,bungalows:0,apartments1:1})
  const id = joinGround(island), p = island.members.get(id).p
  const b = island.world.apartments[0]
  const y = b.y+4*rise+slab
  Object.assign(p,{x:b.x+6.6,y,z:b.z+7.4})
  const use = ()=>island.command(id,{revision:1,type:'interact'})
  const step = n=>{
    island.command(id,{revision:1,type:'input',keys:['KeyS'],pitch:0,yaw:0})
    for (let i=0;i<n;i++) island.advance()
  }
  step(24)
  assert.ok(p.z-b.z<8)
  use()
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(b,18)])
  step(8)
  use()
  assert.ok(island.openDoors.has(doorId(b,18)))
  step(60)
  assert.ok(p.z-b.z>9.5 && p.z-b.z<10)
  assert.ok(Math.abs(p.y-y)<.001)
  assert.ok(siteBlocked(b,9.65,9,4*rise,island.openDoors))
  assert.ok(!siteBlocked(b,9.65,9,0,island.openDoors))
})
