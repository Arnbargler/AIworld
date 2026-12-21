import { parkAircraft } from '../fixtures/players.js'
import { siteAt } from '../client/buildings.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { remotePlayers } from '../client/shared.js'
import { ground } from '../client/ground.js'
import { avatarModels,residentRoster } from '../npc-roster.js'
import { firstNames, lastNames } from '../npc-names.js'

test('joins reuse terrain, preserve existing players and spawn apart',()=>{
  const island = new Island()
  island.build('Meadow',{})
  const a = island.join()
  const terrain = island.world
  const initial=island.snapshot().players[0]
  assert.deepEqual([initial.x,initial.y,initial.z,initial.vehicleId,initial.grounded],[0,130,0,1,false])
  const input = {revision:1,type:'input',yaw:0,pitch:0,keys:['KeyW'],x:500}
  island.command(a,input)
  for(let i=0;i<24;i++) island.advance()
  const before = island.snapshot().players[0]
  assert.ok(before.z<0)
  assert.equal(before.x,0)
  const b = island.join()
  const [first,second] = island.snapshot().players
  assert.deepEqual(first,before)
  assert.equal(island.world,terrain)
  assert.equal(second.vehicleId,null)
  assert.ok(second.grounded)
  assert.equal(second.y,ground(terrain.heights,second.x,second.z))
  assert.ok(!siteAt(terrain,second.x,second.z,.6))
  assert.ok(Math.hypot(second.x,second.z)<50)
  island.command(b,{...input,jump:true,keys:['KeyD']})
  island.advance()
  assert.equal(island.members.get(b).p.grounded,false)
  assert.equal(island.members.get(a).p.grounded,false)
  for(let i=0;i<180;i++) island.advance()
  assert.equal(island.members.get(b).keys.size,0)
})

test('host handoff, regeneration for everyone and stale input rejection',async()=>{
  const island = new Island()
  island.build('Meadow',{})
  const a = island.join(), b = island.join()
  const change = {revision:1,type:'generate',seed:'Together',config:{spacing:4}}
  island.command(b,change)
  assert.equal(island.revision,1)
  island.members.delete(a)
  assert.equal(island.host,b)
  const c = island.join()
  await island.command(b,change)
  assert.equal(island.revision,2)
  assert.equal(island.world.seed,'Together')
  assert.equal(island.world.config.spacing,4)
  assert.deepEqual(island.snapshot().players.map(p=>p.id),[b,c])
  assert.equal(island.fleet.vehicles[0].pilot,b)
  assert.equal(island.snapshot().players[0].y,130)
  assert.ok(island.snapshot().players[1].grounded)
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

test('empty session waits for the current host before spawning anyone',async()=>{
  const island = new Island()
  const first = island.join(), second = island.join()
  const create = {revision:0,type:'generate',seed:'First',config:{spacing:4,oak:0}}
  island.command(second,create)
  island.command(first,{revision:0,type:'input',keys:[],yaw:0,pitch:0})
  island.advance()
  assert.deepEqual(island.snapshot(),{revision:0,host:first,players:[]})
  island.members.delete(first)
  const third = island.join()
  await island.command(second,create)
  assert.equal(island.world.config.oak,0)
  assert.deepEqual(island.snapshot().players.map(p=>p.id),[second,third])
  island.command(second,create)
  assert.equal(island.revision,1)
})

test('one pilot controls flight, exits on land and releases the seat on disconnect',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4})
  const a = island.join(), b = island.join()
  const interact = id=>island.command(id,{type:'interact',revision:1})
  const advance = (keys,steps,yaw=0)=>{
    for (let i=0;i<steps;i++) {
      if (i%30===0) island.command(a,{type:'input',keys,yaw,pitch:0,revision:1})
      island.advance()
    }
  }
  const v = parkAircraft(island,a)
  const start = {...v}
  Object.assign(island.members.get(b).p,{x:v.x+2.5,y:v.y,z:v.z})
  interact(b)
  assert.equal(v.pilot,a)
  assert.equal(island.snapshot().players[0].vehicleId,v.id)
  advance(['Space'],180)
  assert.ok(v.y>start.y+10)
  interact(a)
  assert.equal(v.pilot,a)
  advance(['ShiftLeft'],300)
  assert.ok(v.grounded)
  interact(a)
  assert.equal(v.pilot,null)
  assert.equal(island.members.get(a).p.vehicleId,null)
  interact(a)
  advance(['Space'],300)
  advance(['KeyW'],120,Math.PI/2)
  assert.ok(v.x<start.x-15)
  assert.equal(island.members.get(a).p.x,v.x)
  island.members.delete(a)
  island.advance()
  assert.equal(v.pilot,null)
  assert.ok(v.grounded)
  assert.equal(v.passenger,b)
  assert.equal(v.y,ground(island.world.heights,v.x,v.z))
  assert.equal(island.members.get(b).p.y,v.y)
  interact(b)
  assert.equal(v.passenger,null)
  island.build('Next',{spacing:4})
  assert.equal(island.fleet.vehicles[0].pilot,b)
})

test('flight stays within bounds, hovers over water and rejects distant boarding',()=>{
  const island = new Island()
  island.build('Coast',{spacing:4})
  const id = island.join()
  const {p} = island.members.get(id)
  const v = island.fleet.vehicles[0]
  const toggle = ()=>island.command(id,{revision:1,type:'interact'})
  const guest=island.join()
  island.command(guest,{revision:1,type:'interact'})
  assert.equal(v.passenger,null)
  assert.equal(v.pilot,id)
  for (let i=0;i<180;i++) {
    island.command(id,{revision:1,type:'input',keys:['Space'],yaw:0,pitch:0})
    for (let j=0;j<30;j++) island.advance()
  }
  assert.equal(v.y,250)
  for (const keys of [['KeyW'],['ShiftLeft']]) {
    for (let i=0;i<110;i++) {
      island.command(id,{revision:1,type:'input',keys,yaw:0,pitch:0})
      for (let j=0;j<30;j++) island.advance()
    }
  }
  assert.ok(v.z>=-500 && v.z<-490)
  assert.ok(v.y>0 && !v.grounded)
  toggle()
  assert.equal(v.pilot,id)
})

test('passenger rides without steering, a third player stays outside, and seats reopen',()=>{
  const island = new Island()
  island.build('Pair',{spacing:4})
  const [a,b,c] = [island.join(),island.join(),island.join()]
  const v = parkAircraft(island,a)
  v.pilot=null
  const toggle = id=>island.command(id,{revision:1,type:'interact'})
  const state = id=>island.snapshot().players.find(p=>p.id===id)
  for (const member of island.members.values()) Object.assign(member.p,{x:v.x+2.5,y:v.y,z:v.z,vehicleId:null,grounded:true})
  assert.equal(state(a).boardAs,'pilot')
  toggle(a)
  assert.equal(state(b).boardAs,'passenger')
  toggle(b)
  assert.equal(state(c).boardAs,null)
  toggle(c)
  assert.equal(state(c).vehicleId,null)
  assert.equal(v.pilot,a)
  assert.equal(v.passenger,b)
  island.command(b,{revision:1,type:'input',yaw:2,pitch:1,keys:['Space','KeyW']})
  island.advance()
  assert.ok(v.grounded)
  assert.equal(v.yaw,0)
  island.command(a,{revision:1,type:'input',yaw:.4,pitch:0,keys:['Space','KeyW']})
  for (let i=0;i<60;i++) island.advance()
  assert.equal(v.yaw,.4)
  assert.ok(!v.grounded)
  for (const axis of ['x','y','z']) assert.equal(state(b)[axis],v[axis])
  toggle(b)
  assert.equal(v.passenger,b)
  island.members.delete(b)
  island.advance()
  assert.equal(v.passenger,null)
  assert.equal(v.pilot,a)
  island.command(a,{revision:1,type:'input',yaw:.4,pitch:0,keys:['ShiftLeft']})
  for (let i=0;i<60;i++) island.advance()
  assert.equal(v.passenger,null)
})

test('late joins and host changes reuse generated scenery and the home residents and active routines',async()=>{
  const island = new Island()
  const host = island.join()
  const config = {spacing:4,houses:1000,cars:100}
  await island.command(host,{type:'generate',revision:0,seed:'Shared',config})
  const {world,json} = island
  const guest = island.join()
  island.command(guest,{type:'generate',revision:1,seed:'Other',config:{}})
  island.members.delete(host)
  island.join()
  assert.equal(island.world,world)
  assert.equal(island.json,json)
  assert.equal(island.revision,1)
  const data = JSON.parse(json)
  assert.equal(data.houses.length,1000)
  assert.equal(data.props.filter(p=>p.type==='car').length,100)
  assert.ok(!('walkers' in data))
  assert.ok(!('walkerTime' in island.snapshot()))
  const all=[...data.spawnNpcs.map(n=>n.npcId),...data.npcActive.map(n=>n.id)]
  assert.equal(all.length,22)
  assert.equal(new Set(all).size,22)
  const genders=Map.groupBy(data.population.npcs,n=>n.gender)
  for(const gender of ['female','male']) {
    const models=genders.get(gender).map(n=>n.model)
    assert.equal(new Set(models).size,10)
    assert.ok(models.every(model=>avatarModels[gender].includes(model)))
    assert.deepEqual(models,residentRoster('Shared',20).filter(n=>n.gender===gender).map(n=>n.model))
    for(const {name,firstName,lastName,home} of genders.get(gender)) {
      assert.ok(firstNames[gender].includes(firstName))
      assert.ok(lastNames.includes(lastName))
      assert.equal(name,firstName+' '+lastName)
      assert.ok(home?.bed)
    }
  }
  for(const npc of data.spawnNpcs) {
    const resident=data.population.npcs.find(n=>n.id===npc.npcId)
    assert.equal(npc.name,resident.name)
    assert.equal(npc.model,resident.model)
    if(resident.species==='human') {
      assert.equal(npc.lying.target,resident.home.bed.target)
      assert.equal(npc.lying.slot,resident.home.bed.slot)
      assert.ok(npc.y>ground(data.levels,npc.x,npc.z))
    } else assert.equal(npc.y,ground(data.heights,npc.x,npc.z))
  }
  assert.equal(data.population.npcs.length,22)
  const animals = data.population.npcs.filter(npc=>npc.species!=='human')
  assert.deepEqual(animals.map(({name,species})=>[name,species]),[['Dog1','dog'],['Cat1','cat']])
  assert.ok(animals.every(npc=>npc.home===null && npc.job===null))
  island.build('Shared',{spacing:4})
  assert.deepEqual(island.world.population.npcs.map(n=>[n.id,n.name]),data.population.npcs.map(n=>[n.id,n.name]))
  assert.ok(!island.world.props.some(p=>['house','car'].includes(p.type)))
  island.build('Other',{spacing:4})
  assert.notDeepEqual(island.world.population.npcs.map(npc=>npc.name),data.population.npcs.map(npc=>npc.name))
  assert.deepEqual(island.world.population.npcs.map(npc=>npc.id),data.population.npcs.map(npc=>npc.id))
})
