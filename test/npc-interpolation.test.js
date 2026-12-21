import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { remotePlayers } from '../client/shared.js'
import { npcVisibility } from '../client/npc-visibility.js'

const npc=(id,x=0,z=50)=>({id,x,y:0,z,yaw:0,pitch:0,grounded:true,state:'Walking'})
const camera=new T.PerspectiveCamera(72,1.5,.08,1800)
camera.position.set(0,1.7,0)
const view=npcVisibility()

test('conservative interpolation filter retains near, edge, swept, selected and vehicle poses',()=>{
  camera.rotation.set(0,0,0)
  view.begin(camera)
  const filter=view.interpolationFilter('selected')
  const off=npc('off'),on=npc('on',0,-50),near=npc('near',0,4)
  assert.equal(filter(off,off,off),false)
  assert.equal(filter(on,on,on),true)
  assert.equal(filter(near,near,near),true)
  assert.equal(filter(off,on,off),true,'previous snapshot crosses screen')
  assert.equal(filter(off,off,on),true,'held pose remains visible')
  const edge=npc('edge',Math.tan(36*Math.PI/180)*50*1.5+2,-50)
  assert.equal(filter(edge,edge,edge),true,'body and tag margin')
  for(const p of [{...off,id:'selected'},{...off,vehicleId:'gyro'}])assert.equal(filter(p,p,p),true)
  camera.rotation.y=Math.PI
  view.begin(camera)
  assert.equal(filter(off,off,off),true,'same filter uses current camera')
})

test('offscreen poses reuse staggered 10 Hz samples; camera turn and toggle restore current interpolation immediately',()=>{
  const tracks=remotePlayers(),counts={},actors=Array.from({length:20},(_,i)=>npc('off-'+i,i/10))
  tracks.update(actors)
  const fullRate=()=>false,dt=1/120
  tracks.sample(1,dt,fullRate,counts)
  let sampled=0,peak=0
  for(let i=0;i<120;i++){
    tracks.update(actors.map(p=>({...p,x:p.x+i/120,state:'Moving'})))
    tracks.sample(1,dt,fullRate,counts)
    assert.equal(counts.sampled+counts.reused,20)
    sampled+=counts.sampled;peak=Math.max(peak,counts.sampled)
  }
  assert.ok(Math.abs(sampled-200)<=2,'ten samples per actor per second')
  assert.ok(peak<20,'actors are staggered')
  const previous={...actors[0],x:1}
  tracks.update([previous])
  const held=tracks.sample(1,dt,fullRate,counts)[0]
  const next={...previous,x:1.4,state:'Arriving'}
  tracks.update([next])
  const visible=tracks.sample(.5,dt,()=>true,counts)[0]
  assert.equal(visible.x,1.2)
  assert.equal(visible.state,'Arriving')
  assert.notEqual(held,visible)
  assert.equal(counts.sampled,1)
  tracks.update([{...next,x:1.6}])
  assert.equal(tracks.sample(.5,dt)[0].x,1.5,'A/B off always samples')
})

test('linear membership removes old and self tracks even with reuse; teleports, boarding and new streams refresh immediately',()=>{
  const tracks=remotePlayers(),counts={},off=()=>false
  const first=npc('first'),gone=npc('gone')
  const input=[first,gone]
  input.some=()=>{throw Error('membership must not scan incoming list per resident')}
  tracks.update(input)
  tracks.sample(1,.001,off,counts)
  tracks.update([{...first,y:10},{...gone,x:3}], 'gone')
  const moved=tracks.sample(.1,.001,off,counts)
  assert.equal(moved.length,1)
  assert.equal(moved[0].y,10,'lift resets held sample')
  tracks.update([{...first,y:10,vehicleId:'gyro'}])
  assert.equal(tracks.sample(1,.001,off,counts)[0].vehicleId,'gyro')
  tracks.update([{...first,y:10}])
  assert.equal(tracks.sample(1,.001,off,counts)[0].vehicleId,undefined)
  tracks.update([])
  assert.deepEqual(tracks.sample(1,.001,off),[])
  tracks.update([{...gone,x:-100}])
  assert.equal(tracks.sample(.5,.001,off)[0].x,-100)
})
