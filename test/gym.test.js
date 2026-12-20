import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'
import { siteInteractions } from '../client/buildings.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { buildingCategories,settings } from '../client/settings.js'
import { buildingEntry,gymEntry,leisurePlanner,mealDestinationProviders,leisureDestinationProviders,navigationStep } from '../navigation.js'
import { residentHomes } from '../resident-homes.js'
import { chooseScheduledActivity,advanceNpc } from '../npc-controller.js'
import { secondsAtMinute } from '../npc-schedule.js'
import { tick } from '../client/movement.js'
import { createNpcModel } from '../client/npcs.js'

const config={spacing:4,lakes:0,cities:1,citySize:3,smallHouses:12,recreation:4,population:24}
const workoutSlots=site=>siteInteractions(site).flatMap(o=>o.slots.filter(s=>s.exercise).map(s=>({object:o,slot:s})))

test('Recreation mixes the gym and pocket park in urban and rural lots; retired park design is absent',()=>{
  const world=generate('Meadow',{...config,recreationRural:4,population:0})
  assert.deepEqual(buildingCategories.recreation.models,['pocketParks','gyms'])
  assert.ok(!Object.hasOwn(buildingCategories,'mediumParks'))
  assert.ok(!Object.hasOwn(lowRiseDesigns,'townSquare'))
  assert.ok(!Object.hasOwn(world,'townSquares'))
  for(const list of [world.gyms,world.pocketParks]) {
    assert.equal(list.filter(p=>p.village!==undefined).length,2)
    assert.equal(list.filter(p=>p.village===undefined).length,2)
  }
  assert.ok(!Object.hasOwn(settings({mediumParks:20}),'mediumParks'))
  assert.equal(world.population.jobs.length,12)
  assert.equal(world.population.jobs.reduce((n,j)=>n+j.capacity,0),20)
  const scene=buildingScene(world)
  assert.equal(scene.root.getObjectByName('gym').count,world.gyms.length)
  for(const site of world.gyms) {
    assert.match(site.address,/Deco Fitness/)
    const stations=workoutSlots(site)
    assert.equal(stations.length,12)
    assert.equal(gymEntry(site).seats.length,12)
    for(const {object,slot} of stations) {
      const [x,y,z]=slot.approaches[0],route=buildingEntry(site,{x,y,z})
      assert.ok(route,object.id)
      const p={...route[0],grounded:true}
      const doors=new Set(route.flatMap(p=>p.door===undefined?[]:[p.door]))
      for(const end of [...route.slice(1),...route.slice(0,-1).reverse()]) {
        for(let i=0;;i++) {
          assert.ok(i<1000,object.id+' blocked')
          if(navigationStep(world,p,end,.1,doors)) break
        }
      }
    }
  }
})

test('each workout is aimable and exclusively reserved through the shared action API',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,gyms:1,bungalows:0,population:0})
  const site=island.world.gyms[0],a=joinGround(island),b=joinGround(island)
  for(const {object,slot} of workoutSlots(site)) {
    const at=([x,y,z])=>{
      const [ax,ay,az]=slot.anchor,p={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true}
      for(let i=0;i<10;i++)p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
      return p
    }
    const point=slot.approaches.find(point=>aimedInteraction(island.world,at(point),island.openDoors)?.object.id===object.id)
    assert.ok(point,object.id)
    Object.assign(island.members.get(a).p,at(point))
    Object.assign(island.members.get(b).p,at(point))
    assert.ok(island.performAction(a,'exercise',object.id,slot.id),object.id)
    assert.equal(island.members.get(a).p.seated.exercise,slot.exercise)
    assert.equal(island.snapshot().players.find(p=>p.id===a).seated.exercise,slot.exercise)
    assert.equal(island.performAction(b,'exercise',object.id,slot.id),false)
    assert.ok(island.performAction(a,'standUp'))
    assert.ok(island.performAction(b,'exercise',object.id,slot.id))
    assert.ok(island.performAction(b,'standUp'))
  }
})

test('gym workout is a worker-planned idle leisure visit, never lunch, and the resident returns home',async t=>{
  let now=secondsAtMinute(500)
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  island.worldTime=()=>now
  assert.ok(!mealDestinationProviders.some(p=>p.kind==='gym'))
  assert.ok(mealDestinationProviders.some(p=>p.kind==='park'))
  assert.ok(leisureDestinationProviders.some(p=>p.kind==='gym'))
  const residents=residentHomes(island.world),plan=leisurePlanner(island.world,residents)
  const actors=[...island.npcActors.values()]
  const actor=actors.find(a=>plan({residentId:a.id,activities:['visitGym'],draw:0}))
  assert.ok(actor)
  assert.ok(actor.leisureOpportunity.activities.includes('visitGym'))
  const request={activities:['visitGym'],draw:0,exclude:[]}
  const trip=plan({residentId:actor.id,...request}),job=island.pathfinding.request('leisureTrip',{residentId:actor.id,...request})
  await job.done
  assert.equal(job.state,'ready')
  assert.equal(job.result.venueId,trip.venueId)
  assert.equal(job.result.seats.length,12)
  actor.record.preferences={visitGym:100}
  actor.record.schedule={wake:360,bed:1410,work:null}
  actor.inspectNextCheck=Infinity
  actor.leisureNextCheck=0
  // Use the worker's result for this accelerated deterministic simulation.
  actor.leisureOpportunity=Object.assign(()=>job.result,{activities:['visitGym']})
  const home={...actor.p}
  assert.equal(chooseScheduledActivity(actor,now).option.activity,'visitGym')
  let exercised=false
  for(let i=0;i<120*400;i++) {
    now+=tick;advanceNpc(island,actor)
    if(actor.p.seated?.exercise) exercised=true
    if(actor.cycles>0) break
  }
  assert.ok(exercised,actor.state)
  assert.equal(actor.cycles,1,actor.state)
  assert.equal(actor.state,'At home')
  assert.ok(!actor.seat&&!actor.p.seated)
  assert.ok(Math.hypot(actor.p.x-home.x,actor.p.z-home.z)<1e-5)
})

test('all five equipment poses animate the existing joints and reset on exit',()=>{
  const model=createNpcModel('male1'),p={x:0,y:0,z:0,yaw:0,pitch:0}
  for(const [exercise,stance,height] of [['treadmill','standing',.14],['exerciseBike','seated',.76],['weightBench','seated',.43],['squatRack','standing',0],['exerciseMat','standing',0]]) {
    const pose={...p,seated:{exercise,stance,height,yaw:0}}
    const joints=()=>{model.root.updateMatrixWorld();return model.joints.flatMap(j=>j.matrixWorld.elements)}
    model.pose(pose,false,()=>0,0)
    const before=joints()
    model.pose(pose,false,()=>0,.64)
    assert.notDeepEqual(joints(),before,exercise)
    assert.ok(joints().every(Number.isFinite))
    model.pose(p,false,()=>0,0)
    assert.ok(Math.abs(new T.Box3().setFromObject(model.root).min.y)<.001)
  }
})
