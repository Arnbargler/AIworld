import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { roamingCharacter,homeCharacters,streamedCharacters } from '../client/npcs.js'
import { detailedAvatarModels } from '../client/assets/people/detail-residents.js'

const withCanvas=fn=>{
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({
    measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}
  })})}
  try {fn()} finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
}
const record=model=>({id:model,npcId:model,model,name:model,species:'human',
  appearance:{hair:0x64432f,top:0xa05a76,trim:0xe5b9c5,pants:0x536154,shoes:0x51404d}})
const body=root=>{
  let mesh
  root.traverse(o=>{if(o.isSkinnedMesh||o.isMesh&&o.material.vertexColors)mesh=o})
  assert.ok(mesh)
  return mesh
}
const triangles=mesh=>(mesh.geometry.index??mesh.geometry.attributes.position).count/3
const detailedTriangles=(model,n)=>model==='female11'?n>=2000&&n<=4000:n>=4500&&n<=5500
const pose={x:11,y:4,z:-16,yaw:.6,phase:1.2,forward:2}

test('detailed pair can switch live geometry without changing actor identity, tag, pose or passenger seat',()=>withCanvas(()=>{
  for(const model of detailedAvatarModels) {
    const actor=roamingCharacter(record(model))
    actor.update(pose,false,1)
    const root=actor.root,label=actor.pickTarget().tag,high=body(root)
    assert.ok(detailedTriangles(model,triangles(high)))
    let disposed=0,applied=0
    high.geometry.addEventListener('dispose',()=>disposed++)
    high.material.addEventListener('dispose',()=>disposed++)
    high.skeleton.computeBoneTexture().boneTexture.addEventListener('dispose',()=>disposed++)
    actor.setDetail(false,()=>applied++)
    actor.update(pose,false,1.01)
    const low=body(root)
    assert.ok(triangles(low)<1800)
    assert.equal(low.skeleton.bones.length,13)
    assert.deepEqual([disposed,applied],[3,1])
    assert.equal(actor.root,root)
    assert.equal(actor.pickTarget().id,model)
    assert.equal(actor.pickTarget().tag,label)
    assert.deepEqual(low.getWorldPosition(new T.Vector3()).toArray(),[pose.x,pose.y,pose.z])
    actor.setDetail(false,()=>applied++)
    assert.equal(applied,1)
    const seat=new T.Group()
    actor.update(pose,false,2,undefined,null,undefined,seat)
    actor.setDetail(true,()=>applied++)
    actor.update(pose,false,2.01,undefined,null,undefined,seat)
    assert.equal(seat.children.length,1)
    const restored=body(seat)
    assert.equal(triangles(restored),triangles(high))
    assert.deepEqual(restored.geometry.attributes.color.array,high.geometry.attributes.color.array)
    assert.equal(seat.getObjectByName('rightKnee').rotation.x,-Math.PI/2)
    assert.equal(actor.pickTarget().tag,label)
    assert.equal(applied,2)
    actor.dispose()
    assert.equal(seat.children.length,0)
  }
}))

test('streamed membership uses selected detail for existing and incoming actors; legacy bodies are untouched',()=>withCanvas(()=>{
  const records=new Map([...detailedAvatarModels,'male1'].map(model=>[model,record(model)]))
  const stream=streamedCharacters(records)
  const [first,second]=detailedAvatarModels
  stream.sync([{id:first},{id:'male1'}],true,true)
  const existing=stream.loaded.get(first),legacy=body(stream.loaded.get('male1').root)
  stream.sync([{id:first},{id:second},{id:'male1'}],true,false)
  assert.equal(stream.loaded.get(first),existing)
  assert.equal(body(stream.loaded.get('male1').root),legacy)
  for(const model of detailedAvatarModels) assert.ok(triangles(body(stream.loaded.get(model).root))<1800)
  stream.sync([{id:first},{id:second},{id:'male1'}],true,true)
  for(const model of detailedAvatarModels) assert.ok(detailedTriangles(model,triangles(body(stream.loaded.get(model).root))))
  assert.equal(body(stream.loaded.get('male1').root),legacy)
  stream.dispose()
}))

test('dormant sleepers rebuild only detailed bodies immediately even when the player is stationary',()=>withCanvas(()=>{
  const sites=[...detailedAvatarModels,'female1'].map((model,i)=>({
    ...record(model),x:i,y:0,z:0,yaw:0,lying:{yaw:0,height:.6,sleeping:true}
  }))
  const home=homeCharacters(sites,()=>0),p={x:0,y:0,z:0}
  const targets=()=>new Map([...home.pickTargets()].map(o=>[o.id,body(o.body)]))
  home.update(p,false,true)
  const high=targets()
  let disposed=0
  for(const model of detailedAvatarModels) {
    assert.ok(detailedTriangles(model,triangles(high.get(model))))
    high.get(model).geometry.addEventListener('dispose',()=>disposed++)
  }
  home.update(p,false,false)
  const low=targets()
  assert.equal(low.size,3)
  assert.equal(disposed,2)
  assert.equal(high.get('female1'),low.get('female1'))
  for(const model of detailedAvatarModels) assert.ok(triangles(low.get(model))<1800)
  home.update(p,false,false)
  for(const [id,mesh] of targets()) assert.equal(mesh,low.get(id))
  home.update(p,false,true)
  const restored=targets()
  for(const model of detailedAvatarModels) assert.equal(triangles(restored.get(model)),triangles(high.get(model)))
  assert.equal(home.root.children.length,6)
  home.dispose()
  assert.equal(home.root.children.length,0)
}))
