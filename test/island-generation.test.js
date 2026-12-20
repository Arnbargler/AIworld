import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { Island } from '../session.js'
import { prepareIsland } from '../island-generation.js'

const config={spacing:4,lakes:0,cities:1,citySize:2,smallHouses:12,smallParks:2,
  mediumParks:1,hospitals:1,population:24}
// Independent V8 threads/JIT may differ by a few ulps in trig/hypot.
// Compare the structure and exact IDs; permit only negligible float error.
function equivalent(actual,expected,path='world') {
  if(typeof expected==='number') {
    assert.ok(typeof actual==='number'&&Math.abs(actual-expected)<=1e-9,path)
  } else if(expected&&typeof expected==='object') {
    assert.ok(actual&&typeof actual==='object',path)
    assert.deepEqual(Object.keys(actual),Object.keys(expected),path)
    for(const key of Object.keys(expected)) equivalent(actual[key],expected[key],path+'.'+key)
  } else assert.equal(actual,expected,path)
}
const generate=(island,id,seed='Meadow',options=config)=>
  island.command(id,{type:'generate',revision:island.revision,seed,config:options})

test('background generation preserves the old island until a deterministic replacement is ready',async t=>{
  let now=0
  const island=new Island(()=>now)
  t.after(()=>island.close())
  island.build('Before',config)
  const host=island.join(),guest=island.join(),older=island.pathfinding
  const oldWorld=island.world,oldJson=island.json
  assert.equal(generate(island,guest),undefined)
  const done=generate(island,host)
  const worker=island.generationJob.worker
  assert.equal(island.snapshot().generation.state,'building')
  assert.equal(generate(island,host,'Duplicate'),false)
  assert.equal(island.revision,1)
  island.command(host,{revision:1,type:'input',yaw:0,pitch:0,keys:['KeyW']})
  const position=island.members.get(host).p.z
  for(let i=0;i<24;i++) island.advance()
  assert.notEqual(island.members.get(host).p.z,position)
  const beforeTime=island.worldTime()
  now+=1000
  assert.equal(island.worldTime(),beforeTime+1)
  assert.equal(island.world,oldWorld)
  assert.equal(island.json,oldJson)
  assert.equal(older.closed,false)
  await nextTurn()
  island.leave(guest)
  const newcomer=island.join()
  assert.equal(await done,true)
  assert.equal(island.revision,2)
  const expected=prepareIsland('Meadow',config,undefined,2)
  const {npcFocus:actualDemo,...actualWorld}=JSON.parse(island.json)
  const {npcFocus:expectedDemo,...expectedWorld}=JSON.parse(expected.json)
  equivalent(actualWorld,expectedWorld)
  // Equally short navigation ties can select a different intermediate
  // waypoint across V8 threads. Keep the resident, destinations and exact
  // approach endpoints unchanged; navigation geometry has its own tests.
  for(const key of ['id','activity','homeAddress','destinationAddress','role','shift'])
    assert.equal(actualDemo[key],expectedDemo[key])
  equivalent(actualDemo.route[0],expectedDemo.route[0])
  equivalent(actualDemo.route.at(-1),expectedDemo.route.at(-1))
  assert.equal(island.npcActors.size,expected.plans.length)
  assert.ok(island.npcActors.size>0)
  assert.deepEqual([...island.members.keys()],[host,newcomer])
  assert.equal(island.nextId,newcomer+1)
  assert.equal(older.closed,true)
  assert.equal(island.pathfinding.worker,worker)
  assert.equal(island.pathfinding.ready,true)
  const job=island.pathfinding.request('leisureTrip',{activities:['visitPark'],residentId:[...island.npcActors.keys()][0]})
  await job.done
  assert.equal(job.state,'ready')
  const status=island.snapshot().generation
  assert.equal(status.state,'ready')
  assert.ok(status.workerMs>0&&status.installMs>=0&&status.elapsedMs>=status.workerMs)
})

test('generation error leaves live state untouched and permits retry',async t=>{
  const island=new Island()
  t.after(()=>island.close())
  island.build('Before',config)
  const host=island.join(),player=island.members.get(host)
  const {world,json,pathfinding,revision}=island
  assert.equal(await generate(island,host,'Bad',{spacing:3}),false)
  assert.equal(island.snapshot().generation.state,'failed')
  assert.equal(island.world,world)
  assert.equal(island.json,json)
  assert.equal(island.revision,revision)
  assert.equal(island.members.get(host),player)
  assert.equal(island.pathfinding,pathfinding)
  assert.equal(pathfinding.closed,false)
  assert.equal(await generate(island,host,'Retry',{spacing:4,population:0}),true)
  assert.equal(island.world.seed,'Retry')
  assert.equal(island.pathfinding,null)
})

test('closing while first generation runs cancels it without publishing an island',async()=>{
  const island=new Island()
  const host=island.join()
  const done=generate(island,host)
  assert.equal(island.snapshot().revision,0)
  assert.equal(island.json,undefined)
  island.close()
  assert.equal(await done,false)
  assert.equal(island.generationJob,undefined)
  assert.equal(island.revision,0)
})
