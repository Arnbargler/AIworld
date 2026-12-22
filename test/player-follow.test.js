import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'
import { groundSpawn } from '../ground-spawn.js'
import { standingPoint,parkEntry } from '../navigation.js'
import { npcMonitor } from '../npc-monitor.js'

const config={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:6,recreation:2,population:4,bungalows:0}
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
test('roster follow teleports the player near an active resident, follows on foot and stops without commanding the resident',async t=>{
  let now=0
  const island=new Island(()=>now)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const id=joinGround(island),member=island.members.get(id)
  const npc=[...island.npcActors.values()][0]
  const start=groundSpawn(island.world,{origin:{x:60,z:60}})
  Object.assign(npc.p,start,{grounded:true,seated:null,lying:null})
  npc.activity=null;npc.activityId=null;npc.cooldown=100000
  const npcBefore={...npc.p}
  const command=(action,target=npc.id)=>island.command(id,{type:'playerFollow',revision:island.revision,action,target})
  assert.equal(command('start','missing'),false)
  assert.equal(command('start'),true)
  assert.equal(member.following.target,npc.id)
  assert.equal(member.teleport,1)
  assert.ok(gap(member.p,npc.p)>=.75&&gap(member.p,npc.p)<=3.5)
  assert.deepEqual(npc.p,npcBefore)
  assert.equal(npc.command,undefined)
  assert.equal(island.snapshot().players[0].following.target,npc.id)
  const origin={...member.p},oldYaw=member.p.yaw
  island.command(id,{type:'input',revision:island.revision,keys:['KeyW'],yaw:99,pitch:0})
  assert.equal(member.keys.size,0)
  assert.equal(member.p.yaw,oldYaw)
  // Move the scripted target along collision-clear terrain, simulating
  // its normal travel while the observing avatar follows voluntarily.
  const choices=[0,Math.PI/2,Math.PI,3*Math.PI/2].map(angle=>{
    const x=start.x+Math.cos(angle)*6,z=start.z+Math.sin(angle)*6
    return standingPoint(island.world,x,z,start.y,island.openDoors)
  }).filter(Boolean)
  const goal=choices[0]
  assert.ok(goal)
  Object.assign(npc.p,goal)
  for(let i=0;i<720;i++){now+=1000/120;island.advance()}
  assert.ok(gap(member.p,origin)>1,'avatar walked after the initial placement')
  assert.ok(gap(member.p,npc.p)<3.5)
  assert.equal(member.teleport,1)
  assert.equal(command('stop'),true)
  const stopped={x:member.p.x,z:member.p.z}
  for(let i=0;i<120;i++){now+=1000/120;island.advance()}
  assert.deepEqual({x:member.p.x,z:member.p.z},stopped)
  assert.equal(member.following,undefined)
  assert.equal(island.snapshot().players[0].following,undefined)
  assert.equal(npc.command,undefined)
})

test('following a seated resident uses a standing park approach and leaves existing occupancy intact; airborne pilot parks safely',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const id=island.join(),member=island.members.get(id),aircraft=island.fleet.vehicles[0]
  assert.equal(aircraft.grounded,false)
  const npc=[...island.npcActors.values()][0],park=island.world.pocketParks[0]
  const entry=parkEntry(park)
  if(npc.work)island.releaseWork(npc)
  Object.assign(npc.p,entry.route.at(-1),{grounded:true,lying:null,seated:null})
  assert.ok(island.performAction(npc.id,'sit',entry.seat.target,entry.seat.slot))
  const seat=npc.seat
  assert.ok(island.command(id,{type:'playerFollow',revision:island.revision,action:'start',target:npc.id}))
  assert.equal(member.p.vehicleId,null)
  assert.equal(aircraft.pilot,null);assert.equal(aircraft.grounded,true)
  assert.equal(npc.seat,seat)
  assert.ok(standingPoint(island.world,member.p.x,member.p.z,member.p.y,island.openDoors))
  assert.ok(gap(member.p,npc.p)<5)
  const stats=npcMonitor(island,{stats:npc.id}).stats
  assert.equal(stats.seated.target,entry.seat.target)
  assert.ok(stats.needs&&stats.active)
})

test('a dormant resident can be observed at its real bed, but an inactive unhoused resident cannot be teleported to',t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{...config,population:1000,smallHouses:0,houses:2,recreation:0})
  const id=joinGround(island)
  const inactive=island.world.population.npcs.find(n=>n.species==='human'&&!n.home&&!island.npcActors.has(n.id))
  assert.ok(inactive)
  assert.equal(island.command(id,{type:'playerFollow',revision:island.revision,action:'start',target:inactive.id}),false)
  const dormant=island.world.spawnNpcs.find(n=>n.species==='human')
  if(dormant) {
    assert.ok(island.command(id,{type:'playerFollow',revision:island.revision,action:'start',target:dormant.npcId}))
    assert.ok(gap(island.members.get(id).p,dormant)<5)
    assert.equal(npcMonitor(island,{stats:dormant.npcId}).stats.active,false)
  }
})
