import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import { antiAliasPass,antiAliasSettings } from '../client/render-quality.js'
import { graphics,frameLimiter,presetOptimizationKeys,qualityPresets } from '../client/graphics.js'
import { atmosphere } from '../client/assets/atmosphere.js'

test('AA Off renders directly; MSAA and FXAA use only their own target, resize and release it on switching',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),events=[]
  let current
  const renderer={capabilities:{maxSamples:4},domElement:{width:800,height:450},
    setRenderTarget(target){current=target;events.push(['target',target])},
    render(object,view){events.push(['render',object,view,current])}}
  const pass=antiAliasPass(FXAAShader)
  assert.equal(pass.draw(renderer,scene,camera,'Off'),'Off')
  assert.deepEqual(events,[['render',scene,camera,undefined]])
  events.length=0
  assert.equal(pass.draw(renderer,scene,camera,'MSAA'),'MSAA 4×')
  const msaa=events[0][1]
  assert.equal(msaa.samples,4);assert.equal(msaa.width,800);assert.equal(msaa.height,450)
  assert.equal(events[1][3],msaa);assert.equal(events[2][1],null);assert.equal(events[3][3],null)
  assert.equal(events[3][1].material.uniforms.tDiffuse.value,msaa.texture)
  assert.match(events[3][1].material.fragmentShader,/colorspace_fragment/)
  let disposed=0,materialDisposed=0,geometryDisposed=0
  msaa.addEventListener('dispose',()=>disposed++)
  events[3][1].material.addEventListener('dispose',()=>materialDisposed++)
  events[3][1].geometry.addEventListener('dispose',()=>geometryDisposed++)
  events.length=0
  assert.equal(pass.draw(renderer,scene,camera,'FXAA'),'FXAA')
  assert.equal(disposed,1);assert.equal(materialDisposed,1);assert.equal(geometryDisposed,1)
  const fxaa=events[0][1]
  assert.equal(fxaa.samples,0)
  assert.match(events[3][1].material.fragmentShader,/void filterImage/)
  renderer.domElement.width=400;renderer.domElement.height=225
  events.length=0;pass.draw(renderer,scene,camera,'FXAA')
  assert.equal(events[0][1],fxaa);assert.equal(fxaa.width,400);assert.equal(fxaa.height,225)
  assert.deepEqual(events[3][1].material.uniforms.resolution.value.toArray(),[1/400,1/225])
  let released=false;fxaa.addEventListener('dispose',()=>released=true)
  events.length=0;pass.draw(renderer,scene,camera,'Off')
  assert.equal(released,true);assert.deepEqual(events,[['render',scene,camera,null]])
  assert.deepEqual(antiAliasSettings('MSAA',2),{mode:'MSAA',samples:2,label:'MSAA 2×'})
  assert.equal(antiAliasSettings('MSAA2',0).mode,'Off')
  pass.dispose()
})

test('render limiter respects average FPS at different refresh rates, uncapped mode and live changes',()=>{
  for(const refresh of [60,75,120,144])for(const cap of [30,60,120]) {
    const due=frameLimiter()
    let count=0
    for(let i=0;i<refresh*2;i++)if(due(i*1000/refresh,cap))count++
    assert.ok(Math.abs(count-2*Math.min(refresh,cap))<=1,refresh+' Hz / '+cap+' cap: '+count)
  }
  const due=frameLimiter()
  assert.equal(due(0,30),true)
  assert.equal(due(10,30),false)
  assert.equal(due(11,60),true)
  assert.equal(due(12,60,true),true)
  assert.equal(due(13,60,true),true)
  assert.equal(due(14,0),true)
})

class Field extends EventTarget {
  constructor(id,values,initial=values[0]){
    super();this.id=id;this.tagName='SELECT';this.type='select-one'
    this.options=values.map(value=>({value:String(value),defaultSelected:value===initial}))
    this.value=String(initial)
  }
  set selectedIndex(value){this.value=this.options[value].value}
}
function controls(saved) {
  const fields=[
    new Field('scale',[100,35,50,75,150]),new Field('aa',['MSAA','MSAA2','FXAA','Off']),
    new Field('shadows',[2048,512,0]),new Field('distance',[1800,500,250,125]),
    new Field('frameCap',[0,30,60,120]),new Field('lighting',[2,1,0]),new Field('waterQuality',[1,0])
  ]
  function check(id,checked=true) {const field=new EventTarget();return Object.assign(field,{id,type:'checkbox',checked,defaultChecked:checked})}
  fields.push(...['clouds','contactShadows','npcTags','interpolate','graph'].map(id=>check(id,id!=='graph')))
  const optimizations=presetOptimizationKeys.map(id=>check(id,!['lod','chunks'].includes(id)))
  const panel=new EventTarget();panel.querySelectorAll=()=>fields
  const elements=new Map([...fields,...optimizations,check('uncapped',false)].map(f=>[f.id,f]))
  for(const id of ['graphics-low','graphics-minimum','graphics-reset'])elements.set(id,{})
  elements.set('graphics',panel);elements.set('mode',{});elements.set('timings',{})
  const key='aiworld.graphics.v1'
  let store=saved?JSON.stringify(saved):null
  globalThis.document={querySelector:sel=>elements.get(sel.slice(1)),getElementById:id=>elements.get(id)}
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>{assert.equal(k,key);return store},setItem:(k,v)=>{assert.equal(k,key);store=v}}})
  return {panel,elements,read:()=>JSON.parse(store)}
}
test('quality presents valid independent options, applies presets live, persists only local choices and resets',()=>{
  const globals={document:Object.getOwnPropertyDescriptor(globalThis,'document'),localStorage:Object.getOwnPropertyDescriptor(globalThis,'localStorage')}
  try {
    const c=controls({aa:'Off',scale:'75',lighting:'bogus',npcDetail:false,frameCap:'30',npcHz:120})
    let resized=0,changes=0
    c.panel.addEventListener('graphicschange',()=>changes++)
    const options=graphics(()=>resized++)
    assert.equal(options.aa,'Off');assert.equal(options.scale,75);assert.equal(options.lighting,2)
    assert.equal(c.elements.get('npcDetail').checked,false)
    c.elements.get('uncapped').checked=true
    c.elements.get('graphics-minimum').onclick()
    assert.equal(options.scale,50);assert.equal(options.frameCap,30);assert.equal(options.npcTags,false)
    assert.equal(c.elements.get('chunks').checked,true);assert.equal(c.elements.get('lod').checked,true)
    assert.equal(c.elements.get('uncapped').checked,false)
    assert.equal(c.read().aa,'Off');assert.equal(c.read().npcDetail,false)
    assert.ok(!Object.hasOwn(c.read(),'npcHz'));assert.equal(resized,1);assert.equal(changes,1)
    c.elements.get('aa').value='FXAA'
    c.panel.oninput({target:c.elements.get('aa')})
    assert.equal(options.aa,'FXAA');assert.equal(c.read().aa,'FXAA')
    c.elements.get('graphics-low').onclick()
    assert.equal(options.scale,qualityPresets.low.scale);assert.equal(options.lighting,1)
    c.elements.get('graphics-reset').onclick()
    assert.equal(options.aa,'MSAA');assert.equal(options.scale,100);assert.equal(options.frameCap,0)
    assert.equal(options.contactShadows,true);assert.equal(c.elements.get('npcDetail').checked,true)
    assert.equal(c.elements.get('lod').checked,false);assert.equal(c.read().scale,'100')
    assert.equal(changes,4)
  }finally {
    for(const [key,descriptor] of Object.entries(globals))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]
  }
})

test('clouds can be hidden without moving them or disabling the sky and restored at the current time',()=>{
  const sky=atmosphere('Meadow',new T.Color(),new T.Color())
  const mesh=sky.root.getObjectByName('Drifting clouds')
  const state={daylight:1,twilight:0,night:false,celestialVisibility:1}
  const sun=new T.Vector3(1,1,0).normalize()
  sky.update(1,state,sun)
  const version=mesh.instanceMatrix.version
  sky.setClouds(false);sky.update(60,state,sun)
  assert.equal(mesh.visible,false);assert.equal(mesh.instanceMatrix.version,version)
  assert.equal(sky.root.getObjectByName('Sky dome').visible,true)
  sky.setClouds(true);sky.update(60,state,sun)
  assert.ok(mesh.visible);assert.ok(mesh.instanceMatrix.version>version)
})
