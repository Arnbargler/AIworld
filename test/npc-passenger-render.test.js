import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { roamingCharacter } from '../client/npcs.js'

test('NPC rig attaches to gyro seat in both mesh modes and detaches on exit, overhead view or disposal',()=>{
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  try {
    const seat=new T.Group()
    seat.position.set(5,7,9)
    for(const batched of [true,false]) {
      const actor=roamingCharacter({id:'resident',model:'male1',name:'Passenger'},batched)
      const p={x:4,y:6,z:8,yaw:0,pitch:0,vehicleId:1,state:'Following · Passenger'}
      actor.update(p,false,0,undefined,null,undefined,seat)
      assert.equal(seat.children.length,1)
      const rig=seat.children[0]
      assert.equal(actor.pickTarget().body,rig)
      actor.hidePassengerModel(true)
      assert.equal(rig.visible,false,'render-only hide also covers the separate seat parent')
      assert.equal(rig.parent,seat)
      actor.hidePassengerModel(false)
      assert.equal(rig.visible,true)
      assert.deepEqual(rig.position.toArray(),[0,0,0])
      const label=actor.root.children.find(c=>c.isSprite)
      assert.deepEqual(label.position.toArray(),[5,8.45,9])
      actor.update(p,true,.1,undefined,null,undefined,seat)
      assert.equal(seat.children.length,0)
      actor.update(p,false,.2,undefined,null,undefined,seat)
      assert.equal(seat.children[0],rig)
      actor.update({...p,vehicleId:null,x:7,y:3,z:6},false,.3,undefined,null)
      assert.equal(seat.children.length,0)
      assert.equal(rig.parent,actor.root)
      assert.deepEqual(rig.position.toArray(),[7,3,6])
      actor.update(p,false,.4,undefined,null,undefined,seat)
      actor.dispose()
      assert.equal(seat.children.length,0)
    }
  } finally {globalThis.document=old}
})
