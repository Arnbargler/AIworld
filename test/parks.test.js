import { restaurantTypes } from '../client/assets/buildings/restaurant-specs.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { generate } from '../world.js'
import { parkEntry,worldPoint,navigationStep,mealPlanner,workplaceStation } from '../navigation.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { siteInteractions } from '../client/buildings.js'
import { ground } from '../client/ground.js'
import { chooseScheduledActivity,advanceNpc } from '../npc-controller.js'
import { secondsAtMinute } from '../npc-schedule.js'
import { npcActions } from '../npc-actions.js'
import { advanceNeeds } from '../npc-needs.js'
import { tick } from '../client/movement.js'

test('both park categories generate urban and rural lots with real seats, level floors and no glazing or jobs',()=>{
  const world=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallParks:1,mediumParks:1,
    smallParksRural:1,mediumParksRural:1,population:0})
  const scene=buildingScene(world)
  for(const [key,type,label,n] of [['pocketParks','pocketPark','pocket-park',12],['townSquares','townSquare','town-square',24]]) {
    assert.equal(world[key].length,2)
    assert.ok(world[key].some(p=>p.village===undefined)&&world[key].some(p=>p.village!==undefined))
    assert.equal(scene.root.getObjectByName(label).count,2)
    for(const site of world[key]) {
      assert.ok(site.address.includes(type==='pocketPark'?'Pocket Park':'Town Square'))
      const {plan}=lowRiseDesigns[type],objects=siteInteractions(site)
      assert.equal(objects.flatMap(o=>o.slots).length,n)
      for(const x of [-plan.width/2,plan.width/2]) for(const z of [-plan.depth/2,plan.depth/2]) {
        const p=worldPoint(site,x,0,z)
        assert.ok(Math.abs(ground(world.heights,p.x,p.z)-site.y)<.001)
      }
      // Validate every path (including rotated rural/urban sites), not just
      // the first bench: actual navigation in both directions.
      for(let i=0;i<n;i++) {
        const entry=parkEntry(site,i)
        assert.ok(entry)
        const p={...entry.route[0],grounded:true}
        for(const end of [...entry.route.slice(1),...entry.route.slice(0,-1).reverse()]) {
          for(let step=0;;step++) {
            assert.ok(step<1000,'park route blocked')
            if(navigationStep(world,p,end,.1,new Set())) break
          }
        }
      }
    }
  }
  assert.ok(!scene.root.getObjectByName('windows'))
  assert.equal(world.population.jobs.length,0)
})

test('resident chooses a park in free time, walks there, sits, reduces comfort need and returns to assigned home',async t=>{
  let now=secondsAtMinute(500)
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:8,smallParks:2,mediumParks:1,population:16})
  t.after(()=>island.close())
  island.worldTime=()=>now
  const request={activities:['visitPark'],draw:0,exclude:[]}
  for(const a of island.npcActors.values()) {
    a.leisureRequest=request
    a.leisureOpportunity(a,request)
  }
  await island.pathfinding.idle()
  const actor=[...island.npcActors.values()].find(a=>{
    a.needs.comfort=90;a.leisureNextCheck=0
    const selected=chooseScheduledActivity(a,now)
    if(selected?.option.activity==='visitPark') {
      a.leisureOpportunity=Object.assign(()=>selected.bindings.visit,{activities:['visitPark']})
      return true
    }
  })
  assert.ok(actor,'reachable park opportunity')
  actor.leisureNextCheck=0
  const home={...actor.p}
  let sat=false,rested=false
  for(let i=0;i<120*400;i++) {
    now+=tick
    advanceNpc(island,actor)
    if(actor.p.seated?.target?.match(/^(pocketPark|townSquare)\//)) sat=true
    if(actor.needs.comfort<90) rested=true
    if(actor.cycles>0) break
  }
  assert.ok(sat,actor.state)
  assert.ok(rested)
  assert.equal(actor.cycles,1,actor.state)
  assert.equal(actor.state,'At home')
  assert.ok(Math.hypot(actor.p.x-home.x,actor.p.z-home.z)<1e-5)
  assert.ok(actor.leisureNextCheck>500)
})

test('park meals use real work-to-park round trips and relax is idempotent, including standing visitors',()=>{
  const world=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:8,restaurants:4,smallParks:2,mediumParks:1,population:16})
  const meals=mealPlanner(world)
  const destination=[...world.pubs,...world.burgerWorlds,...restaurantTypes.flatMap(type=>world[type])].flatMap(work=>{
    const station=workplaceStation(work,work.type==='pub'?'Bartender':'Cook',0)
    return station?meals(work,station):[]
  }).find(d=>d.kind==='park')
  assert.ok(destination)
  assert.ok(destination.seats.length>=8)
  assert.ok(destination.route.some(p=>p.door))
  for(const seated of [true,false]) {
    let now=secondsAtMinute(500)
    const actor={p:{seated},needs:{hunger:50,comfort:90}}
    advanceNeeds(actor,60)
    assert.equal(actor.needs.comfort,95)
    const context={island:{worldTime:()=>now},actor,step:{until:'until'},bindings:{until:515},memory:{}}
    assert.equal(npcActions.relax.run(context),'running')
    now=secondsAtMinute(515)
    assert.equal(npcActions.relax.run(context),'done')
    assert.equal(actor.needs.comfort,seated?50:70)
    assert.equal(npcActions.relax.run(context),'done')
    assert.equal(actor.needs.comfort,seated?50:70)
  }
})

test('park fallback respects work, sleep, medical overrides, and the next obligation',()=>{
  const route=[{x:0,y:0,z:0},{x:5,y:0,z:0}]
  const slot={target:'home/bed',slot:'bed'},park={route,homeRoute:route,homeLength:5,activity:'visitPark',kind:'park',seat:{target:'park/bench',slot:'seat-1'},seats:[],address:'Pocket Park',length:5}
  const make=()=>({
    id:'test',seed:'Meadow',record:{preferences:{goForWalk:100,visitPark:50},schedule:{wake:400,bed:1320,work:{depart:600,end:1000},walk:{depart:500,end:580}}},
    p:{...route[0],grounded:true},needs:{comfort:90},scheduledDays:{},leisureNextCheck:0,
    opportunities:[{activity:'goForWalk',scheduled:true,bindings:{homePoint:route[0],trip:route}},
      {activity:'sleepAtHome',scheduled:true,bindings:{homePoint:route[0],bed:slot}},
      {activity:'workShift',scheduled:true,bindings:{homePoint:route[0],trip:route,station:{target:'job',slot:'desk',point:route[1]}}}],
    leisureOpportunity:Object.assign(()=>park,{activities:['visitPark']})
  })
  assert.equal(chooseScheduledActivity(make(),secondsAtMinute(450)).option.activity,'visitPark')
  const ordinary=make();ordinary.needs.comfort=0
  assert.equal(chooseScheduledActivity(ordinary,secondsAtMinute(500)).option.activity,'goForWalk')
  assert.equal(chooseScheduledActivity(make(),secondsAtMinute(600)).option.activity,'workShift')
  assert.equal(chooseScheduledActivity(make(),secondsAtMinute(1330)).option.activity,'sleepAtHome')
  const late=make();late.leisureOpportunity=Object.assign(()=>({...park,length:200,homeLength:200}),{activities:['visitPark']})
  assert.equal(chooseScheduledActivity(late,secondsAtMinute(590)),null)
  const admitted=make();admitted.override={kind:'hospital'}
  assert.equal(chooseScheduledActivity(admitted,secondsAtMinute(450)),null)
})

test('an ordinary worker takes a real park lunch and returns to its held work approach',async()=>{
  const {beginLunch,runLunch}=await import('../npc-lunch.js')
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:8,restaurants:4,smallParks:2,mediumParks:1,population:16})
  const worker=[...island.npcActors.values()].find(a=>a.opportunities[0].bindings.meals?.some(m=>m.kind==='park'))
  assert.ok(worker)
  const {station,meals}=worker.opportunities[0].bindings,park=meals.find(m=>m.kind==='park')
  const {work,lunch}=worker.record.schedule
  let now=secondsAtMinute(lunch.depart)
  island.worldTime=()=>now
  Object.assign(worker.p,station.point,{grounded:true,supportY:station.point.y})
  assert.ok(island.reserveWork(worker,station))
  worker.needs.hunger=worker.needs.comfort=90
  const context={island,actor:worker,bindings:{meals:[park]},memory:{lunchWindow:lunch}}
  assert.ok(beginLunch(context,work.end,lunch.depart))
  assert.equal(worker.lunch.destination,park.address)
  assert.ok(worker.work.away)
  let sat=false,finished=false
  for(let i=0;i<120*500;i++) {
    now+=tick
    const result=runLunch(context,npcActions)
    if(worker.p.seated?.target.startsWith(park.seat.target.split('/').slice(0,2).join('/')+'/')) sat=true
    if(result==='done') {finished=true;break}
    assert.notEqual(result,'failed')
  }
  assert.ok(sat)
  assert.ok(finished,worker.state)
  assert.ok(worker.needs.hunger<90&&worker.needs.comfort<90)
  assert.ok(Math.hypot(worker.p.x-station.point.x,worker.p.z-station.point.z)<1e-5)
  assert.equal(worker.work.target,station.target)
})
