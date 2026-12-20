import test from 'node:test'
import assert from 'node:assert/strict'
import { npcDeltaEncoder,npcDeltaContext } from '../npc-delta.js'
import { npcDeltaDecoder } from '../client/npc-delta.js'

const wire=value=>JSON.parse(JSON.stringify(value))
const npc=(id,x=0,extra={})=>({id,x,y:1,z:2,yaw:0,pitch:0,grounded:true,state:'At home',...extra})
const fixture=()=>({revision:1,players:[{id:1,x:0,y:1,z:0}],npcs:[
  npc('a',0,{lying:{target:'bed',slot:'left',sleeping:true},scheduleNext:{minute:400,label:'Wake'}}),
  npc('b',10,{work:{target:'counter',slot:'1'},state:'Working'}),
  npc('c',20,{next:{x:21,y:1,z:2}})],
  npcSummary:{total:4,staff:2,onDuty:1},npcReservedWork:['cart/1'],npcDebug:npc('d',400),
  npcStream:{enabled:true,radius:120},worldTime:3000,vehicles:[],offLights:['light'],openDoors:[]})
function codec() {
  const encoder=npcDeltaEncoder(),decoder=npcDeltaDecoder()
  encoder.setEnabled(true)
  return {encoder,decoder,check(snapshot,fields) {
    const encoded=wire(encoder.snapshot(snapshot,fields))
    const {npcWire,...decoded}=decoder.decode(encoded)
    assert.deepEqual(decoded,wire(snapshot))
    return encoded
  }}
}

test('unchanged NPCs and metadata send no fields; changes and explicit removals round-trip',()=>{
  const {check}=codec(),s=fixture()
  const first=check(s)
  assert.equal(first.npcDeltaEnabled,true)
  assert.deepEqual(first.npcs,s.npcs)
  s.worldTime++
  const idle=check(s)
  assert.deepEqual(idle.npcDelta,{})
  for(const key of ['npcs','npcDebug','npcReservedWork','npcSummary']) assert.ok(!Object.hasOwn(idle,key))
  s.npcs[0].x=1.234567891
  delete s.npcs[0].lying
  s.npcs[0].scheduleNext.minute=420 // in-place mutation of nested state
  s.npcs[1].work={target:'counter',slot:'1'} // new reference, same contents
  s.npcs[2].next.x=22
  s.npcs[2].action=null
  s.npcs[2].remaining=undefined // absent on wire
  s.npcSummary.onDuty=2
  delete s.npcDebug
  s.npcReservedWork=[]
  const changed=check(s)
  assert.deepEqual(changed.npcDelta.change,[
    ['a',{x:1.234567891,scheduleNext:{minute:420,label:'Wake'}},['lying']],
    ['c',{next:{x:22,y:1,z:2},action:null}]])
  assert.equal(changed.npcDebug,null)
  assert.deepEqual(changed.npcReservedWork,[])
  assert.deepEqual(changed.npcSummary,{total:4,staff:2,onDuty:2})
  assert.deepEqual(check(s).npcDelta,{})
})

test('membership, ordering, skipped ticks, keyframes and reconnects preserve complete current records',()=>{
  const {check,encoder,decoder}=codec(),s=fixture()
  check(s)
  s.npcs[0].x=100 // unsent tick (e.g. backpressure)
  s.npcs[0].x=200
  s.npcs.splice(1,1)
  assert.deepEqual(check(s).npcDelta,{change:[['a',{x:200}]],remove:['b']})
  s.npcs.splice(1,0,npc('b',14,{seated:{target:'bench',slot:'right'}}))
  s.npcs.unshift(npc('e',-5))
  assert.deepEqual(check(s).npcDelta.add,[[0,s.npcs[0]],[2,s.npcs[2]]])
  s.npcs.reverse()
  assert.ok(check(s).npcs,'authoritative reordering gets a full keyframe')
  s.revision++
  s.npcs=[npc('a',-30)]
  assert.ok(check(s).npcs,'new world gets a baseline even if IDs are reused')
  encoder.setEnabled(false)
  assert.deepEqual(check(s),s)
  encoder.setEnabled('true')
  assert.deepEqual(check(s),s)
  encoder.setEnabled(true)
  assert.ok(check(s).npcs,'re-enabling gets a keyframe')
  check({revision:0,players:[]})
  assert.ok(check(s).npcs)
  const delta=check(s)
  assert.throws(()=>npcDeltaDecoder().decode(delta),/matching baseline/)
  const reconnected=npcDeltaEncoder()
  assert.ok(reconnected.snapshot(s).npcs)
  reconnected.setEnabled(true)
  assert.ok(reconnected.snapshot(s).npcs)
  assert.deepEqual(decoder.decode(delta).npcs,s.npcs)
})

test('two recipients share field capture without sharing baselines',()=>{
  const a=codec(),b=codec(),s=fixture(),fields=npcDeltaContext()
  a.check(s,fields)
  b.check({...s,npcs:s.npcs.slice(1)},fields)
  s.npcs[0].x=40
  s.npcs[1].state='Leaving'
  const next=npcDeltaContext()
  assert.equal(a.check(s,next).npcDelta.change.length,2)
  const d=b.check(s,next).npcDelta
  assert.equal(d.change.length,1)
  assert.deepEqual(d.add,[[0,s.npcs[0]]])
})

test('400 streamed residents, 40% moving: field deltas save bandwidth without quantization',()=>{
  const {check}=codec(),s=fixture()
  s.npcs=Array.from({length:400},(_,i)=>npc('npc:resident:'+String(i).padStart(4,'0'),i/3,{
    index:2,direction:1,cycles:0,activity:'workShift',activityLabel:'Attend assigned job',action:i<160?'walkRoute':'waitUntil',
    ...(i<160?{next:{x:i/3+20,y:1,z:2}}:{untilMinute:420,lying:{target:'bed:'+i,slot:'left',sleeping:true}})
  }))
  check(s)
  let full=0,delta=0
  for(let tick=0;tick<30;tick++) {
    for(let i=0;i<160;i++) {
      s.npcs[i].x+=.03765432198
      s.npcs[i].z+=.02164578391
    }
    s.worldTime+=1/30
    full+=Buffer.byteLength(JSON.stringify(s))
    delta+=Buffer.byteLength(JSON.stringify(check(s)))
  }
  assert.ok(delta<full*.3,`delta ${delta} vs full ${full}`)
  console.log(`400 streamed, 160 moving: ${(full/1024).toFixed(1)} → ${(delta/1024).toFixed(1)} KiB/s over 30 simulated snapshots (${(100*(1-delta/full)).toFixed(1)}% reduction)`)
})
