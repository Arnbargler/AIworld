// Hospital admissions are an opportunity provider, NOT employment. All
// capacity is derived from installed ward beds. The controller operates
// the same validated movement and furniture actions as any other routine.
import { siteInteractions } from './client/buildings.js'
import { npcRandom } from './npc-personality.js'
import { seatOrder } from './npc-seats.js'
import { overrideReady,requestRoutineOverride } from './npc-overrides.js'

export const admissionInterval=30 // civil minutes
export function hospitalStayMinutes(draw) {
  const [min,max,fraction]=draw<.35?[360,720,draw/.35]:
    draw<.65?[720,1440,(draw-.35)/.30]:
    draw<.90?[1440,4320,(draw-.65)/.25]:[4320,10080,(draw-.90)/.10]
  return Math.min(max,Math.floor(min+(max-min+1)*fraction))
}
// Uniform seeded civil-minute wait, measured from sitting down.
export const hospitalWaitMinutes=draw=>60+Math.min(660,Math.floor(draw*661))
export function lobbySeats(site) {
  return siteInteractions(site).filter(o=>o.model==='bench').flatMap(o=>o.slots
    .filter(s=>s.pose==='seated'&&s.actions.includes('sit')&&s.approaches.length)
    .map(s=>({target:o.id,slot:s.id,point:{x:s.approaches[0][0],y:s.approaches[0][1],z:s.approaches[0][2]}})))
}
export function wardBeds(site) {
  return siteInteractions(site).filter(o=>o.model==='bed').flatMap(o=>o.slots
    .filter(s=>s.pose==='lying'&&s.exit&&s.actions.includes('lieDown')&&s.actions.includes('getUp'))
    .map(s=>({target:o.id,slot:s.id,point:{x:s.exit[0],y:s.exit[1],z:s.exit[2]}})))
}

export function hospitalAdmissions(world,residents) {
  const hospitals=(world.hospitals??[]).map(site=>({site,beds:wardBeds(site),seats:lobbySeats(site),waiting:new Map(),pending:null,transfer:null,unreachable:new Set(),badTransfers:new Set(),next:-Infinity,transferCheck:-Infinity}))
  const byId=new Map(residents.map(r=>[r.record.id,r]))
  const order=(seed,id,key)=>npcRandom(seed,id,key)
  let next=-Infinity
  // Pending candidates have no reservation and may go about their usual
  // activities. Only the main simulation can commit a completed trip.
  function advancePending(island,hospital,minute) {
    const pending=hospital.pending
    if(!pending) return
    const {site}=hospital,{seat,eligible}=pending
    const available=({actor})=>island.npcActors.get(actor.id)===actor&&overrideReady(actor)&&!actor.record.job?.shift&&
      (actor.overrideHistory?.get('hospital')?.availableAfter??0)<=minute
    if(minute>=pending.expires||island.pathfinding.closed) {
      island.pathfinding.cancel(pending.job)
      hospital.pending=null;return
    }
    if(pending.job?.state==='pending') return
    if(island.seatOccupied(seat.target,seat.slot)) {
      island.pathfinding.cancel(pending.job)
      hospital.pending=null;return
    }
    if(pending.job) {
      const {actor,count}=pending.candidate,trip=pending.job.result?.route
      if(pending.job.result?.reason==='entry') {
        hospital.unreachable.add(seat.target+'/'+seat.slot)
        hospital.pending=null;return
      }
      if(pending.job.state==='ready'&&trip&&available(pending.candidate)) {
        const durationMinutes=hospitalStayMinutes(order(world.seed,actor.id,'hospital-duration:'+count))
        const cooldownMinutes=1440*(2+Math.floor(order(world.seed,actor.id,'hospital-cooldown:'+count)*3))
        if(requestRoutineOverride(island,actor,{kind:'hospital',status:'Patient',destination:site.address??'Hospital',
          activity:'hospitalStay',bindings:{trip,lobbySeat:seat,placement:{},
            waitMinutes:hospitalWaitMinutes(order(world.seed,actor.id,'hospital-wait:'+count)),durationMinutes},
          reservations:[seat],cooldownMinutes})) {
          hospital.waiting.set(actor.id,{actor,seat,override:actor.override})
          hospital.pending=null;return
        }
      }
      pending.job=null
      pending.candidate=null
    }
    while(eligible.length) {
      const candidate=eligible.shift()
      if(!available(candidate)) continue
      const job=island.pathfinding.request('residentTrip',{residentId:candidate.actor.id,
        building:site.type+':'+site.id,point:seat.point},{priority:true})
      if(!job) {
        // Queue pressure: retry at the next civil-minute boundary instead
        // of spinning or dropping into synchronous pathfinding.
        eligible.unshift(candidate)
        pending.retryMinute=minute+1
        return
      }
      pending.job=job
      pending.candidate=candidate
      return
    }
    hospital.pending=null
  }
  // Waiters retain their own reserved seat while the ward is full or
  // the worker is busy. The earliest completed waiting period gets first
  // choice of a free, reachable bed. Only one transfer search per hospital.
  function advanceTransfers(island,hospital,minute) {
    const transfer=hospital.transfer
    if(transfer) {
      const {entry,bed,job,key}=transfer
      if(job.state==='pending') return
      hospital.transfer=null
      const {actor,override}=entry
      if(actor.override===override&&override.phase==='waitingForBed'&&actor.p.seated&&
        !override.bindings.placement.slot) {
        if(job.state==='ready'&&job.result?.length>1) {
          if(island.reserveOverrideSlots(actor,[bed])) {
            Object.assign(override.bindings.placement,{slot:bed,route:job.result})
            hospital.waiting.delete(actor.id)
          }
        } else if(job.state==='ready') hospital.badTransfers.add(key)
      }
    }
    if(minute<hospital.transferCheck) return
    hospital.transferCheck=minute+1
    const ready=[]
    for(const [id,entry] of hospital.waiting) {
      const {actor,override}=entry
      if(actor.override!==override) {hospital.waiting.delete(id);continue}
      if(override.phase==='waitingForBed'&&actor.p.seated) {
        entry.readyMinute??=minute
        ready.push(entry)
      }
    }
    if(!ready.length) return
    const free=hospital.beds.filter(b=>!island.seatOccupied(b.target,b.slot))
    if(!free.length) return
    ready.sort((a,b)=>a.readyMinute-b.readyMinute)
    for(const entry of ready) for(const bed of free) {
      const key=entry.seat.target+'/'+entry.seat.slot+'>'+bed.target+'/'+bed.slot
      if(hospital.badTransfers.has(key)) continue
      const job=island.pathfinding.request('buildingTransfer',{building:hospital.site.type+':'+hospital.site.id,
        start:entry.seat.point,end:bed.point},{priority:true})
      if(job) hospital.transfer={entry,bed,job,key}
      return
    }
  }
  return {
    capacity:hospitals.reduce((sum,h)=>sum+h.beds.length,0),
    advance(island,minute) {
      if(!hospitals.length||!island.pathfinding) return
      for(const hospital of hospitals) {
        if(hospital.pending&&minute>=(hospital.pending.retryMinute??-Infinity)) advancePending(island,hospital,minute)
        advanceTransfers(island,hospital,minute)
      }
      if(minute<next) return
      // Missed intervals do not accumulate into a mass admission burst.
      const hospital=hospitals.filter(h=>h.next<=minute).sort((a,b)=>a.next-b.next)[0]
      if(!hospital) {next=Math.min(...hospitals.map(h=>h.next));return}
      // Stagger route searches across facilities, at most one per world
      // minute even when many hospitals become eligible simultaneously.
      hospital.next=minute+admissionInterval
      next=Math.max(minute+1,Math.min(...hospitals.map(h=>h.next)))
      if(hospital.pending) return
      const day=Math.floor(minute/1440)
      const candidates=[...island.npcActors.values()].filter(actor=>overrideReady(actor)&&
        // Continuous-coverage shifts cannot lose a team member for days until
        // a general substitute/leave staffing system exists.
        !actor.record.job?.shift&&(actor.overrideHistory?.get('hospital')?.availableAfter??0)<=minute)
        .map(actor=>({actor,resident:byId.get(actor.id)})).filter(c=>c.resident)
      const {site,beds,seats}=hospital
      if(!beds.length) return
      const target=Math.max(1,Math.round(beds.length*(.4+.4*order(world.seed,site.id,'hospital-target:'+day))))
      const free=seats.filter(s=>!island.seatOccupied(s.target,s.slot))
      // Maintain a modest lobby queue even when every ward bed is full.
      // Capacity remains the real installed furniture; nobody is admitted
      // without an available seat and a validated commute.
      if(seats.length-free.length>=target) return
      // Prefer local residents, favour those who have never been admitted,
      // but randomize deterministically within each group. Bound expensive
      // route attempts; route failure never fabricates a teleport.
      const eligible=candidates.filter(({actor,resident})=>!actor.override&&
        ((site.village!=null&&resident.site.village===site.village)||Math.hypot(resident.site.x-site.x,resident.site.z-site.z)<160))
        .map(c=>({...c,local:site.village!=null&&c.resident.site.village===site.village,
          count:c.actor.overrideHistory?.get('hospital')?.count??0,
          draw:order(world.seed,c.actor.id,'hospital-candidate:'+site.id+':'+Math.floor(minute/admissionInterval))}))
        .sort((a,b)=>Number(b.local)-Number(a.local)||a.count-b.count||a.draw-b.draw)
      // Resolve one lobby seat and at most four potential commutes per interval,
      // asynchronously. Worker-side static entry/exit/connection caches
      // survive individual admissions; a failed route never teleports.
      const seat=seatOrder(free,world.seed,site.type+':'+site.id,'hospital-lobby:'+Math.floor(minute/admissionInterval))
        .find(s=>!hospital.unreachable.has(s.target+'/'+s.slot))
      if(!seat||!eligible.length) return
      hospital.pending={seat,eligible:eligible.slice(0,4),job:null,expires:minute+admissionInterval}
      advancePending(island,hospital,minute)
    }
  }
}
