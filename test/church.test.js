import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { siteInteractions,doorId,localPoint } from '../client/buildings.js'
import { categoryControls,settings } from '../client/settings.js'
import { requestedJobCapacity } from '../client/job-capacity.js'
import { buildingEntry,churchEntry,workplaceStation,leisurePlanner,mealDestinationProviders,leisureDestinationProviders,navigationStep } from '../navigation.js'
import { residentHomes } from '../resident-homes.js'
import { advanceNpc,chooseScheduledActivity } from '../npc-controller.js'
import { leisureRequest } from '../npc-leisure.js'
import { activityWeight } from '../npc-personality.js'
import { secondsAtMinute } from '../npc-schedule.js'
import { tick } from '../client/movement.js'
import { church,churchPlan } from '../client/assets/buildings/church.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'

const config={spacing:4,lakes:0,cities:1,citySize:5,smallHouses:14,churches:2,population:28}
const pews=site=>siteInteractions(site).filter(o=>o.model==='pew')
test('church category generates urban and rural chapels, ten accessible three-seat pews and five valid jobs',()=>{
  const w=generate('Meadow',{...config,smallHouses:10,churchesRural:1})
  assert.equal(categoryControls.churches[2],50)
  assert.throws(()=>settings({...config,churches:51}),RangeError)
  assert.equal(requestedJobCapacity(settings({...config,smallHouses:10,churchesRural:1})).jobs,15)
  assert.equal(w.churches.length,3)
  assert.equal(w.churches.filter(s=>s.village!==undefined).length,2)
  assert.ok(Math.hypot(w.churches[0].x-w.churches[1].x,w.churches[0].z-w.churches[1].z)>=45)
  assert.equal(w.population.jobs.filter(j=>j.building.startsWith('church:')).reduce((n,j)=>n+j.capacity,0),15)
  const scene=buildingScene(w)
  assert.ok(scene.root.getObjectByName('church'))
  for(const site of w.churches) {
    assert.match(site.address,/St\. Michael's Church/)
    assert.match(doorId(site,0),/^church\//)
    const rows=pews(site)
    assert.equal(rows.length,10)
    assert.equal(churchEntry(site).seats.length,30)
    for(const object of rows) {
      assert.equal(object.slots.length,3)
      for(const slot of object.slots) {
        const [x,y,z]=slot.approaches[0],route=buildingEntry(site,{x,y,z})
        assert.ok(route,object.id+'/'+slot.id)
        const p={...route[0],grounded:true}
        const doors=new Set(route.flatMap(p=>p.door===undefined?[]:[p.door]))
        for(const end of [...route.slice(1),...route.slice(0,-1).reverse()]) {
          for(let i=0;;i++) {
            assert.ok(i<1000,object.id+'/'+slot.id+' blocked')
            if(navigationStep(w,p,end,.1,doors))break
          }
        }
      }
    }
    for(const [role,count] of [['Priest',2],['Altar server',2],['Custodian',1]])for(let i=0;i<count;i++){
      const station=workplaceStation(site,role,i)
      assert.ok(station,role+'/'+i)
      if(role==='Custodian'){assert.equal(station.workPose,'sweep');assert.ok(station.rounds.length>3)}
    }
  }
})

test('church has six marked parking bays and a compact lot without shrinking the chapel',()=>{
  const lot=lowRiseSites.church
  assert.deepEqual([lot.halfWidth*2,lot.front+lot.back],[18.4,24.2])
  assert.deepEqual([churchPlan.width,churchPlan.depth],[15,18])
  const bays=church.parts.filter(p=>p.color==='asphalt'&&p.flight==='landing')
  assert.equal(bays.length,2)
  assert.ok(bays.every(p=>p.scale[0]===7.5&&p.scale[2]===4.8&&Math.abs(Math.abs(p.position[0])-5.15)<1e-6))
  assert.ok(bays.every(p=>Math.abs(p.position[2]+p.scale[2]/2-lot.front)<1e-6))
  const stripes=church.parts.filter(p=>p.flight==='paint'&&p.scale[0]===.075)
  assert.equal(stripes.length,8)
  for(const side of [-1,1]){
    const x=stripes.filter(p=>Math.sign(p.position[0])===side).map(p=>Math.abs(p.position[0])).sort((a,b)=>a-b)
    assert.equal(x.length,4)
    for(let i=0;i<x.length;i++)assert.ok(Math.abs(x[i]-(1.4+i*2.5))<1e-6)
  }
  assert.ok(church.parts.some(p=>p.color==='paving'&&p.flight==='landing'&&p.scale[0]===2.8&&p.scale[2]===4.8))
  assert.deepEqual(lot.driveways,[{x:-5.15,width:7.5},{x:5.15,width:7.5}])
})

test('urban church parking bays meet the sidewalk through a one-metre apron at both densities',()=>{
  for(const density of [25,100]) {
    const w=generate('Meadow',{...config,density,smallHouses:4})
    assert.equal(w.churches.length,2)
    for(const site of w.churches) {
      const paths=w.villages[site.village].paths.filter(p=>p.surface==='asphalt').filter(p=>{
        const q=localPoint(site,p.x,p.z)
        return Math.abs(Math.abs(q.x)-5.15)<.001&&Math.abs(q.z-15.2)<.001
      })
      assert.equal(paths.length,2)
      assert.ok(paths.every(p=>Math.abs(p.length-1)<1e-6&&p.width===7.5))
    }
  }
})

test('religious inclination changes idle visit likelihood with no church lunch destination',()=>{
  const r=religious=>({traits:{religious},preferences:{visitChurch:100,visitPark:100}})
  assert.equal(activityWeight(r(0),'visitChurch'),0)
  assert.equal(activityWeight(r(50),'visitChurch'),100)
  assert.equal(activityWeight(r(100),'visitChurch'),200)
  const count=religious=>{
    const a={id:'resident',seed:'Meadow',record:r(religious),leisureOpportunity:{activities:['visitChurch','visitPark']}}
    return Array.from({length:1000},()=>leisureRequest(a).activities[0]).filter(x=>x==='visitChurch').length
  }
  assert.equal(count(0),0)
  assert.ok(count(100)>count(50))
  assert.ok(leisureDestinationProviders.some(p=>p.kind==='church'))
  assert.ok(!mealDestinationProviders.some(p=>p.kind==='church'))
})

test('NPC visits church through worker routes, waits at a full church, then attends another and recovers comfort',async t=>{
  let now=secondsAtMinute(500)
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  island.worldTime=()=>now
  const planner=leisurePlanner(island.world,residentHomes(island.world))
  const request={activities:['visitChurch'],draw:0,exclude:[]}
  const actor=[...island.npcActors.values()].find(a=>{
    const trip=planner({residentId:a.id,...request})
    return trip&&planner({residentId:a.id,...request,from:trip.venueId,exclude:[trip.venueId]})
  })
  assert.ok(actor)
  const trip=planner({residentId:actor.id,...request})
  const job=island.pathfinding.request('leisureTrip',{residentId:actor.id,...request})
  await job.done
  assert.equal(job.state,'ready')
  assert.equal(job.result.venueId,trip.venueId)
  assert.equal(job.result.seats.length,30)
  actor.record.preferences={visitChurch:100}
  actor.record.traits.religious=100
  actor.record.schedule={wake:360,bed:1410,work:null}
  actor.homeTaskNext=Infinity;actor.inspectionNext=Infinity;actor.leisureNextCheck=0
  actor.needs.comfort=90
  actor.leisureRequest=request
  actor.leisureOpportunity=Object.assign((a,r)=>r.from?planner({residentId:a.id,...r}):job.result,{activities:['visitChurch']})
  const home={...actor.p}
  assert.equal(chooseScheduledActivity(actor,now).option.activity,'visitChurch')
  // Route already selected: fill every pew via the authoritative action API.
  const first=island.world.churches.find(s=>'church:'+s.id===trip.venueId)
  for(const o of pews(first))for(const slot of o.slots) {
    const id=joinGround(island),p=island.members.get(id).p,[x,y,z]=slot.approaches[0]
    Object.assign(p,{x,y,z,grounded:true})
    assert.ok(island.performAction(id,'sit',o.id,slot.id),o.id+'/'+slot.id)
  }
  let waiting,rerouted,attended
  // A new lot layout can put the alternative church farther away.
  // Allow the visit to complete within its existing schedule deadline.
  for(let i=0;i<120*900;i++){
    now+=tick;advanceNpc(island,actor)
    if(actor.state==='Waiting for seat')waiting??=now
    if(actor.actionState?.trip?.venueId!==trip.venueId&&actor.actionState?.trip?.venueId)rerouted??=now
    if(actor.state.startsWith('Attending ')&&actor.p.seated)attended=true
    if(actor.cycles>0)break
  }
  assert.ok(waiting,'stood and waited at the full church')
  assert.ok(rerouted>=waiting+9,'waited before selecting an alternative')
  assert.ok(attended,actor.state)
  assert.ok(actor.needs.comfort<90)
  assert.equal(actor.cycles,1)
  assert.ok(Math.hypot(actor.p.x-home.x,actor.p.z-home.z)<.03)
})
