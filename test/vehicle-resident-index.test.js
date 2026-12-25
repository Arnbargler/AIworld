import test from 'node:test'
import assert from 'node:assert/strict'
import {NearbyResidents,residentRefreshTicks,vehicleResidentCellSize} from '../npc-nearby.js'
import {randomStream} from '../random.js'

const person=(id,x,z,y=18)=>({id,record:{species:'human'},p:{x,y,z,grounded:true}})
const compare=(grid,actor,r,vertical=1.5)=>assert.deepEqual(
  grid.queryVehicle(actor,r,vertical),grid.query(actor,r,vertical),
  'same live actor references in original traversal order')

test('8 m tiles share refreshed fine buckets, preserve order at negative coordinates and across tile edges',()=>{
  const grid=new NearbyResidents()
  assert.equal(vehicleResidentCellSize,8)
  const people=[
    person(1,4.1,-.1),person(2,-.1,8.1),person(3,-8.1,-2),
    person(4,-.1,-8.1),person(5,-.9,-8.9),person(6,-8.1,2),
    person(7,4.4,-.9),person(8,0,0,21),person(9,0,0),person(10,6.1,-.3)
  ]
  people[8].p.seated={}
  grid.refresh(people)
  assert.ok(grid.vehicleCells.size<grid.cells.size)
  for(const tile of grid.vehicleCells.values())for(const entry of tile)
    assert.equal(entry.bucket,grid.cells.get(entry.x*4096+entry.z))
  for(const x of [-8.0001,-8,-7.9999,-.001,0,.001,7.9999,8,8.0001])
    for(const z of [-8,0,8])for(const range of [0,.1,2,6,12,32,136])
      compare(grid,{p:{x,y:18,z}},range)
  compare(grid,people[0],20)
  assert.ok(!grid.queryVehicle(people[0],20,1.5).includes(people[0]))
  grid.refresh([])
  assert.equal(grid.cells.size,0);assert.equal(grid.vehicleCells.size,0)
  compare(grid,{p:{x:0,y:18,z:0}},20)
})

test('coarse lookup keeps the old stale-cell and live eligibility semantics until the same 10 Hz rebuild',()=>{
  const grid=new NearbyResidents(),center={p:{x:0,y:18,z:0}}
  const moved=person(1,2.1,.1),near=person(2,.1,.1),upper=person(3,.1,.2,22),
    lying=person(4,.1,.1),passenger=person(5,.1,.1),animal=person(6,.1,.1),seated=person(7,.1,.1)
  lying.p.lying={};passenger.p.vehicleId=1;animal.record.species='cat';seated.p.seated={}
  const people=new Map([moved,near,upper,lying,passenger,animal,seated].map(a=>[a.id,a]))
  grid.advance(people)
  compare(grid,center,.25)
  assert.deepEqual(grid.queryVehicle(center,.25,1.5),[near,seated])
  // Movement into range from a fine cell not originally scanned must
  // not alter the legacy result even though the coarse tile is the same.
  moved.p.x=.1;near.p.vehicleId=42;upper.p.y=18;lying.p.lying=null
  compare(grid,center,.25)
  assert.deepEqual(grid.queryVehicle(center,.25,1.5),[upper,seated])
  for(let i=1;i<residentRefreshTicks;i++)grid.advance(people)
  assert.equal(grid.revision,1);compare(grid,center,.25)
  grid.advance(people)
  assert.equal(grid.revision,2);compare(grid,center,.25)
  assert.deepEqual(grid.queryVehicle(center,.25,1.5),[moved,upper,lying,seated])
})

test('vehicle queries match the fine grid across a seeded 1000-resident city, including live motion and high-speed ranges',()=>{
  const random=randomStream('coarse-lifeforms'),grid=new NearbyResidents()
  const people=Array.from({length:1000},(_,i)=>{
    const clustered=i%2===0
    const a=person(i,clustered?(i%8)*20-75+random()*14:random()*850-425,
      clustered?Math.floor(i/8)%10*28-135+random()*14:random()*850-425,
      i%9===0?22:18)
    if(i%19===0)a.p.vehicleId=5
    if(i%23===0)a.p.lying={}
    if(i%29===0)a.p.grounded=false
    return a
  })
  for(let refresh=0;refresh<4;refresh++){
    grid.refresh(people)
    for(const a of people){
      a.p.x+=(random()-.5)*1.5;a.p.z+=(random()-.5)*1.5
      if(a.id%31===0)a.p.grounded=!a.p.grounded
    }
    for(let i=0;i<1040;i++){
      const a=i%2?people[i%people.length]:{p:{x:random()*850-425,y:18,z:random()*850-425}}
      const range=6.5+(i%4===0?32*32:random()*7*random()*7)/8
      compare(grid,a,range)
    }
  }
})
