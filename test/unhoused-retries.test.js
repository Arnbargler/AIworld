import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { advanceUnhoused,interruptUnhoused } from '../npc-unhoused.js'
import { npcActions } from '../npc-actions.js'
import { leisureRequest,rememberUnavailableVenue,unavailableVenueIds } from '../npc-leisure.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { tick } from '../client/movement.js'
import { worldPoint } from '../navigation.js'

const config={spacing:4,lakes:0,cities:1,citySize:5,smallHouses:0,smallApartments:0,mediumHouses:0,
  recreation:2,restaurants:7,homelessShelters:1,population:2}
const pose=({x,y,z})=>({x,y,z})
function fixture(t){
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  let now=0
  island.worldTime=()=>now
  const [a,b]=island.npcActors.values(),u=a.unhoused
  assert.ok(u)
  a.record.job=null;a.record.preferences={visitRestaurant:100}
  u.station=null;u.sleepAt=Infinity;u.next=0;a.needs.comfort=0
  const venues=island.unhousedDestinations.venues.filter(v=>v.activity==='visitRestaurant')
  const lantern=venues.find(v=>v.venueId.startsWith('familyRestaurant2:'))
  const other=venues.find(v=>v.venueId.startsWith('familyRestaurant1:'))
  assert.ok(lantern&&other)
  for(const site of [...island.world.familyRestaurant1,...island.world.familyRestaurant2])island.setWorkplaceClosed(site,false)
  Object.assign(a.p,lantern.point)
  const step=()=>{
    now+=tick
    const p=pose(a.p)
    advanceUnhoused(island,a,npcActions)
    if(!a.p.seated)assert.ok(Math.hypot(a.p.x-p.x,a.p.z-p.z)<=walkingSpeedFor(a)*tick+.001,'walks without teleporting')
  }
  const until=async condition=>{
    for(let i=0;i<120*120&&!condition();i++){
      step()
      if(u.job)await island.pathfinding.idle()
    }
    assert.ok(condition(),a.state)
  }
  return {island,a,b,u,lantern,other,step,until,advanceTo:t=>{now=t},now:()=>now}
}

test('a closing Lantern rejects a visitor, who remembers the failure after reopening and chooses another restaurant',async t=>{
  const {island,a,u,lantern,other,step,until,advanceTo}=fixture(t)
  island.unhousedDestinations.venues=[lantern]
  step()
  assert.equal(u.venue,lantern)
  await island.pathfinding.idle()
  assert.ok(u.job.result?.length)
  island.setWorkplaceClosed(island.world.familyRestaurant2[0],true)
  await until(()=>u.phase==='idle')
  assert.equal(a.unavailableVenues.get(lantern.venueId).reason,'closed')
  assert.ok(!a.p.seated)
  assert.ok(Math.hypot(a.p.x-lantern.point.x,a.p.z-lantern.point.z)<.001)
  island.setWorkplaceClosed(island.world.familyRestaurant2[0],false)
  island.unhousedDestinations.venues=[lantern,other]
  advanceTo(u.next+.01);step()
  assert.equal(u.venue,other,'temporarily avoids the same rejected doorway even after reopening')
  await island.pathfinding.idle()
  assert.ok(u.job.result?.length)
  await until(()=>u.phase==='resting')
  assert.ok(a.p.seated)
})

test('an already closed venue is skipped and a fully occupied venue is remembered until its cooldown expires',async t=>{
  const {island,a,b,u,lantern,other,step,until,advanceTo,now}=fixture(t)
  island.unhousedDestinations.venues=[lantern,other]
  island.setWorkplaceClosed(island.world.familyRestaurant2[0],true)
  step();assert.equal(u.venue,other)
  interruptUnhoused(island,a)
  island.setWorkplaceClosed(island.world.familyRestaurant2[0],false)
  assert.ok(island.reserveOverrideSlots(b,lantern.seats))
  // Arrival at the normal indoor seat-search anchor, with real claims.
  Object.assign(a.p,lantern.entry.at(-1))
  Object.assign(u,{phase:'venueSeat',kind:'venue',venue:lantern,seatUntil:now()+10,memory:{}})
  await until(()=>u.phase==='idle')
  assert.equal(a.unavailableVenues.get(lantern.venueId).reason,'full')
  island.releaseOverrideSlots(b)
  advanceTo(u.next+.01);step()
  assert.equal(u.venue,other)
  interruptUnhoused(island,a)
  const expiry=a.unavailableVenues.get(lantern.venueId).until
  advanceTo(expiry+.01)
  island.unhousedDestinations.venues=[lantern]
  step();assert.equal(u.venue,lantern,'the ban is temporary, not permanent')
})

test('failed trip requests exactly one short worker walk, follows it physically, then picks another activity',async t=>{
  const {island,a,u,lantern,other,step,until,advanceTo}=fixture(t)
  const start=pose(a.p)
  const job=island.pathfinding.request('unhousedTrip',{residentId:a.id,start,end:{x:1000,y:0,z:1000}})
  await island.pathfinding.idle()
  assert.equal(job.state,'ready')
  assert.equal(job.result,null)
  Object.assign(u,{phase:'planning',kind:'venue',venue:lantern,job})
  step()
  assert.equal(u.kind,'reposition')
  assert.equal(u.job.kind,'unhousedReposition')
  assert.equal(a.unavailableVenues.get(lantern.venueId).reason,'noRoute')
  assert.deepEqual(pose(a.p),start,'no movement until an actual route is followed')
  await island.pathfinding.idle()
  assert.ok(u.job.result?.length===2)
  const end=u.job.result.at(-1)
  await until(()=>u.phase==='idle')
  assert.ok(Math.hypot(a.p.x-start.x,a.p.z-start.z)>=.99)
  assert.ok(Math.hypot(a.p.x-end.x,a.p.z-end.z)<.001)
  assert.equal(island.pathfinding.kindStats('unhousedReposition').requests,1)
  island.unhousedDestinations.venues=[lantern,other]
  advanceTo(u.next+.01);step()
  assert.equal(u.venue,other)
})

test('an exhausted park route triggers one real reposition and a new destination, without waiting for a continuous blocked label',async t=>{
  const {island,a,u,other,step,until,advanceTo}=fixture(t)
  const park=island.unhousedDestinations.parks[0],site=island.world.pocketParks[0]
  assert.ok(park&&site)
  const start=pose(park.point),blocked=worldPoint(site,0,.0625,-5) // tree trunk
  Object.assign(a.p,start)
  Object.assign(u,{phase:'walking',kind:'park',park,route:[start,blocked],memory:{}})
  // A deterministic no-route result for each of the existing bounded
  // recovery searches reproduces the alternating blocked/recovering loop.
  // The actual movement and the subsequent short-walk worker are unmocked.
  const request=island.pathfinding.request.bind(island.pathfinding)
  let searches=0,firstRecovery=false
  island.pathfinding.request=(kind,data)=>{
    if(kind==='recoverRoute'){searches++;return {state:'ready',result:null}}
    return request(kind,data)
  }
  for(let i=0;i<120*30&&u.kind!=='reposition';i++){
    step()
    firstRecovery ||= a.state==='Recovering route'
  }
  assert.ok(firstRecovery,'the existing recovery runs before abandoning the trip')
  assert.equal(searches,3,'only one bounded recovery cycle')
  assert.equal(u.kind,'reposition','does not restart recovery indefinitely')
  assert.equal(u.job.kind,'unhousedReposition')
  assert.equal(a.unavailableVenues.get(park.venueId).reason,'blocked')
  assert.equal(island.routeRecoveryStats.snapshot().stuck,0)
  const before=pose(a.p)
  await island.pathfinding.idle()
  assert.ok(u.job.result?.length===2)
  const end=u.job.result.at(-1)
  await until(()=>u.phase==='idle')
  assert.ok(Math.hypot(a.p.x-before.x,a.p.z-before.z)>=.99)
  assert.ok(Math.hypot(a.p.x-end.x,a.p.z-end.z)<.001)
  assert.equal(island.pathfinding.kindStats('unhousedReposition').requests,1)
  island.unhousedDestinations.venues=[park,other]
  advanceTo(u.next+.01);step()
  assert.equal(u.venue,other)
})

test('temporary memories are personal, bounded and expire; housed leisure requests also exclude rejected venues',()=>{
  const actor={id:'a',seed:'test',record:{preferences:{visitRestaurant:100}}}
  const buddy={...actor,id:'b'}
  for(let i=0;i<20;i++)rememberUnavailableVenue(actor,'restaurant:'+i,0,'closed')
  assert.equal(actor.unavailableVenues.size,16)
  assert.deepEqual(unavailableVenueIds(buddy,1),[])
  assert.deepEqual(leisureRequest(actor,{now:1,available:['visitRestaurant']}).exclude,unavailableVenueIds(actor,1))
  assert.deepEqual(leisureRequest(actor,{now:106,available:['visitRestaurant']}).exclude,[])
})

test('an unsuccessful short walk or unavailable worker falls back to ordinary idle without recursive recovery',t=>{
  const {island,a,u,lantern,step}=fixture(t)
  Object.assign(u,{phase:'planning',kind:'reposition',job:{state:'ready',result:null}})
  const start=pose(a.p)
  step()
  assert.equal(u.phase,'idle')
  assert.equal(island.pathfinding.kindStats('unhousedReposition').requests,0)
  assert.deepEqual(pose(a.p),start)
  Object.assign(u,{phase:'planning',kind:'venue',venue:lantern,job:{state:'failed',result:null}})
  step()
  assert.equal(u.phase,'idle')
  assert.equal(island.pathfinding.kindStats('unhousedReposition').requests,0)
  assert.ok(!a.unavailableVenues?.has(lantern.venueId),'worker failure is not a venue rejection')
})
