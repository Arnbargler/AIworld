import test from 'node:test'
import assert from 'node:assert/strict'
import { mediumHouseSpecs,mediumHouseTypes,mediumHouseKey,mediumHouseKeys,mediumRooms } from '../client/assets/buildings/medium-house-specs.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { bungalowPlan } from '../client/assets/buildings/bungalow.js'
import { generate } from '../world.js'
import { residentHomes } from '../resident-homes.js'
import { homeExit,homeSeatRoutes,planResidentRoutines } from '../navigation.js'
import { siteInteractions,localPoint,siteBlocked,walkingHeight,doorId } from '../client/buildings.js'
import { requestedResidentialBeds } from '../client/settings.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { buildingCircuit,porchCircuit } from '../client/assets/buildings/light-switch.js'
import { lightRegion } from '../lighting-occupancy.js'
import { modelTop } from '../client/assets/buildings/collision.js'
import { buildingTagRecords } from '../client/building-tags.js'

test('four smaller medium houses have distinct bedroom layouts, three sleep slots and real clear furniture approaches',()=>{
  for(const type of mediumHouseTypes) {
    const spec=mediumHouseSpecs[type],design=lowRiseDesigns[type],site={type,id:0,x:18,y:7,z:-21,yaw:.71}
    const {halfWidth,baseFront:front,back}=lowRiseSites[type]
    assert.ok(2*halfWidth*(front+back)<bungalowPlan.width*bungalowPlan.depth)
    assert.ok(spec.levels<=2)
    const rooms=mediumRooms(type).filter(r=>r.kind!=='bath')
    assert.equal(rooms.length,spec.double?2:3)
    if(spec.double) {
      const big=rooms.find(r=>r.kind==='double'),small=rooms.find(r=>r.kind==='single')
      assert.ok(big.right-big.left>small.right-small.left)
    }
    const objects=siteInteractions(site),beds=objects.filter(o=>o.model.startsWith('domestic'))
    assert.equal(beds.length,rooms.length)
    assert.equal(beds.flatMap(o=>o.slots).filter(s=>s.actions.includes('sleep')).length,3)
    assert.equal(beds.filter(o=>o.slots.length===2).length,spec.double?1:0)
    assert.ok(!objects.some(o=>['bench','chair'].includes(o.model)))
    assert.ok(objects.some(o=>o.model==='serviceCounter'))
    assert.ok(objects.some(o=>o.model==='refrigerator'))
    assert.equal(objects.filter(o=>o.model==='lightSwitch').length,1)
    const open=new Set(design.model.doors.map((_,i)=>doorId(site,i)))
    for(const bed of beds) for(const slot of bed.slots) {
      const [x,y,z]=slot.exit,foot={x,y,z},route=homeExit({site,home:{unit:null},foot})
      assert.ok(route?.length>=4,bed.id)
      assert.ok(lightRegion(site).contains(foot))
      assert.equal(route.filter(p=>p.door).length,1)
      assert.equal(route.some(p=>p.stair),y-site.y>1)
      for(const p of route) {
        const q=localPoint(site,p.x,p.z)
        assert.ok(!siteBlocked(site,q.x,q.z,p.y-site.y,open,.3),bed.id+' '+JSON.stringify(p))
        if(p.stair) assert.ok(Math.abs(walkingHeight(site,q.x,q.z,p.y-site.y)-(p.y-site.y))<.19)
      }
    }
    for(const object of objects) for(const slot of object.slots) assert.ok(slot.approaches.length,object.id)
  }
})
test('new medium houses generate in urban and rural lots, assign all residents, seats and independent light circuits',()=>{
  const counts=Object.fromEntries(mediumHouseKeys.map(key=>[key,1]))
  const options={spacing:4,lakes:0,cities:1,citySize:3,bungalows:0,population:24,...counts,
    ...Object.fromEntries(mediumHouseKeys.map(key=>[key+'Rural',1]))}
  const w=generate('Meadow',options),residents=residentHomes(w)
  assert.equal(requestedResidentialBeds(w.config).spaces,24)
  assert.equal(residents.length,24)
  assert.equal(w.population.residences.length,8)
  assert.ok(w.population.residences.every(r=>r.capacity===3))
  const tags=buildingTagRecords(w),scene=buildingScene(w,{value:0})
  for(const type of mediumHouseTypes) {
    const list=w[mediumHouseKey(type)]
    assert.equal(list.length,2)
    assert.equal(list.filter(s=>s.village!==undefined).length,1)
    const shell=scene.root.getObjectByName(lowRiseSites[type].label)
    assert.equal(shell.count,2)
    const [a,b]=list
    scene.syncLights(new Set([buildingCircuit(a),porchCircuit(a)]))
    assert.equal(shell.geometry.attributes.circuitPower.getX(a.id),0)
    assert.equal(shell.geometry.attributes.porchPower.getX(a.id),0)
    assert.equal(shell.geometry.attributes.circuitPower.getX(b.id),1)
    for(const site of list) {
      assert.ok(site.address.includes('Medium House '+type.slice(-1)))
      const tag=tags.find(r=>r.id===type+':'+site.id)
      assert.equal(tag.lines[1],'3 residents')
      assert.equal(tag.position.x,site.x)
      assert.equal(tag.position.z,site.z)
      assert.ok(tag.position.y>site.y+modelTop(lowRiseDesigns[type].model))
    }
  }
  for(const r of residents) {
    const route=homeExit(r)
    assert.ok(route?.length)
    assert.ok(homeSeatRoutes(w,r,r.foot).length,r.record.id+' '+r.site.type)
  }
})


test('routine planner supplies every new house resident with usable rest seats and master light routes',()=>{
  const w=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:3,bungalows:0,population:12,
    ...Object.fromEntries(mediumHouseKeys.map(key=>[key,1]))})
  const plans=planResidentRoutines(w)
  assert.equal(plans.length,12)
  for(const plan of plans) {
    assert.ok(plan.homeSeats.length,plan.homeAddress)
    assert.ok(plan.light,plan.homeAddress)
    if(plan.route[0].y-plan.homeSite.y>1) assert.ok(plan.light.route.some(p=>p.stair),plan.homeAddress)
  }
})
