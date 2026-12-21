import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { NearbyResidents,residentRefreshTicks } from '../npc-nearby.js'
import { createNpcActor } from '../npc-controller.js'
import { walkPoint,npcActions } from '../npc-actions.js'
import { pedestrianSteering,maxSideStep } from '../npc-avoidance.js'
import { worldPoint } from '../navigation.js'
import { doorId,localPoint,siteBlocked } from '../client/buildings.js'
import { tick } from '../client/movement.js'

const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
function person(id,p,extra={}) {
  return createNpcActor({id,species:'human',...extra},p,[],'Meadow')
}
function flat(t,config={}) {
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,population:0,trees:0,rocks:0,...config})
  t.after(()=>island.close())
  return island
}
function register(island,...people) {
  island.npcActors=new Map(people.map(a=>[a.id,a]))
}

test('encounter grid uses live human neighbours on the same floor, across cell boundaries, at 10 Hz',()=>{
  const grid=new NearbyResidents(),a=person('a',{x:1.95,y:2,z:1.95})
  const near=person('near',{x:2.1,y:2.1,z:2.1})
  const upper=person('upper',{x:2,y:5.4,z:2})
  const sleeper=person('bed',{x:2,y:2,z:2});sleeper.p.lying={}
  const passenger=person('passenger',{x:2,y:2,z:2});passenger.p.vehicleId=1
  const animal=person('cat',{x:2,y:2,z:2},{species:'cat'})
  const far=person('far',{x:4,y:2,z:2})
  const seated=person('seated',{x:1.3,y:2,z:2});seated.p.seated={}
  const distant=Array.from({length:992},(_,i)=>person('distant'+i,{x:20+i%80*3,y:2,z:20+Math.floor(i/80)*3}))
  const map=new Map([a,near,upper,sleeper,passenger,animal,far,seated,...distant].map(b=>[b.id,b]))
  grid.advance(map)
  assert.deepEqual(new Set(grid.query(a)),new Set([near,seated]))
  assert.ok(grid.cells.size>900)
  near.p.x+=1.3
  assert.deepEqual(grid.query(a),[seated],'query checks live coordinates, not the old bucket position')
  for(let i=1;i<residentRefreshTicks;i++)grid.advance(map)
  assert.equal(grid.revision,1)
  grid.advance(map)
  assert.equal(grid.revision,2)
  // Future social callers may use a wider encounter radius and inspect
  // returned actor records. No conversation is automatically initiated.
  assert.ok(grid.query(a,3).includes(far))
})

test('head-on walkers prefer opposite sides, preserve every route waypoint and finish at exact destinations',t=>{
  const island=flat(t),p=island.world.spawn
  const start={...p,x:p.x-2},end={...p,x:p.x+2}
  const actors=[person('a',start),person('b',end)]
  register(island,...actors)
  const trip=[start,end],original=JSON.stringify(trip),memories=[{},{}],done=[false,false]
  let separation=Infinity,detour=0
  for(let n=0;n<500&&!done.every(Boolean);n++) {
    island.nearbyResidents.advance(island.npcActors)
    for(const [j,a] of actors.entries()) {
      if(done[j])continue
      const old={...a.p},result=npcActions.walkRoute.run({island,actor:a,
        step:{route:'trip',direction:j===0?1:-1},bindings:{trip},memory:memories[j]})
      assert.notEqual(result,'failed')
      assert.ok(dist(old,a.p)<=a.walkingSpeed*tick+1e-8,'normal speed limit')
      done[j]=result==='done'
      detour=Math.max(detour,Math.abs(a.p.z-start.z))
    }
    separation=Math.min(separation,dist(actors[0].p,actors[1].p))
  }
  assert.ok(done.every(Boolean),'no deadlock')
  assert.ok(separation>=.5,'head-on spacing '+separation)
  assert.ok(detour>.2&&detour<=maxSideStep+.01)
  assert.equal(dist(actors[0].p,end),0)
  assert.equal(dist(actors[1].p,start),0)
  assert.equal(JSON.stringify(trip),original,'route remains unchanged')
})

test('a stationary resident is not pushed and the moving resident skirts around them',t=>{
  const island=flat(t),p=island.world.spawn
  const start={...p,x:p.x-2},end={...p,x:p.x+2}
  const walking=person('walker',start),standing=person('standing',p)
  register(island,walking,standing)
  const pose={...standing.p}
  let result,min=Infinity
  for(let n=0;n<500;n++) {
    island.nearbyResidents.advance(island.npcActors)
    result=walkPoint(island,walking,end,1,{from:start})
    min=Math.min(min,dist(walking.p,standing.p))
    if(result==='reached')break
  }
  assert.equal(result,'reached')
  assert.ok(min>=.5,'stationary obstacle spacing '+min)
  assert.equal(dist(walking.p,end),0)
  assert.deepEqual(standing.p,pose)
})

test('an annotated doorway stays on its validated centreline even if occupied, and reaches the exact approach',t=>{
  const island=flat(t,{bungalows:1}),site=island.world.bungalows[0]
  const id=doorId(site,0),start=worldPoint(site,0,0,6.85)
  const end={...worldPoint(site,0,.0625,5.15),door:id}
  const actor=person('walker',start),other=person('other',worldPoint(site,0,.0625,5.7))
  register(island,actor,other)
  island.openDoors.add(id)
  const memory={},trip=[start,end]
  let result
  for(let n=0;n<250;n++) {
    island.nearbyResidents.advance(island.npcActors)
    result=npcActions.walkRoute.run({island,actor,step:{route:'trip',direction:1},bindings:{trip},memory})
    const q=localPoint(site,actor.p.x,actor.p.z)
    assert.ok(Math.abs(q.x)<1e-6,'no lateral move through doorway')
    assert.ok(!siteBlocked(site,q.x,q.z,actor.p.y-site.y,island.openDoors))
    if(result==='done')break
  }
  assert.equal(result,'done')
  assert.equal(dist(actor.p,end),0)
})

test('apartments on different levels, interaction approaches, and human players are not steered',t=>{
  const island=flat(t),p=island.world.spawn,end={...p,x:p.x+2}
  const actor=person('a',p),upper=person('upper',{...p,x:p.x+.7,y:p.y+3.4})
  register(island,actor,upper)
  island.nearbyResidents.advance(island.npcActors)
  assert.equal(pedestrianSteering(island,actor,end),null)
  upper.p.y=p.y
  island.nearbyResidents.refresh(island.npcActors.values())
  assert.equal(pedestrianSteering(island,actor,{...p,x:p.x+.35}),null,'exact interaction approach')
  assert.equal(pedestrianSteering(island,actor,end,{direct:true}),null,'stairs and doors')
  assert.equal(pedestrianSteering(island,{p},end),null,'manual player work unchanged')
})
