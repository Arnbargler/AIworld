import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { tick } from '../client/movement.js'
import { residentHomes } from '../resident-homes.js'
import { siteInteractions,siteRouteBlocked,siteBlocked,furnitureId } from '../client/buildings.js'
import { furnitureMoveRoute,runFurnitureMove,finishFurnitureMove } from '../furniture-moves.js'
import { npcActions } from '../npc-actions.js'
import { curtainPacket } from '../network.js'
import { buildingScene } from '../client/assets/buildings/render.js'

test('a real furniture chore walks, lifts, carries, commits and returns; cancellation restores original state',async t=>{
  const island=new Island(()=>0)
  t.after(()=>island.close())
  island.build('Meadow',{spacing:4,lakes:0,cities:0,bungalows:0,apartments2:1,population:10})
  let now=0
  island.worldTime=()=>now
  const residents=residentHomes(island.world)
  const resident=residents.find(r=>{
    const actor=island.npcActors.get(r.record.id)
    return actor&&r.site.amenities.some((a,index)=>a.slots?.length>1&&a.unit===r.home.unit&&furnitureMoveRoute(island.world,r,{start:actor.p,index,choice:1-a.choice,seconds:120,speed:1.5}))
  })
  assert.ok(resident,'at least one actual resident has a safe move')
  const actor=island.npcActors.get(resident.record.id),origin={...actor.p}
  const scene=buildingScene(JSON.parse(island.json),{value:0})
  const peer={}
  assert.deepEqual(curtainPacket(island.snapshot(),peer).furniture,[])
  const context={island,actor,bindings:{deadline:120},memory:{}}
  assert.equal(runFurnitureMove(context,npcActions),'running')
  await island.pathfinding.idle()
  const move=context.memory.furniture,{site,a,choice}=move,id=furnitureId(site,a)
  assert.ok(context.memory.handle.result)
  const source=a.slots[a.choice],destination=a.slots[choice]
  const before=siteInteractions(site).find(o=>o.id===id).slots[0].anchor
  const mesh=scene.root.getObjectByName('home-'+a.kind)
  const originalMatrix=mesh.instanceMatrix.array.slice()
  const poses=new Set(),phases=new Set()
  let result='running'
  for(let i=0;i<120/tick&&result==='running';i++){
    now+=tick
    result=runFurnitureMove(context,npcActions)
    if(actor.p.workPose)poses.add(actor.p.workPose)
    const packet=curtainPacket(island.snapshot(),peer)
    if(packet.furniture?.length){
      for(const r of packet.furniture)phases.add(r.phase)
      scene.syncFurniture(packet.furniture)
    }
    if(i%20===0)scene.animateFurniture(new Map([[actor.id,actor.p]]),now)
  }
  assert.equal(result,'done')
  assert.deepEqual([...poses],['pickupFurniture','carryFurniture','putDownFurniture'])
  assert.deepEqual([...phases],['pickup','carry','putDown','placed'])
  assert.equal(a.choice,choice)
  assert.notDeepEqual(siteInteractions(site).find(o=>o.id===id).slots[0].anchor,before)
  assert.notDeepEqual(mesh.instanceMatrix.array,originalMatrix)
  assert.ok(siteBlocked(site,destination.x,destination.z,destination.y,undefined,0))
  for(const p of [source,destination])assert.ok(siteRouteBlocked(site,p.x,p.z,p.y,undefined,.3))
  assert.ok(Math.hypot(actor.p.x-origin.x,actor.p.z-origin.z)<.01)
  assert.equal(island.overrideReservations.size,0)
  assert.equal(island.furnitureStats.completed,1)
  assert.equal(island.furnitureStats.active,0)
  assert.ok(!('furniture' in curtainPacket(island.snapshot(),peer)))
  assert.equal(curtainPacket(island.snapshot(),{}).furniture[0].choice,choice)
  // Request another move (possibly a different object). Interrupt after
  // pickup; the old slot and object identity survive, without a watchdog.
  context.memory={};context.bindings.deadline=now+120
  assert.equal(runFurnitureMove(context,npcActions),'running')
  await island.pathfinding.idle()
  const second=context.memory.furniture,old=second.a.choice
  for(let i=0;i<120/tick&&second.phase!=='carry';i++){
    now+=tick
    if(runFurnitureMove(context,npcActions)!=='running')break
  }
  assert.equal(second.phase,'carry')
  finishFurnitureMove(island,actor,context.memory)
  assert.equal(second.a.choice,old)
  assert.equal(second.a.carrier,null)
  assert.equal(actor.p.workPose,undefined)
  assert.equal(island.overrideReservations.size,0)
  assert.equal(island.furnitureStats.rolledBack,1)
  assert.equal(island.furnitureStats.active,0)
})
