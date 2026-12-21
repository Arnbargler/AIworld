import test from 'node:test'
import assert from 'node:assert/strict'
import { seatOrder,nextSeatSalt } from '../npc-seats.js'
import { lobbySeats } from '../npc-admissions.js'
import { parkEntry,planNearbySeat } from '../navigation.js'
import { siteInteractions } from '../client/buildings.js'

test('residents and repeated visits have independent seeded seat preferences without changing shared slot order',()=>{
  const hospital={type:'hospital',id:0,x:40,y:3,z:20,yaw:.42}
  const seats=lobbySeats(hospital),before=structuredClone(seats)
  const firsts=Array.from({length:100},(_,i)=>seatOrder(seats,'Meadow','resident:'+i,'seat-choice:0')[0])
  assert.equal(new Set(firsts.map(s=>s.target+'/'+s.slot)).size,seats.length)
  const admissions=Array.from({length:100},(_,i)=>seatOrder(seats,'Meadow','hospital:0','hospital-lobby:'+i)[0])
  assert.equal(new Set(admissions.map(s=>s.target+'/'+s.slot)).size,seats.length)
  const actor={id:'resident:1'}
  const a=seatOrder(seats,'Meadow',actor.id,nextSeatSalt(actor))
  const b=seatOrder(seats,'Meadow',actor.id,nextSeatSalt(actor))
  assert.notDeepEqual(a,b)
  assert.deepEqual(a,seatOrder(seats,'Meadow',actor.id,'seat-choice:0'))
  assert.deepEqual(seats,before)
})

test('park visitors choose reachable seats throughout the park, not only the closest bench',()=>{
  const site={type:'pocketPark',id:0,x:40,y:3,z:20,yaw:.42}
  const world={pocketParks:[site]},entry=parkEntry(site)
  assert.ok(entry)
  const p={...entry.route.at(-1),grounded:true}
  const objects=siteInteractions(site)
  const choices=new Set()
  for(let i=0;i<40;i++) {
    const order=seatOrder(entry.seats,'Meadow','resident:'+i,'seat-choice:0')
    const route=planNearbySeat(world,p,new Set(),()=>false,Infinity,'sit',order)
    assert.ok(route)
    const {target,slot}=route.seat
    choices.add(target)
    assert.ok(objects.find(o=>o.id===target).slots.some(s=>s.id===slot))
    const chosen=planNearbySeat(world,p,new Set(),(t,s)=>t===target&&s===slot,Infinity,'sit',order)
    assert.ok(chosen)
    assert.notEqual(chosen.seat.target+'/'+chosen.seat.slot,target+'/'+slot)
  }
  assert.equal(choices.size,new Set(entry.seats.map(s=>s.target)).size)
})
