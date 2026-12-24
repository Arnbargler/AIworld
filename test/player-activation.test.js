import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { proximityActivation,performanceShortcut,settingsShortcut,residentMarkersShortcut } from '../client/player-activation.js'
import { optimizationKeys,selectOptimizations } from '../client/graphics.js'

test('left click proximity activation uses the same door and vehicle prompts, only exits when landed',()=>{
  assert.equal(proximityActivation({door:'Open'}),'fixture')
  assert.equal(proximityActivation({door:'Locked'}),'fixture')
  assert.equal(proximityActivation({elevator:'Click · Call elevator',boardAs:'pilot'}),'fixture')
  assert.equal(proximityActivation({boardAs:'pilot'}),'boardVehicle')
  assert.equal(proximityActivation({boardAs:'passenger'}),'boardVehicle')
  assert.equal(proximityActivation({vehicleId:1,grounded:true,door:'Open'}),'exitVehicle')
  assert.equal(proximityActivation({vehicleId:1,grounded:false,door:'Open'}),null)
  assert.equal(proximityActivation({}),null)
})
test('B toggles statistics and G toggles settings without stealing text or browser shortcuts',()=>{
  for(const [shortcut,code] of [[performanceShortcut,'KeyB'],[settingsShortcut,'KeyG']]){
    const event={code,target:{tagName:'BODY'}}
    assert.ok(shortcut(event))
    for(const other of ['KeyB','KeyG','KeyF','F3','KeyN'].filter(k=>k!==code))assert.equal(shortcut({...event,code:other}),false)
    for(const target of [{tagName:'INPUT',type:'text'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{isContentEditable:true}])
      assert.equal(shortcut({...event,target}),false)
    assert.equal(shortcut({...event,target:{tagName:'INPUT',type:'checkbox'}}),true)
    for(const key of ['repeat','ctrlKey','metaKey','altKey'])assert.equal(shortcut({...event,[key]:true}),false)
  }
})
test('Shift+N toggles only the resident markers without consuming plain N, text or repeated keypresses',()=>{
  const event={code:'KeyN',shiftKey:true,target:{tagName:'BODY'}}
  assert.equal(residentMarkersShortcut(event),true)
  assert.equal(residentMarkersShortcut({...event,shiftKey:false}),false)
  assert.equal(residentMarkersShortcut({...event,code:'KeyB'}),false)
  for(const key of ['repeat','ctrlKey','metaKey','altKey'])assert.equal(residentMarkersShortcut({...event,[key]:true}),false)
  for(const target of [{tagName:'INPUT',type:'text'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{isContentEditable:true}])
    assert.equal(residentMarkersShortcut({...event,target}),false)
})
test('bulk selection affects every real optimization exactly once without touching diagnostic or quality controls',()=>{
  const html=readFileSync(new URL('../client/index.html',import.meta.url),'utf8')
  const traffic=html.slice(html.indexOf('<div id="traffic-settings">'),html.indexOf('<div id="graphics">'))
  for(const id of ['safeTurnBypass','crossingPriority','trafficNav','carSpeedLevel','busSpeedLevel','pedestrianStopRadius'])assert.ok(traffic.includes('id="'+id+'"'),id+' belongs to G Traffic')
  const bench=html.slice(html.indexOf('<div id="bench">'),html.indexOf('<dialog'))
  const ids=[...bench.matchAll(/id="([^"]+)" type="checkbox"/g)].map(m=>m[1])
  assert.deepEqual(new Set(ids.filter(id=>!['uncapped','npcDetail','nav','trafficNav'].includes(id))),new Set(optimizationKeys))
  const fields=new Map(),events=[]
  for(const id of [...ids,'trafficNav','safeTurnBypass','crossingPriority','hideNpcModels','contactShadows','clouds']){
    const el=new EventTarget();el.checked=false
    el.addEventListener('change',()=>events.push([id,el.checked]))
    fields.set(id,el)
  }
  selectOptimizations(id=>fields.get(id),true)
  assert.equal(events.length,optimizationKeys.length)
  assert.ok(optimizationKeys.every(id=>fields.get(id).checked))
  for(const id of ['uncapped','npcDetail','nav','trafficNav','safeTurnBypass','crossingPriority','hideNpcModels','contactShadows','clouds'])assert.equal(fields.get(id).checked,false)
  selectOptimizations(id=>fields.get(id),true)
  assert.equal(events.length,optimizationKeys.length)
  selectOptimizations(id=>fields.get(id),false)
  assert.equal(events.length,2*optimizationKeys.length)
  assert.ok(optimizationKeys.every(id=>!fields.get(id).checked))
})
