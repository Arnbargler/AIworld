import test from 'node:test'
import assert from 'node:assert/strict'
import { busStop } from '../client/assets/buildings/bus-stop.js'
import { busStopLot } from '../client/assets/buildings/bus-stop-specs.js'
import { hasCurtains } from '../client/assets/buildings/curtains.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { interiorPlan } from '../client/assets/buildings/interior-plan.js'
import { siteInteractions,siteRouteBlocked } from '../client/buildings.js'
import { buildingEntry,mealDestinationProviders } from '../navigation.js'
import { generate,previewDesignTerrain } from '../world.js'
import { emptyBlueprint,compileCity,snapBuilding,modelGroups,cityCapacity } from '../client/city-blueprint.js'
import { settings } from '../client/settings.js'

const config={cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:0,lakes:0}
function checkAccess(site) {
  const objects=siteInteractions(site),benches=objects.filter(o=>o.model==='bench')
  assert.deepEqual(benches.map(b=>b.slots.length),[3,3])
  const waiting=objects.find(o=>o.model==='busStopWaiting')
  assert.equal(waiting.slots.length,8)
  assert.ok(!objects.some(o=>['curtain','door','lightSwitch'].includes(o.model)))
  for(const object of objects)for(const slot of object.slots) {
    assert.ok(slot.approaches.length,slot.id)
    const [x,y,z]=slot.approaches[0]
    assert.ok(buildingEntry(site,{x,y,z}),slot.id)
  }
}
test('classic open bus shelter retains six actual bench seats and eight route-accessible waiting positions',()=>{
  const site={type:'busStop',id:0,x:10,y:3,z:15,yaw:.37}
  assert.deepEqual([busStop.plan.width,busStop.plan.depth],[6.5,4.5])
  assert.equal(busStopLot.front+busStopLot.back,4.5)
  assert.equal(busStop.model.panes.length,4)
  assert.equal(hasCurtains('busStop'),false)
  assert.equal(interiorPlan(busStop.model.parts,'busStop').groups.length,0)
  assert.ok(siteRouteBlocked(site,0,-2,.0625))
  assert.ok(siteRouteBlocked(site,2.84,-.75,.0625))
  assert.ok(!siteRouteBlocked(site,0,1,.0625))
  assert.ok(!mealDestinationProviders.some(p=>p.key==='busStops'))
  checkAccess(site)
})
test('procedural bus stops are road-facing and registered without jobs or residences',()=>{
  const world=generate('Meadow',config)
  assert.equal(world.busStops.length,5)
  for(const stop of world.busStops) {
    checkAccess(stop)
    assert.match(stop.address,/City 1 · Bus Stop #/)
    const p=stop.boarding
    assert.ok(world.villages[stop.village].roads.some(r=>{
      const dx=p.x-r.x,dz=p.z-r.z,c=Math.cos(r.angle),s=Math.sin(r.angle)
      return Math.abs(dx*c+dz*s)<=r.length/2+.01&&Math.abs(Math.abs(-dx*s+dz*c)-3.75)<.01
    }))
  }
  assert.ok(!world.population.jobs.some(j=>j.building.startsWith('busStop:')))
  assert.ok(!world.population.residences.some(r=>r.building.startsWith('busStop:')))
  const scene=buildingScene(world,{value:1})
  assert.ok(scene.root.children.some(m=>m.name==='bus-stop'))
  assert.ok(scene.root.children.some(m=>m.name==='windows'&&m.count===5))
  assert.deepEqual(generate('Meadow',{...config,cities:0,smallHouses:0}).busStops,[])
  assert.throws(()=>settings({...config,busStopsRural:1}),/Invalid busStopsRural/)
})
test('manual placement snaps to road and validates boarding access',()=>{
  const width=200,{pad}=previewDesignTerrain('Meadow',config,width)
  const blueprint=emptyBlueprint()
  blueprint.roads.push({id:'main',kind:'straight',points:[{x:pad.x-70,z:pad.z},{x:pad.x+70,z:pad.z}]})
  const {roads}=compileCity(blueprint,pad)
  const stop={id:'stop',...snapBuilding('busStop',{x:pad.x,z:pad.z+12},roads)}
  blueprint.buildings.push(stop)
  assert.ok(modelGroups.find(g=>g.category==='busStops').models.includes('busStop'))
  assert.equal(cityCapacity(blueprint).beds,0)
  assert.equal(cityCapacity(blueprint).jobs,0)
  assert.equal(compileCity(blueprint,pad).buildings.length,1)
  assert.throws(()=>compileCity({...blueprint,buildings:[{...stop,z:stop.z+8}]},pad),/within 2 m/)
  const world=generate('Meadow',config,undefined,{width,blueprint})
  assert.equal(world.busStops.length,1)
  assert.equal(world.busStops[0].designId,'stop')
  assert.ok(Math.abs(world.busStops[0].boarding.z-pad.z-3.75)<.01)
  checkAccess(world.busStops[0])
})
