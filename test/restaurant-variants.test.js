import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { buildingCircuit } from '../client/assets/buildings/light-switch.js'
import { diningRestaurantTypes as restaurantTypes,restaurantSpecs,restaurantTables } from '../client/assets/buildings/restaurant-specs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { siteAt,siteInteractions,doorId } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { mealPlanner,workplaceStation,buildingEntry,mealDestinationProviders } from '../navigation.js'
import { jobCapacity,workplaceRoles,diningHours } from '../workplace-shifts.js'
import { requestedJobCapacity } from '../client/job-capacity.js'
import { chooseScheduledActivity,createNpcActor } from '../npc-controller.js'
import { npcActions } from '../npc-actions.js'
import { joinGround } from '../fixtures/players.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { residentSchedule,secondsAtMinute } from '../npc-schedule.js'
import { tick } from '../client/movement.js'

const counts=Object.fromEntries(restaurantTypes.map(type=>[type,1]))
const localWorld=(site,x,z)=>{
  const yaw=site.yaw??(site.turn??0)*Math.PI/2
  return [site.x+x*Math.cos(yaw)+z*Math.sin(yaw),site.z-x*Math.sin(yaw)+z*Math.cos(yaw)]
}
const seatsOf=site=>siteInteractions(site).filter(o=>['diningBooth','diningChair'].includes(o.model))
  .flatMap(o=>o.slots.map(slot=>({o,slot})))

test('four restaurants are genuine urban and rural lots, normal businesses, rendered assets and distinct addresses',()=>{
  for(const cities of [0,1]) {
    const w=generate('Meadow',{spacing:4,lakes:0,bungalows:0,cities,citySize:3,houses:20,population:30,...counts})
    assert.deepEqual(jobCapacity(w.population.jobs),{jobs:18,students:0})
    assert.deepEqual(requestedJobCapacity(w.config),{jobs:18,students:0})
    const workers=w.population.npcs.filter(n=>n.job)
    assert.equal(workers.length,18)
    for(const worker of workers) {
      const job=w.population.jobs.find(j=>j.id===worker.job.id)
      assert.deepEqual(job.hours,diningHours)
      assert.equal(worker.job.shift,undefined,'no extra relief team or jobs')
      assert.ok(worker.schedule.work.depart>=405&&worker.schedule.work.depart<=435)
      assert.ok(worker.schedule.wake<worker.schedule.work.depart)
      assert.ok(worker.schedule.work.end>=1245&&worker.schedule.work.end<=1290)
      assert.ok(worker.schedule.lunch.depart>worker.schedule.work.depart)
      assert.ok(worker.schedule.lunch.end<worker.schedule.work.end)
    }
    const scene=buildingScene(w),ids=new Set()
    for(const type of restaurantTypes) {
      const [site]=w[type],spec=restaurantSpecs[type],d=lowRiseSites[type]
      assert.equal(w[type].length,1)
      assert.equal(site.village,cities?0:undefined)
      assert.ok(site.address.includes(spec.name))
      assert.equal(scene.root.getObjectByName(d.label).count,1)
      assert.ok(scene.fixtures.some(f=>f.site===site&&f.kind==='room'))
      assert.ok(buildingCircuit(site))
      ids.add(doorId(site,0))
      for(const x of [-spec.X,spec.X])for(const z of [-spec.Z,spec.Z]) {
        const point=localWorld(site,x,z)
        assert.ok(Math.abs(ground(w.heights,...point)-site.y)<1e-6)
        assert.equal(siteAt(w,...point),site)
      }
      const entry=mealDestinationProviders.find(p=>p.key===type).entry(site)
      assert.ok(entry?.route.length)
      const seats=seatsOf(site)
      assert.equal(seats.length,restaurantTables(type).length*4)
      for(const {slot} of seats) {
        assert.ok(slot.approaches.some(([x,y,z])=>buildingEntry(site,{x,y:y+.0625,z})),type+' reachable seat')
      }
      const station=workplaceStation(site,'Cook',0)
      const onsite=mealPlanner(w)(site,station).find(v=>v.venueId===type+':0')
      assert.ok(onsite?.onsite)
      assert.equal(onsite.seats.length,seats.length)
    }
    assert.equal(ids.size,4)
  }
})

test('family servers use separate reserved bases and walk all table circuits before returning, without teleporting',()=>{
  const island=new Island()
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,familyRestaurant1:1,familyRestaurant2:1})
  joinGround(island)
  for(const type of ['familyRestaurant1','familyRestaurant2']) {
    const site=island.world[type][0],stations=[0,1,2].map(i=>workplaceStation(site,'Server',i))
    assert.ok(stations.every(Boolean))
    assert.equal(new Set(stations.map(s=>s.slot)).size,3)
    assert.equal(new Set(stations.map(s=>s.rounds[0].anchor.join(','))).size,3)
    for(const station of stations) {
      assert.equal(station.rounds.length,restaurantTables(type).length+1)
      assert.equal(station.rounds.at(-1).base,true)
      // Exercise the real action, not just route compilation.
      const actor=createNpcActor({id:'server-'+station.index,preferences:{}},station.point,[],'Meadow')
      island.npcActors.set(actor.id,actor)
      assert.ok(island.reserveWork(actor,station))
      const memory={},bindings={station,until:Infinity},seen=new Set()
      for(let i=0;i<120*180;i++) {
        const before={...actor.p}
        const result=npcActions.doWork.run({island,actor,bindings,memory,step:{station:'station',until:'until'}})
        assert.equal(result,'running')
        assert.ok(Math.hypot(actor.p.x-before.x,actor.p.z-before.z)<=walkingSpeedFor(actor)*tick+.001)
        if(actor.state==='Attending table'&&memory.phase==='ward') seen.add(memory.leg)
        if(seen.size===restaurantTables(type).length&&actor.state==='At assigned workplace') break
      }
      assert.equal(seen.size,restaurantTables(type).length)
      assert.equal(actor.state,'At assigned workplace')
      assert.ok(Math.hypot(actor.p.x-station.point.x,actor.p.z-station.point.z)<.05)
      island.releaseWork(actor);island.npcActors.delete(actor.id)
    }
  }
})

test('hospitality hours are venue-based and do not change other janitors or existing staffing',()=>{
  for(const type of ['burgerWorld',...restaurantTypes])
    for(const job of workplaceRoles[type]) assert.deepEqual(job.hours,diningHours)
  for(const type of ['pub','school','hospital','pocketPark']) {
    const job=workplaceRoles[type].find(j=>j.role==='Janitor')
    assert.equal(job.hours,undefined)
    const {work}=residentSchedule('Meadow','test',job.role,undefined,undefined,job.hours)
    assert.ok(work.depart>=465&&work.depart<=540&&work.end>=945&&work.end<=1050)
  }
  assert.equal(jobCapacity(workplaceRoles.burgerWorld).jobs,3)
  assert.equal(jobCapacity(workplaceRoles.convenienceStore).jobs,4)
})


test('a bartender can start a late commute after midnight, finishes at 02:00, then sleeps and works the next day',()=>{
  const schedule=residentSchedule('Meadow','bartender','Bartender')
  const route=[{x:0,y:0,z:0},{x:5,y:0,z:0}]
  const bindings={trip:route,homePoint:route[0],bed:{target:'home/bed',slot:'bed'},
    station:{target:'pub/counter',slot:'work',point:route[1]}}
  const make=()=>createNpcActor({id:'bartender',schedule,preferences:{}},route[0],[
    {activity:'workShift',scheduled:true,bindings},
    {activity:'sleepAtHome',scheduled:true,bindings}
  ],'Meadow')
  const actor=make()
  const at=(actor,minute)=>chooseScheduledActivity(actor,secondsAtMinute(minute)+.01)
  const late=at(actor,1440)
  assert.equal(late.option.activity,'workShift')
  assert.equal(late.bindings.untilMinute,1560)
  assert.equal(actor.scheduledDays.workShift,1)
  assert.equal(at(actor,1559),null,'no second shift before closing')
  assert.notEqual(at(make(),1560)?.option.activity,'workShift','no expired commute')
  const sleep=at(actor,schedule.bed)
  assert.equal(sleep.option.activity,'sleepAtHome')
  assert.equal(sleep.bindings.untilMinute,1440+schedule.wake)
  const next=at(actor,1440+schedule.work.depart)
  assert.equal(next.option.activity,'workShift')
  assert.equal(next.bindings.untilMinute,3000)
  assert.equal(actor.scheduledDays.workShift,2)
})
