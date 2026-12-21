import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { settings,buildingCategories,categoryControls } from '../client/settings.js'
import { lowRiseSites,siteDriveways } from '../client/assets/buildings/low-rise-sites.js'
import { convenienceStore } from '../client/assets/buildings/convenience-store.js'
import { flightGeometry,modelTop } from '../client/assets/buildings/collision.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { siteAt,siteInteractions,localPoint,siteBlocked } from '../client/buildings.js'
import { continuousWorkplace } from '../lighting-occupancy.js'
import { requestedJobCapacity } from '../client/job-capacity.js'
import { mealDestinationProviders,workplaceStation,buildingEntry } from '../navigation.js'
import { ground } from '../client/ground.js'
import { createNpcActor } from '../npc-controller.js'
import { npcActions } from '../npc-actions.js'
import { joinGround } from '../fixtures/players.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { tick } from '../client/movement.js'

const type='convenienceStore',d=lowRiseSites[type]
const localWorld=(site,x,z)=>{
  const yaw=site.yaw??(site.turn??0)*Math.PI/2
  return [site.x+x*Math.cos(yaw)+z*Math.sin(yaw),site.z-x*Math.sin(yaw)+z*Math.cos(yaw)]
}
const options={spacing:4,lakes:0,bungalows:0,houses:20,population:30,convenienceStore:1}
test('24/7 joins the restaurant generator category without becoming a meal venue',()=>{
  assert.ok(buildingCategories.restaurants.models.includes(type))
  assert.equal(categoryControls.restaurants[2],50)
  assert.equal(settings({restaurants:50,restaurantsRural:50}).restaurantsRural,50)
  assert.throws(()=>settings({restaurants:51}))
  assert.throws(()=>settings({restaurantsRural:51}))
  assert.ok(!mealDestinationProviders.some(p=>p.key===type))
  const mixed=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:5,
    restaurants:7,restaurantsRural:0,population:0})
  assert.ok(mixed[type].length>0)
  assert.equal(buildingCategories.restaurants.models.reduce((n,k)=>n+mixed[k].length,0),7)
})

test('urban and rural stores have valid geometry, four shift jobs, and clear pedestrian/parking access',()=>{
  for(const cities of [0,1]){
    const w=generate('Meadow',{...options,cities,citySize:3})
    const [site]=w[type]
    assert.equal(w[type].length,1)
    assert.equal(site.village,cities?0:undefined)
    assert.ok(site.address.includes('24/7'))
    const jobs=w.population.jobs.filter(j=>j.building===type+':0')
    assert.deepEqual(jobs.map(j=>[j.role,j.capacity]),[['Cashier',2],['Stock clerk',2]])
    assert.deepEqual(requestedJobCapacity(w.config),{jobs:4,students:0})
    assert.ok(continuousWorkplace(jobs))
    for(const j of jobs){
      assert.deepEqual(j.positions.map(p=>[p.station,p.shift,p.sharedStation]),[[0,'day',true],[0,'night',true]])
      const staff=w.population.npcs.filter(n=>n.job?.id===j.id)
      assert.equal(staff.length,2)
      assert.equal(new Set(staff.map(n=>n.job.shift)).size,2)
      assert.ok(workplaceStation(site,j.role,0))
    }
    const scene=buildingScene(w)
    assert.equal(scene.root.getObjectByName(d.label).count,1)
    assert.ok(scene.fixtures.some(f=>f.site===site&&f.kind==='room'))
    assert.ok(scene.fixtures.some(f=>f.site===site&&f.kind==='porch'))
    assert.equal(scene.fixtures.filter(f=>f.site===site&&f.kind==='sign').length,2)
    for(const x of [-d.halfWidth,d.halfWidth])for(const z of [-d.back,d.front]){
      const point=localWorld(site,x,z)
      assert.ok(Math.abs(ground(w.heights,...point)-site.y)<1e-6)
      assert.equal(siteAt(w,...point),site)
    }
    for(const x of [-4.9,-2.4,2.4,4.9])assert.ok(!siteBlocked(site,x,8.65,0,undefined,.3))
    assert.ok(!siteBlocked(site,0,8.65,0,undefined,.3))
    assert.ok(siteBlocked(site,-6.85,10.45,0,undefined,.3))
    assert.equal(siteInteractions(site).filter(o=>o.model==='stockShelf').length,3)
    if(cities){
      const paths=w.villages[site.village].paths
      for(const [x,z,surface,width] of [[0,d.doorZ,undefined,1.55],...siteDriveways(d).map(drive=>[drive.x,d.front,'asphalt',drive.width])]){
        assert.ok(paths.some(p=>{
          const q=localPoint(site,p.x,p.z)
          return p.surface===surface&&(p.width??1.55)===width&&Math.abs(q.x-x)<.001&&Math.abs(q.z-p.length/2-z)<.001
        }))
      }
    }
    const [x,z]=localWorld(site,0,2.8)
    assert.ok(buildingEntry(site,{x,y:site.y+.0625,z}))
  }
  const {model}=convenienceStore
  const flight=flightGeometry(model)
  assert.ok(modelTop(model)>8)
  assert.ok(flight.blocks(-6.85,4,10.45))
  assert.ok(flight.landing(3.65,8.65)!==undefined)
})

test('stock clerk uses the reusable reserved rounds without teleporting',()=>{
  const island=new Island()
  island.build('Meadow',{...options,population:0})
  joinGround(island)
  const station=workplaceStation(island.world[type][0],'Stock clerk',0)
  assert.equal(station.rounds.filter(leg=>!leg.pose).length,8)
  assert.ok(station.rounds.some(leg=>leg.pose==='stock'))
  assert.ok(station.rounds.some(leg=>leg.pose==='inspectShelf'))
  const actor=createNpcActor({id:'stock-clerk-test',preferences:{}},station.point,[],'Meadow')
  island.npcActors.set(actor.id,actor)
  assert.ok(island.reserveWork(actor,station))
  const memory={},bindings={station,until:Infinity},seen=new Set()
  for(let i=0;i<120*300;i++){
    const before={...actor.p}
    const result=npcActions.doWork.run({island,actor,bindings,memory,step:{station:'station',until:'until'}})
    assert.equal(result,'running')
    assert.ok(Math.hypot(actor.p.x-before.x,actor.p.z-before.z)<=walkingSpeedFor(actor)*tick+.001)
    if(memory.phase==='ward')seen.add(memory.leg)
    if(seen.size===station.rounds.length-1&&actor.state==='Stocking shelves')break
  }
  assert.equal(seen.size,station.rounds.length-1)
  assert.equal(actor.state,'Stocking shelves')
  assert.ok(Math.hypot(actor.p.x-station.point.x,actor.p.z-station.point.z)<.05)
  island.releaseWork(actor)
})
