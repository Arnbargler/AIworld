import test from 'node:test'
import assert from 'node:assert/strict'
import { smallHouseTypes,smallHouseSpecs,smallHouseKey,smallHouseKeys } from '../client/assets/buildings/small-house-specs.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { houseSites } from '../client/assets/buildings/low-rise-sites.js'
import { siteInteractions,siteBlocked,localPoint,walkingHeight,doorId,siteAt,nearbyDoor } from '../client/buildings.js'
import { homeExit,homeSeatRoutes,planResidentRoutines } from '../navigation.js'
import { generate } from '../world.js'
import { residentHomes } from '../resident-homes.js'
import { requestedResidentialBeds,settings } from '../client/settings.js'
import { ground } from '../client/ground.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'
import { buildingTagRecords } from '../client/building-tags.js'
import { modelTop } from '../client/assets/buildings/collision.js'
import { lightRegion } from '../lighting-occupancy.js'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'

const counts=Object.fromEntries(smallHouseKeys.map(key=>[key,1]))
test('four compact house designs have two clear sleep slots, one has a traversable second storey',()=>{
  assert.equal(smallHouseTypes.filter(t=>smallHouseSpecs[t].levels===2).length,1)
  for(const type of smallHouseTypes) for(const yaw of [0,.71]) {
    const spec=smallHouseSpecs[type],design=lowRiseDesigns[type],site={type,id:0,x:18,y:7,z:-21,yaw}
    assert.ok(design.plan.width<=8 && design.plan.depth<=8)
    const {halfWidth,baseFront:front,back}=houseSites[type]
    assert.ok(halfWidth<=5&&front<=5.1&&back<=4.5)
    const objects=siteInteractions(site),beds=objects.filter(o=>o.model.startsWith('domestic'))
    assert.equal(beds.length,spec.double?1:2)
    assert.equal(beds.flatMap(o=>o.slots).filter(s=>s.actions.includes('sleep')).length,2)
    for(const model of ['serviceCounter','refrigerator','lightSwitch','door'])
      assert.ok(objects.some(o=>o.model===model),type+'/'+model)
    assert.ok(!objects.some(o=>['bench','chair'].includes(o.model)))
    const open=new Set(design.model.doors.map((_,i)=>doorId(site,i)))
    for(const bed of beds) for(const slot of bed.slots) {
      assert.ok(slot.exit)
      const [x,y,z]=slot.exit,foot={x,y,z},route=homeExit({site,home:{unit:null},foot})
      assert.ok(route?.length>=4,bed.id)
      assert.ok(lightRegion(site).contains(foot))
      assert.equal(route.filter(p=>p.door).length,1)
      assert.equal(route.some(p=>p.stair),spec.levels===2)
      for(const p of route) {
        const q=localPoint(site,p.x,p.z)
        assert.ok(!siteBlocked(site,q.x,q.z,p.y-site.y,open,.3),bed.id+' '+JSON.stringify(p))
        if(p.stair) assert.ok(Math.abs(walkingHeight(site,q.x,q.z,p.y-site.y)-(p.y-site.y))<.19)
      }
    }
    for(const object of objects) for(const slot of object.slots) assert.ok(slot.approaches.length,object.id)
  }
})

test('explicit small houses generate in city and rural lots with slots, labels, furniture and lighting',()=>{
  const options={spacing:4,lakes:0,cities:1,citySize:3,bungalows:0,population:16,...counts,
    ...Object.fromEntries(smallHouseKeys.map(key=>[key+'Rural',1]))}
  const w=generate('Meadow',options),residents=residentHomes(w)
  assert.equal(requestedResidentialBeds(w.config).spaces,16)
  assert.equal(residents.length,16)
  assert.equal(w.population.residences.length,8)
  assert.ok(w.population.residences.every(r=>r.capacity===2))
  const scene=buildingScene(w,{value:0}),tags=buildingTagRecords(w)
  for(const type of smallHouseTypes) {
    const list=w[smallHouseKey(type)]
    assert.equal(list.length,2)
    assert.equal(list.filter(s=>s.village!==undefined).length,1)
    const shell=scene.root.getObjectByName(houseSites[type].label)
    assert.equal(shell.count,2)
    const [a,b]=list
    scene.syncLights(new Set([buildingCircuit(a),porchCircuit(a)]))
    assert.equal(shell.geometry.attributes.circuitPower.getX(a.id),0)
    assert.equal(shell.geometry.attributes.porchPower.getX(a.id),0)
    assert.equal(shell.geometry.attributes.circuitPower.getX(b.id),1)
    for(const site of list) {
      assert.equal(siteAt(w,site.x,site.z),site)
      assert.match(site.address,new RegExp('House '+type.slice(-1)))
      const tag=tags.find(r=>r.id===type+':'+site.id)
      assert.equal(tag.lines[1],'2 residents')
      assert.ok(tag.position.y>site.y+modelTop(lowRiseDesigns[type].model))
      const {X,Z}=smallHouseSpecs[type],yaw=site.yaw??site.turn*Math.PI/2,c=Math.cos(yaw),s=Math.sin(yaw)
      for(const x of [-X,X]) for(const z of [-Z,Z]) assert.ok(Math.abs(ground(w.heights,site.x+c*x+s*z,site.z+c*z-s*x)-site.y)<1e-6)
    }
  }
  for(const r of residents) {
    assert.ok(homeExit(r)?.length)
    assert.ok(homeSeatRoutes(w,r,r.foot).length,r.record.id+' '+r.site.type)
  }
})

test('the routine planner uses the small house beds, seats and switches on the appropriate floor',()=>{
  const w=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,bungalows:0,population:8,...counts})
  const plans=planResidentRoutines(w)
  assert.equal(plans.length,8)
  for(const plan of plans) {
    assert.ok(plan.homeSeats.length,plan.homeAddress)
    assert.ok(plan.light,plan.homeAddress)
    if(plan.route[0].y-plan.homeSite.y>1) assert.ok(plan.light.route.some(p=>p.stair),plan.homeAddress)
  }
})

test('new compact-house-only worlds synchronize front doors with late joiners',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,houses8:1,population:0})
  const [site]=island.world.houses8,id=joinGround(island),p=island.members.get(id).p
  const yaw=site.yaw??site.turn*Math.PI/2,z=houseSites.house8.doorZ+1.2
  Object.assign(p,{x:site.x+Math.sin(yaw)*z,z:site.z+Math.cos(yaw)*z,y:site.y,yaw})
  assert.equal(nearbyDoor(island.world,p).id,doorId(site,0))
  island.command(id,{type:'interact',revision:1})
  joinGround(island)
  assert.deepEqual(island.snapshot().openDoors,[doorId(site,0)])
  assert.equal(requestedResidentialBeds(settings({cities:1,smallHouses:17,smallHousesRural:2})).spaces,38)
})
