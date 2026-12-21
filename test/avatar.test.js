import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { locomotion } from '../client/avatar.js'
import { explorer } from '../client/assets/people/explorer.js'
import { createNpcModel } from '../client/npcs.js'
import { avatarModels } from '../npc-roster.js'
import { detailedAvatarModels } from '../client/assets/people/detail-residents.js'
import { gyro } from '../client/assets/vehicles/gyro.js'

const start = {x:0,y:0,z:0,pitch:0,yaw:0}
const models = Object.values(avatarModels).flat()

test('stride tracks actual motion, strafing, sprint, stopping and jumping',()=>{
  const gait = locomotion()
  const idle = gait(start,true,0)
  assert.equal(idle.phase,0)
  const walking = gait({...start,z:-.5},true,.1)
  assert.ok(walking.forward>4 && walking.side===0)
  const sprinting = gait({...start,z:-1.5},true,.1)
  assert.ok(sprinting.forward>walking.forward)
  const right = gait({...start,x:.5,z:-1.5},true,.1)
  assert.ok(right.side>4)
  const blocked = gait(right,true,.5)
  assert.equal(blocked.phase,right.phase)
  assert.ok(blocked.side<.01)
  const jump = gait({...right,y:.6},false,.1)
  assert.ok(jump.air>.8)
  assert.ok(gait(right,true,.5).air<.01)
})

test('22 articulated models retain the original triangle budget except for the optional detailed pair',()=>{
  assert.equal(models.length,22)
  const triangles=rig=>{
    let count=0
    rig.root.traverse(({geometry})=>{
      if(geometry) count+=(geometry.index??geometry.attributes.position).count/3
    })
    return count
  }
  for(const id of models) {
    const high=triangles(createNpcModel(id)),low=triangles(createNpcModel(id,{},false))
    assert.ok(low<=1800,id+' simplified '+low)
    if(id==='female11') {
      assert.ok(high>=2000&&high<=4000,id+' detailed '+high)
    } else if(detailedAvatarModels.includes(id)) {
      assert.ok(high>=4500&&high<=5500,id+' detailed '+high)
    } else assert.equal(high,low,id)
  }
})

test('all models stand at ground level and articulate through walking and sitting',()=>{
  for (const id of models) {
    const model = createNpcModel(id)
    const gait = locomotion()
    model.pose(gait(start,true,0),false,()=>0,0)
    const bounds = new T.Box3().setFromObject(model.root)
    assert.ok(Math.abs(bounds.min.y)<.001)
    assert.ok(bounds.max.y>1.65 && bounds.max.y<2.05)
    const knee = model.root.getObjectByName('rightKnee')
    const head = model.root.getObjectByName('head')
    assert.ok(head.visible)
    const previous = knee.rotation.x
    model.pose(gait({...start,z:-.2},true,.04),true,()=>0,1)
    model.root.updateMatrixWorld()
    assert.notEqual(previous,knee.rotation.x)
    assert.equal(head.visible,false)
    model.root.traverse(o=>assert.ok(o.matrixWorld.elements.every(Number.isFinite)))
    model.sit(start,true)
    model.root.updateMatrixWorld()
    assert.equal(knee.rotation.x,-Math.PI/2)
    assert.ok(head.visible)
    assert.ok(!model.shadow.visible)
  }
})

test('new NPC skin tones meet the Female1 reference and two new men have beards',()=>{
  const face = id=>createNpcModel(id).root.getObjectByName('head')
  const reference = face('female1').children[0].material.color
  const beards = []
  for (const id of models.filter(id=>Number(id.replace(/^[a-z]+/,''))>5)) {
    const head = face(id)
    const {r,g,b} = head.children[0].material.color
    assert.ok(r>=reference.r && g>=reference.g && b>=reference.b,id)
    if (head.getObjectByName('beard')) beards.push(id)
  }
  assert.deepEqual(beards,['male6','male8'])
})

test('the shared quadruped rig grounds four paws and poses diagonal strides, head and tail',()=>{
  for (const id of ['dog1','cat1']) {
    const animal = createNpcModel(id)
    const {root,legs,head,tail} = animal
    animal.pose(start,false,()=>0)
    const bounds = new T.Box3().setFromObject(root)
    assert.ok(Math.abs(bounds.min.y)<.001)
    assert.equal(legs.length,4)
    for (const {upper,bend,ankle,paw} of legs) {
      assert.equal(bend.parent,upper)
      assert.equal(ankle.parent,bend)
      assert.equal(paw.parent,ankle)
      const height = paw.getWorldPosition(new T.Vector3()).y
      assert.ok(height>0 && height<.04)
    }
    assert.equal(tail[1].pivot.parent,tail[0].pivot)
    assert.equal(tail[2].pivot.parent,tail[1].pivot)
    animal.pose({...start,phase:.6,forward:2,pitch:.2,lookYaw:.4,tailYaw:.5},false,()=>0)
    root.updateMatrixWorld()
    const [foreLeft,hindLeft,foreRight,hindRight] = legs
    assert.equal(foreLeft.upper.rotation.x,hindRight.upper.rotation.x)
    assert.equal(foreRight.upper.rotation.x,hindLeft.upper.rotation.x)
    assert.ok(foreLeft.upper.rotation.x*foreRight.upper.rotation.x<0)
    assert.equal(head.rotation.y,.4)
    assert.equal(tail[0].pivot.rotation.y,.5)
    let triangles = 0
    root.traverse(obj=>{
      assert.ok(obj.matrixWorld.elements.every(Number.isFinite))
      if (obj.isMesh) triangles += (obj.geometry.index??obj.geometry.attributes.position).count/3
    })
    assert.ok(triangles<1800)
    animal.pose(start,false,()=>0)
    assert.ok(foreLeft.upper.rotation.x===0)
    assert.ok(Math.abs(new T.Box3().setFromObject(root).min.y)<.001)
  }
})

test('open gyro seats hold visible riders and restore walking poses on exit',()=>{
  const craft = gyro()
  let triangles = 0
  craft.root.traverse(obj=>{ if (obj.isMesh) triangles += obj.geometry.index.count/3 })
  assert.ok(triangles<500)
  for (const [role,seat] of Object.entries(craft.seats)) {
    const model = explorer()
    seat.add(model.root)
    const head = model.root.getObjectByName('head')
    model.sit(start,role==='pilot',true)
    assert.equal(head.visible,false)
    model.sit(start,role==='pilot')
    assert.ok(head.visible)
    const knee = model.root.getObjectByName('leftKnee')
    const position = knee.getWorldPosition(new T.Vector3())
    assert.ok(position.y>.9 && position.z<-.4)
    assert.equal(Math.sign(position.x),role==='pilot' ? -1 : 1)
    model.root.removeFromParent()
    model.pose(locomotion()(start,true,0),false,()=>0,0)
    assert.ok(knee.getWorldPosition(position).y<.6)
  }
})

test('professional female avatar spends all added triangles on articulated face and ponytail',()=>{
  const high=createNpcModel('female11'),low=createNpcModel('female11',{},false)
  const count=root=>{
    let n=0
    root.traverse(o=>{if(o.geometry)n+=(o.geometry.index??o.geometry.attributes.position).count/3})
    return n
  }
  const h=high.root.getObjectByName('head'),l=low.root.getObjectByName('head')
  const total=count(high.root),head=count(h),simplified=count(low.root)
  assert.equal(total-head,simplified-count(l),'unchanged low-cost body geometry')
  assert.ok(head/total>.65,'most geometry belongs to head')
  assert.ok(total>=2000&&total<=4000)
  assert.ok(h.getObjectByName('Sculpted face'))
  assert.ok(h.getObjectByName('Ponytail'))
  assert.ok(h.getObjectByName('Swept front lock'))
  const hair=h.getObjectByName('Ponytail')
  const base=createNpcModel('female11',{hair:0x45342b}).root.getObjectByName('Ponytail')
  assert.notEqual(hair.material.color.getHex(),base.material.color.getHex())
  assert.equal(count(hair),count(base))
  h.traverse(o=>{
    if(o.geometry) {
      const p=o.geometry.attributes.position
      assert.ok(Array.from(p.array).every(Number.isFinite))
      assert.ok(o.geometry.index.array.every(i=>i<p.count))
    }
  })
  high.pose({...start,pitch:.5},false,()=>0,0)
  high.root.updateMatrixWorld(true)
  const point=new T.Vector3().fromBufferAttribute(hair.geometry.attributes.position,0)
  const p=hair.localToWorld(point.clone())
  high.pose({...start,pitch:-.5},false,()=>0,0)
  high.root.updateMatrixWorld(true)
  assert.notDeepEqual(hair.localToWorld(point.clone()).toArray(),p.toArray())
})
