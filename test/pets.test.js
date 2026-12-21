import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Island } from '../session.js'
import { prepareIsland } from '../island-generation.js'
import { petParkEntry,petTrip } from '../pet-routes.js'
import { advancePet } from '../npc-pets.js'
import { localPoint,siteAt } from '../client/buildings.js'
import { npcInterest,npcSnapshotContext } from '../npc-interest.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'
import { remotePlayers } from '../client/shared.js'
import { dog1 } from '../client/assets/animals/dog1.js'
import { cat1 } from '../client/assets/animals/cat1.js'
import { streamedCharacters } from '../client/npcs.js'
import { tick } from '../client/movement.js'

const config={spacing:4,lakes:0,cities:1,citySize:3,pocketParks:3,population:0}
const ids=['npc:dog1','npc:cat1']
const napPoint=(world,actor)=>{
  const site=world.pocketParks.find(p=>p.id===actor.at.parkId)
  assert.equal(siteAt(world,actor.p.x,actor.p.z),site)
  const q=localPoint(site,actor.p.x,actor.p.z)
  assert.ok(Math.abs(q.x)>2&&Math.abs(q.x)<4&&q.z>2&&q.z<5)
  assert.ok(!actor.p.seated&&!actor.p.lying)
}
test('both animals retain stable roster identity and independent lawn nap starts outside the human population cap',t=>{
  const prepared=prepareIsland('Meadow',config,undefined,1),{world,pets}=prepared
  assert.deepEqual(world.petActive,ids)
  assert.deepEqual(pets.map(p=>p.id),ids)
  assert.equal(new Set(pets.map(p=>p.parkId)).size,2)
  assert.equal(world.population.npcs.length,2)
  assert.equal(world.spawnNpcs.length,0)
  assert.equal(world.npcActive.length,0)
  assert.deepEqual(JSON.parse(prepared.json).petActive,ids)
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.install(prepared)
  assert.equal(island.npcActors.size,0)
  assert.equal(island.petActors.size,2)
  assert.ok(island.pathfinding)
  for(const actor of island.petActors.values()) {
    napPoint(world,actor)
    assert.equal(actor.p.gesture,'petNap')
    assert.equal(actor.record.home,null)
    assert.equal(actor.record.job,null)
  }
  const start=island.snapshot().npcs
  assert.deepEqual(start.map(n=>n.id),ids)
  assert.ok(start.every(n=>n.state==='Napping in park'&&n.gesture==='petNap'))
  island.advance() // no players: no animal routines or wakeups
  assert.deepEqual(island.snapshot().npcs,start)
})

test('real background routes walk each animal to another park, nap, then travel again; shared streaming sees live pets',async t=>{
  let ms=0
  const island=new Island(()=>ms)
  t.after(()=>island.close())
  island.build('Meadow',config)
  const player=island.join()
  ms=20000;island.advance();island.advance()
  await island.pathfinding.idle()
  // Consume worker results at the next live NPC update, not inside the worker.
  island.advance();island.advance()
  for(const actor of island.petActors.values()) {
    const first=actor.at.parkId
    assert.equal(actor.action,'petWalk')
    assert.ok(actor.route.length>2)
    assert.notEqual(actor.destination.parkId,first)
    let moved=false
    for(let i=0;i<120*400&&actor.cycles<1;i++) {
      const old={...actor.p}
      ms+=tick*1000
      advancePet(island,actor)
      const separation=Math.hypot(actor.p.x-old.x,actor.p.z-old.z)
      assert.ok(separation<=actor.walkingSpeed*tick+1e-7,'no teleport')
      moved ||= separation>0
    }
    assert.ok(moved)
    assert.equal(actor.cycles,1,actor.state)
    assert.notEqual(actor.at.parkId,first)
    assert.equal(actor.p.gesture,'petNap')
    napPoint(island.world,actor)
  }
  const snapshot=island.snapshot(),context=npcSnapshotContext(snapshot,island.world)
  const interest=npcInterest(player)
  interest.setEnabled(false)
  assert.deepEqual(interest.snapshot(snapshot,context).npcs.map(n=>n.id),ids)
  const remote=remotePlayers()
  remote.update(snapshot.npcs)
  assert.ok(remote.sample(1,tick).every(p=>p.gesture==='petNap'))
  const dog=island.petActors.get(ids[0])
  ms=(dog.until-island.worldTime())*1000+ms+100
  advancePet(island,dog)
  await island.pathfinding.idle()
  advancePet(island,dog)
  assert.equal(dog.action,'petWalk')
  assert.notEqual(dog.destination.parkId,dog.at.parkId)
})

test('one park offers a second reachable nap spot, no parks retain the original static animals',t=>{
  const one=new Island(()=>0)
  t.after(()=>one.close())
  one.build('Meadow',{...config,pocketParks:1})
  assert.equal(one.petActors.size,2)
  for(const actor of one.petActors.values()) {
    const species=actor.record.species,from=actor.at,to={parkId:from.parkId,spot:1}
    const route=petTrip(one.world,{species,from,to})
    assert.ok(route?.length>2)
    assert.notDeepEqual(route.at(-1),route[0])
    assert.deepEqual(route.at(-1),petParkEntry(one.world,one.world.pocketParks[0],species,1).at(-1))
  }
  const none=prepareIsland('Meadow',{...config,pocketParks:0},undefined,1)
  assert.deepEqual(none.world.petActive,[])
  assert.deepEqual(none.world.spawnNpcs.map(n=>n.npcId),ids)
  assert.equal(none.pets.length,0)
})

test('both quadrupeds visibly lower and fold into grounded naps, then return to normal gait',()=>{
  for(const factory of [dog1,cat1]) {
    const rig=factory(),p={x:3,y:5,z:2,yaw:.7}
    const bounds=()=>{rig.root.updateMatrixWorld(true);return new T.Box3().setFromObject(rig.body,true)}
    rig.pose(p,false,()=>p.y);const stand=bounds()
    rig.pose({...p,gesture:'petNap'},false,()=>p.y);const rest=bounds()
    assert.ok(rest.max.y<stand.max.y-.12,factory.name)
    assert.ok(Math.abs(rest.min.y-p.y)<.015,factory.name)
    assert.ok(rig.legs.every(l=>Math.abs(l.upper.rotation.x)>1))
    rig.pose({...p,forward:1,phase:1.2},false,()=>p.y)
    const walk=bounds()
    assert.ok(walk.max.y>rest.max.y+.12)
    assert.ok(rig.legs.every(l=>l.upper.rotation.z===0))
    rig.pose({...p,gesture:'petNap'},false,()=>p.y)
    assert.ok(Math.abs(bounds().min.y-p.y)<.015)
  }
})

test('live pet snapshots drive streamed quadrupeds and animate naps with existing client lifecycle',()=>{
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  try {
    const records=new Map(ids.map((id,i)=>[id,{id,name:i?'Cat1':'Dog1',model:i?'cat1':'dog1',species:i?'cat':'dog'}]))
    const stream=streamedCharacters(records)
    const poses=ids.map((id,i)=>({id,x:i*2,y:0,z:0,yaw:0,gesture:'petNap',state:'Napping in park'}))
    const decoder=npcDeltaDecoder()
    assert.deepEqual(decoder.decode({revision:1,npcs:poses}).npcs,poses)
    stream.sync(poses,true,true)
    for(const p of poses) {
      const a=stream.loaded.get(p.id)
      a.update(p,false,1)
      const target=a.pickTarget()
      assert.ok(target?.body)
      assert.ok(target.tag.position.y<1)
      const body=target.body.getObjectByName('body'),nap=body.position.y
      a.update({...p,gesture:undefined,forward:1.2,phase:1.5,state:'Walking to park'},false,1.1)
      assert.ok(body.position.y>nap)
    }
    stream.dispose()
  } finally {
    if(old===undefined)delete globalThis.document
    else globalThis.document=old
  }
})
