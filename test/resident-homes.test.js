import { joinGround } from '../fixtures/players.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../world.js'
import { Island } from '../session.js'
import { residentHomes } from '../resident-homes.js'
import { residentRoster } from '../npc-roster.js'
import { populationFor } from '../population.js'
import { requestedResidentialBeds } from '../client/settings.js'
import { siteInteractions } from '../client/buildings.js'
import { tick } from '../client/movement.js'
import { scheduleClock,residentSchedule,secondsAtMinute } from '../npc-schedule.js'
import { daySeconds,cycleSeconds } from '../client/day-cycle.js'

const settings={spacing:4,lakes:0,bungalows:1,mediumHouses1:2,houses:1,houses2:1,
  apartments1:1,pubs:1,population:100}

test('Generate counts requested residential bed spaces, including per-village and rural selections',()=>{
  const config={cities:2,citySize:2,smallHouses:3,smallHousesPerVillage:true,smallHousesRural:2,
    mediumHouses:4,mediumHousesRural:1,smallApartments:1,smallApartmentsPerVillage:true,
    smallApartmentsRural:1,hospitals:5,furnitureStores:5}
  assert.deepEqual(requestedResidentialBeds(config),{singles:0,doubles:0,smallSpaces:16,mediumSpaces:15,apartmentSpaces:30,spaces:61})
  assert.deepEqual(requestedResidentialBeds({...config,cities:0}),{singles:0,doubles:0,smallSpaces:4,mediumSpaces:3,apartmentSpaces:10,spaces:17})
})

test('homes assign actual single and double bed slots once, with mixed-gender sharing only',()=>{
  const world=generate('Meadow',settings), residents=residentHomes(world)
  const {residences,npcs}=world.population
  assert.equal(residences.reduce((n,h)=>n+h.capacity,0),23)
  assert.equal(residents.length,23)
  assert.equal(npcs.filter(n=>n.home).length,residents.length)
  const occupied=new Set(),beds=new Map()
  for(const {record,home,site,pose,foot} of residents) {
    const {target,slot}=record.home.bed,key=target+'/'+slot
    assert.ok(!occupied.has(key));occupied.add(key)
    assert.deepEqual(home.beds[record.home.slot],{target,slot,shared:home.beds[record.home.slot].shared})
    const object=siteInteractions(site).find(o=>o.id===target),s=object.slots.find(s=>s.id===slot)
    assert.ok(s.actions.includes('sleep'))
    assert.deepEqual([foot.x,foot.y,foot.z],s.exit)
    assert.deepEqual([pose.x,pose.y+pose.lying.height,pose.z],s.anchor)
    assert.deepEqual(pose.lying.approach,s.exit)
    assert.equal(pose.lying.slot,slot)
    if(!beds.has(target)) beds.set(target,[])
    beds.get(target).push(record.gender)
  }
  const shared=[...beds.values()].filter(g=>g.length===2)
  assert.equal(shared.length,3)
  for(const genders of shared) assert.deepEqual([...genders].sort(),['female','male'])
  const femaleOnly=residentRoster(world.seed,100).filter(n=>n.gender==='female')
  const singleGender=populationFor(world,femaleOnly).npcs.filter(n=>n.home)
  assert.equal(singleGender.length,20)
  assert.equal(new Set(singleGender.map(n=>n.home.bed.target)).size,20)
})

test('all humans have stable, varied, ordered timetables and the overnight clock is monotonic',()=>{
  const world=generate('Meadow',{...settings,population:100})
  const people=world.population.npcs.filter(n=>n.species==='human')
  const jobs=new Map(world.population.jobs.map(j=>[j.id,j.role]))
  for(const n of people) {
    const s=n.schedule
    assert.deepEqual(s,residentSchedule(world.seed,n.id,jobs.get(n.job?.id)))
    if(jobs.get(n.job?.id)==='Bartender') {
      assert.ok(s.wake>=600&&s.wake<=660&&s.bed>=1620&&s.bed<=1650)
      assert.ok(s.work.depart>=810&&s.work.depart<=870)
      assert.equal(s.work.end,1560)
    } else assert.ok(s.wake>=360&&s.wake<=440&&s.bed>=1320&&s.bed<1440)
    assert.equal(s.walk,undefined)
    assert.equal(s.pub,undefined)
    assert.equal(!!s.work,!!n.job)
    if(s.work) assert.ok(s.wake<s.work.depart&&s.work.depart<s.work.end&&s.work.end<s.bed)
  }
  assert.ok(new Set(people.map(n=>n.schedule.wake)).size>30)
  assert.ok(new Set(people.map(n=>n.schedule.bed)).size>30)
  assert.ok(world.population.npcs.filter(n=>n.species!=='human').every(n=>!n.schedule))
  assert.deepEqual([daySeconds,daySeconds+239,daySeconds+240,cycleSeconds-1,cycleSeconds]
    .map(s=>scheduleClock(s).absolute),[1200,1439,1440,1799,1800])
})

test('all housed residents follow world-clock outings, switches and overnight beds, then repeat next day',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',settings)
  const residents=residentHomes(island.world),actors=[...island.npcActors.values()]
  assert.equal(actors.length,residents.length)
  assert.equal(island.world.spawnNpcs.filter(n=>n.lying).length,residents.length-actors.length)
  assert.deepEqual(new Set(island.world.npcActive.map(n=>n.activity)),new Set(['workShift','goForWalk']))
  const byId=new Map(residents.map(r=>[r.record.id,r]))
  const slept=new Set(),woke=new Set(),visited=new Map(),left=new Map()
  const switches=new Map()
  for(const n of island.world.spawnNpcs.filter(n=>n.lying)) {
    assert.ok(island.seatOccupied(n.lying.target,n.lying.slot))
    assert.deepEqual(n.lying,byId.get(n.npcId).pose.lying)
  }
  for(const a of actors) {
    a.leisureOpportunity=undefined
    a.homeRestNext=Infinity // isolate recurring obligations from optional home seating
    const {foot,record,site}=byId.get(a.id)
    const {bed,light}=a.opportunities[0].bindings
    assert.ok(Math.hypot(a.p.x-foot.x,a.p.y-foot.y,a.p.z-foot.z)<1e-5,'actor starts at assigned bed foot')
    assert.deepEqual(bed,record.home.bed)
    assert.ok(light)
    switches.set(a.id,siteInteractions(site).find(o=>o.id===light.target).circuit)
  }
  const shared=actors.find(a=>actors.some(b=>b!==a&&b.record.home.id===a.record.home.id))
  assert.ok(shared,'both occupants of a shared home can be active')
  assert.equal(island.canSwitchOffHome(shared),false,'awake housemate keeps lights on')
  const window=a=>a.record.schedule.work
  joinGround(island)
  const update=()=>{
    const before=actors.map(a=>({lying:a.p.lying,action:a.action,activity:a.activityId}))
    now+=tick*1000
    island.advance()
    const clock=scheduleClock(island.worldTime())
    for(const [j,a] of actors.entries()) {
      const s=a.record.schedule,{bed}=a.opportunities[0].bindings
      const {foot}=byId.get(a.id)
      if(window(a)&&a.activityId===a.opportunities[0].activity&&['walkRoute','claimWork'].includes(a.action)&&
          before[j].activity!==a.activityId) {
        assert.ok(clock.local>=window(a).depart&&clock.local<window(a).end)
        const key=a.id+':'+clock.day
        assert.ok(!visited.has(key),'no repeat in same dawn-based day')
        visited.set(key,clock.absolute)
      }
      if(window(a)&&['waitUntil','doWork'].includes(before[j].action)&&before[j].action!==a.action&&before[j].activity===a.opportunities[0].activity) {
        assert.ok(clock.local>=window(a).end)
        left.set(a.id+':'+clock.day,clock.absolute)
      }
      if(a.p.lying) {
        assert.deepEqual({target:a.p.lying.target,slot:a.p.lying.slot},bed)
        if(!before[j].lying) {
          assert.ok(clock.local>=s.bed||clock.local<s.wake)
          if(actors.every(other=>other.record.home.id!==a.record.home.id||other.p.lying?.sleeping))
            assert.ok(island.offLights.has(switches.get(a.id)))
          slept.add(a.id)
        }
      }
      if(before[j].lying&&!a.p.lying) {
        assert.ok(clock.local>=s.wake&&clock.local<s.wake+3)
        assert.ok(Math.hypot(a.p.x-foot.x,a.p.y-foot.y,a.p.z-foot.z)<.03)
        woke.add(a.id)
      }
    }
  }
  // Walk every centimetre of actual routes during the first evening.
  for(let n=0;n<Math.ceil(520/tick)&&slept.size<actors.length;n++) update()
  assert.equal(slept.size,actors.length,actors.map(a=>a.state).join(', '))
  // Advance to after midnight without skipping a wake event.
  now=Math.max(now,350*1000)
  // All actors must still be sleeping when the in-world clock is after midnight.
  update()
  assert.ok(actors.every(a=>a.p.lying))
  for(const circuit of switches.values()) assert.ok(island.offLights.has(circuit))
  // Jump to dawn; wake times vary, so let them advance normally through morning.
  now=(cycleSeconds-daySeconds)*1000
  for(let n=0;n<Math.ceil(1150/tick)&&woke.size<actors.length;n++) update()
  assert.equal(woke.size,actors.length,actors.map(a=>a.state).join(', '))
  for(let n=0;n<Math.ceil(40/tick);n++) update()
  for(const a of actors) {
    // Some early workers may already have emptied their homes.
    const home=island.lightingOccupancy.homes.get(a.record.home.id)
    if(home.occupants.size) assert.ok(!island.offLights.has(switches.get(a.id)))
  }
  // Exercise the remainder of day two. Jump only when everyone is waiting
  // or idle, in small real-second increments to retain schedule boundaries.
  // Movement and interaction ticks are never accelerated.
  const end=(cycleSeconds+520)*1000
  while(now<end) {
    if(actors.every(a=>a.action==='waitUntil'||(a.action==='doWork'&&!a.opportunities[0].bindings.station?.rounds)||!a.activity)) now+=1000
    update()
  }
  assert.ok(actors.every(a=>window(a)?visited.has(a.id+':2'):!visited.has(a.id+':2')),actors.map(a=>a.state).join(', '))
  assert.ok(actors.every(a=>window(a)?left.has(a.id+':2'):!left.has(a.id+':2')),actors.map(a=>a.state).join(', '))
  assert.ok(actors.every(a=>a.p.lying),actors.map(a=>a.state).join(', '))
})

test('a restaurant worker leaves only when due, holds the evening shift until its scheduled end, and pauses with the island',()=>{
  let now=0
  const island=new Island(()=>now)
  island.build('Meadow',{spacing:4,lakes:0,bungalows:1,burgerWorlds:1,population:2})
  const [a]=island.npcActors.values()
  assert.equal(a.opportunities[0].activity,'workShift')
  assert.equal(island.world.npcActive[0].role,'Counter worker')
  const shift=a.record.schedule.work
  const homeLight=island.lightingOccupancy.homes.get(a.record.home.id)
  const workLight=[...island.lightingOccupancy.workplaces.values()][0]
  assert.ok(island.offLights.has(workLight.circuit))
  a.record.preferences.workShift=0 // obligation is independent of preferences
  a.inspectionNext=Infinity // isolate the shift/occupancy behavior
  a.homeTaskNext=Infinity
  a.homeRestNext=Infinity
  const step=()=>{now+=tick*1000;island.advance()}
  const setMinute=m=>{
    const target=secondsAtMinute(1440+m)
    now+=(target-island.worldTime())*1000+.1
  }
  let player=joinGround(island)
  setMinute(shift.depart-1)
  for(let n=0;n<120;n++) step()
  assert.equal(a.state,'At home')
  setMinute(shift.depart)
  for(let n=0;n<120*120&&a.state!=='At assigned workplace';n++) step()
  assert.equal(a.state,'At assigned workplace')
  for(let n=0;n<120/island.npcHz;n++)step() // enter the work pose and face the counter
  assert.equal(a.work.state,'At assigned workplace')
  assert.ok(workLight.occupants.has(a.id))
  assert.ok(!island.offLights.has(workLight.circuit))
  assert.ok(!homeLight.occupants.has(a.id))
  const entered={...a.p},atWork=island.worldTime()
  island.leave(player)
  now+=3600000
  for(let n=0;n<120;n++) step()
  assert.equal(island.worldTime(),atWork)
  assert.deepEqual(a.p,entered)
  player=joinGround(island)
  setMinute(shift.end-2) // at night a civil minute lasts only one real second
  for(let n=0;n<120;n++) step()
  assert.equal(a.state,'At assigned workplace')
  assert.deepEqual(a.p,entered)
  setMinute(shift.end)
  for(let n=0;n<120*120&&!a.cycles;n++) step()
  assert.equal(a.cycles,1)
  for(let n=0;n<240;n++) step()
  assert.equal(a.state,'At home')
  assert.equal(a.scheduledDays.workShift,2)
  assert.ok(homeLight.occupants.has(a.id))
  assert.ok(!island.offLights.has(homeLight.circuit))
  assert.ok(!workLight.occupants.has(a.id))
  if(!workLight.occupants.size) assert.ok(island.offLights.has(workLight.circuit))
  assert.ok(Math.hypot(a.p.x-a.opportunities[0].bindings.homePoint.x,a.p.z-a.opportunities[0].bindings.homePoint.z)<.03)
})
