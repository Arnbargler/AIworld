import test from 'node:test'
import assert from 'node:assert/strict'
import { pruneUnusedRoads } from '../road-cleanup.js'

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
  for(const r of [...roads.slice(0,3),spur,...ring])
    assert.ok(kept.some(k=>k.x===r.x&&k.z===r.z&&k.angle===r.angle))
  assert.equal(kept.find(r=>r.x===7.5&&r.z===1).endMiter,.2)
  assert.ok(kept.length<roads.length)
})
