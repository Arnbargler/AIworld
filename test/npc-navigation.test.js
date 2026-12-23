import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { buildingSites } from '../addresses.js'
import { gridRoute,planNearbySeat,leisurePlanner } from '../navigation.js'
import { walkingSpeedFor } from '../npc-mobility.js'
import { residentHomes } from '../resident-homes.js'
import { secondsAtMinute } from '../npc-schedule.js'
import { tick } from '../client/movement.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { siteAt,siteBlocked,localPoint,siteInteractions } from '../client/buildings.js'

const village={spacing:4,lakes:0,cities:1,citySize:2,apartments1:1,pubs:1,bungalows:2}
const rural={spacing:4,lakes:0,apartments1:1,pubs:1,bungalows:0}
// Simulate real elapsed time alongside the authoritative fixed movement ticks.
function clockIsland() {
  let now=0
  const island=new Island(()=>now)
  const advance=island.advance.bind(island)
  island.advance=()=>{now+=tick*1000;advance()}
  return island
}
const demoActor=island=>island.testActor??island.npcActors.get(island.world.npcFocus?.id)??null
// The old Unit 502 selection is useful as a *test fixture* for five floors
// of stairs. Production generation never selects the resident for a pub.
function pubFixture(island) {
  const residents=residentHomes(island.world)
  const resident=residents.find(r=>r.home.unit===502)
  const actor=island.npcActors.get(resident.record.id)
  const plan=leisurePlanner(island.world,residents)
  const trip=plan({residentId:actor.id,activities:['visitPub'],draw:0})
  assert.ok(trip)
  island.testActor=actor
  island.testTrip=trip
  island.clockElapsed=(secondsAtMinute(1000)-3000)*1000
  for(const a of island.npcActors.values()) a.leisureOpportunity=undefined
  actor.leisureOpportunity=Object.assign((a,request)=>plan({residentId:a.id,...request}),{activities:['visitPub']})
  actor.leisureNextCheck=0
  actor.record.preferences={visitPub:100}
  // Keep these synchronous movement tests independent of worker scheduling.
  actor.record.schedule={wake:360,bed:1410,work:null}
  return {actor,plan:{...trip,homeAddress:resident.home.address,homeId:resident.home.id,id:actor.id}}
}
const npcState=island=>island.snapshot().npcs.find(n=>n.id===demoActor(island).id)

test('every generated building has a unique repeatable address and unit addresses match residence IDs',()=>{
  const a=generate('Meadow',village),b=generate('Meadow',village)
  const addresses=w=>[...buildingSites(w)].map(({site})=>site.address)
  assert.deepEqual(addresses(a),addresses(b))
  assert.equal(new Set(addresses(a)).size,addresses(a).length)
  const block=a.apartments[0],home=a.population.residences.find(h=>h.id==='apartments1:0:502')
  assert.equal(home.address,block.address+' · Unit 502')
  assert.match(block.address,/City \d+ · Apartments 1 #\d+/)
})

test('A* walks around a partition without cutting the corner and rejects an impossible route',()=>{
  const check=([x,z])=>x>=1.6&&x<=2.4&&z<1.2?null:0
  const route=gridRoute([0,0],[4,0],{bounds:[-.5,-.5,4.5,2],spacing:.35,check})
  assert.ok(route?.some(p=>p[1]>=1.2))
  for(let i=1;i<route.length;i++) for(let j=0;j<=100;j++) {
    const a=route[i-1],b=route[i],t=j/100
    assert.notEqual(check([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]),null)
  }
  assert.equal(gridRoute([0,0],[4,0],{bounds:[-.5,-.5,4.5,2],spacing:.35,check:([x])=>x>=1.6&&x<=2.4?null:0}),undefined)
})

for(const [name,config] of [['rotated village',village],['rural terrain',rural]]) test('NPC completes a full apartment ↔ pub trip on '+name,()=>{
  const island=clockIsland()
  island.build('Meadow',config)
  const {plan,actor}=pubFixture(island)
  assert.ok(plan&&actor)
  assert.match(plan.homeAddress,/Unit 502$/)
  assert.ok(plan.route.filter(p=>p.stair).length>=80)
  assert.deepEqual(new Set(plan.route.filter(p=>p.door!==undefined).map(p=>p.door)),new Set(['a0:10','a0:0','pub/0:0']))
  assert.equal(island.world.population.npcs.filter(n=>n.home?.id===plan.homeId).length,1)
  assert.equal(island.world.population.npcs.find(n=>n.id===plan.id).home.id,plan.homeId)
  const serialized=island.json
  assert.ok(JSON.parse(serialized).npcFocus.route.length>1)
  // No user present: the resident pauses just like the shared clock.
  const initial={...actor.p}
  for(let i=0;i<20;i++) island.advance()
  assert.deepEqual(actor.p,initial)
  joinGround(island)
  let seatedTicks=0,everSeated=false,lateJoined=false,minY=Infinity
  const doors=new Set()
  // A new town layout can legitimately produce a longer commute. Keep
  // the bounded completion check proportional to the actual round trip,
  // plus time for the seated visit, doors and staircase movement.
  const tripBudget=Math.max(300,Math.ceil((plan.length+plan.homeLength)/walkingSpeedFor(actor)+120))
  for(let i=0;i<120*tripBudget&&!actor.cycles;i++) {
    const previous={...actor.p}
    island.advance()
    for(const d of island.openDoors) doors.add(d)
    const p=actor.p
    minY=Math.min(minY,p.y)
    if(p.seated) {seatedTicks++;everSeated=true}
    if(!p.seated&&!previous.seated&&!p.lying&&!previous.lying) {
      assert.ok(Math.hypot(p.x-previous.x,p.z-previous.z)<=walkingSpeedFor(actor)*tick*(120/island.npcHz)+1e-7)
      assert.ok(Math.abs(p.y-previous.y)<=.45+1e-7)
      if(i%17===0) {
        const site=siteAt(island.world,p.x,p.z)
        if(site) {
          const q=localPoint(site,p.x,p.z)
          assert.ok(!siteBlocked(site,q.x,q.z,p.y-site.y,island.openDoors),actor.state+' '+actor.index)
        }
      }
    }
    if(p.seated&&!lateJoined) {
      const before=npcState(island)
      joinGround(island)
      assert.deepEqual(npcState(island),before)
      const player=[...island.members.keys()].at(-1),member=island.members.get(player)
      const booth=siteInteractions(island.world.pubs[0]).find(o=>o.id===p.seated.target)
      const slot=booth.slots.find(s=>s.id===p.seated.slot)
      const [x,y,z]=slot.approaches[0]
      Object.assign(member.p,{x,y,z,grounded:true})
      assert.equal(island.performAction(player,'sit',booth.id,slot.id),false,'NPC reserves the actual seat')
      lateJoined=true
    }
  }
  assert.ok(everSeated)
  assert.ok(seatedTicks>0)
  assert.ok(island.worldTime()<secondsAtMinute(actor.record.schedule.bed),'visit ends before bedtime')
  assert.equal(actor.cycles,1,actor.state+' at '+actor.index)
  assert.equal(actor.state,'At home')
  assert.ok(minY<initial.y-10)
  assert.ok(Math.hypot(actor.p.x-initial.x,actor.p.y-initial.y,actor.p.z-initial.z)<.03)
  assert.ok(['a0:10','a0:0','pub/0:0'].every(id=>doors.has(id)))
  assert.ok(!island.openDoors.has('a0:10'))
  assert.equal(island.json,serialized)
  assert.ok(!('route' in npcState(island)),'route only sent in world payload')
})

test('a player can sit opposite the pub NPC without breaking shared snapshots',()=>{
  const island=clockIsland()
  island.build('Meadow',village)
  const {plan,actor}=pubFixture(island)
  const id=joinGround(island),p=island.members.get(id).p
  for(let i=0;i<120*300&&!actor.p.seated;i++) island.advance()
  assert.ok(actor.p.seated)
  const booth=siteInteractions(island.world.pubs[0]).find(o=>o.id===plan.seat.target)
  const occupied=booth.slots.find(s=>s.id===plan.seat.slot)
  const opposite=booth.slots.find(s=>s.facing[0]*occupied.facing[0]+s.facing[2]*occupied.facing[2]<-.99)
  assert.ok(opposite)
  for(const [x,y,z] of opposite.approaches) {
    const [ax,ay,az]=opposite.anchor
    Object.assign(p,{x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true})
    for(let k=0;k<10;k++)
      p.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-p.pitch)))
    const hit=aimedInteraction(island.world,p,island.openDoors)
    if(hit?.object.id!==booth.id||hit.slot.id!==opposite.id) continue
    island.command(id,{type:'action',revision:island.revision,action:'sit',target:booth.id,slot:opposite.id})
    if(p.seated) break
  }
  assert.equal(p.seated?.slot,opposite.id)
  const broadcast=()=>JSON.parse(JSON.stringify(island.snapshot()))
  const checkPlayer=state=>{
    const seated=state.players.find(player=>player.id===id)
    assert.equal(seated.seated.slot,opposite.id)
    assert.equal(seated.seated.target,booth.id)
    assert.equal(seated.door,undefined)
    assert.equal(seated.fixture,undefined)
    assert.equal(seated.boardAs,null)
  }
  let state=broadcast()
  checkPlayer(state)
  assert.equal(state.npcs.find(n=>n.id===actor.id).seated.slot,occupied.id)
  const guest=joinGround(island)
  state=broadcast()
  checkPlayer(state)
  assert.ok(state.players.some(player=>player.id===guest))
  assert.equal(state.npcs.find(n=>n.id===actor.id).seated.slot,occupied.id)
  for(let i=0;i<120*300&&!actor.cycles;i++) {
    island.advance()
    if(i%4===0) checkPlayer(broadcast())
  }
  assert.equal(actor.cycles,1)
  state=broadcast()
  checkPlayer(state)
  assert.equal(state.npcs.find(n=>n.id===actor.id).seated,undefined)
  island.command(id,{type:'action',revision:island.revision,action:'standUp'})
  assert.equal(broadcast().players.find(player=>player.id===id).seated,undefined)
})


// Seat a real connected player at the authored approach through the same
// authoritative action executor the NPC uses (no direct seat mutation).
function takeSeat(island,object,slot,id=joinGround(island)) {
  const p=island.members.get(id).p
  const [x,y,z]=slot.approaches[0]
  Object.assign(p,{x,y,z,grounded:true})
  assert.ok(island.performAction(id,'sit',object.id,slot.id),object.id+'/'+slot.id)
  return id
}
function advanceUntil(island,predicate,maxTicks=120*300) {
  for(let i=0;i<maxTicks;i++) {
    if(predicate()) return
    const actor=demoActor(island),p=actor.p,previous={...p}
    island.advance()
    if(!p.seated&&!previous.seated&&!p.lying&&!previous.lying) {
      assert.ok(Math.hypot(p.x-previous.x,p.z-previous.z)<=walkingSpeedFor(actor)*tick*(120/island.npcHz)+1e-7)
      if(i%7===0) {
        const site=siteAt(island.world,p.x,p.z)
        if(site) {
          const q=localPoint(site,p.x,p.z)
          assert.ok(!siteBlocked(site,q.x,q.z,p.y-site.y,island.openDoors),actor.state)
        }
      }
    }
  }
  assert.fail('Timed out: '+demoActor(island).state)
}
for(const [name,config] of [['rotated village',village],['rural terrain',rural]]) test('occupied arrival-anchor pub slot selects another valid free seat on '+name,()=>{
  const island=clockIsland()
  island.build('Meadow',config)
  const {actor,plan}=pubFixture(island)
  joinGround(island)
  const booth=siteInteractions(island.world.pubs[0]).find(o=>o.id===plan.seat.target)
  const occupied=booth.slots.find(s=>s.id===plan.seat.slot)
  const player=takeSeat(island,booth,occupied)
  advanceUntil(island,()=>!!actor.p.seated)
  assert.ok(plan.seats.some(s=>s.target===actor.p.seated.target&&s.slot===actor.p.seated.slot))
  assert.notEqual(actor.p.seated.target+'/'+actor.p.seated.slot,booth.id+'/'+occupied.id)
  assert.equal(island.members.get(player).p.seated.slot,occupied.id)
  assert.equal(npcState(island).seated.slot,actor.p.seated.slot)
  advanceUntil(island,()=>actor.cycles===1)
  assert.equal(island.members.get(player).p.seated.slot,occupied.id)
  assert.ok(!island.openDoors.has('a0:10'))
})

test('NPC waits at a full pub, reselects a stolen alternative and walks safely back home',()=>{
  const island=clockIsland()
  island.build('Meadow',village)
  const {actor,plan}=pubFixture(island)
  joinGround(island)
  const booths=siteInteractions(island.world.pubs[0]).filter(o=>o.model==='diningBooth')
  const players=booths.flatMap(booth=>booth.slots.map(slot=>({booth,slot,id:takeSeat(island,booth,slot)})))
  advanceUntil(island,()=>actor.state==='Waiting for seat')
  assert.equal(actor.p.seated,undefined)
  const [first,second]=players.filter(({booth})=>booth.id!==plan.seat.target)
  for(let i=0;i<120*2;i++) island.advance()
  assert.equal(actor.state,'Waiting for seat')
  assert.equal(actor.actionState.action.detour,null)
  // Release two seats, then occupy the one he initially selects while he walks there.
  for(const seat of [first,second]) assert.ok(island.standUp(island.members.get(seat.id)))
  advanceUntil(island,()=>actor.state==='Walking to another seat',120*5)
  const chosen=[first,second].find(s=>s.slot.id===actor.actionState.action.detour.seat.slot)
  assert.ok(chosen)
  const other=chosen===first?second:first
  assert.ok(npcState(island).next)
  takeSeat(island,chosen.booth,chosen.slot,chosen.id)
  advanceUntil(island,()=>!!actor.p.seated,120*20)
  assert.equal(actor.p.seated.target,other.booth.id)
  assert.equal(actor.p.seated.slot,other.slot.id)
  assert.equal(island.members.get(chosen.id).p.seated.slot,chosen.slot.id)
  advanceUntil(island,()=>actor.state==='Returning to route'&&!!actor.next,120*180)
  assert.ok(npcState(island).next)
  advanceUntil(island,()=>actor.cycles===1)
  assert.equal(actor.p.seated,null)
  assert.ok(!island.openDoors.has('a0:10'))
})

test('nearby seat query excludes other storeys and respects occupancy and search radius',()=>{
  const site={type:'hospital',id:0,x:40,y:3,z:20,yaw:.42}
  const world={hospitals:[site]}
  const benches=siteInteractions(site).filter(o=>o.model==='bench')
  const [bench]=benches,[occupied,,free]=bench.slots
  const [x,y,z]=occupied.approaches[0]
  const player={x,y,z,grounded:true}
  const used=(target,slot)=>target===bench.id&&slot===occupied.id
  const found=planNearbySeat(world,player,new Set(),used)
  assert.equal(found.seat.target,bench.id)
  assert.equal(found.seat.slot,free.id)
  assert.equal(planNearbySeat(world,player,new Set(),()=>true),undefined)
  assert.equal(planNearbySeat(world,player,new Set(),used,.05),undefined)
  assert.equal(planNearbySeat(world,{...player,y:y+3.4},new Set(),used),undefined)
})

test('worlds without a pub still support daily walks, and regeneration resets the routes',()=>{
  const island=clockIsland()
  island.build('Meadow',village);joinGround(island)
  assert.ok(demoActor(island))
  island.advance()
  island.build('Meadow',{...village,pubs:0})
  assert.ok(demoActor(island))
  assert.ok(island.world.npcActive.every(n=>n.activity!=='visitPub'))
  assert.equal(island.world.spawnNpcs.length+island.npcActors.size,18)
  assert.equal(new Set([...island.world.spawnNpcs.map(n=>n.npcId),...island.npcActors.keys()]).size,18)
  island.build('Meadow',village)
  assert.equal(demoActor(island).index,0)
  assert.equal(demoActor(island).cycles,0)
})

test('a full pub is abandoned after a short wait rather than blocking sleep indefinitely',()=>{
  const island=clockIsland()
  island.build('Meadow',village)
  const {actor,plan}=pubFixture(island)
  joinGround(island)
  const booths=siteInteractions(island.world.pubs[0]).filter(o=>o.model==='diningBooth')
  for(const booth of booths) for(const slot of booth.slots) takeSeat(island,booth,slot)
  advanceUntil(island,()=>actor.state==='Waiting for seat')
  advanceUntil(island,()=>actor.cycles===1,120*300)
  assert.ok(!actor.p.seated)
  assert.ok(island.worldTime()<secondsAtMinute(actor.record.schedule.bed))
  assert.ok(Math.hypot(actor.p.x-plan.route[0].x,actor.p.z-plan.route[0].z)<.03)
})

test('a full pub redirects directly to a restaurant, eats and returns home before bedtime',t=>{
  const island=clockIsland()
  t.after(()=>island.close())
  island.build('Meadow',{...village,citySize:3,burgerWorlds:1})
  const {actor,plan}=pubFixture(island)
  const provider=leisurePlanner(island.world,residentHomes(island.world))
  actor.leisureOpportunity=Object.assign((a,request)=>provider({residentId:a.id,...request}),
    {activities:['visitPub','visitRestaurant']})
  actor.record.preferences={visitPub:100,visitRestaurant:100}
  actor.leisureRequest={activities:['visitPub','visitRestaurant'],draw:0,exclude:[]}
  actor.needs.hunger=90
  // The full-venue fixture is testing seat redirection, not opening hours.
  island.setWorkplaceClosed(island.world.burgerWorlds[0],false)
  joinGround(island)
  // Fill the original pub, but only AFTER choosing the trip. The workers
  // and players use real furniture claims, not an artificial fullness flag.
  advanceUntil(island,()=>actor.actionState.phase==='outbound')
  const booths=siteInteractions(island.world.pubs[0]).filter(o=>o.model==='diningBooth')
  for(const booth of booths) for(const slot of booth.slots) takeSeat(island,booth,slot)
  advanceUntil(island,()=>actor.state==='Waiting for seat')
  const waiting=island.worldTime()
  advanceUntil(island,()=>actor.activityId==='visitRestaurant',120*20)
  assert.ok(island.worldTime()-waiting>=9)
  assert.ok(Math.hypot(actor.p.x-plan.route[0].x,actor.p.z-plan.route[0].z)>1,'did not return home between venues')
  assert.equal(actor.actionState.trip.venueId,'burgerWorld:0')
  advanceUntil(island,()=>actor.p.seated?.target.startsWith('burgerWorld/'))
  advanceUntil(island,()=>actor.cycles===1,120*400)
  assert.ok(actor.needs.hunger<90)
  assert.ok(Math.hypot(actor.p.x-plan.route[0].x,actor.p.z-plan.route[0].z)<.03)
})

test('a closed pub turns a visitor back through the same route without teleporting',t=>{
  const island=clockIsland()
  t.after(()=>island.close())
  island.build('Meadow',village)
  const {actor,plan}=pubFixture(island)
  actor.homeTaskNext=Infinity;actor.inspectionNext=Infinity
  joinGround(island)
  advanceUntil(island,()=>actor.actionState.phase==='outbound')
  const pub=island.world.pubs[0]
  island.setWorkplaceClosed(pub,true)
  // Keep the fixture closed even if assigned staff would arrive.
  island.lightingOccupancy=null
  advanceUntil(island,()=>actor.actionState.action?.retreat===true)
  advanceUntil(island,()=>actor.cycles===1,120*400)
  assert.ok(!actor.p.seated)
  assert.ok(Math.hypot(actor.p.x-plan.route[0].x,actor.p.z-plan.route[0].z)<.03)
})

test('closed venues redirect from their actual outdoor entrances, exclude rejected venues, and return home',t=>{
  const island=clockIsland()
  t.after(()=>island.close())
  island.build('Meadow',{...village,citySize:4,burgerWorlds:1,fastFood3:1})
  const {actor,plan}=pubFixture(island)
  const planner=leisurePlanner(island.world,residentHomes(island.world))
  const requests=[]
  actor.leisureOpportunity=Object.assign((a,request)=>{
    requests.push(request)
    return planner({residentId:a.id,...request})
  },{activities:['visitPub','visitRestaurant']})
  actor.homeTaskNext=Infinity;actor.inspectionNext=Infinity
  actor.record.preferences={visitPub:100,visitRestaurant:100}
  actor.leisureRequest={activities:['visitPub','visitRestaurant'],draw:0,exclude:[]}
  island.setWorkplaceClosed(island.world.pubs[0],true)
  // Only the final restaurant is open. A second closed arrival must
  // continue from that entrance, not reverse into a previous locked venue.
  const firstRetry=planner({residentId:actor.id,activities:['visitRestaurant'],draw:0,
    from:plan.venueId,fromEntrance:true,exclude:[plan.venueId]})
  assert.ok(firstRetry)
  // Force the closest restaurant to be chosen on the first redirect.
  const original=actor.leisureOpportunity
  actor.leisureOpportunity=Object.assign((a,r)=>original(a,r.from?{...r,draw:0}:r),{activities:original.activities})
  const restaurants=[...island.world.burgerWorlds,...island.world.fastFood3]
  for(const restaurant of restaurants) island.setWorkplaceClosed(restaurant,
    restaurant.type+':'+restaurant.id===firstRetry.venueId)
  island.lightingOccupancy=null
  joinGround(island)
  advanceUntil(island,()=>actor.p.seated,120*400)
  assert.equal(requests.filter(r=>r.from).length,2)
  const [,retry,second]=requests
  assert.equal(retry.from,plan.venueId)
  assert.equal(retry.fromEntrance,true)
  assert.equal(second.from,firstRetry.venueId)
  assert.equal(second.fromEntrance,true)
  assert.deepEqual(second.exclude,[plan.venueId,firstRetry.venueId])
  assert.ok(!second.exclude.includes(actor.actionState.trip.venueId))
  advanceUntil(island,()=>actor.cycles===1,120*400)
  assert.ok(Math.hypot(actor.p.x-plan.route[0].x,actor.p.z-plan.route[0].z)<.03)
})

test('leisure draws can select each of the three closest venues and never the fourth',()=>{
  const world=generate('Meadow',{spacing:4,lakes:0,cities:1,citySize:4,houses:8,pubs:4,population:16})
  assert.equal(world.pubs.length,4)
  const residents=residentHomes(world),planner=leisurePlanner(world,residents)
  const resident=residents.find(r=>{
    const trips=[0,.34,.67].map(draw=>planner({residentId:r.record.id,activities:['visitPub'],draw}))
    return new Set(trips.map(p=>p?.venueId)).size===3&&trips.every(Boolean)
  })
  assert.ok(resident)
  const ids=world.pubs.slice().sort((a,b)=>Math.hypot(a.x-resident.site.x,a.z-resident.site.z)-
    Math.hypot(b.x-resident.site.x,b.z-resident.site.z)).map(p=>'pub:'+p.id)
  for(const [i,draw] of [0,.34,.67].entries()) {
    const request={residentId:resident.record.id,activities:['visitPub'],draw}
    const trip=planner(request)
    assert.equal(trip.venueId,ids[i])
    assert.equal(planner({...request,maxDistance:0}),null)
    assert.notEqual(planner({...request,exclude:[ids[i]]})?.venueId,ids[i])
  }
})
