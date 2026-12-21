import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { createNpcModel,roamingCharacter } from '../client/npcs.js'
import { batchNpcBody } from '../client/assets/people/batch.js'
import { avatarModels,residentRoster } from '../npc-roster.js'

const models=Object.values(avatarModels).flat()
const parts=rig=>{
  const result=[]
  rig.root.traverse(o=>{if(o.isMesh&&o!==rig.shadow) result.push(o)})
  return result
}
const approximate=(a,b)=>Math.abs(a-b)<1e-6
const palette={hair:0x64432f,top:0xa05a76,trim:0xe5b9c5,pants:0x536154,shoes:0x51404d}

test('all 22 rigid-skinned bodies preserve every indexed triangle, colour and pose',()=>{
  const start={x:41,y:15,z:-12,yaw:1.6,pitch:.3}
  const poses=[
    start,
    {...start,x:-13,y:2,z:7,yaw:-2.5,phase:1.14,forward:3},
    {...start,phase:2.8,forward:-5,side:2,air:.25},
    {...start,point:{weight:.8,target:[42,16.5,-11]}},
    {...start,seated:{yaw:-1.3,height:.46}},
    {...start,lying:{yaw:.3,height:1.12,sleeping:true}},
    {...start,phase:3,forward:4}
  ]
  for(const name of models) {
    const original=createNpcModel(name,palette),batched=createNpcModel(name,palette)
    const originalParts=parts(original),removed=parts(batched)
    let disposedGeometries=0,disposedMaterials=0
    for(const part of removed) {
      part.geometry.addEventListener('dispose',()=>disposedGeometries++)
      part.material.addEventListener('dispose',()=>disposedMaterials++)
    }
    const mesh=batchNpcBody(batched),geo=mesh.geometry
    assert.equal(disposedGeometries,removed.length)
    assert.equal(disposedMaterials,removed.length)
    assert.deepEqual(parts(batched),[mesh])
    assert.equal(mesh.skeleton.bones.length,13)
    assert.ok(mesh.skeleton.bones.every(b=>b.isBone))
    assert.equal(mesh.material.vertexColors,true)
    assert.equal(mesh.material.flatShading,true)
    assert.equal(mesh.receiveShadow,true)
    assert.equal(mesh.frustumCulled,true)
    const mapping=[]
    let offset=0,index=0
    for(const part of originalParts) {
      const g=part.geometry,{position,color}=g.attributes
      for(let i=0;i<(g.index?.count??position.count);i++)
        assert.equal(geo.index.getX(index++),offset+(g.index?g.index.getX(i):i),name+' triangle')
      for(let i=0;i<position.count;i++) {
        const j=offset+i,attr=geo.attributes
        const tint=part.material.vertexColors?color:null,rgb=part.material.color
        assert.ok(approximate(attr.color.getX(j),rgb.r*(tint?.getX(i)??1)),name+' red')
        assert.ok(approximate(attr.color.getY(j),rgb.g*(tint?.getY(i)??1)),name+' green')
        assert.ok(approximate(attr.color.getZ(j),rgb.b*(tint?.getZ(i)??1)),name+' blue')
        assert.equal(attr.skinWeight.getX(j),1)
        assert.equal(attr.skinWeight.getY(j),0)
        assert.ok(attr.skinIndex.getX(j)<mesh.skeleton.bones.length)
      }
      mapping.push({part,offset})
      offset+=position.count
    }
    assert.equal(geo.index.count,index)
    assert.equal(geo.attributes.position.count,offset)
    const expected=new T.Vector3(),actual=new T.Vector3()
    for(const pose of poses) {
      original.pose(pose,false,()=>pose.y,1.7)
      batched.pose(pose,false,()=>pose.y,1.7)
      original.root.updateMatrixWorld(true)
      batched.root.updateMatrixWorld(true)
      assert.equal(batched.shadow.visible,original.shadow.visible)
      assert.deepEqual(batched.shadow.position.toArray(),original.shadow.position.toArray())
      for(const {part,offset} of mapping) {
        const position=part.geometry.attributes.position
        for(let i=0;i<position.count;i++) {
          expected.fromBufferAttribute(position,i).applyMatrix4(part.matrixWorld)
          mesh.getVertexPosition(offset+i,actual)
          assert.ok(mesh.boundingSphere.containsPoint(actual),name+' animated sphere')
          actual.applyMatrix4(mesh.matrixWorld)
          assert.ok(expected.distanceTo(actual)<1e-5,name+' posed vertex '+(offset+i))
        }
      }
    }
  }
})

test('live batching toggle retains the actor and label, rebuilds one body and disposes previous geometry, material and skeleton',()=>{
  const old=globalThis.document
  globalThis.document={
    createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})
  }
  try {
    const record=residentRoster('Meadow',40).find(n=>n.species==='human'&&n.appearance.hair!==undefined)
    const actor=roamingCharacter(record)
    const label=actor.root.children.find(o=>o.isSprite)
    let mesh
    actor.root.traverse(o=>{if(o.isSkinnedMesh) mesh=o})
    const initial=mesh,pose={x:11,y:4,z:-16,yaw:.6,phase:1.2,forward:2}
    actor.update(pose,false,1.2)
    let geometryDisposed=0,materialDisposed=0,textureDisposed=0,applied=0
    initial.geometry.addEventListener('dispose',()=>geometryDisposed++)
    initial.material.addEventListener('dispose',()=>materialDisposed++)
    initial.skeleton.computeBoneTexture().boneTexture.addEventListener('dispose',()=>textureDisposed++)
    actor.setBatching(false,()=>applied++)
    assert.deepEqual([geometryDisposed,materialDisposed,textureDisposed,applied],[1,1,1,1])
    assert.equal(actor.root.children.find(o=>o.isSprite),label)
    assert.deepEqual(label.position.toArray(),[pose.x,pose.y+2.05,pose.z])
    let count=0
    actor.root.traverse(o=>{if(o.isMesh) count++})
    assert.ok(count>30)
    actor.setBatching(true,()=>applied++)
    actor.update(pose,false,1.2)
    actor.root.updateMatrixWorld(true)
    const bodies=[]
    actor.root.traverse(o=>{if(o.isSkinnedMesh) bodies.push(o)})
    assert.equal(bodies.length,1)
    assert.notEqual(bodies[0],initial)
    assert.equal(applied,2)
    assert.deepEqual(bodies[0].geometry.attributes.color.array,initial.geometry.attributes.color.array)
    assert.deepEqual(bodies[0].getWorldPosition(new T.Vector3()).toArray(),[pose.x,pose.y,pose.z])
    actor.setBatching(true,()=>applied++)
    assert.equal(applied,2)
    actor.update(pose,true,1.3)
    assert.equal(actor.root.visible,false)
  } finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
})
