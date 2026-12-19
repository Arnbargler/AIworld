import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { residentHomes } from '../resident-homes.js'
import { residentRoster } from '../npc-roster.js'
import { populationFor } from '../population.js'
import { requestedResidentialBeds } from '../client/settings.js'
import { siteInteractions } from '../client/buildings.js'
import { tick } from '../client/movement.js'

const settings={spacing:4,lakes:0,bungalows:1,mediumHouses1:2,houses:1,houses2:1,
  apartments1:1,pubs:1,population:100}

test('Generate counts requested residential bed spaces, including per-village and rural selections',()=>{
  const config={smallVillages:2,smallHouses:3,smallHousesPerVillage:true,smallHousesRural:2,
    mediumHouses:4,mediumHousesRural:1,smallApartments:1,smallApartmentsPerVillage:true,
    smallApartmentsRural:1,hospitals:5,furnitureStores:5}
  assert.deepEqual(requestedResidentialBeds(config),{singles:46,doubles:5,spaces:56})
  assert.deepEqual(requestedResidentialBeds({...config,smallVillages:0}),{singles:14,doubles:1,spaces:16})
})

test('homes assign actual single and double bed slots once, with mixed-gender sharing only',()=>{
  const world=generate('Meadow',settings), residents=residentHomes(world)
  const {residences,npcs}=world.population
  assert.equal(residences.reduce((n,h)=>n+h.capacity,0),20)
  assert.equal(residents.length,20)
  assert.equal(npcs.filter(n=>n.home).length,residents.length)
  const occupied=new Set(),beds=new Map()
  for(const {record,home,site,pose,foot} of residents) {
    const {target,slot}=record.home.bed,key=target+'/'+slot
    assert.ok(!occupied.has(key));occupied.add(key)
    assert.deepEqual(home.beds[record.home.slot],{target,slot,shared:home.beds[record.home.slot].shared})
    const object=siteInteractions(site).find(o=>o.id===target),s=object.slots.find(s=>s.id===slot)
    assert.ok(s.actions.includes('sleep'))
    assert.deepEqual([foot.x,foot.y,foot.z],s.exit)
    assert.deepEqual([pose.x,pose.y+pose.lying.height,pose.z],s.anchor)
    assert.deepEqual(pose.lying.approach,s.exit)
    assert.equal(pose.lying.slot,slot)
    if(!beds.has(target)) beds.set(target,[])
    beds.get(target).push(record.gender)
  }
  const shared=[...beds.values()].filter(g=>g.length===2)
  assert.equal(shared.length,3)
  for(const genders of shared) assert.deepEqual([...genders].sort(),['female','male'])
  const femaleOnly=residentRoster(world.seed,100).filter(n=>n.gender==='female')
  const singleGender=populationFor(world,femaleOnly).npcs.filter(n=>n.home)
  assert.equal(singleGender.length,17)
  assert.equal(new Set(singleGender.map(n=>n.home.bed.target)).size,17)
})

test('six home-based residents complete reusable pub, work, walk and sleep routines with switch use',()=>{
  const island=new Island()
  island.build('Meadow',settings)
  const residents=residentHomes(island.world),actors=[...island.npcActors.values()]
  assert.equal(actors.length,6)
  assert.equal(island.world.spawnNpcs.filter(n=>n.lying).length,residents.length-actors.length)
  assert.deepEqual(new Set(island.world.npcActive.map(n=>n.activity)),new Set(['visitPub','workShift','goForWalk']))
  const byId=new Map(residents.map(r=>[r.record.id,r]))
  const slept=new Set(),woke=new Set()
  for(const n of island.world.spawnNpcs.filter(n=>n.lying)) {
    assert.ok(island.seatOccupied(n.lying.target,n.lying.slot))
    assert.deepEqual(n.lying,byId.get(n.npcId).pose.lying)
  }
  for(const a of actors) {
    const {foot,record}=byId.get(a.id)
    assert.deepEqual([a.p.x,a.p.y,a.p.z],[foot.x,foot.y,foot.z])
    assert.deepEqual(a.opportunities[0].bindings.bed,record.home.bed)
    assert.ok(a.opportunities[0].bindings.light)
  }
  island.join()
  for(let n=0;n<Math.ceil(330/tick)&&!actors.every(a=>a.cycles);n++) {
    const before=actors.map(a=>a.p.lying)
    island.advance()
    for(const [j,a] of actors.entries()) {
      const {bed,light}=a.opportunities[0].bindings
      const {site,foot}=byId.get(a.id)
      if(a.p.lying) {
        assert.deepEqual({target:a.p.lying.target,slot:a.p.lying.slot},bed)
        if(!slept.has(a.id)) {
          const circuit=siteInteractions(site).find(o=>o.id===light.target).circuit
          assert.ok(island.offLights.has(circuit))
          slept.add(a.id)
        }
      }
      if(before[j]&&!a.p.lying) {
        assert.ok(Math.hypot(a.p.x-foot.x,a.p.y-foot.y,a.p.z-foot.z)<.03)
        woke.add(a.id)
      }
    }
  }
  assert.equal(slept.size,6);assert.equal(woke.size,6)
  assert.ok(actors.every(a=>a.cycles>0),actors.map(a=>a.state).join(', '))
})
