import { buildingCategories } from '../client/settings.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Island } from '../session.js'
import { residentSchedule,recurringWindow,lunchWindow,scheduleClock,secondsAtMinute } from '../npc-schedule.js'
import { dayShift,nightShift } from '../workplace-shifts.js'
import { initialNeeds,advanceNeeds,needsSnapshot } from '../npc-needs.js'
import { npcActions } from '../npc-actions.js'
import { lunchDue,beginLunch } from '../npc-lunch.js'
import { npcSnapshotContext } from '../npc-interest.js'
import { daySeconds } from '../client/day-cycle.js'
import { tick } from '../client/movement.js'

test('all shift windows have a deterministic staggered mid-shift lunch, including overnight and custom civil windows',()=>{
  for(const shift of [undefined,dayShift,nightShift,{id:'custom',wake:[-80,-80],depart:[-30,-30],end:[70,70],bed:[100,100]}]) {
    const schedules=Array.from({length:100},(_,i)=>residentSchedule('Meadow','worker:'+i,'Officer',shift))
    assert.ok(new Set(schedules.map(s=>s.lunch.depart)).size>20)
    for(const s of schedules) {
      const {work,lunch}=s
      assert.ok(work.depart<lunch.depart&&lunch.depart<=lunch.end&&lunch.end<work.end)
      assert.ok(lunch.seconds>=60&&lunch.seconds<=90)
      const end=work.end+2*1440,w=lunchWindow(s,end)
      assert.equal(w.depart,lunch.depart+2880)
      assert.ok(recurringWindow(work,w.depart).active)
      assert.equal(scheduleClock(secondsAtMinute(w.depart)+.01).absolute,w.depart)
    }
  }
  assert.equal(residentSchedule('Meadow','no job').lunch,null)
  assert.equal(secondsAtMinute(1440)-secondsAtMinute(1439),1)
  assert.ok(secondsAtMinute(2160)-secondsAtMinute(2159)>3)
})

test('needs advance in bounded simulated minutes, home meals and the reusable eat action reduce hunger',()=>{
  assert.deepEqual(initialNeeds('Meadow','a'),initialNeeds('Meadow','a'))
  const actor={needs:{hunger:30},p:{},activity:{},state:'At assigned workplace'}
  advanceNeeds(actor,60);assert.equal(actor.needs.hunger,38)
  actor.p.lying={sleeping:true}
  advanceNeeds(actor,60);assert.equal(actor.needs.hunger,41)
  advanceNeeds(actor,1440);assert.equal(actor.needs.hunger,100)
  actor.p.lying=null
  assert.deepEqual(needsSnapshot(actor),{hunger:100})
  let now=0
  const context={island:{worldTime:()=>now},actor,step:{seconds:60},bindings:{},memory:{}}
  assert.equal(npcActions.eat.run(context),'running')
  now=60
  assert.equal(npcActions.eat.run(context),'done')
  assert.equal(actor.needs.hunger,30)
  assert.equal(npcActions.eat.run(context),'done')
  assert.equal(actor.needs.hunger,30,'eat completion is idempotent')
  actor.needs.hunger=69;actor.activity=null;actor.state='At home'
  advanceNeeds(actor,10)
  assert.ok(actor.needs.hunger<5,'abstract home meal prevents permanently maxed hunger')
})

test('coverage and late-start rules do not replay a missed lunch or send the last shift worker away',()=>{
  const island=new Island(()=>0)
  const record={job:{shift:'night'},schedule:{work:{depart:100,end:500},lunch:{depart:300,end:400,seconds:60}}}
  const actor={record,work:{},workplaceTeam:'site',actionState:{phase:'base'}}
  island.workplaceTeams=new Map([['site',[actor]]])
  assert.equal(island.lunchCoverage(actor,100),'onsite')
  const coworker={action:'doWork',work:{away:true},actionState:{phase:'break'},activity:{bindings:{untilMinute:500}}}
  island.workplaceTeams.get('site').push(coworker)
  assert.equal(island.lunchCoverage(actor,100),'wait')
  delete coworker.work.away
  assert.equal(island.lunchCoverage(actor,100),'allowed')
  assert.equal(island.lunchCoverage(actor,99999),'onsite','relief must remain on duty for expected return')
  const missed={}
  assert.equal(lunchDue(actor,missed,500,499),false)
  assert.equal(missed.lunchDone,true)
  const queued={}
  assert.equal(lunchDue(actor,queued,500,300),true)
  assert.equal(lunchDue(actor,queued,500,401),true,'a queued break can still eat on site')
})

test('real night hospital team walks to pub, sits, eats and returns with its station reserved; staggered fallback retains coverage',()=>{
  let now=0
  const island=new Island(()=>now)
  // Keep the original deterministic pub/ward layout for this specific
  // handover test, independent of later additions to the mixed catalogue.
  const category=buildingCategories.restaurants,models=category.models
  try {
    category.models=['burgerWorlds','pubs']
    island.build('Meadow',{spacing:4,lakes:0,cities:1,citySize:2,smallHouses:12,restaurants:2,hospitals:1,population:24})
  } finally {category.models=models}
  const player=island.join()
  const shiftStaff=[...island.npcActors.values()].filter(a=>a.record.job?.shift)
  const staff=shiftStaff.filter(a=>a.record.job.shift==='night')
  assert.equal(staff.length,4)
  const planned=staff.map(a=>a.opportunities[0].bindings.meals[0])
  assert.ok(planned.every(d=>d?.kind==='pub'&&d.route.some(p=>p.door)))
  // This fixture deliberately provides an open night-time venue to test
  // seat selection and shift coverage, independent of ordinary pub hours.
  for(const pub of island.world.pubs)island.setWorkplaceClosed(pub,false)
  const first=Math.min(...staff.map(a=>a.record.schedule.lunch.depart))
  now=(secondsAtMinute(first)-daySeconds-1)*1000
  const away=new Set(),seated=new Set(),returned=new Set(),meals=new Set(),reductions=new Set()
  let initialHunger=new Map()
  for(let n=0;n<120*500;n++) {
    now+=tick*1000
    island.advance()
    const absent=staff.filter(a=>a.work?.away)
    assert.ok(absent.length<=1,'never two off-site team members')
    assert.ok(staff.filter(a=>a.work&&!a.work.away).length>=3,'other three staff stay on duty')
    for(const a of staff) {
      if(a.work?.away) {
        away.add(a.id)
        const s=a.opportunities[0].bindings.station
        assert.ok(island.seatOccupied(s.target,s.slot))
      }
      if(a.lunch?.phase==='eating'&&!initialHunger.has(a.id)) initialHunger.set(a.id,a.needs.hunger)
      if(a.lunch?.phase==='eating'&&a.p.seated&&a.p.seated.target.startsWith('pub/')) seated.add(a.id)
      if(a.lunches) {
        meals.add(a.id)
        if(a.needs.hunger<initialHunger.get(a.id)) reductions.add(a.id)
        if(!a.lunch&&a.work&&!a.work.away) returned.add(a.id)
      }
    }
    if(n%120===0) {
      const snap=island.snapshot(),summary=npcSnapshotContext(snap,island.world).summary
      assert.ok(summary.onDuty>=3)
      assert.equal(summary.onDuty,snap.npcs.filter(s=>s.action==='doWork'&&s.work&&!s.work.away&&shiftStaff.some(a=>a.id===s.id)).length)
    }
    if(returned.size===staff.length) break
  }
  assert.ok(away.size>0)
  assert.ok(seated.size>0,'a lunch visitor used actual dining furniture')
  assert.equal(meals.size,4)
  assert.equal(reductions.size,4)
  assert.equal(returned.size,4,staff.map(a=>a.state).join(', '))
  assert.ok(staff.every(a=>a.lunches===1))
  const before=staff.map(a=>a.needs.hunger)
  island.leave(player);now+=100000;island.advance()
  assert.deepEqual(staff.map(a=>a.needs.hunger),before)
})

test('lunch never checks seats before departure; no covering colleague still eats at workplace',()=>{
  const actor={id:'worker',seed:'Meadow',record:{preferences:{visitPub:100},schedule:{work:{depart:360,end:900},lunch:{depart:600,end:780,seconds:60}}},work:{target:'job',slot:'desk'},p:{}}
  const option={address:'Pub',kind:'pub',preference:'visitPub',length:10,seat:{target:'booth',slot:'one'},seats:[{target:'booth',slot:'one'}]}
  for(const [occupied,coverage] of [[true,'allowed'],[false,'onsite']]) {
    const memory={}
    const island={worldTime:()=>secondsAtMinute(600),seatOccupied:()=>{throw Error('seat queried before arrival')},lunchCoverage:()=>coverage}
    assert.ok(lunchDue(actor,memory,900,600))
    assert.ok(beginLunch({actor,island,bindings:{meals:[option]},memory},900,600))
    assert.equal(actor.lunch.destination,coverage==='allowed'?'Pub':'Workplace')
    assert.equal(actor.lunch.offsite,coverage==='allowed')
    assert.equal(memory.break.phase,coverage==='allowed'?'leave':'eat')
    assert.equal(!!actor.work.away,coverage==='allowed')
    actor.work.away=false
  }
})

test('ordinary Burger World worker walks to a real booth within the workplace, eats and resumes job',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:1,burgerWorlds:1,population:2})
  island.join()
  const actor=[...island.npcActors.values()].find(a=>a.opportunities[0].bindings.station?.role==='Counter worker')
  assert.ok(actor)
  const {station,meals}=actor.opportunities[0].bindings
  assert.equal(meals.length,1)
  assert.equal(meals[0].kind,'restaurant')
  assert.equal(meals[0].onsite,true)
  const step=()=>{now+=tick*1000;island.advance()}
  const jump=m=>{now+=(secondsAtMinute(m)-island.worldTime())*1000+.1}
  const schedule=actor.record.schedule
  jump(1440+schedule.work.depart)
  for(let n=0;n<120*180&&actor.state!=='At assigned workplace';n++) step()
  assert.equal(actor.state,'At assigned workplace')
  jump(1440+schedule.lunch.depart)
  let sat=false,ate=false
  for(let n=0;n<120*150;n++) {
    step()
    if(actor.lunch&&actor.p.seated?.target.startsWith('burgerWorld/')) sat=true
    if(actor.lunches) ate=true
    if(ate&&!actor.lunch&&actor.state==='At assigned workplace') break
  }
  assert.ok(sat&&ate)
  assert.equal(actor.state,'At assigned workplace')
  assert.equal(actor.lunches,1)
  assert.ok(Math.hypot(actor.p.x-station.point.x,actor.p.z-station.point.z)<.03)
  assert.equal(actor.work.target,station.target)
  assert.equal(actor.work.away,undefined)
})
