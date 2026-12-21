import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { npcTagMode,npcNameTag,npcNameTagView } from '../client/npc-name-tags.js'
import { worldTag } from '../client/world-tags.js'
import { roamingCharacter,spawnCharacters,homeCharacters } from '../client/npcs.js'
import { npcVisibility } from '../client/npc-visibility.js'
import { remotePlayers } from '../client/shared.js'

const V=(x,y,z)=>new T.Vector3(x,y,z)
const camera=()=>{
  const c=new T.PerspectiveCamera(72,1.5,.08,1000)
  c.lookAt(V(0,0,-1))
  return c
}
const stats=()=>({tagsVisible:0,tagTextures:0})
function withCanvas(run) {
  const old=globalThis.document
  let canvases=0
  globalThis.document={createElement:()=>{
    canvases++
    return {getContext:()=>({measureText:()=>({width:80}),beginPath(){},roundRect(){},fill(){},fillText(){}})}
  }}
  try {run(()=>canvases)} finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
}

test('name tag distance and gaze use actual camera eye and 3D direction',()=>{
  const eye=V(0,0,0),forward=V(0,0,-1),mode=(x,y,z)=>npcTagMode(V(x,y,z),eye,forward)
  assert.equal(mode(15,0,0),'show')
  assert.equal(mode(15.01,0,0),'hold')
  assert.equal(mode(0,0,-30),'show')
  assert.equal(mode(0,0,-30.01),'hold')
  assert.equal(mode(0,0,-35),'hold')
  assert.equal(mode(0,0,-35.01),'drop')
  assert.equal(mode(0,0,20),'hold')
  assert.equal(mode(2,0,-20),'show')
  assert.equal(mode(3,0,-20),'hold')
  assert.equal(mode(0,31,0),'hold')
  const c=camera()
  c.position.set(100,60,30)
  c.lookAt(V(100,40,30))
  assert.equal(npcNameTagView(c)(V(100,40,30)),'show')
  c.lookAt(V(100,60,0))
  assert.equal(npcNameTagView(c)(V(100,40,30)),'hold')
})

test('NPC texture allocation is lazy, retained on glance and disposed outside buffer; generic world tags are unchanged',()=>withCanvas(count=>{
  const tag=npcNameTag({name:'Jane Doe',firstName:'Jane',lastName:'Doe'})
  assert.equal(count(),0)
  assert.equal(tag.label.visible,false)
  assert.equal(tag.label.material.map,null)
  tag.apply('hold')
  assert.equal(count(),0)
  tag.apply('show',false)
  assert.equal(count(),0)
  tag.apply('show')
  assert.equal(count(),1)
  const original=tag.label.material.map
  let disposed=0
  original.addEventListener('dispose',()=>disposed++)
  tag.apply('hold')
  assert.equal(tag.label.visible,false)
  assert.equal(tag.label.material.map,original)
  tag.apply('show')
  assert.equal(count(),1)
  const s=stats();tag.count(s)
  assert.deepEqual(s,{tagsVisible:1,tagTextures:1})
  tag.apply('drop')
  assert.equal(disposed,1)
  assert.equal(tag.label.material.map,null)
  assert.equal(tag.label.visible,false)
  tag.apply() // checkbox off
  assert.equal(count(),2)
  assert.ok(tag.label.visible)
  tag.dispose()
  const generic=worldTag({name:'Furniture label'})
  assert.ok(generic.material.map)
  assert.ok(generic.renderOrder>0&&tag.label.renderOrder>0,'labels draw after translucent surfaces')
  assert.equal(generic.material.depthTest,true,'opaque geometry and closed curtains still occlude')
  assert.equal(generic.material.depthWrite,false,'labels do not write depth')
  assert.equal(count(),3)
}))

test('both active body renderers remain visible and move while labels are distance-culled; toggle and visibility cache refresh',()=>withCanvas(()=>{
  for(const batched of [true,false]) {
    const actor=roamingCharacter({model:'male1',name:'Jane Doe'},batched)
    const label=actor.root.children.find(o=>o.isSprite)
    const c=camera(),visibility=npcVisibility([])
    const start={x:0,y:0,z:-40,yaw:0,pitch:0}
    visibility.begin(c)
    assert.equal(actor.update(start,false,0,visibility,null,npcNameTagView(c)),'visible')
    assert.equal(label.visible,false)
    assert.equal(label.material.map,null)
    const near={...start,z:-10}
    assert.equal(actor.update(near,false,1,visibility,null,npcNameTagView(c)),'visible')
    assert.equal(label.visible,true)
    actor.update(near,false,2,visibility,null,()=> 'hold')
    assert.equal(label.visible,false)
    actor.update(near,false,3,visibility)
    assert.equal(label.visible,true)
    actor.update(start,false,4)
    assert.equal(label.visible,true)
    actor.update(start,false,5,undefined,null,npcNameTagView(c))
    assert.equal(label.visible,false)
    assert.equal(label.material.map,null)
    assert.ok(actor.root.children.find(o=>o.isGroup).visible)
    actor.dispose()
  }
}))

test('stationary animal and dormant home labels use the same filtering and retain their bodies',()=>withCanvas(()=>{
  const site={model:'dog1',name:'Dog',x:0,y:0,z:-40,yaw:0}
  const stationary=spawnCharacters([site],()=>0)
  const c=camera()
  const s=stats();stationary.updateTags(npcNameTagView(c),false,s)
  assert.deepEqual(s,{tagsVisible:0,tagTextures:0})
  assert.ok(stationary.root.children.find(o=>o.name==='Dog').visible)
  stationary.updateTags(undefined,false,s)
  assert.deepEqual(s,{tagsVisible:1,tagTextures:1})
  const sleeper={...site,model:'male1',name:'Resident',npcId:'sleeper',z:-25,
    lying:{yaw:0,height:.6}}
  const home=homeCharacters([sleeper],()=>0)
  home.update({x:0,y:0,z:0},false)
  const a=stats();home.updateTags(()=> 'hold',false,a)
  assert.deepEqual(a,{tagsVisible:0,tagTextures:0})
  assert.ok(home.root.children.find(o=>o.name==='Resident').visible)
  const b=stats();home.updateTags(undefined,false,b)
  assert.deepEqual(b,{tagsVisible:1,tagTextures:1})
  home.dispose()
}))

test('human label uses one lazy texture for name, smaller job/workplace and temporary status; unchanged status is not redrawn',()=>{
  const old=globalThis.document,paints=[]
  globalThis.document={createElement:()=>{
    const lines=[];paints.push(lines)
    const ctx={measureText:()=>({width:220}),beginPath(){},roundRect(){},fill(){},
      fillText(text){lines.push([text,this.font])}}
    return {getContext:()=>ctx}
  }}
  try {
    const tag=npcNameTag({name:'Jane Doe',species:'human',jobTitle:'Cook',workplace:'City 1 · Burger World #1'})
    const size=tag.label.scale.clone()
    tag.apply('show')
    assert.deepEqual(paints[0].map(l=>l[0]),['Jane Doe','Cook','City 1 · Burger World #1'])
    assert.match(paints[0][0][1],/40px/)
    assert.match(paints[0][1][1],/27px/)
    const original=tag.label.material.map
    let disposed=0;original.addEventListener('dispose',()=>disposed++)
    tag.setStatus({status:'Patient',destination:'City 1 · Hospital #1'})
    tag.apply('hold')
    assert.equal(paints.length,1)
    tag.apply('show')
    assert.equal(disposed,1)
    assert.equal(paints[1][3][0],'Patient · City 1 · Hospital #1')
    assert.ok(tag.label.scale.equals(size))
    tag.setStatus({status:'Patient',destination:'City 1 · Hospital #1',phase:'admitted'})
    tag.apply('show')
    assert.equal(paints.length,2)
    tag.setStatus({status:'Prisoner',destination:'Prison #1'})
    tag.apply('show')
    assert.equal(paints[2][3][0],'Prisoner · Prison #1')
    tag.setStatus(undefined)
    tag.apply('show')
    assert.equal(paints[3].length,3)
    assert.ok(tag.label.material.map)
    tag.setActivity('Walking to work')
    tag.apply('show')
    assert.equal(paints[4].at(-1)[0],'Walking to work')
    const walking=tag.label.material.map
    tag.setActivity('Walking to work')
    tag.apply('show')
    assert.equal(tag.label.material.map,walking)
    tag.setActivity('Eating lunch')
    tag.apply('hold')
    assert.equal(paints.length,5)
    tag.apply('show')
    assert.equal(paints[5].at(-1)[0],'Eating lunch')
    tag.apply('drop')
    assert.equal(tag.label.material.map,null)
    tag.dispose()
    const dormant=npcNameTag({name:'Joe',species:'human',lying:{sleeping:true}})
    dormant.apply('show')
    assert.equal(paints[6].at(-1)[0],'Sleeping')
    dormant.dispose()
    const actor=roamingCharacter({model:'male1',name:'Jane Doe',species:'human',jobTitle:'Cook'})
    const pose={id:'jane',x:0,y:0,z:0,yaw:0,pitch:0,grounded:true,state:'Walking to work'}
    const tracks=remotePlayers()
    tracks.update([pose])
    actor.update(tracks.sample(1,1/60)[0],false,0)
    assert.equal(paints[7].at(-1)[0],'Walking to work')
    tracks.update([{...pose,state:'At assigned workplace'}])
    actor.update(tracks.sample(1,1/60)[0],false,1)
    assert.equal(paints[8].at(-1)[0],'At assigned workplace')
    actor.dispose()
  } finally {
    if(old===undefined) delete globalThis.document
    else globalThis.document=old
  }
})
