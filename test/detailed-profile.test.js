import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { serverProfile,profileLocalSearch,stepProfileKeys } from '../server-profile.js'
import { workerRates,workerBreakdown,performancePanel,performanceReport } from '../client/performance.js'
import { optimizationKeys } from '../client/graphics.js'
import { connect } from '../network.js'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'

test('profiling windows partition sampled simulation phases and all network updates without double counting',()=>{
  const profile=serverProfile(0)
  profile.recordStep(4,{players:.2,needs:.1,admissions:.2,neighbors:.1,controller:2,
    movement:.8,steering:.3,gestures:.3,lighting:.2,pets:.1})
  profile.recordStep(8)
  profile.recordUpdate(20,{ticks:12,snapshot:3,interest:2,encode:1},{ms:2,calls:2,peak:1.5})
  assert.equal(profile.take(999),undefined)
  const p=profile.take(1000)
  assert.equal(p.steps,2)
  assert.equal(p.samples,1)
  assert.equal(p.stepAvgMs,6)
  assert.deepEqual(p.step.routine,[1.2,1.2])
  assert.deepEqual(p.step.walking,[.5,.5])
  assert.deepEqual(p.step.steering,[.3,.3])
  assert.ok(Math.abs(Object.values(p.step).reduce((n,[avg])=>n+avg,0)-4)<.005)
  assert.equal(p.updateAvgMs,20)
  assert.equal(p.mainBusyPercent,2)
  assert.deepEqual(p.update.other,[2,2])
  assert.deepEqual(p.local,{msPerUpdate:2,callsPerSecond:2,peakMs:1.5})
  assert.equal(profile.take(1500),undefined)
  assert.equal(profile.take(2000).samples,0)
  const island={localSearchProfile:{ms:0,calls:0,peak:0}}
  const result=profileLocalSearch(island,()=>({route:true}))
  assert.deepEqual(result,{route:true})
  assert.equal(island.localSearchProfile.calls,1)
  assert.ok(island.localSearchProfile.ms>=0)
})

test('worker utilization and request rates are counter deltas and ignore map resets',()=>{
  const a={ageMs:1000,busyMs:400,requests:8,searches:5,searchMs:250}
  const b={ageMs:2000,busyMs:900,requests:12,searches:7,searchMs:650}
  assert.deepEqual(workerRates(a,b),{busy:50,requests:4,searches:2,searchAvg:200})
  assert.equal(workerRates(b,a),null)
  assert.equal(workerRates(null,a),null)
})

test('profiling a real Island tick preserves NPC snapshots and does not change their update frequency',t=>{
  const config={spacing:4,lakes:0,cities:1,citySize:2,houses4:1,population:2,bungalows:0}
  const a=new Island(()=>0),b=new Island(()=>0)
  t.after(()=>{a.close();b.close()})
  for(const i of [a,b]){i.build('Meadow',config);joinGround(i)}
  for(let n=0;n<5;n++){
    const p={}
    const stepped=a.advance(p);assert.equal(b.advance(),stepped)
    assert.deepEqual(a.snapshot().npcs,b.snapshot().npcs)
    assert.equal(a.npcProfile,null)
    assert.ok(Number.isFinite(p.players))
    for(const key of ['controller','movement','steering','neighbors','gestures','lighting','pets'])
      if(stepped)assert.ok(Number.isFinite(p[key])&&p[key]>=0,key)
      else assert.equal(p[key],undefined,key)
  }
})

test('WebSocket profiling is opt-in, sent only to requesting viewers, and stops with the last viewer',async t=>{
  const members=new Map(),state={revision:1,players:[],npcs:[],vehicles:[]}
  let sampled=0,all=0,next=1,inspectorCalls=0
  const island={revision:1,world:{},members,npcActors:new Map(),worldTime:()=>0,
    fleet:{traffic:{stats:()=>({}),inspector(selected){inspectorCalls++;return {longest:[],selected}}}},routeRecoveryStats:{snapshot:()=>({stuck:2,pending:1,recovered:3,failed:4})},
    join(){const id=next++;members.set(id,true);state.players.push({id,x:0,y:0,z:0});return id},
    leave(id){members.delete(id);state.players=state.players.filter(p=>p.id!==id)},
    advance(p){all++;if(p){sampled++;p.controller=.1;p.movement=0;p.steering=0}},
    snapshot(){return state},command(){}}
  const http=createServer(),socketServer=connect(http,island),clients=[]
  t.after(async()=>{
    for(const socket of clients)socket.terminate()
    await new Promise(resolve=>socketServer.close(resolve))
    await new Promise(resolve=>http.close(resolve))
  })
  http.listen(0,'127.0.0.1');await once(http,'listening')
  const base='127.0.0.1:'+http.address().port
  async function join() {
    const socket=new WebSocket('ws://'+base+'/play',{origin:'http://'+base})
    clients.push(socket)
    const packets=[]
    socket.on('message',raw=>packets.push(JSON.parse(raw)))
    await once(socket,'message')
    return {socket,packets,send:enabled=>socket.send(JSON.stringify({type:'profiling',enabled,revision:1}))}
  }
  async function waitFor(client,predicate) {
    for(let n=0;n<100;n++) {
      const packet=client.packets.find(predicate)
      if(packet)return packet
      await once(client.socket,'message')
    }
    assert.fail('expected packet missing')
  }
  const a=await join(),b=await join()
  assert.equal(sampled,0)
  assert.equal(inspectorCalls,0)
  a.send(true)
  const packet=await waitFor(a,p=>p.profile)
  assert.ok(packet.profile.samples>0&&packet.profile.steps>packet.profile.samples)
  assert.ok(packet.profile.samples<=Math.ceil(packet.profile.steps/8)+1)
  assert.ok(stepProfileKeys.every(k=>packet.profile.step[k].every(Number.isFinite)))
  assert.ok(!b.packets.some(p=>p.profile))
  assert.deepEqual(packet.recovery,{stuck:2,pending:1,recovered:3,failed:4})
  assert.ok(!b.packets.some(p=>p.recovery))
  assert.equal(packet.leisure.walking,0)
  assert.ok(!b.packets.some(p=>p.leisure))
  assert.ok(a.packets.some(p=>p.trafficInspector))
  assert.ok(!b.packets.some(p=>p.trafficInspector))
  assert.ok(inspectorCalls<=3,'inspector uses a low-frequency sample')
  a.socket.send(JSON.stringify({type:'trafficInspect',id:5,revision:1}))
  await waitFor(a,p=>p.trafficInspector?.selected===5)
  const beforeCalls=inspectorCalls
  await new Promise(resolve=>setTimeout(resolve,180))
  assert.equal(inspectorCalls,beforeCalls,'selection sampling does not run every snapshot')
  a.send(false)
  await new Promise(resolve=>setTimeout(resolve,120))
  const previous=sampled,ticks=all
  await new Promise(resolve=>setTimeout(resolve,180))
  assert.equal(sampled,previous)
  assert.ok(all>ticks,'normal simulation must continue')
})

test('B and G panels toggle independently, retain settings and profile only while B is open',async()=>{
  const original=globalThis.document
  const ids=new Map(),listeners=new Map()
  function element(id) {
    if(!ids.has(id))ids.set(id,{id,children:[],replaceChildren(){this.children=[]},append(c){this.children.push(c)},hidden:['perf','settings-panel','devToggle','settingsToggle'].includes(id),disabled:false,value:'0',textContent:'',innerHTML:'',
      addEventListener(){},setAttribute(){},querySelector:sel=>sel==='canvas'?canvas:element('reset'),click(){this.onclick?.()},dispatchEvent(event){this['on'+event.type]?.({target:this})}})
    return ids.get(id)
  }
  const canvas={width:300,height:42,getContext:()=>({clearRect(){},fillRect(){}})}
  const doc={getElementById:element,createElement:()=>({setAttribute(){},textContent:''}),addEventListener:(name,fn)=>listeners.set(name,fn),pointerLockElement:null,exitPointerLock(){this.pointerLockElement=null}}
  globalThis.document=doc
  try {
    const toggles=[],network=[],rates=[],selected=[],maps=[],radii=[],resting=[],speeds=[],rules=[],signals=[],decisions=[],snapshotWorkers=[],gl={canvas:{addEventListener(){}},getExtension:()=>null}
    const panel=performancePanel(()=>{},gl,enabled=>network.push(enabled),enabled=>network.push(enabled),enabled=>toggles.push(enabled),hz=>rates.push(hz),id=>selected.push(id),()=>maps.push(true),()=>false,radius=>radii.push(radius),enabled=>resting.push(enabled),(vehicle,level)=>speeds.push([vehicle,level]),(rule,enabled)=>rules.push([rule,enabled]),seconds=>signals.push(seconds),enabled=>decisions.push(enabled),enabled=>snapshotWorkers.push(enabled))
    panel.enter({revision:1,config:{spacing:4}})
    assert.equal(panel.beginFrame(),null)
    assert.equal(element('devToggle').hidden,false)
    assert.equal(element('settingsToggle').hidden,false)
    doc.pointerLockElement={}
    panel.toggleSettings()
    assert.equal(doc.pointerLockElement,null,'G releases mouse capture for its controls')
    assert.equal(element('settings-panel').hidden,false)
    assert.equal(element('perf').hidden,true)
    assert.equal(panel.profiling(),false)
    assert.deepEqual(toggles,[])
    panel.toggle()
    assert.equal(panel.profiling(),true)
    assert.equal(element('perf-metrics').hidden,false)
    assert.equal(element('settings-panel').hidden,false)
    assert.deepEqual(toggles,[true])
    assert.equal(panel.options.hideNpcModels,false)
    assert.equal(panel.options.npcInterpolationLod,true)
    element('hideNpcModels').onchange({target:{checked:true}})
    assert.equal(panel.options.hideNpcModels,true)
    element('hideNpcModels').onchange({target:{checked:false}})
    element('npcInterpolationLod').onchange({target:{checked:false}})
    assert.equal(panel.options.npcInterpolationLod,false)
    element('npcInterpolationLod').onchange({target:{checked:true}})
    for(const key of ['buildingGeometryLod','npcGeometryLod','terrainGeometryLod','buildingComponents','staticMatrices','npcVisibilityCache','npcDistantInterpolation','dirtyGpuBuffers','staticTraversal','opaqueSortCache','sleepingNpcCache','buildingMixed']) {
      assert.equal(panel.options[key],false)
      element(key).onchange({target:{checked:true}})
      assert.equal(panel.options[key],true)
      for(const other of ['buildingGeometryLod','npcGeometryLod','terrainGeometryLod','buildingComponents','staticMatrices','npcVisibilityCache','npcDistantInterpolation','dirtyGpuBuffers','staticTraversal','opaqueSortCache','sleepingNpcCache','buildingMixed'].filter(k=>k!==key))
        assert.equal(panel.options[other],false)
      element(key).onchange({target:{checked:false}})
    }
    assert.deepEqual(network,[],'all geometry controls are entirely local')
    // Model actual checkbox state before exercising the real buttons.
    for(const key of [...optimizationKeys,'uncapped','nav','npcDetail','hideNpcModels'])
      element(key).checked=panel.options[key]
    const excluded=Object.fromEntries(['uncapped','nav','npcDetail','hideNpcModels'].map(key=>[key,panel.options[key]]))
    element('optimizations-none').click()
    for(const key of optimizationKeys)assert.equal(panel.options[key],false,key)
    assert.deepEqual(network,[false,false])
    element('optimizations-all').click()
    for(const key of optimizationKeys)assert.equal(panel.options[key],true,key)
    assert.deepEqual(network,[false,false,true,true])
    for(const [key,value] of Object.entries(excluded))assert.equal(panel.options[key],value,key)
    // Restore original toggles for the remaining diagnostic expectations.
    for(const key of optimizationKeys)if(!['npcBatching','npcCulling','npcInterpolationLod','npcStreaming','npcDelta','npcAnimationLod','npcNameCulling'].includes(key)){
      element(key).checked=false;element(key).onchange({target:element(key)})
    }
    const currentProfile=panel.beginFrame()
    element('closeSettings').click()
    assert.equal(element('settings-panel').hidden,true)
    assert.equal(element('perf').hidden,false)
    assert.equal(panel.options.frameProfile,currentProfile,'closing G leaves active profiling alone')
    panel.toggleSettings()
    assert.equal(element('settings-panel').hidden,false)
    assert.equal(element('perf-metrics').hidden,false)
    assert.deepEqual(toggles,[true])
    panel.snapshot({players:[],vehicles:[],npcs:[],stepMs:.25,npcHz:60},false)
    assert.equal(element('npcHz').disabled,true)
    element('npcHz').onchange({target:element('npcHz')})
    assert.deepEqual(rates,[])
    panel.snapshot({players:[],vehicles:[],npcs:[],stepMs:.25,npcHz:60},true)
    assert.equal(element('npcHz').disabled,false)
    assert.equal(element('npcHz').value,'60')
    const rest=element('restingNpcEvents')
    panel.snapshot({npcHz:60,restingNpcEvents:true},false)
    assert.equal(rest.disabled,true)
    rest.onchange({target:rest})
    assert.deepEqual(resting,[])
    panel.snapshot({npcHz:60,restingNpcEvents:true},true)
    assert.equal(rest.disabled,false)
    assert.equal(rest.checked,true)
    rest.checked=false;rest.onchange({target:rest})
    assert.deepEqual(resting,[false])
    panel.snapshot({npcHz:60,restingNpcEvents:false},true)
    assert.equal(rest.checked,false)
    const decision=element('separatedNpcDecisions')
    panel.snapshot({npcHz:60,separatedNpcDecisions:true},false)
    assert.equal(decision.disabled,true);decision.onchange({target:decision})
    assert.deepEqual(decisions,[])
    panel.snapshot({npcHz:60,separatedNpcDecisions:true},true)
    assert.equal(decision.disabled,false);assert.equal(decision.checked,true)
    decision.checked=false;decision.onchange({target:decision})
    assert.deepEqual(decisions,[false])
    panel.snapshot({npcHz:60,separatedNpcDecisions:false},true)
    assert.equal(decision.checked,false)
    const snapshotWorker=element('snapshotWorkerEnabled')
    panel.snapshot({npcHz:60,snapshotWorkerEnabled:false},false)
    assert.equal(snapshotWorker.disabled,true);snapshotWorker.onchange({target:snapshotWorker})
    assert.deepEqual(snapshotWorkers,[])
    panel.snapshot({npcHz:60,snapshotWorkerEnabled:false},true)
    assert.equal(snapshotWorker.checked,false);assert.equal(snapshotWorker.disabled,false)
    snapshotWorker.checked=true;snapshotWorker.onchange({target:snapshotWorker})
    assert.deepEqual(snapshotWorkers,[true])
    panel.snapshot({npcHz:60,snapshotWorkerEnabled:true,snapshotWorkerStatus:'ready'},true)
    assert.equal(snapshotWorker.checked,true)
    const radius=element('pedestrianStopRadius')
    panel.snapshot({npcHz:60,pedestrianStopRadius:20},true)
    assert.equal(radius.disabled,false)
    assert.equal(radius.value,'20')
    radius.value='8';radius.oninput()
    panel.snapshot({npcHz:60,pedestrianStopRadius:20},true)
    assert.equal(radius.value,'8','snapshots must not interrupt a drag')
    assert.deepEqual(radii,[])
    radius.onchange()
    assert.deepEqual(radii,[8])
    panel.snapshot({npcHz:60,pedestrianStopRadius:8},true)
    assert.equal(element('pedestrianStopRadiusValue').textContent,'8 m')
    panel.snapshot({npcHz:60,pedestrianStopRadius:0},false)
    assert.equal(radius.disabled,true)
    assert.equal(element('pedestrianStopRadiusValue').textContent,'Off')
    radius.onchange()
    assert.deepEqual(radii,[8])
    panel.snapshot({npcHz:60,pedestrianStopRadius:8},true)

    const carSpeed=element('carSpeedLevel'),busSpeed=element('busSpeedLevel')
    panel.snapshot({npcHz:60,carSpeedLevel:5,busSpeedLevel:5},true)
    assert.equal(carSpeed.value,'5');assert.equal(busSpeed.value,'5')
    assert.equal(carSpeed.min,'1');assert.equal(busSpeed.max,'20')
    assert.equal(carSpeed.disabled,false);assert.equal(busSpeed.disabled,false)
    carSpeed.value='20';carSpeed.oninput()
    panel.snapshot({npcHz:60,carSpeedLevel:5,busSpeedLevel:5},true)
    assert.equal(carSpeed.value,'20','drag remains uninterrupted')
    assert.deepEqual(speeds,[])
    carSpeed.onchange()
    busSpeed.value='1';busSpeed.oninput();busSpeed.onchange()
    assert.deepEqual(speeds,[['car',20],['bus',1]])
    panel.snapshot({npcHz:60,carSpeedLevel:5,busSpeedLevel:5},true)
    assert.equal(carSpeed.value,'20');assert.equal(busSpeed.value,'1')
    panel.snapshot({npcHz:60,carSpeedLevel:20,busSpeedLevel:1},true)
    assert.equal(element('carSpeedLevelValue').textContent,'20')
    assert.equal(element('carSpeedLevelValue').title,'115.2 km/h cruise target')
    panel.snapshot({npcHz:60,carSpeedLevel:5,busSpeedLevel:8},false)
    assert.equal(carSpeed.disabled,true);assert.equal(busSpeed.disabled,true)
    assert.equal(carSpeed.value,'5');assert.equal(busSpeed.value,'8')
    carSpeed.onchange();busSpeed.onchange()
    assert.deepEqual(speeds,[['car',20],['bus',1]])

    const bypass=element('safeTurnBypass'),priority=element('crossingPriority')
    panel.snapshot({npcHz:60,safeTurnBypass:false,crossingPriority:false},true)
    assert.equal(bypass.disabled,false);assert.equal(priority.disabled,false)
    assert.equal(bypass.checked,false);assert.equal(priority.checked,false)
    bypass.checked=true;bypass.onchange()
    panel.snapshot({npcHz:60,safeTurnBypass:false,crossingPriority:false},true)
    assert.equal(bypass.checked,true,'pending change survives old snapshot')
    assert.equal(priority.checked,false)
    panel.snapshot({npcHz:60,safeTurnBypass:true,crossingPriority:false},true)
    priority.checked=true;priority.onchange()
    assert.deepEqual(rules,[['safeTurnBypass',true],['crossingPriority',true]])
    panel.snapshot({npcHz:60,safeTurnBypass:true,crossingPriority:true},false)
    assert.equal(priority.disabled,true);assert.equal(bypass.disabled,true)
    priority.onchange();assert.equal(rules.length,2)
    const lightweight=element('lightweightStoppedVehicles')
    panel.snapshot({npcHz:60,lightweightStoppedVehicles:true},true)
    assert.equal(lightweight.checked,true);assert.equal(lightweight.disabled,false)
    lightweight.checked=false;lightweight.onchange()
    assert.deepEqual(rules.at(-1),['lightweightStoppedVehicles',false])
    panel.snapshot({npcHz:60,lightweightStoppedVehicles:true},true)
    assert.equal(lightweight.checked,false,'pending fast-path setting survives an old snapshot')
    panel.snapshot({npcHz:60,lightweightStoppedVehicles:false},false)
    assert.equal(lightweight.disabled,true)
    const lights=element('trafficLightsEnabled'),green=element('greenPhaseSeconds')
    panel.snapshot({npcHz:60,trafficLightsEnabled:true,greenPhaseSeconds:20},true)
    assert.equal(lights.checked,true);assert.equal(lights.disabled,false)
    assert.equal(String(green.value),'20');assert.equal(green.disabled,false)
    lights.checked=false;lights.onchange();green.value='12';green.oninput();green.onchange()
    assert.deepEqual(rules.at(-1),['trafficLightsEnabled',false]);assert.deepEqual(signals,[12])
    panel.snapshot({npcHz:60,trafficLightsEnabled:true,greenPhaseSeconds:20},true)
    assert.equal(lights.checked,false);assert.equal(green.value,'12')
    panel.snapshot({npcHz:60,trafficLightsEnabled:false,greenPhaseSeconds:12},false)
    assert.equal(lights.disabled,true);assert.equal(green.disabled,true)
    panel.snapshot({npcHz:60,carSpeedLevel:5,busSpeedLevel:8},true)
    element('npcHz').value='120'
    element('npcHz').onchange({target:element('npcHz')})
    assert.deepEqual(rates,[120])
    panel.snapshot({players:[],vehicles:[],npcs:[],stepMs:.25,npcHz:120,recovery:{stuck:2,pending:1,recovered:3,failed:4,fan:5,grid:6,outdoor:7,bridge:8,escapes:9},pathfinding:{state:'idle',queued:0,kinds:{recoverRoute:{searches:5,ms:10}}}},true)
    assert.equal(element('npcHz').value,'120')
    panel.profileMessage(.3,.4)
    panel.profileNpcSnapshot(.1,.2)
    const p=panel.beginFrame()
    Object.assign(p,{total:6,interpolate:1,npcSync:1,npcPose:1,buildingCull:.5,submit:2})
    panel.frame(1000,{info:{render:{triangles:123,calls:4},memory:{textures:3}},domElement:{width:1280,height:720}},
      {stats:()=>({npcCounts:{visible:4,offscreen:2,occluded:1,updated:3,reused:1,tagsVisible:2,tagTextures:2},meshes:1,instances:2,bytes:0,shadow:0})},
      {up:1,down:2},p)
    assert.equal(element('exportPerf').disabled,false)
    const create=doc.createElement
    let downloaded
    doc.createElement=tag=>tag==='a'?{click(){downloaded=this}}:create(tag)
    element('exportPerf').click()
    assert.match(downloaded.download,/^AIworld-B-.*\.txt$/)
    assert.match(await (await fetch(downloaded.href)).text(),/AIworld — Performance B export/)
    doc.createElement=create
    assert.match(element('serverStats').innerHTML,/Lightweight stopped vehicles/)
    assert.match(element('serverStats').innerHTML,/Snapshot worker · last profile window/)
    assert.match(element('serverStats').innerHTML,/Frames submitted \/ completed \/ skipped/)
    assert.match(element('serverStats').innerHTML,/Main delivery \/ sends/)
    assert.match(element('serverStats').innerHTML,/Stopped fast path · queue\/junction \/ lifeform/)
    assert.match(element('serverStats').innerHTML,/Decision gate overhead/)
    assert.match(element('serverStats').innerHTML,/Decision controller calls saved/)
    assert.match(element('serverStats').innerHTML,/NPC routine\/controller/)
    assert.match(element('serverStats').innerHTML,/Controller skips · sleeping \/ seated \/ lying/)
    assert.match(element('serverStats').innerHTML,/Rest controller \/ gesture calls saved per sec/)
    assert.match(element('workerStats').innerHTML,/Busy during window/)
    assert.match(element('workerStats').innerHTML,/Currently stuck \/ pending searches<span>2 \/ 1/)
    assert.match(element('workerStats').innerHTML,/Recovered \/ exhausted attempts<span>3 \/ 4/)
    assert.match(element('workerStats').innerHTML,/Fan \/ grid rejoins<span>5 \/ 6/)
    assert.match(element('workerStats').innerHTML,/Outdoor \/ clearance bridge rejoins<span>7 \/ 8/)
    assert.match(element('workerStats').innerHTML,/Temporary escape moves<span>9/)
    assert.match(element('workerStats').innerHTML,/Average recovery search \(ms\)<span>2.00/)
    assert.match(element('clientStats').innerHTML,/NPC track\/inspector update/)
    assert.match(element('clientStats').innerHTML,/NPC interpolation samples \/ reused/)
    assert.match(element('clientStats').innerHTML,/Building LOD full \/ medium \/ far/)
    assert.match(element('clientStats').innerHTML,/Component draws before \/ after/)
    assert.match(element('clientStats').innerHTML,/Component draws saved \/ active pools/)
    assert.match(element('clientStats').innerHTML,/Static transforms cached \/ roots/)
    assert.match(element('clientStats').innerHTML,/Distant gait samples \/ reused/)
    assert.match(element('clientStats').innerHTML,/Visibility guard hits \/ proofs/)
    assert.match(element('clientStats').innerHTML,/Tracked buffer marks \/ skipped/)
    assert.match(element('clientStats').innerHTML,/Static matrix visits skipped \/ roots/)
    assert.match(element('clientStats').innerHTML,/Opaque sort reuses \/ sorts \/ items/)
    assert.match(element('clientStats').innerHTML,/Sleeping tracks \/ joint poses reused/)
    assert.match(element('clientStats').innerHTML,/Mixed component draws before \/ after/)
    assert.match(element('clientStats').innerHTML,/NPC geom LOD full \/ simple \/ tiny/)
    assert.match(element('clientStats').innerHTML,/Terrain LOD full \/ medium \/ far/)
    assert.match(element('clientStats').innerHTML,/6\.00 \/ 6\.00/)
    const car={id:5,wait:120,speed:0,reason:'following',position:{x:1,y:18,z:2},lane:3,run:1,nextLane:4,held:[],blocker:{kind:'car',id:6}}
    const leader={...car,id:6,reason:'pedestrian',blocker:{kind:'resident',name:'Test Sim',waitingForCar:6,position:car.position}}
    panel.snapshot({npcHz:120,trafficInspector:{longest:[{nodes:[car,leader],cycle:true}],selected:null}})
    element('traffic-waiters').children[0].onclick()
    assert.equal(panel.options.trafficSelected,5)
    assert.ok(element('traffic-detail').children.some(c=>c.textContent.includes('mutual wait / cycle')))
    assert.ok(element('traffic-detail').children.some(c=>c.textContent==='Locate Car #6'))
    element('traffic-map').click()
    assert.deepEqual(maps,[true])
    assert.equal(panel.options.trafficSelected,5,'locator persists with B closed')
    assert.equal(panel.profiling(),false)
    assert.equal(panel.beginFrame(),null)
    assert.deepEqual(toggles,[true,false])
    assert.equal(element('settings-panel').hidden,false,'traffic map closes B only')
    panel.toggle()
    element('traffic-clear').click()
    assert.equal(panel.options.trafficSelected,null)
    assert.deepEqual(selected.slice(-3),[5,5,null])
    panel.offline()
    assert.equal(panel.profiling(),false)
    for(const id of ['perf','settings-panel','devToggle','settingsToggle'])assert.equal(element(id).hidden,true)

  } finally {globalThis.document=original}
})

test('worker breakdown ranks completed search costs by kind, not cumulative history',()=>{
  const a={ageMs:1000,busyMs:400,requests:8,searches:5,searchMs:250,
    kinds:{inspectionTour:{searches:4,ms:240,noRoute:0,rejected:0},unhousedTrip:{searches:1,ms:10,noRoute:0,rejected:0}}}
  const b={ageMs:2000,busyMs:1400,requests:18,searches:9,searchMs:1150,
    kinds:{inspectionTour:{searches:5,ms:340,noRoute:0,rejected:0},unhousedTrip:{searches:4,ms:810,noRoute:1,rejected:2}}}
  assert.deepEqual(workerBreakdown(a,b).map(({kind,searches,ms,noRoute,rejected})=>({kind,searches,ms,noRoute,rejected})),[
    {kind:'unhousedTrip',searches:3,ms:800,noRoute:1,rejected:2},
    {kind:'inspectionTour',searches:1,ms:100,noRoute:0,rejected:0}])
  assert.deepEqual(workerBreakdown(b,a),[])
})

test('performance text export includes every metric section, off-screen values and raw samples',()=>{
  const metric=(label,value)=>({firstChild:{textContent:label},querySelector:()=>({textContent:value})})
  const heading=textContent=>({textContent,querySelector:()=>null})
  const els={
    rate:{textContent:'60 FPS'},gpuRate:{textContent:'2.3 ms'},serverRate:{textContent:'33 ms'},populationRate:{textContent:'1002 active'},
    comparison:{textContent:'Baseline comparison'},'traffic-waiters':{children:[{textContent:'Bus #10 · 83 s'}]},
    'traffic-detail':{children:[{textContent:'Wait chain'}]},serverStats:{children:[heading('Per physics tick'),metric('Decision selection','0.01 / 0.04'),heading('Autonomous traffic'),metric('Last off-screen row','42')]},
    workerStats:{children:[metric('Worker queue','2')]},clientStats:{children:[metric('Rendered scene','1000 triangles')]}
  }
  const report=performanceReport(id=>els[id],{capturedAt:'2026-12-25T12:00:00Z',seed:'Meadow',revision:3,worldTime:1000,
    settings:{npcHz:60,separatedNpcDecisions:true,lightweightStoppedVehicles:false,snapshotWorkerEnabled:true,snapshotWorkerStatus:'ready'},serverProfile:{samples:8,snapshotWorker:{submitted:29,completed:28,skipped:1}},trafficWorkload:{hz:20,counts:{fastQueueStops:5}}})
  for(const expected of ['AIworld','Meadow','npcHz: 60','separatedNpcDecisions: true','lightweightStoppedVehicles: false','snapshotWorkerEnabled: true','snapshotWorkerStatus: ready','"submitted": 29','"fastQueueStops": 5','60 FPS','Bus #10','Wait chain','Decision selection: 0.01 / 0.04','Last off-screen row: 42','Worker queue: 2','Rendered scene: 1000 triangles','"samples": 8','"hz": 20'])
    assert.ok(report.includes(expected),expected)
})
