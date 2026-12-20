import test from 'node:test'
import assert from 'node:assert/strict'
import { pruneUnusedRoads } from '../road-cleanup.js'
import { roadStrip } from '../client/assets/road-surface.js'
import { villageRoads } from '../client/assets/roads.js'
import { Color,Raycaster,Vector3 } from 'three'

function grid(size) {
  const roads=[]
  for(let j=0;j<size;j++)for(let i=0;i<size-1;i++)
    roads.push({x:20*i+10,z:20*j,length:20,angle:0,street:'h'+j})
  for(let i=0;i<size;i++)for(let j=0;j<size-1;j++)
    roads.push({x:20*i,z:20*j+10,length:20,angle:Math.PI/2,street:'v'+i})
  return roads
}
const ends=r=>[-1,1].map(d=>[r.x+d*r.length/2*Math.cos(r.angle),r.z+d*r.length/2*Math.sin(r.angle)].map(x=>Math.round(x*1e5)).join(','))
function connected(roads) {
  const reached=new Set(ends(roads[0]))
  let size
  do {
    size=reached.size
    for(const r of roads)if(ends(r).some(n=>reached.has(n)))ends(r).forEach(n=>reached.add(n))
  }while(size!==reached.size)
  return roads.every(r=>ends(r).every(n=>reached.has(n)))
}
test('cleanup drops vacant grid blocks, retains every occupied frontage and connects clusters',()=>{
  const original=grid(8),record=structuredClone(original),occupied=[0,1,54,55]
  const result=pruneUnusedRoads(original,occupied)
  assert.deepEqual(original,record)
  assert.deepEqual(result,pruneUnusedRoads(original,occupied))
  assert.ok(result.roads.length<original.length/3)
  assert.ok(result.stats.crossroadsAfter<result.stats.crossroadsBefore/3)
  assert.ok(connected(result.roads))
  assert.equal(result.stats.deadEndsAfter,0)
  assert.ok(result.stats.deadEndsReconnected>0)
  for(const i of occupied)assert.ok(result.roads.some(r=>r.x===original[i].x&&r.z===original[i].z&&r.angle===original[i].angle))
  // Split street IDs describe a contiguous run, not separated pieces.
  for(const street of new Set(result.roads.map(r=>r.street))) {
    const chain=result.roads.filter(r=>r.street===street)
    for(let i=1;i<chain.length;i++)assert.equal(ends(chain[i-1])[1],ends(chain[i])[0])
  }
})

test('entire curved approach and requested turnaround survive pruning',()=>{
  const roads=grid(5)
  // Replace the first straight road by three connected chords.
  roads.splice(0,1,
    {x:2.5,z:0,length:5,angle:0,street:'h0'},
    {x:7.5,z:1,length:Math.hypot(5,2),angle:Math.atan2(2,5),street:'h0',endMiter:.2},
    {x:15,z:1,length:Math.hypot(10,2),angle:Math.atan2(-2,10),street:'h0',startMiter:-.2})
  const spur={x:80,z:90,length:20,angle:Math.PI/2,street:'spur',culDeSac:0,turnaround:false}
  const ring=[{x:85,z:100,length:10,angle:0},{x:90,z:105,length:10,angle:Math.PI/2},
    {x:85,z:110,length:10,angle:Math.PI},{x:80,z:105,length:10,angle:-Math.PI/2}]
    .map(r=>({...r,street:'ring',culDeSac:0,turnaround:true}))
  roads.push(spur,...ring)
  const {roads:kept}=pruneUnusedRoads(roads,[1])
  assert.ok(connected(kept))
  assert.ok([...kept].every(r=>ends(r).every(n=>kept.filter(k=>ends(k).includes(n)).length>=2)))
  for(const r of [...roads.slice(0,3),spur,...ring])
    assert.ok(kept.some(k=>k.x===r.x&&k.z===r.z&&k.angle===r.angle))
  assert.equal(kept.find(r=>r.x===7.5&&r.z===1).endMiter,.2)
  assert.ok(kept.length<roads.length)
})

test('new two-way corners match across pavement and sidewalk widths and render without holes',()=>{
  const {roads,stats}=pruneUnusedRoads(grid(3),[0])
  assert.equal(roads.length,4,'one loop suffices for the occupied frontage')
  assert.equal(stats.deadEndsAfter,0)
  assert.ok(stats.repairedCorners>=3)
  // Check both faces at every retained endpoint, including opposite road
  // directions (start-to-start and end-to-end, not just a single street).
  for(const r of roads)for(const [i,n] of ends(r).entries()){
    const other=roads.find(k=>k!==r&&ends(k).includes(n))
    assert.ok(other)
    const j=ends(other).indexOf(n)
    for(const width of [6,9]) {
      const a=roadStrip(r,width).slice(i*2,i*2+2),b=roadStrip(other,width).slice(j*2,j*2+2)
      for(const [x,z] of a)assert.ok(b.some(([u,v])=>Math.hypot(x-u,z-v)<1e-6),'no gap along the shared cap')
    }
  }
  const mesh=villageRoads([{y:0,roads,paths:[]}]),ray=new Raycaster()
  const sample=(x,z,hex)=>{
    ray.set(new Vector3(x,10,z),new Vector3(0,-1,0))
    const hit=ray.intersectObject(mesh)[0]
    assert.ok(hit,'corner surface is present at '+x+','+z)
    const color=new Color().fromBufferAttribute(mesh.geometry.attributes.color,hit.face.a)
    const expected=new Color(hex)
    assert.ok(Math.abs(color.r-expected.r)+Math.abs(color.g-expected.g)+Math.abs(color.b-expected.b)<1e-5)
  }
  sample(22,-1,0x51585b)
  sample(21,-2,0x51585b)
  sample(23.8,-4.2,0xbfbdb3)
  sample(24.2,-3.8,0xbfbdb3)
  mesh.geometry.dispose();mesh.material.dispose()
})

test('short curve leads keep an extra original connection rather than create inverted pavement',()=>{
  const roads=grid(3)
  // Split a road near the site of a former T junction into a short lead.
  roads.splice(0,1,{x:8.5,z:0,length:17,angle:0,street:'h0'},
    {x:18.5,z:0,length:3,angle:0,street:'h0'})
  const result=pruneUnusedRoads(roads,[0])
  assert.equal(result.stats.deadEndsAfter,0)
  assert.ok(connected(result.roads))
  for(const r of result.roads)assert.ok(r.length-4.5*Math.abs((r.startMiter??0)-(r.endMiter??0))>0)
})
