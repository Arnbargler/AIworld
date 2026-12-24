import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { avatarModels } from '../npc-roster.js'
import { createNpcModel } from '../client/npcs.js'
import { locomotion } from '../client/avatar.js'
import { previewGait } from '../client/npc-distant-interpolation.js'
import { remotePlayers } from '../client/shared.js'
import { advanceGaitPhase } from '../client/walking-gait.js'

const tau=2*Math.PI,start={x:0,y:0,z:0,yaw:0,pitch:0}
const ground=()=>0
const minY=foot=>new T.Box3().setFromObject(foot,true).min.y

test('all 22 human rigs keep a planted sole, reduce stance sliding and lift a swinging foot',()=>{
  for(const id of Object.values(avatarModels).flat()) {
    const rig=createNpcModel(id)
    const [body,,,,,left,,,,,right]=rig.joints
    const hipHeight=body.position.y
    let lo=Infinity,hi=-Infinity,high=0,bend=0,heel=0,toe=0
    for(let i=0;i<=120;i++) {
      const t=i/120,point={...start,z:-1.30*t,phase:tau*t,forward:1.8}
      rig.pose(point,false,ground,0);rig.root.updateMatrixWorld(true)
      const y=minY(right),other=minY(left)
      assert.ok(Math.min(y,other)>-.012&&Math.min(y,other)<.012,id+' has a supporting shoe')
      assert.deepEqual(rig.root.position.toArray(),[point.x,point.y,point.z])
      if(t>=.1&&t<=.52) {
        const z=right.getWorldPosition(new T.Vector3()).z
        lo=Math.min(lo,z);hi=Math.max(hi,z)
      }
      high=Math.max(high,y)
      const knee=right.parent,hip=knee.parent
      bend=Math.max(bend,-knee.rotation.x)
      const pitch=hip.rotation.x+knee.rotation.x+right.rotation.x
      if(i===0)heel=pitch
      if(i===72)toe=pitch
    }
    assert.ok(hi-lo<.09,id+' mid-stance ankle travel '+(hi-lo))
    assert.ok(high>.12&&high<.23,id+' swing clearance '+high)
    assert.ok(bend>1&&heel>.1&&toe<-.25,id+' knee bend and heel/toe roll')
    rig.pose(start,false,ground,0)
    assert.equal(body.position.y,hipHeight,'idle hip height restored')
    rig.sit(start,true)
    assert.equal(right.parent.rotation.x,-Math.PI/2)
  }
})

test('distance-based phase is identical for ordinary and distant walking with steady motion, and animals retain original cadence',()=>{
  const dt=1/60,speed=1.8
  for(const legacy of [false,true]) {
    const sample=locomotion(legacy)
    const previous=sample(start,true,dt)
    const p={...start,z:-speed*dt}
    const actual=sample(p,true,dt)
    assert.equal(previewGait(previous,p,dt,legacy).phase,actual.phase)
    assert.ok(Math.abs(actual.phase-speed*dt*tau/(legacy?2.25+.16*speed:1.3))<1e-12)
  }
  const tracks=remotePlayers(new Set(['pet']))
  const human={...start,id:'human',grounded:true},pet={...human,id:'pet'}
  tracks.update([human,pet]);tracks.sample(1,dt)
  tracks.update([{...human,z:-speed*dt},{...pet,z:-speed*dt}])
  const [h,a]=tracks.sample(1,dt)
  assert.ok(h.phase>a.phase)
  assert.equal(a.phase,advanceGaitPhase(0,speed*dt,speed,speed,true))
  assert.equal(advanceGaitPhase(0,.1,5,5),.1*tau/(2.25+.16*5),'fast gait unchanged')
  assert.equal(advanceGaitPhase(0,.1,1.8,0),.1*tau/(2.25+.16*1.8),'strafe unchanged')
  assert.equal(advanceGaitPhase(2,0,0,0),2,'blocked movement does not advance phase')
})
