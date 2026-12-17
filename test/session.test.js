import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { remotePlayers } from '../client/shared.js'

test('joins reuse terrain, preserve existing players and spawn apart',()=>{
  const island = new Island()
  const a = island.join()
  const terrain = island.world
  const input = {revision:1,type:'input',yaw:0,pitch:0,keys:['KeyW'],x:500}
  island.command(a,input)
  for(let i=0;i<24;i++) island.advance()
  const before = island.snapshot().players[0]
  assert.ok(Math.abs(before.z-31)<1e-6)
  assert.equal(before.x,0)
  const b = island.join()
  const [first,second] = island.snapshot().players
  assert.deepEqual(first,before)
  assert.equal(island.world,terrain)
  assert.ok(Math.hypot(first.x-second.x,first.z-second.z)>2)
  island.command(b,{...input,jump:true,keys:['KeyD']})
  island.advance()
  assert.equal(island.members.get(b).p.grounded,false)
  assert.equal(island.members.get(a).p.grounded,true)
  for(let i=0;i<180;i++) island.advance()
  assert.equal(island.members.get(b).keys.size,0)
})

test('host handoff, regeneration for everyone and stale input rejection',()=>{
  const island = new Island()
  const a = island.join(), b = island.join()
  const change = {revision:1,type:'generate',seed:'Together',config:{spacing:4}}
  island.command(b,change)
  assert.equal(island.revision,1)
  island.members.delete(a)
  assert.equal(island.host,b)
  const c = island.join()
  island.command(b,change)
  assert.equal(island.revision,2)
  assert.equal(island.world.seed,'Together')
  assert.equal(island.world.config.spacing,4)
  assert.deepEqual(island.snapshot().players.map(p=>p.id),[b,c])
  island.command(c,{revision:1,type:'input',yaw:0,pitch:0,keys:['KeyW']})
  assert.equal(island.members.get(c).keys.size,0)
  island.members.clear()
  island.join()
  assert.equal(island.world.seed,'Together')
})

test('remote avatars exclude self, interpolate and disappear on leave',()=>{
  const tracks = remotePlayers()
  const self = {id:1}, other = {id:2,x:0,y:1,z:2,yaw:0,pitch:0,grounded:true}
  tracks.update([self,other],1)
  tracks.update([self,{...other,x:1}],1)
  const poses = tracks.sample(.5,.016)
  assert.equal(poses.length,1)
  assert.equal(poses[0].x,.5)
  tracks.update([self],1)
  assert.deepEqual(tracks.sample(1,.016),[])
})
