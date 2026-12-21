import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { advanceNpc,npcSnapshots } from '../npc-controller.js'
import { commandWaitRange,followDistanceRange } from '../npc-commands.js'
import { joinGround,parkAircraft } from '../fixtures/players.js'
import { groundSpawn } from '../ground-spawn.js'
import { residentHomes } from '../resident-homes.js'
import { homeExit,commandRoute } from '../navigation.js'
import { ground } from '../client/ground.js'
import { tick } from '../client/movement.js'

const cfg={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:8,hospitals:1,population:16,bungalows:0}
const xyz=p=>({x:p.x,y:p.y,z:p.z})
function setup(t) {
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',cfg)
  t.after(()=>island.close())
  const id=joinGround(island),leader=island.members.get(id)
  const actor=[...island.npcActors.values()].find(a=>a.opportunities.some(o=>o.bindings.homePoint))
  assert.ok(actor)
  const cmd=(action,target=actor.id)=>island.command(id,{type:'npcCommand',revision:island.revision,target,action})
  return {island,id,leader,actor,cmd,advanceTime:s=>{now+=s*1000}}
}

test('commands interrupt a real sleeping resident, clear claims and reject distant or invalid orders',t=>{
  const {island,leader,actor,cmd}=setup(t)
  const {bed,homePoint}=actor.opportunities[0].bindings
  const record=structuredClone(actor.record)
  Object.assign(actor.p,homePoint)
  assert.ok(island.performAction(actor.id,'sleep',bed.target,bed.slot))
  // Place the issuer on the valid bed-side approach.
  Object.assign(leader.p,homePoint,{grounded:true})
  actor.activityId='sleepAtHome'
  actor.activity={activity:{steps:[]}}
  assert.ok(cmd('follow'))
  assert.equal(actor.p.lying,null)
  assert.equal(actor.seat,null)
  assert.equal(actor.activity,null)
  assert.equal(island.seatOccupied(bed.target,bed.slot),false)
  assert.deepEqual(actor.record,record)
  assert.ok(actor.command.distance>=followDistanceRange[0]&&actor.command.distance<=followDistanceRange[1])
  assert.ok(actor.command.wait>=commandWaitRange[0]&&actor.command.wait<=commandWaitRange[1])
  assert.equal(npcSnapshots(island.npcActors).find(n=>n.id===actor.id).command.phase,'following')
  assert.equal(cmd('warp'),false)
  Object.assign(leader.p,{x:actor.p.x+20})
  assert.equal(cmd('stopFollowing'),false)
  assert.match(leader.commandResult.message,/reach/)
})

test('follow maintains stable seeded personal distance and Stop returns via the worker after a random wait',async t=>{
  const {island,leader,actor,cmd,advanceTime}=setup(t)
  const resident=residentHomes(island.world).find(r=>r.record.id===actor.id)
  const exit=homeExit(resident),outside=exit.at(-1)
  // Start on the real exterior approach, then move the leader away
  // along the approach's outward direction to a clear nearby spot.
  const prior=exit.at(-2),dx=outside.x-prior.x,dz=outside.z-prior.z,d=Math.hypot(dx,dz)
  const target={x:outside.x+dx/d*3.8,z:outside.z+dz/d*3.8}
  target.y=ground(island.world.heights,target.x,target.z)
  Object.assign(actor.p,outside,{grounded:true})
  Object.assign(leader.p,target,{grounded:true})
  assert.ok(cmd('follow'))
  const dist=actor.command.distance
  for(let i=0;i<480;i++) {advanceTime(tick);advanceNpc(island,actor)}
  assert.ok(Math.hypot(actor.p.x-leader.p.x,actor.p.z-leader.p.z)<=dist+.22,actor.state)
  assert.equal(actor.command.distance,dist)
  assert.ok(cmd('stopFollowing'))
  advanceNpc(island,actor)
  const until=actor.command.until
  assert.equal(actor.command.phase,'waiting')
  advanceTime(actor.command.wait-.01)
  advanceNpc(island,actor)
  assert.equal(actor.command.phase,'waiting')
  advanceTime(.02)
  assert.ok(island.worldTime()>=until)
  advanceNpc(island,actor)
  assert.equal(actor.command.phase,'returning')
  await island.pathfinding.idle()
  for(let i=0;i<3600&&actor.command;i++) {advanceTime(tick);advanceNpc(island,actor)}
  assert.equal(actor.command,null,actor.state)
  assert.ok(Math.hypot(actor.p.x-resident.foot.x,actor.p.z-resident.foot.z)<.15)
})

test('following NPC occupies the actual gyro passenger seat, flies, and exits only after landing',t=>{
  const {island,id,leader,actor,cmd,advanceTime}=setup(t)
  const ride=parkAircraft(island,id)
  const x=ride.x+3,z=ride.z
  Object.assign(actor.p,{x,z,y:ground(island.world.heights,x,z),grounded:true})
  assert.ok(cmd('follow'))
  advanceNpc(island,actor)
  assert.equal(ride.passenger,actor.id)
  assert.equal(actor.p.vehicleId,ride.id)
  // Another player cannot steal the occupied seat.
  const second=island.join(),other=island.members.get(second)
  Object.assign(other.p,{x,z,y:actor.p.y,grounded:true})
  island.fleet.interact(second,other)
  assert.equal(ride.passenger,actor.id)
  assert.ok(!other.p.vehicleId)
  leader.keys=new Set(['Space'])
  for(let i=0;i<240;i++)island.fleet.advance(island.members,island.npcActors)
  assert.equal(ride.grounded,false)
  assert.equal(actor.p.y,ride.y)
  assert.equal(actor.p.vehicleId,ride.id)
  assert.ok(cmd('stopFollowing'))
  advanceNpc(island,actor)
  assert.equal(actor.command.phase,'stopping')
  assert.equal(ride.passenger,actor.id)
  leader.keys=new Set(['ShiftLeft'])
  for(let i=0;i<600&&!ride.grounded;i++)island.fleet.advance(island.members,island.npcActors)
  assert.ok(ride.grounded)
  advanceNpc(island,actor)
  assert.equal(ride.passenger,null)
  assert.equal(actor.p.vehicleId,null)
  assert.equal(actor.command.phase,'waiting')
  assert.ok(Math.hypot(actor.p.x-ride.x,actor.p.z-ride.z)>=2.49)
})

test('an order can interrupt a real on-duty employee and releases its job reservation',t=>{
  const {island,leader,cmd}=setup(t)
  const worker=[...island.npcActors.values()].find(a=>a.work&&a.action==='doWork')
  assert.ok(worker,'night shift is on duty at initial dusk')
  const job=worker.record.job,station={...worker.work}
  assert.ok(island.seatOccupied(station.target,station.slot))
  Object.assign(leader.p,worker.p,{vehicleId:null})
  assert.ok(cmd('follow',worker.id),leader.commandResult?.message)
  assert.equal(worker.work,null)
  assert.equal(worker.activity,null)
  assert.equal(worker.scheduledDays.workShift,undefined)
  assert.equal(island.seatOccupied(station.target,station.slot),false)
  assert.deepEqual(worker.record.job,job)
})

test('last pilot disconnect recovers the airborne NPC passenger without orphaning its seat',t=>{
  const {island,id,leader,actor,cmd}=setup(t)
  const ride=parkAircraft(island,id)
  const x=ride.x+3,z=ride.z
  Object.assign(actor.p,{x,z,y:ground(island.world.heights,x,z),grounded:true})
  assert.ok(cmd('follow'))
  advanceNpc(island,actor)
  assert.equal(ride.passenger,actor.id)
  leader.keys=new Set(['Space'])
  for(let i=0;i<240;i++)island.fleet.advance(island.members,island.npcActors)
  assert.ok(!ride.grounded)
  island.leave(id)
  assert.ok(ride.grounded)
  assert.equal(ride.passenger,null)
  assert.equal(actor.p.vehicleId,null)
  assert.equal(actor.command.phase,'waiting')
  island.join()
  assert.equal(actor.p.vehicleId,null)
})
