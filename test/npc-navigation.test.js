import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { buildingSites } from '../addresses.js'
import { gridRoute,planNearbySeat } from '../navigation.js'
import { walkingSpeedFor } from '../npc-mobility.js'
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
const demoActor=island=>island.npcActors.get(island.world.npcDemo?.id)??null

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
  const plan=island.world.npcDemo,actor=demoActor(island)
  assert.ok(plan&&actor)
  assert.match(plan.homeAddress,/Unit 502$/)
  assert.ok(plan.route.filter(p=>p.stair).length>=80)
  assert.deepEqual(new Set(plan.route.filter(p=>p.door!==undefined).map(p=>p.door)),new Set(['a0:10','a0:0','pub/0:0']))
  assert.equal(island.world.population.npcs.filter(n=>n.home?.id===plan.homeId).length,1)
  assert.equal(island.world.population.npcs.find(n=>n.id===plan.id).home.id,plan.homeId)
  const serialized=island.json
  assert.ok(JSON.parse(serialized).npcDemo.route.length>30)
  // No user present: demo pauses just like the shared clock.
  const initial={...actor.p}
  for(let i=0;i<20;i++) island.advance()
  assert.deepEqual(actor.p,initial)
  joinGround(island)
  let seatedTicks=0,everSeated=false,lateJoined=false,minY=Infinity
  const doors=new Set()
  for(let i=0;i<120*300&&!actor.cycles;i++) {
    const previous={...actor.p}
    island.advance()
    for(const d of island.openDoors) doors.add(d)
    const p=actor.p
    minY=Math.min(minY,p.y)
    if(p.seated) {seatedTicks++;everSeated=true}
    if(!p.seated&&!previous.seated&&!p.lying&&!previous.lying) {
      assert.ok(Math.hypot(p.x-previous.x,p.z-previous.z)<=walkingSpeedFor(actor)*tick+1e-7)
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
      const before=island.snapshot().npcs[0]
      joinGround(island)
      assert.deepEqual(island.snapshot().npcs[0],before)
      const player=[...island.members.keys()].at(-1),member=island.members.get(player)
      const booth=siteInteractions(island.world.pubs[0]).find(o=>o.id===plan.seat.target)
      const slot=booth.slots.find(s=>s.id===plan.seat.slot)
      const [x,y,z]=slot.approaches[0]
      Object.assign(member.p,{x,y,z,grounded:true})
      assert.equal(island.performAction(player,'sit',plan.seat.target,plan.seat.slot),false,'NPC reserves the actual seat')
      lateJoined=true
    }
  }
  assert.ok(everSeated)
  assert.ok(seatedTicks>0)
  assert.ok(island.worldTime()>=3000+actor.record.schedule.pub.end-1200,'visit ends at the scheduled time')
  assert.equal(actor.cycles,1,actor.state+' at '+actor.index)
  assert.equal(actor.state,'At home')
  assert.ok(minY<initial.y-10)
  assert.ok(Math.hypot(actor.p.x-initial.x,actor.p.y-initial.y,actor.p.z-initial.z)<.03)
  assert.ok(['a0:10','a0:0','pub/0:0'].every(id=>doors.has(id)))
  assert.ok(!island.openDoors.has('a0:10'))
  assert.equal(island.json,serialized)
  assert.ok(!('route' in island.snapshot().npcs[0]),'route only sent in world payload')
})

test('a player can sit opposite the pub NPC without breaking shared snapshots',()=>{
  const island=clockIsland()
  island.build('Meadow',village)
  const id=joinGround(island),p=island.members.get(id).p,actor=demoActor(island)
  for(let i=0;i<120*300&&!actor.p.seated;i++) island.advance()
  assert.ok(actor.p.seated)
  const plan=island.world.npcDemo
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
  assert.equal(state.npcs[0].seated.slot,occupied.id)
  const guest=joinGround(island)
  state=broadcast()
  checkPlayer(state)
  assert.ok(state.players.some(player=>player.id===guest))
  assert.equal(state.npcs[0].seated.slot,occupied.id)
  for(let i=0;i<120*300&&!actor.cycles;i++) {
    island.advance()
    if(i%4===0) checkPlayer(broadcast())
  }
  assert.equal(actor.cycles,1)
  state=broadcast()
  checkPlayer(state)
  assert.equal(state.npcs[0].seated,undefined)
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
      assert.ok(Math.hypot(p.x-previous.x,p.z-previous.z)<=walkingSpeedFor(actor)*tick+1e-7)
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
for(const [name,config] of [['rotated village',village],['rural terrain',rural]]) test('occupied preferred pub slot selects the other position on its bench on '+name,()=>{
  const island=clockIsland()
  island.build('Meadow',config)
  const actor=demoActor(island),plan=island.world.npcDemo
  const booth=siteInteractions(island.world.pubs[0]).find(o=>o.id===plan.seat.target)
  const occupied=booth.slots.find(s=>s.id===plan.seat.slot)
  const adjacent=booth.slots.find(s=>s.id!==occupied.id&&s.facing[0]*occupied.facing[0]+s.facing[2]*occupied.facing[2]>.99)
  const player=takeSeat(island,booth,occupied)
  advanceUntil(island,()=>!!actor.p.seated)
  assert.equal(actor.p.seated.target,booth.id)
  assert.equal(actor.p.seated.slot,adjacent.id)
  assert.equal(island.members.get(player).p.seated.slot,occupied.id)
  assert.equal(island.snapshot().npcs[0].seated.slot,adjacent.id)
  advanceUntil(island,()=>actor.cycles===1)
  assert.equal(island.members.get(player).p.seated.slot,occupied.id)
  assert.ok(!island.openDoors.has('a0:10'))
})

test('NPC waits at a full pub, reselects a stolen alternative and walks safely back home',()=>{
  const island=clockIsland()
  island.build('Meadow',village)
  const actor=demoActor(island),plan=island.world.npcDemo
  const booths=siteInteractions(island.world.pubs[0]).filter(o=>o.model==='diningBooth')
  const players=booths.flatMap(booth=>booth.slots.map(slot=>({booth,slot,id:takeSeat(island,booth,slot)})))
  advanceUntil(island,()=>actor.state==='Waiting for seat')
  assert.equal(actor.p.seated,undefined)
  const [first,second]=players.filter(({booth})=>booth.id!==plan.seat.target)
  for(let i=0;i<120*2;i++) island.advance()
  assert.equal(actor.state,'Waiting for seat')
  assert.equal(actor.actionState.detour,null)
  // Release two seats, then occupy the one he initially selects while he walks there.
  for(const seat of [first,second]) assert.ok(island.standUp(island.members.get(seat.id)))
  advanceUntil(island,()=>actor.state==='Walking to another seat',120*5)
  const chosen=[first,second].find(s=>s.slot.id===actor.actionState.detour.seat.slot)
  assert.ok(chosen)
  const other=chosen===first?second:first
  assert.ok(island.snapshot().npcs[0].next)
  takeSeat(island,chosen.booth,chosen.slot,chosen.id)
  advanceUntil(island,()=>!!actor.p.seated,120*20)
  assert.equal(actor.p.seated.target,other.booth.id)
  assert.equal(actor.p.seated.slot,other.slot.id)
  assert.equal(island.members.get(chosen.id).p.seated.slot,chosen.slot.id)
  advanceUntil(island,()=>actor.state==='Returning to route'&&!!actor.next,120*180)
  assert.ok(island.snapshot().npcs[0].next)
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

test('a full pub is abandoned at the scheduled end rather than blocking sleep indefinitely',()=>{
  const island=clockIsland()
  island.build('Meadow',village)
  const actor=demoActor(island),plan=island.world.npcDemo
  const booths=siteInteractions(island.world.pubs[0]).filter(o=>o.model==='diningBooth')
  for(const booth of booths) for(const slot of booth.slots) takeSeat(island,booth,slot)
  advanceUntil(island,()=>actor.state==='Waiting for seat')
  advanceUntil(island,()=>actor.cycles===1,120*300)
  assert.ok(!actor.p.seated)
  assert.ok(island.worldTime()>=3000+actor.record.schedule.pub.end-1200)
  assert.ok(Math.hypot(actor.p.x-plan.route[0].x,actor.p.z-plan.route[0].z)<.03)
})
