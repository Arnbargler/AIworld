import test from 'node:test'
import assert from 'node:assert/strict'
import { Color,Raycaster,Vector3 } from 'three'
import { compileCity,emptyBlueprint,snapRoadPoint } from '../client/city-blueprint.js'
import { roadStrip } from '../client/assets/road-surface.js'
import { villageRoads } from '../client/assets/roads.js'
import { generate,previewDesignTerrain } from '../world.js'
import { ground } from '../client/ground.js'

const pad={x:0,z:0,hx:150,hz:150}
const road=(id,a,b)=>({id,kind:'straight',points:[{x:a[0],z:a[1]},{x:b[0],z:b[1]}]})
const blueprint=roads=>({...emptyBlueprint(),roads})
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<1e-6
function checkMesh(scene,points,y=0) {
  const mesh=villageRoads([{y,roads:scene.roads,roadJoins:scene.roadJoins,paths:[]}])
  try{
    const ray=new Raycaster()
    for(const [x,z,hex] of points){
      ray.set(new Vector3(x,y+10,z),new Vector3(0,-1,0))
      const hit=ray.intersectObject(mesh)[0]
      assert.ok(hit,'missing road surface at '+x+','+z)
      const c=new Color().fromBufferAttribute(mesh.geometry.attributes.color,hit.face.a),expected=new Color(hex)
      assert.ok(Math.abs(c.r-expected.r)+Math.abs(c.g-expected.g)+Math.abs(c.b-expected.b)<1e-5,
        'wrong road surface at '+x+','+z+' expected '+hex.toString(16)+' got '+c.getHexString())
    }
  }finally{mesh.geometry.dispose();mesh.material.dispose()}
}
test('manual two-way bends share exact asphalt/sidewalk caps regardless of drawing direction',()=>{
  for(const end of [[0,40],[35,-6],[-18,40]])for(const reverseA of [false,true])for(const reverseB of [false,true]){
    const a=road('a',[-40,0],[0,0]),b=road('b',[0,0],end)
    if(reverseA)a.points.reverse()
    if(reverseB)b.points.reverse()
    const input=blueprint([a,b]),copy=structuredClone(input),scene=compileCity(input,pad)
    assert.deepEqual(input,copy,'blueprint and centres are unchanged')
    assert.ok(scene.roadJoins.every(j=>j.chamfer),'safe bends retain miter strips and only add inside chamfers')
    assert.equal(scene.roads.length,2)
    for(const width of [6,9]){
      const capA=roadStrip(scene.roads[0],width).slice(reverseA?0:2,reverseA?2:4)
      const capB=roadStrip(scene.roads[1],width).slice(reverseB?2:0,reverseB?4:2)
      for(const p of capA)assert.ok(capB.some(q=>near(p,q)),'caps must match exactly')
    }
    if(end[0]===0){
      assert.equal(scene.roadJoins.length,1)
      assert.equal(scene.roadJoins[0].chamfer.cut,2.5)
      checkMesh(scene,[[2,-2,0x51585b],[4,-4,0xbfbdb3],[-4,4,0x51585b],
        [-5.2,5.2,0xbfbdb3],[-4,2.82,0x51585b],[-4.123,4.123,0xd4d2bc]])
    }
  }
})
test('short or acute manual corners use bounded bevels and reserve the filled sidewalk',()=>{
  const input=blueprint([road('a',[-3,0],[0,0]),road('b',[0,0],[0,30])]),scene=compileCity(input,pad)
  assert.equal(scene.roadJoins.length,1)
  assert.equal(scene.roads.length,2)
  checkMesh(scene,[[.8,-.8,0x51585b],[1.8,-1.8,0xbfbdb3]])
  assert.ok(scene.roadShapes.some(s=>s.poly===scene.roadJoins[0].outer))
  assert.ok(scene.roadSurfaces.some(s=>s.poly===scene.roadJoins[0].asphalt))
  assert.throws(()=>compileCity({...input,lamps:[{id:'l',x:1.8,z:-1.8,angle:0}]},pad),/Streetlight is obstructing/)
  for(const roads of [
    [road('a',[-30,0],[0,0]),road('b',[0,0],[-30,10])], // near U-turn
    [road('a',[-30,0],[0,0]),road('b',[0,0],[0,6]),road('c',[0,6],[-30,6])] // opposing miters would invert short middle leg
  ]){
    const compiled=compileCity(blueprint(roads),pad)
    assert.ok(compiled.roadJoins.length>0)
    for(const r of compiled.roads)assert.ok(r.length-4.5*Math.abs((r.startMiter??0)-(r.endMiter??0))>.01)
    for(const join of compiled.roadJoins)for(const p of join.outer)
      assert.ok(Math.hypot(p[0]-join.outer[0][0],p[1]-join.outer[0][1])<=4.5+1e-6)
  }
})
test('T/X junctions get inside chamfers; free dead ends stay as-is and irregular outside gaps fill',()=>{
  const a=road('a',[-40,0],[40,0]),b=road('b',[0,0],[0,30]),c=road('c',[0,0],[0,-30])
  for(const [roads,count] of [[[a],0],[[a,b],2],[[a,b,c],4]]){
    const scene=compileCity(blueprint(roads),pad)
    assert.equal(scene.roadJoins.length,count)
    assert.ok(scene.roadJoins.every(j=>j.chamfer))
    assert.ok(scene.roads.every(r=>!(r.startMiter||r.endMiter)))
  }
  const fan=compileCity(blueprint([road('a',[0,0],[25,-10]),road('b',[0,0],[30,0]),road('c',[0,0],[25,10])]),pad)
  assert.equal(fan.roadJoins.length,1)
  const snapped=snapRoadPoint({x:-1,z:0},fan.roads,3);assert.ok(Math.hypot(snapped.x,snapped.z)<1e-6)
  // Triangle between the two outside caps is part of the rendered mesh.
  const j=fan.roadJoins[0].asphalt
  checkMesh(fan,[[j.reduce((n,p)=>n+p[0],0)/3,j.reduce((n,p)=>n+p[1],0)/3,0x51585b]])
})
test('manual generation serializes the same joined geometry on the graded pad, and a single straight street needs no chamfers',()=>{
  const config={spacing:4,population:0,cities:1,citySize:1,lakes:0,smallHouses:0,smallHousesRural:0}
  const width=300,seed='Meadow',{pad:flat}=previewDesignTerrain(seed,config,width)
  const at=(x,z)=>[flat.x+x,flat.z+z]
  const input=blueprint([road('a',at(-3,0),at(0,0)),road('b',at(0,0),at(0,30))])
  const expected=compileCity(input,flat)
  const world=generate(seed,config,undefined,{width,blueprint:input}),village=world.villages[0]
  assert.deepEqual(village.roads,expected.roads)
  assert.deepEqual(village.roadJoins,expected.roadJoins)
  for(const poly of village.roadJoins.map(j=>j.outer))for(const [x,z] of poly)
    assert.ok(Math.abs(ground(world.heights,x,z)-flat.y)<1e-6)
  checkMesh(village,[[flat.x+.8,flat.z-.8,0x51585b],[flat.x+1.8,flat.z-1.8,0xbfbdb3]],flat.y)
  assert.ok(generate(seed,config).villages.every(v=>!Object.hasOwn(v,'roadJoins')))
})
