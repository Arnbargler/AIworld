import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { architectureOcclusion,npcEnvelope,npcBodyBounds,npcVisibility } from '../client/npc-visibility.js'
import { occluder,doorOccluder } from '../client/light-occlusion.js'
import { buildingScene } from '../client/assets/buildings/render.js'
import { compilePlan } from '../client/assets/buildings/kit.js'
import { createNpcModel,roamingCharacter } from '../client/npcs.js'
import { avatarModels } from '../npc-roster.js'

const V=(x,y,z)=>new T.Vector3(x,y,z)
const box=(x,y,z,w,h,d)=>new T.Box3(V(x-w/2,y-h/2,z-d/2),V(x+w/2,y+h/2,z+d/2))
const site={x:0,y:0,z:0}
const solid=(position,scale,yaw=0)=>occluder({position,scale,yaw},site)
const camera=(x,y,z,look)=>{
  const c=new T.PerspectiveCamera(72,1.5,.08,1000)
  c.position.set(x,y,z);c.lookAt(look);return c
}

test('only one complete opaque blocker proves a target hidden; edges, gaps and clipped cameras stay visible',()=>{
  const target=box(0,1.2,-6,1.4,2.2,1),eye=V(0,1.6,5)
  const wall=solid([0,1.7,0],[8,3.4,.24])
  assert.ok(architectureOcclusion([wall]).hidden(eye,target))
  assert.ok(!architectureOcclusion([wall]).hidden(V(0,1.6,-4),target))
  assert.ok(!architectureOcclusion([wall]).hidden(V(0,1.6,0),target),'camera inside wall')
  const nearPlane=new T.Plane(V(0,0,-1),.08)
  assert.equal(architectureOcclusion([wall]).blocker(V(0,1.6,.15),target,undefined,nearPlane),false,'near-clipped surface')
  assert.ok(!architectureOcclusion([wall]).hidden(eye,box(0,5.5,-6,1,1,1)),'top of target visible')
  const halves=[solid([-2.1,1.7,0],[4,3.4,.24]),solid([2.1,1.7,0],[4,3.4,.24])]
  assert.ok(!architectureOcclusion(halves).hidden(eye,target),'gap must remain visible')
  const edge=solid([.4,1.7,0],[.8,3.4,.24])
  assert.ok(!architectureOcclusion([edge]).hidden(eye,target),'centre ray alone cannot prove occlusion')
  const rotated=solid([0,1.7,0],[8,3.4,.24],.8)
  assert.ok(architectureOcclusion([rotated]).hidden(eye,target))
})

test('real window and passage openings stay transmissive and a moving opaque door updates immediately',()=>{
  const plan={width:8,depth:8,height:3.2,colors:{siding:'ivory',base:'concrete',floor:'oak',plaster:'plaster',trim:'ivory',frame:'steel'},
    walls:[{axis:'x',at:0,start:-4,end:4,openings:[{kind:'window',center:-2,width:1.6},{kind:'passage',center:2,width:1.6}]}]}
  const compiled=compilePlan(plan),boxes=compiled.parts.filter(p=>p.blocksLight).map(p=>occluder(p,site))
  const index=architectureOcclusion(boxes)
  assert.ok(!index.hidden(V(-2,1.6,3),box(-2,1.5,-2,.6,.6,.4)),'visible through glass')
  assert.ok(!index.hidden(V(2,1.6,3),box(2,1.5,-2,.6,1.6,.4)),'open passage')
  assert.ok(index.hidden(V(0,1.6,3),box(0,1.5,-2,.5,1.6,.4)),'opaque partition')
  const door=doorOccluder({x:-1,z:0,width:2,height:2.6},site,0,0,'test-door',0)
  const moving=architectureOcclusion([door])
  const eye=V(0,1.4,4),target=box(0,1.3,-3,.7,1.7,.5)
  assert.ok(moving.hidden(eye,target))
  const previous=moving.blocker(eye,target)
  moving.syncDoors(['test-door'])
  assert.ok(!moving.blocker(eye,target,previous),'a cached door blocker must use its current pose')
  assert.ok(!moving.hidden(eye,target))
  moving.syncDoors([])
  assert.ok(moving.hidden(eye,target))
})

test('apartment floor slabs hide beds from above but residents on the camera side stay visible',()=>{
  const scene=buildingScene({apartments:[{...site,type:'apartments1',id:0,turn:0,yaw:0}],bungalows:[],prisons:[]})
  const index=architectureOcclusion(scene.occluders)
  const sleeper=box(-6.8,1.05,1.9,.7,.35,2)
  assert.ok(index.hidden(V(-6.8,22,1.9),sleeper),'floor or ceiling blocks a top-down view of the bed')
  assert.ok(!index.hidden(V(-6.8,1.6,3.8),sleeper),'same room must remain visible')
})

test('conservative envelopes contain all authored geometry and contact shadows for every resident pose',()=>{
  for(const name of Object.values(avatarModels).flat()) {
    const model=createNpcModel(name),envelope=npcEnvelope(model)
    const start={x:41,y:15,z:-12,yaw:1.6,pitch:.3}
    const poses=[start,{...start,forward:4,phase:1.4},{...start,forward:9,side:2,air:.8,phase:2.6},
      {...start,point:{weight:1,target:[42.5,15.1,-10.4]}},
      {...start,seated:{yaw:.3,height:.45}},
      {...start,lying:{yaw:.3,height:1.12}},
      {...start,lying:{yaw:-2.2,height:.4}},
      {...start,forward:-3,side:1,phase:4.4}]
    for(const pose of poses) {
      model.pose(pose,false,()=>pose.y,1.7);model.root.updateMatrixWorld(true)
      const bounds=npcBodyBounds(pose,envelope),vertex=new T.Vector3()
      model.root.traverseVisible(o=>{
        if(!o.isMesh) return
        const points=o.geometry.attributes.position
        for(let i=0;i<points.count;i++) {
          vertex.fromBufferAttribute(points,i).applyMatrix4(o.matrixWorld)
          assert.ok(bounds.containsPoint(vertex),name+' vertex outside visibility envelope')
        }
      })
    }
  }
})

test('actual camera frustum, opaque wall and clear view classify body and tag independently',()=>{
  const envelope=npcEnvelope(createNpcModel('male1'))
  const label=new T.Sprite();label.center.y=0;label.scale.set(1.4,.6,1)
  const p={x:0,y:0,z:-6,lying:{yaw:0,height:.6}}
  label.position.set(p.x,p.y+1.15,p.z)
  const c=camera(0,1.5,5,V(0,1,-6))
  const lowWall=solid([0,.65,0],[8,1.5,.24])
  const fullWall=solid([0,1.7,0],[8,3.8,.24])
  let visibility=npcVisibility([fullWall])
  visibility.begin(c)
  assert.deepEqual(visibility.classify(p,envelope,label),{body:'occluded',label:'occluded'})
  visibility=npcVisibility([lowWall]);visibility.begin(c)
  assert.deepEqual(visibility.classify(p,envelope,label),{body:'occluded',label:'visible'})
  visibility=npcVisibility([]);visibility.begin(c)
  assert.deepEqual(visibility.classify(p,envelope,label),{body:'visible',label:'visible'})
  c.lookAt(V(0,1.5,15));visibility.begin(c)
  assert.deepEqual(visibility.classify(p,envelope,label),{body:'offscreen',label:'offscreen'})
})

test('stationary camera visibility cache is invalidated by door changes and current actor position',()=>{
  const door=doorOccluder({x:-1.1,z:0,width:2.2,height:2.6},site,0,0,'test-door',0)
  const visibility=npcVisibility([door]),envelope=npcEnvelope(createNpcModel('male1'))
  const label=new T.Sprite();label.center.y=0;label.scale.set(1.4,.6,1)
  const c=camera(0,1.5,5,V(0,1,-6))
  const p={x:0,y:0,z:-6,lying:{yaw:0,height:.6}}
  label.position.set(p.x,p.y+1.15,p.z)
  visibility.begin(c)
  assert.equal(visibility.classify(p,envelope,label).body,'occluded')
  visibility.begin(c)
  assert.equal(visibility.classify(p,envelope,label).body,'occluded')
  visibility.syncDoors(['test-door']);visibility.begin(c)
  assert.equal(visibility.classify(p,envelope,label).body,'visible')
  visibility.syncDoors([]);visibility.begin(c)
  assert.equal(visibility.classify(p,envelope,label).body,'occluded')
  label.position.x=4
  assert.equal(visibility.classify({...p,x:4},envelope,label).body,'visible')
})

test('hidden NPC skips pose work and reappears immediately at current interpolated position with either renderer',()=>{
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})})}
  try {
    for(const batched of [true,false]) {
      const actor=roamingCharacter({model:'male1',name:'Test Resident'},batched)
      const model=actor.root.children.find(o=>o.isGroup),label=actor.root.children.find(o=>o.isSprite)
      const start={x:0,y:0,z:-5,yaw:0,pitch:0}
      const hidden={classify:()=>({body:'occluded',label:'visible'})}
      actor.update(start,false,0)
      const moved={...start,x:6,z:-12,phase:1.4,forward:3}
      assert.equal(actor.update(moved,false,1,hidden),'occluded')
      assert.ok(actor.root.visible&&label.visible&&!model.visible)
      assert.equal(model.parent,null,'hidden joint hierarchy is out of the scene graph')
      let retained=0
      actor.visitDetached(o=>{if(o.geometry) retained++})
      assert.ok(retained>0,'detached geometry is still accounted for')
      assert.deepEqual(model.position.toArray(),[start.x,start.y,start.z],'pose was not evaluated')
      assert.deepEqual(label.position.toArray(),[moved.x,moved.y+2.05,moved.z])
      assert.equal(actor.update(moved,false,1),'visible','toggle off immediately reveals current pose')
      assert.ok(model.visible)
      assert.equal(model.parent,actor.root)
      assert.deepEqual(model.position.toArray(),[moved.x,moved.y,moved.z])
      actor.update(moved,false,2,{classify:()=>({body:'offscreen',label:'offscreen'})})
      assert.equal(actor.root.visible,false)
      actor.update(moved,false,3)
      assert.ok(actor.root.visible&&model.visible&&label.visible)
      actor.update(moved,true,4)
      assert.equal(actor.root.visible,false)
      let disposed=0
      model.traverse(o=>{if(o.geometry)o.geometry.addEventListener('dispose',()=>disposed++)})
      actor.dispose()
      assert.ok(disposed>0,'detached resources are disposed on regeneration')
    }
  } finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
})
