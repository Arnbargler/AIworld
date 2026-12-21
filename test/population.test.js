import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { doorId, siteBlocked } from '../client/buildings.js'
import { settings } from '../client/settings.js'
import { populationFor } from '../population.js'

test('residence capacity is per home or individual apartment unit',()=>{
  const world = generate('Meadow',{spacing:4,houses:1,houses2:1,bungalows:1,apartments1:1,
    prisons:1,schools:1,burgerWorlds:1})
  const {residences,jobs,npcs} = world.population
  assert.equal(residences.find(h=>h.building==='house:0').capacity,2)
  assert.equal(residences.find(h=>h.building==='house2:0').capacity,2)
  assert.equal(residences.find(h=>h.building==='bungalow:0').capacity,3)
  const apartments = residences.filter(h=>h.building==='apartments1:0')
  assert.deepEqual(apartments.map(h=>h.unit),[101,102,201,202,301,302,401,402,501,502])
  assert.ok(apartments.every(h=>h.capacity===1))
  assert.equal(npcs.filter(n=>n.home).length,17)
  assert.equal(jobs.find(j=>j.role==='Guard').capacity,8)
  assert.equal(jobs.find(j=>j.role==='Teacher').capacity,2)
  assert.equal(jobs.find(j=>j.role==='Student').capacity,10)
})

test('per-village quotas and regular jobs are reserved before assigning students',()=>{
  const options = {spacing:4,bungalows:0,cities:2,citySize:3,houses:6,schools:1,
    prisons:1,burgerWorlds:2,housesPerVillage:true,schoolsPerVillage:'1',
    prisonsPerVillage:true,burgerWorldsPerVillage:true}
  assert.equal(settings(options).schoolsPerVillage,true)
  assert.throws(()=>settings({schoolsPerVillage:'yes'}),RangeError)
  const island = new Island()
  island.build('Meadow',options)
  const world = island.world
  assert.equal(world.villages.length,2)
  for (const village of world.villages) {
    assert.equal(world.houses.filter(s=>s.village===village.id).length,6)
    assert.equal(world.schools.filter(s=>s.village===village.id).length,1)
    assert.equal(world.prisons.filter(s=>s.village===village.id).length,1)
    assert.equal(world.burgerWorlds.filter(s=>s.village===village.id).length,2)
  }
  const largeRoster = Array.from({length:30},(_,i)=>({...world.population.npcs[i%10],id:'test:'+i}))
  const {residences,jobs,npcs} = populationFor(world,largeRoster)
  const homes = new Map(residences.map(h=>[h.id,h])), roles = new Map(jobs.map(j=>[j.id,j]))
  const claimed = new Set()
  const tally = {}
  for (const npc of npcs) {
    if (npc.home) {
      assert.ok(npc.home.slot<homes.get(npc.home.id).capacity)
      const id = 'home/'+npc.home.id+'/'+npc.home.slot
      assert.ok(!claimed.has(id))
      claimed.add(id)
    }
    if (npc.job) {
      const job = roles.get(npc.job.id)
      assert.equal(job.village,homes.get(npc.home.id).village)
      assert.ok(npc.job.slot<job.capacity)
      const id = 'job/'+npc.job.id+'/'+npc.job.slot
      assert.ok(!claimed.has(id))
      claimed.add(id)
      tally[job.role] = (tally[job.role]??0)+1
    }
  }
  assert.deepEqual(tally,{'Guard':6,'Counter worker':4,'Cook':4,'Teacher':4,Janitor:6})
  const serialized = island.json
  joinGround(island)
  joinGround(island)
  assert.equal(island.json,serialized)
  assert.deepEqual(JSON.parse(serialized).population,generate('Meadow',options).population)

  const wholeIsland = generate('Meadow',{...options,burgerWorldsPerVillage:false})
  assert.equal(wholeIsland.burgerWorlds.length,2)
  const noVillages = generate('Meadow',{...options,cities:0})
  assert.equal(noVillages.burgerWorlds.length,2)
})

test('school is lit and walkable from the lobby into either classroom',()=>{
  const island = new Island()
  island.build('Meadow',{spacing:4,bungalows:0,schools:1})
  const site = island.world.schools[0]
  const scene = buildingScene(island.world)
  assert.equal(scene.root.getObjectByName('school').count,1)
  assert.ok(scene.fixtures.some(light=>light.site===site && light.kind==='room'))
  assert.ok(siteBlocked(site,0,-1,0))
  const id = joinGround(island), player = island.members.get(id).p
  Object.assign(player,{x:site.x,y:site.y,z:site.z+7.4})
  island.command(id,{type:'interact',revision:1})
  assert.deepEqual(island.snapshot().openDoors,[doorId(site,0)])
  const move = (key,n)=>{
    for (let i=0;i<n;i++) {
      if (i%24===0) island.command(id,{type:'input',revision:1,keys:[key],yaw:0,pitch:0})
      island.advance()
    }
  }
  move('KeyW',90)
  move('KeyD',115)
  move('KeyW',127)
  assert.ok(player.z<site.z-1.5)
  assert.ok(Math.abs(player.x-site.x-4.8)<.4)
  assert.ok(Math.abs(player.y-site.y-.0625)<1e-6)
})

test('gender-restricted roles use eligible residents before unrestricted jobs and students',()=>{
  const w=generate('Meadow',{spacing:4,lakes:0,bungalows:0,cities:1,citySize:2,
    smallHouses:6,schools:1,hospitals:1})
  const countRoles=({jobs,npcs})=>{
    const roles=new Map(jobs.map(j=>[j.id,j.role]))
    return Object.fromEntries([...Map.groupBy(npcs.filter(n=>n.job),n=>roles.get(n.job.id))]
      .map(([role,people])=>[role,people.length]))
  }
  const people=w.population.npcs.filter(n=>n.species==='human')
  const staff={Teacher:2,Doctor:2,Nurse:4,Receptionist:2+w.highSchools.length,Janitor:1+w.schools.length}
  const women=populationFor(w,people.filter(n=>n.gender==='female').slice(0,6))
  const men=populationFor(w,people.filter(n=>n.gender==='male').slice(0,6))
  assert.equal(countRoles(women).Doctor,undefined)
  assert.equal(countRoles(women).Nurse,4)
  assert.equal(countRoles(men).Nurse,undefined)
  assert.equal(countRoles(men).Doctor,2)
  for(const n of w.population.npcs) {
    if(n.job?.id.endsWith(':Doctor'))assert.equal(n.gender,'male')
    if(n.job?.id.endsWith(':Nurse'))assert.equal(n.gender,'female')
  }
  assert.deepEqual(countRoles(w.population),staff)
})
