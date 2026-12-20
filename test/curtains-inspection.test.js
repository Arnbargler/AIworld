import test from 'node:test'
import assert from 'node:assert/strict'
import { curtainPacket } from '../network.js'
import { Island } from '../session.js'
import { joinGround } from '../fixtures/players.js'
import { lowRiseDesigns } from '../client/assets/buildings/low-rise-designs.js'
import { lowRiseSites } from '../client/assets/buildings/low-rise-sites.js'
import { siteInteractions } from '../client/buildings.js'
import { aimedInteraction } from '../client/assets/buildings/interaction-runtime.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { hasCurtains,residentialPanes,initialCurtainMask,maskClosed,privateWindow,curtainWords } from '../client/assets/buildings/curtains.js'
import { advanceNpc,chooseScheduledActivity } from '../npc-controller.js'
import { scheduleClock,secondsAtMinute } from '../npc-schedule.js'
import { overrideReady } from '../npc-overrides.js'
import { tick } from '../client/movement.js'

const site=type=>({type,id:0,x:0,y:0,z:0,turn:0})
const key=type=>lowRiseSites[type]?.key??({apartments1:'apartments',bungalow:'bungalows'})[type]
function aim(slot,p) {
  const [x,y,z]=p,[ax,ay,az]=slot.anchor
  const pose={x,y,z,yaw:Math.atan2(x-ax,z-az),pitch:0,grounded:true,vehicleId:null}
  for(let i=0;i<10;i++) pose.pitch=Math.atan2(ay-y-1.7,Math.hypot(ax-x,az-z)-(.09+.15*Math.max(0,-pose.pitch)))
  return pose
}
test('every residential pane has a unique curtain, common glazing starts open, private glazing is seeded',()=>{
  let closed=0,total=0
  for(const type of ['bungalow','apartments1',...Object.keys(lowRiseDesigns)].filter(hasCurtains)) {
    const b=site(type),panes=residentialPanes(type)
    const windows=siteInteractions(b).filter(o=>o.model==='curtain')
    assert.equal(windows.length,panes.length,type)
    assert.equal(new Set(windows.map(o=>o.id)).size,windows.length)
    const mask=initialCurtainMask('Meadow',b)
    assert.equal(mask.length,curtainWords)
    assert.deepEqual(mask,initialCurtainMask('Meadow',b))
    for(const [i,o] of windows.entries()) {
      assert.equal(o.windowIndex,i)
      assert.ok(o.slots[0].approaches.length,o.id)
      assert.deepEqual(o.slots[0].actions,['open','close','inspect'])
      assert.equal(o.privateWindow,privateWindow(type,panes[i]))
      if(!o.privateWindow) assert.equal(maskClosed(mask,i),false)
      else {total++;closed+=Number(maskClosed(mask,i));if(type.startsWith('apartments')) assert.ok(o.residenceId)}
    }
  }
  assert.ok(closed/total>.4&&closed/total<.6)
  for(const type of ['hospital','pub','school','fastFood2']) assert.ok(!siteInteractions(site(type)).some(o=>o.model==='curtain'))
})

test('player curtain changes are validated, idempotent and use existing instanced glass',t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:1,population:0})
  t.after(()=>island.close())
  const b=island.world.bungalows[0],object=siteInteractions(b).find(o=>o.model==='curtain'),slot=object.slots[0]
  const id=joinGround(island),player=island.members.get(id)
  const pose=aim(slot,slot.approaches[0])
  Object.assign(player.p,pose)
  assert.equal(aimedInteraction(island.world,player.p,island.openDoors)?.object.id,object.id)
  const before=island.curtainClosed(object),action=before?'open':'close'
  const scene=buildingScene(island.world,{value:0})
  const mesh=scene.root.children.find(m=>m.name==='windows'&&m.geometry.attributes.curtainMask)
  const attr=mesh.geometry.attributes.curtainMask
  const vertices=mesh.geometry.attributes.position.count
  assert.equal(mesh.geometry.attributes.curtainIndex.count,vertices)
  assert.equal(maskClosed(attr.array,object.windowIndex),before)
  island.command(id,{type:'action',revision:island.revision,target:object.id,slot:slot.id,action})
  assert.equal(island.curtainClosed(object),!before)
  assert.equal(island.curtainVersion,1)
  assert.ok(player.point)
  assert.ok(island.performAction(id,action,object.id,slot.id))
  assert.equal(island.curtainVersion,1)
  const masks=island.snapshot().curtainMasks
  scene.syncCurtains(masks)
  assert.equal(maskClosed(attr.array,object.windowIndex),!before)
  assert.equal(mesh.geometry.attributes.position.count,vertices)
  assert.equal(mesh.material.opacity,.28)
  const shader={vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>',uniforms:{}}
  mesh.material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/curtainMask/)
  assert.match(shader.fragmentShader,/diffuseColor.a=mix\(diffuseColor.a,0.70,vCurtain\)/)
  Object.assign(player.p,{x:b.x+50,z:b.z+50})
  assert.equal(island.performAction(id,before?'close':'open',object.id,slot.id),false)
  assert.equal(island.curtainVersion,1)
  island.build('Different',{spacing:4,lakes:0,bungalows:1,population:0})
  assert.equal(island.curtainMasks.size,0)
})

test('inspection uses the real worker, respects deadlines, changes curtains for opposite housemate preferences and returns home',async t=>{
  const island=new Island(()=>0)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:0,apartments2:1,population:2})
  t.after(()=>island.close())
  const [a,b]=island.npcActors.values()
  assert.equal(a.record.home.id,b.record.home.id)
  const start=secondsAtMinute(1250)
  for(const actor of [a,b]) {
    assert.equal(typeof actor.record.curtainsClosed,'boolean')
    assert.ok(actor.inspectionNext>=1260&&actor.inspectionNext<=1380)
    actor.record.schedule={wake:360,bed:1410,walk:{depart:650,end:700}}
    actor.record.preferences.stayHome=0
  }
  assert.notEqual(a.inspectionNext,b.inspectionNext)
  let now=start
  island.worldTime=()=>now
  assert.notEqual(chooseScheduledActivity(a,now)?.option.activity,'inspectSurroundings')
  for(const actor of [a,b]) actor.inspectionNext=1250
  // A shift due now wins, and a sleeping resident cannot begin an inspection.
  assert.equal(chooseScheduledActivity(a,secondsAtMinute(1410))?.option.activity,'sleepAtHome')
  assert.equal(chooseScheduledActivity(a,secondsAtMinute(1409)),null)
  const objects=siteInteractions(island.world.apartments2[0])
  const visited=[]
  const original=island.performAction.bind(island)
  island.performAction=(id,action,target,slot)=>{
    const result=original(id,action,target,slot)
    if(result&&objects.find(o=>o.id===target)?.model==='curtain') visited.push({id,target,action})
    return result
  }
  const run=async(actor,preference)=>{
    actor.record.curtainsClosed=preference
    actor.inspectionNext=scheduleClock(now).absolute
    assert.equal(chooseScheduledActivity(actor,now)?.option.activity,'inspectSurroundings')
    advanceNpc(island,actor)
    assert.equal(actor.activityId,'inspectSurroundings')
    await island.pathfinding.idle()
    let ticks=0
    while(actor.activity&&ticks++<Math.ceil(135/tick)) {now+=tick;advanceNpc(island,actor)}
    assert.equal(actor.activity,null,actor.state)
    assert.ok(overrideReady(actor),'resident returned to exact home origin')
    assert.ok(actor.inspectionNext>=scheduleClock(now).absolute+60)
    assert.ok(actor.inspectionNext<=scheduleClock(now).absolute+180)
    assert.equal(actor.p.pitch,0)
  }
  await run(a,true)
  assert.ok(visited.some(v=>v.id===a.id&&v.action==='close'))
  // Independently run the other resident at the same evening time.
  now=start
  await run(b,false)
  const overlap=visited.filter(v=>v.id===b.id&&visited.some(w=>w.id===a.id&&w.target===v.target))
  assert.ok(overlap.length)
  for(const v of overlap) assert.equal(island.curtainClosed(objects.find(o=>o.id===v.target)),false)
  assert.ok(visited.every(v=>{const o=objects.find(o=>o.id===v.target);return !o.residenceId||o.residenceId===a.record.home.id}))
})

test('curtain wire sends only changed buildings, with complete late-join and revision recovery',()=>{
  const a={},b={},first=['house/0',[1,0,0,0]],second=['house/1',[2,0,0,0]]
  const snap={revision:1,curtainVersion:0,curtainMasks:[]}
  assert.deepEqual(curtainPacket(snap,a).curtains,[])
  assert.ok(!('curtains' in curtainPacket(snap,a)))
  const both={...snap,curtainVersion:2,curtainMasks:[first,second]}
  assert.deepEqual(curtainPacket(both,a).curtains,[first,second])
  assert.deepEqual(curtainPacket(both,b).curtains,[first,second])
  const changed=['house/0',[0,0,0,0]],next={...both,curtainVersion:3,curtainMasks:[changed,second]}
  assert.deepEqual(curtainPacket(next,a).curtains,[changed])
  assert.ok(!('curtains' in curtainPacket(next,a)))
  assert.deepEqual(curtainPacket(next,b).curtains,[changed])
  assert.deepEqual(curtainPacket(next,{}).curtains,[changed,second])
  assert.deepEqual(curtainPacket({...snap,revision:2},a).curtains,[])
  assert.ok(!('curtainMasks' in curtainPacket(next,{})))
})
