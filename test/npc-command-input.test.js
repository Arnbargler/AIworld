import test from 'node:test'
import assert from 'node:assert/strict'
import { bindWorldMouse,nearbyCommandResidents,npcCommandMenu } from '../client/npc-command-menu.js'

function mouse(button,type) {
  const event=new Event(type,{cancelable:true})
  Object.defineProperty(event,'button',{value:button})
  return event
}

test('right-button press opens commands exactly once even with no contextmenu event; left click only inspects',()=>{
  const canvas=new EventTarget(),calls=[]
  bindWorldMouse(canvas,()=>calls.push('inspect'),()=>calls.push('command'))
  canvas.dispatchEvent(mouse(0,'mousedown'))
  canvas.dispatchEvent(mouse(0,'click'))
  assert.deepEqual(calls,['inspect'])
  // Pointer-lock browsers can omit the contextmenu event or fire it after
  // the menu releases capture. Respond to the explicit button press.
  const down=mouse(2,'mousedown')
  canvas.dispatchEvent(down)
  assert.equal(down.defaultPrevented,true)
  assert.deepEqual(calls,['inspect','command'])
  const context=mouse(2,'contextmenu'),aux=mouse(2,'auxclick')
  canvas.dispatchEvent(context)
  canvas.dispatchEvent(aux)
  canvas.dispatchEvent(mouse(2,'click'))
  canvas.dispatchEvent(mouse(1,'click'))
  assert.ok(context.defaultPrevented&&aux.defaultPrevented)
  assert.deepEqual(calls,['inspect','command'])
  canvas.dispatchEvent(mouse(0,'click'))
  assert.deepEqual(calls,['inspect','command','inspect'])
})

test('only live residents within 3D reach of player or aircraft position are eligible for right-click picking',()=>{
  const p={x:4,y:6,z:8,vehicleId:1}
  const states=[
    {id:'near',x:7,y:6,z:12},
    {id:'far',x:4,y:6,z:13.01},
    {id:'floor-below',x:4,y:0,z:8},
    {id:'onboard',x:4,y:6,z:8,vehicleId:1}]
  const nearby=nearbyCommandResidents(states,p)
  assert.deepEqual([...nearby.keys()],['near','onboard'])
  assert.equal(nearby.get('onboard'),states[3])
  assert.equal(nearbyCommandResidents(states,{x:4,y:40,z:8,vehicleId:1}).size,0)
})

test('right-click eligibility lets a nearby resident be picked behind an out-of-range name tag',async()=>{
  const T=await import('three')
  const {pickResident}=await import('../client/npc-picking.js')
  const camera=new T.PerspectiveCamera(70,1,.1,100)
  // Camera offset from the player (chase view). The nearer ray intersection
  // need not belong to the resident who is within command range.
  camera.position.set(0,1.3,8);camera.lookAt(0,1.3,0)
  const make=(id,z)=>{
    const body=new T.Mesh(new T.BoxGeometry(.7,1.8,.5),new T.MeshBasicMaterial())
    body.position.set(0,1.3,z);body.updateMatrixWorld(true)
    return {id,body}
  }
  const targets=[make('far',7),make('near',1)]
  const nearby=nearbyCommandResidents([{id:'far',x:0,y:0,z:7},{id:'near',x:0,y:0,z:1}],{x:0,y:0,z:0})
  assert.equal(pickResident(camera,0,0,targets).id,'far')
  assert.equal(pickResident(camera,0,0,targets,null,id=>nearby.has(id)).id,'near')
})


test('right-click Chat starts direct dialogue with the selected resident without sending a movement command or recapturing the mouse',()=>{
  const saved={document:globalThis.document,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight}
  const nodes=Object.fromEntries(['name','follow','stop','chat','close'].map(id=>['#npc-command-'+id,{}]))
  nodes['#npc-command-follow'].dataset={command:'follow'}
  nodes['#npc-command-stop'].dataset={command:'stop'}
  const panel={hidden:true,style:{},querySelector:id=>nodes[id],
    querySelectorAll:()=>[nodes['#npc-command-follow'],nodes['#npc-command-stop']],
    getBoundingClientRect:()=>({width:200,height:150}),addEventListener(){}}
  const chats=[],commands=[]
  let releases=0,restores=0
  try {
    globalThis.document={exitPointerLock:()=>releases++}
    globalThis.innerWidth=800;globalThis.innerHeight=600
    const menu=npcCommandMenu(panel,msg=>commands.push(msg),()=>restores++,id=>chats.push(id))
    menu.show({id:'npc:a',name:'Susan'},{},50,50,true,1)
    assert.equal(menu.open,true);assert.equal(releases,1)
    nodes['#npc-command-chat'].onclick()
    assert.deepEqual(chats,['npc:a']);assert.deepEqual(commands,[])
    assert.equal(menu.open,false);assert.equal(panel.hidden,true);assert.equal(restores,0)
    menu.show({id:'npc:b',name:'John'},{},50,50,true,1)
    nodes['#npc-command-follow'].onclick()
    assert.deepEqual(commands,[{type:'npcCommand',target:'npc:b',action:'follow'}])
    assert.equal(restores,1)
  }finally{
    for(const [k,v] of Object.entries(saved))if(v===undefined)delete globalThis[k];else globalThis[k]=v
  }
})
