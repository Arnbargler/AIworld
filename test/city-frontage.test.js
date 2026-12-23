import test from 'node:test'
import assert from 'node:assert/strict'
import { populate,cityTemplate,cityPlan,roundPrunedCorners } from '../city-layout.js'
import { pruneUnusedRoads } from '../road-cleanup.js'
import { churchLot } from '../client/assets/buildings/church-specs.js'
import { roadWidth,sidewalkWidth } from '../client/settings.js'

const curb=roadWidth/2+sidewalkWidth
const designs={church:churchLot,house:{halfWidth:4,front:4,back:4}}
const church={name:'church',setback:churchLot.front+curb+1,gap:1,reserved:true}
const house={name:'house',setback:10,gap:1,reserved:false}
const segments=()=>Array.from({length:5},(_,i)=>({x:(i-2)*8,z:0,angle:0,length:8,street:'main'}))

test('a wide civic lot spans connected short street chords, and infill uses its neighbouring verge',()=>{
  const roads=segments(),lots=populate(roads,[church,house],designs,9)
  assert.equal(lots.length,2)
  const [c,h]=lots
  assert.equal(c.name,'church')
  assert.ok(c.frontageRoads.length>=3,'parking drives need multiple actual road strips')
  assert.equal(c.side,h.side,'prefer a neighbouring frontage to a fresh verge')
  assert.ok(Math.abs(c.x-h.x)>=churchLot.halfWidth+designs.house.halfWidth)
  assert.ok(Math.abs(c.x-h.x)<22)
  const occupied=lots.flatMap(l=>l.frontageRoads??[l.roadIndex])
  const cleanup=roundPrunedCorners(pruneUnusedRoads(roads,occupied),lots,designs,.65)
  for(const i of c.frontageRoads)assert.ok(cleanup.sourceIndices.includes(i))
  assert.deepEqual(populate(roads,[church,house],designs,9),lots)
})

test('a matching label alone cannot bridge detached road pieces or another street',()=>{
  const roads=segments()
  assert.equal(populate(roads.map((r,i)=>({...r,street:i})),[church],designs,9).length,0)
  assert.equal(populate(roads.map(r=>({...r,length:7})),[church],designs,9).length,0)
  // An intersecting pavement behind the site is still a forbidden footprint.
  const obstructed=[...roads,{x:0,z:20,angle:0,length:100,street:'rear'},
    {x:0,z:-20,angle:0,length:100,street:'rear2'}]
  assert.equal(populate(obstructed,[church],designs,9,
    l=>l.roadIndex<roads.length).length,0)
})

test('deep civic designs increase preferred block depth, bounded by the ordinary pitch',()=>{
  const config={cityShape:0,culDeSacs:0}
  const spacing={setback:d=>d.front+curb+1,lotGap:()=>1}
  const houses=Array.from({length:40},()=>({name:'house',reserved:false}))
  const shallow=cityTemplate(houses,config,designs,()=>.5,spacing,.123)
  const mixed=cityTemplate([{name:'church',reserved:true},...houses],config,designs,()=>.5,spacing,.123)
  assert.equal(shallow.pitch,shallow.basePitch)
  assert.ok(mixed.pitch>mixed.basePitch)
  assert.ok(mixed.pitch<=mixed.basePitch*1.12)
  const plan=cityPlan(mixed,designs,350)
  assert.ok(plan.lots.some(l=>l.name==='church'&&l.reserved))
  assert.equal(plan.lots.length,houses.length+1)
})
