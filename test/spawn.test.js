import test from 'node:test'
import assert from 'node:assert/strict'
import { generate,inSettlement } from '../world.js'
import { previousCityPreset } from '../fixtures/generation-presets.js'
import { siteAt } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { Island } from '../session.js'
import { jobCapacity } from '../workplace-shifts.js'
import { requestedJobCapacity } from '../client/job-capacity.js'

test('one broad Wonky city can occupy the old spawn reserve; actual jobs use the same slots as Generate',()=>{
  const w=generate('Meadow',{...previousCityPreset,cities:1,citySize:10,cityShape:100,culDeSacs:10})
  const [city]=w.villages
  assert.equal(w.villages.length,1)
  assert.ok(city.span>=740)
  assert.ok(Math.min(city.hx,city.hz)>=300,'one city occupies most of the island in both axes')
  assert.ok(Math.min(city.width,city.depth)>=city.diameter*.8,'no long and narrow size-10 fallback')
  assert.ok(inSettlement(city,0,32),'the former clearing can be part of the city')
  assert.ok(w.props.every(p=>p.type!=='fence'))
  assert.equal(w.prisons.length,1)
  assert.equal(w.population.npcs.filter(n=>n.home).length,1000)
  const actual=jobCapacity(w.population.jobs),requested=requestedJobCapacity(w.config)
  assert.ok(actual.jobs>=requested.jobs&&actual.jobs<=requested.maxJobs)
  assert.equal(actual.students,requested.students)
})

test('first player starts airborne; later players find distinct safe ground even when the host is far away',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,cities:1,citySize:5,smallHouses:25,population:0,cityShape:100,lakes:0})
  const host=island.join(),v=island.fleet.vehicles[0]
  assert.deepEqual([v.x,v.y,v.z,v.pilot,v.grounded],[0,130,0,host,false])
  Object.assign(v,{x:300,z:300})
  island.fleet.sync(island.members.get(host).p,v)
  const guests=Array.from({length:8},()=>island.join())
  const poses=guests.map(id=>island.members.get(id).p)
  for(const [i,p] of poses.entries()) {
    assert.ok(Math.hypot(p.x,p.z)<80)
    assert.ok(p.grounded&&!p.vehicleId)
    assert.equal(p.y,ground(island.world.heights,p.x,p.z))
    assert.ok(p.y>ground(island.world.levels,p.x,p.z))
    assert.ok(!siteAt(island.world,p.x,p.z,.65))
    assert.ok(poses.slice(i+1).every(q=>Math.hypot(p.x-q.x,p.z-q.z)>=2))
  }
  island.close()
})
