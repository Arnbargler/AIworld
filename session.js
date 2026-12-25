import { skipNpcDecision } from './npc-decisions.js'
import { skipRest,skipRestGestures } from './npc-resting.js'
import { defaultPedestrianStopRadius,validPedestrianStopRadius } from './client/settings.js'
import { defaultTrafficSpeedLevel } from './client/traffic-speed.js'
import { buildingSites } from './addresses.js'
import { ResidentLitter } from './resident-litter.js'
import { recoveryStats,beginRecoveryTick,endRecoveryTick } from './npc-route-recovery.js'
import { startPlayerFollow,stopPlayerFollow,advancePlayerFollow,playerFollowSnapshot } from './player-follow.js'
import { NpcConversations } from './npc-conversations.js'
import { initializeUnhoused,unhousedDestinations } from './npc-unhoused.js'
import { Elevators } from './elevators.js'
import { createPetActor,advancePet } from './npc-pets.js'
import { issueNpcCommand } from './npc-commands.js'
import { NearbyResidents } from './npc-nearby.js'
import { lowRiseDesigns } from './client/assets/buildings/low-rise-designs.js'
import { resetHomeTask } from './npc-home-tasks.js'
import { advanceIdleGestures } from './npc-idle-gestures.js'
import { restaurantTypes } from './client/assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './client/assets/buildings/small-house-specs.js'
import { mediumHouseKeys } from './client/assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './client/assets/buildings/apartment-specs.js'
import { nearbyDoor, localPoint, doorHit, doorElevation, doorId } from './client/buildings.js'
import { workplaceStation,localWalkRoute } from './navigation.js'
import { resetInspectionCooldown } from './npc-inspection.js'
import { createNpcActor,advanceNpc,npcSnapshots,beginOnDuty } from './npc-controller.js'
import { OccupancyLighting } from './lighting-occupancy.js'
import { npcRandom } from './npc-personality.js'
import { buildingCircuit,porchCircuit,porchFollowChance } from './client/assets/buildings/light-switch.js'
import { npcActions } from './npc-actions.js'
import { residentOpportunities } from './npc-activities.js'
import { Fleet } from './vehicles.js'
import { groundSpawn } from './ground-spawn.js'
import { Worker } from 'node:worker_threads'
import { prepareIsland } from './island-generation.js'
import { ground } from './client/ground.js'
import { player, step } from './client/movement.js'
import { hospitalAdmissions } from './npc-admissions.js'
import { PathfindingQueue,queuedLeisurePlanner } from './pathfinding.js'
import { advanceNeeds } from './npc-needs.js'
import { scheduleClock,secondsAtMinute } from './npc-schedule.js'
import { daySeconds } from './client/day-cycle.js'
import { curtainClosed,initialCurtainMask,setMaskClosed,curtainSiteId } from './client/assets/buildings/curtains.js'
import { aimedInteraction,nearbyInteraction,clearApproach } from './client/assets/buildings/interaction-runtime.js'

const codes = new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','Space'])

export class Island {
  members = new Map()
  npcActors = new Map()
  petActors = new Map()
  nearbyResidents = new NearbyResidents()
  overrideReservations = new Map()
  revision = 0
  openDoors = new Set()
  openFridges = new Set()
  televisions = new Set()
  lockedEntrances = new Set()
  pendingEntrances = new Map()
  fixtureVersion = 0
  furnitureVersion=0
  furnitureChanges=new Map()
  furnitureSnapshot=[]
  furnitureStats={eligible:0,active:0,completed:0,rolledBack:0}
  offLights = new Set()
  curtainMasks = new Map()
  curtainVersion = 0
  porchSwitchCounts = new Map()
  nextId = 1
  clockElapsed = 0
  clockStarted = null
  npcHz = 60
  restingNpcEvents = true
  separatedNpcDecisions = true
  snapshotWorkerEnabled = false
  npcDecisionClock = 0
  pedestrianStopRadius = defaultPedestrianStopRadius
  carSpeedLevel = defaultTrafficSpeedLevel
  busSpeedLevel = defaultTrafficSpeedLevel
  safeTurnBypass = false
  crossingPriority = false
  lightweightStoppedVehicles = true
  trafficLightsEnabled = true
  greenPhaseSeconds = 20
  npcPendingTicks = 0
  npcProfile = null
  routeRecoveryStats = recoveryStats()

  constructor(now=()=>performance.now(),workplaceRoles,inference=null) {
    this.now = now
    this.workplaceRoles = workplaceRoles
    this.inference=inference
    this.conversations=inference?new NpcConversations(inference):null
  }

  worldTime() {
    const running = this.clockStarted===null ? 0 : this.now()-this.clockStarted
    return daySeconds+(this.clockElapsed+running)/1000
  }

  get host() { return this.members.keys().next().value }

  // Synchronous helper for deterministic fixtures. Live Generate commands
  // always use requestGeneration; never do heavy generation on the server loop.
  build(seed,config) {
    this.cancelGeneration()
    this.install(prepareIsland(seed,config,this.workplaceRoles,this.revision+1))
    this.generation=undefined
  }

  install({world,residents,plans,pets=[],trafficNetwork,revision,json},worker) {
    // Stage a complete replacement before touching the old island or worker.
    // The live membership may have changed while generation was running.
    const next=new Island(this.now,this.workplaceRoles,this.inference)
    next.npcHz=this.npcHz
    next.restingNpcEvents=this.restingNpcEvents
    next.separatedNpcDecisions=this.separatedNpcDecisions
    next.snapshotWorkerEnabled=this.snapshotWorkerEnabled
    next.pedestrianStopRadius=this.pedestrianStopRadius
    next.carSpeedLevel=this.carSpeedLevel;next.busSpeedLevel=this.busSpeedLevel
    next.safeTurnBypass=this.safeTurnBypass;next.crossingPriority=this.crossingPriority;next.trafficLightsEnabled=this.trafficLightsEnabled;next.greenPhaseSeconds=this.greenPhaseSeconds
    next.lightweightStoppedVehicles=this.lightweightStoppedVehicles
    next.world=world
    next.litter=new ResidentLitter(world)
    for(const {site} of buildingSites(world))next.furnitureStats.eligible+=(site.amenities??[]).filter(a=>a.slots?.length>1).length
    next.elevators=new Elevators(world)
    next.revision=revision
    next.json=json
    next.nextId=this.nextId
    next.dormantBeds=new Set()
    next.admissions=hospitalAdmissions(world,residents)
    next.unhousedDestinations=unhousedDestinations(world)
    next.workplaceTeams=new Map()
    next.needsMinute=scheduleClock(daySeconds).absolute
    const records=new Map(world.population.npcs.map(n=>[n.id,n]))
    for(const plan of plans) {
      const record=records.get(plan.id)
      const [start,following]=plan.route
      const yaw=Math.atan2(start.x-following.x,start.z-following.z)
      const actor=createNpcActor(record,{...start,yaw},plan.unhoused?[]:residentOpportunities(plan),world.seed)
      if(plan.unhoused)initializeUnhoused(actor,plan,daySeconds)
      resetInspectionCooldown(actor,daySeconds)
      resetHomeTask(actor,daySeconds)
      next.npcActors.set(record.id,actor)
      if(plan.activity==='workShift'&&record.job?.shift) {
        const key=record.job.id.slice(0,record.job.id.lastIndexOf(':'))
        actor.workplaceTeam=key
        if(!next.workplaceTeams.has(key)) next.workplaceTeams.set(key,[])
        next.workplaceTeams.get(key).push(actor)
      }
      if(plan.shift) beginOnDuty(next,actor,daySeconds)
    }
    for(const plan of pets)next.petActors.set(plan.id,createPetActor(records.get(plan.id),plan,world.seed,daySeconds))
    next.dormantBeds=new Set(world.spawnNpcs.filter(n=>n.lying).map(n=>n.lying.target+'/'+n.lying.slot))
    next.lightingOccupancy=new OccupancyLighting(next,residents)
    next.fleet=new Fleet(world,next.openDoors,trafficNetwork)
    next.fleet.traffic.stops.setRadius(next.pedestrianStopRadius)
    next.fleet.traffic.setSpeedLevel('car',next.carSpeedLevel)
    next.fleet.traffic.setSpeedLevel('bus',next.busSpeedLevel)
    next.fleet.traffic.setRule('safeTurnBypass',next.safeTurnBypass)
    next.fleet.traffic.setRule('crossingPriority',next.crossingPriority)
    next.fleet.traffic.setRule('lightweightStoppedVehicles',next.lightweightStoppedVehicles)
    next.fleet.traffic.setRule('trafficLightsEnabled',next.trafficLightsEnabled)
    next.fleet.traffic.signals.setGreen(next.greenPhaseSeconds,0)
    for(const [id,member] of this.members) next.spawn(id,member.socialId)
    next.pathfinding=plans.length||pets.length?new PathfindingQueue(world,residents,{worker,ready:!!worker}):null
    if(!next.pathfinding) worker?.terminate()
    const leisureOpportunity=next.pathfinding&&queuedLeisurePlanner(next.pathfinding,world)
    for(const actor of next.npcActors.values()) actor.leisureOpportunity=leisureOpportunity
    next.clockStarted=next.members.size?this.now():null
    this.conversations?.stop()
    this.pathfinding?.stop()
    Object.assign(this,next)
  }

  requestGeneration(seed,config,manual) {
    if(this.generationJob) return false
    const started=performance.now()
    const id=(this.generation?.id??0)+1
    this.generation={id,state:'building',stage:'starting',started}
    return new Promise(resolve=>{
      let worker
      try {
        worker=new Worker(new URL('./pathfinding-worker.js',import.meta.url),{
          workerData:{generation:{seed,config,workplaceRoles:this.workplaceRoles,revision:this.revision+1,manual}}})
      } catch(error) {
        this.generation={id,state:'failed',elapsedMs:performance.now()-started}
        console.error('Island generation failed:',error.message)
        resolve(false)
        return
      }
      const job={worker,cancel:()=>finish(false)}
      this.generationJob=job
      const cleanup=()=>{
        worker.off('message',message)
        worker.off('error',fail)
        worker.off('exit',exit)
        this.generationJob=undefined
      }
      const finish=(success,error,result)=>{
        if(this.generationJob!==job) return
        if(error) console.error('Island generation failed:',error.message)
        cleanup()
        if(!success) worker.terminate()
        this.generation=success?{id,state:'ready',elapsedMs:performance.now()-started,...result}:
          {id,state:'failed',elapsedMs:performance.now()-started,...(manual&&error?{message:error.message.slice(0,240)}:{})}
        resolve(success)
      }
      const fail=error=>finish(false,error)
      const exit=code=>fail(new Error('Generation worker exited: '+code))
      const message=data=>{
        if(this.generationJob!==job) return
        if(data.stage) this.generation.stage=data.stage
        if(!data.prepared) return
        const installStarted=performance.now()
        try {
          this.install(data.prepared,worker)
          finish(true,undefined,{workerMs:data.workerMs,installMs:performance.now()-installStarted})
        } catch(error) {fail(error)}
      }
      worker.on('message',message)
      worker.on('error',fail)
      worker.on('exit',exit)
    })
  }

  cancelGeneration() { this.generationJob?.cancel() }

  close() {
    this.conversations?.stop()
    this.cancelGeneration()
    this.pathfinding?.stop()
  }

  join(socialId) {
    const id = this.nextId++
    socialId??='player:session:'+id
    if (this.world) {
      if (!this.members.size) this.clockStarted = this.now()
      this.spawn(id,socialId)
    }
    else this.members.set(id,{socialId})
    return id
  }

  leave(id) {
    this.conversations?.playerChats.end(this.members.get(id))
    stopPlayerFollow(this,this.members.get(id))
    if (!this.members.delete(id) || this.members.size || this.clockStarted===null) return
    this.conversations?.stop()
    // The final player can leave an NPC passenger behind. Recover the
    // pilotless gyro before the island pauses, then let the command layer
    // safely disembark it (or retain its seat until an exit becomes clear).
    if(this.fleet?.vehicles.some(v=>this.npcActors.has(v.passenger))) {
      this.fleet.advance(this.members,this.npcActors)
    this.elevators?.advance(this)
      for(const v of this.fleet.vehicles) {
        const actor=this.npcActors.get(v.passenger)
        if(actor?.command)advanceNpc(this,actor)
        if(actor?.command?.phase==='stopping')advanceNpc(this,actor)
      }
    }
    this.clockElapsed += this.now()-this.clockStarted
    this.clockStarted = null
  }

  spawn(id,socialId='player:session:'+id) {
    const p = player(this.world)
    if(!this.members.size) this.fleet.startPilot(id,p)
    else {
      const occupied=[...this.members.values()].map(m=>m.p).filter(Boolean)
      occupied.push(...this.fleet.vehicles,...this.world.spawnNpcs.filter(n=>!n.lying),...([...this.npcActors.values(),...this.petActors.values()].map(a=>a.p)))
      Object.assign(p,groundSpawn(this.world,{occupied}))
    }
    this.members.set(id,{id,socialId,p,keys:new Set(),jump:false,age:0})
  }

  command(id,msg) {
    const member = this.members.get(id)
    if (!member || msg?.revision!==this.revision) return
    if (msg.type==='generate') {
      if (id!==this.host || typeof msg.seed!=='string' || !msg.seed.trim() ||
        msg.seed.length>64 || !msg.config || typeof msg.config!=='object') return
      return this.requestGeneration(msg.seed.trim(),msg.config)
    }
    if(this.world&&msg.type==='pedestrianStopRadius'){
      if(id!==this.host||!validPedestrianStopRadius(msg.radius))return false
      this.pedestrianStopRadius=msg.radius
      this.fleet.traffic.stops.setRadius(msg.radius)
      return true
    }
    if(this.world&&msg.type==='trafficSpeed'){
      if(id!==this.host||!this.fleet.traffic.setSpeedLevel(msg.vehicle,msg.level))return false
      if(msg.vehicle==='car')this.carSpeedLevel=msg.level
      else this.busSpeedLevel=msg.level
      return true
    }
    if(this.world&&msg.type==='trafficSignalTiming'){
      if(id!==this.host||!this.fleet.traffic.signals.setGreen(msg.seconds,this.fleet.traffic.steps))return false
      this.greenPhaseSeconds=msg.seconds;return true
    }
    if(this.world&&msg.type==='trafficRule'){
      if(id!==this.host||!this.fleet.traffic.setRule(msg.rule,msg.enabled))return false
      this[msg.rule]=msg.enabled
      return true
    }
    if(this.world&&msg.type==='restingNpcEvents') {
      if(id!==this.host||typeof msg.enabled!=='boolean')return false
      this.restingNpcEvents=msg.enabled
      return true
    }
    if(this.world&&msg.type==='snapshotWorker') {
      if(id!==this.host||typeof msg.enabled!=='boolean')return false
      this.snapshotWorkerEnabled=msg.enabled
      return true
    }
    if(this.world&&msg.type==='separatedNpcDecisions') {
      if(id!==this.host||typeof msg.enabled!=='boolean')return false
      if(this.separatedNpcDecisions!==msg.enabled) {
        this.separatedNpcDecisions=msg.enabled
        for(const actor of this.npcActors.values()) {
          actor.decisionWait=null;actor.decisionRetryMinute=undefined
        }
      }
      return true
    }
    if(this.world&&msg.type==='npcHz') {
      if(id!==this.host||![60,120].includes(msg.hz))return false
      this.npcHz=msg.hz
      return true
    }
    if(this.world&&msg.type==='playerChat') {
      member.chatAck=(member.chatAck??0)+1
      return this.conversations?.playerChats.command(this,member,msg)
    }
    // A direct conversation owns both avatars until explicitly ended or interrupted.
    if(member.chatSession)return false
    if(this.world&&msg.type==='playerFollow') {
      const result=msg.action==='stop'?(stopPlayerFollow(this,member),null):
        msg.action==='start'?startPlayerFollow(this,member,msg.target):'Unknown follow action'
      member.commandResult={seq:(member.commandResult?.seq??0)+1,kind:'playerFollow',message:result??(msg.action==='stop'?'Stopped following':'Following '+member.following.name),ok:!result}
      return !result
    }
    // Ignore ordinary player input while observation drives the avatar
    // or a cancelled observation finishes an already committed elevator trip.
    if(member.following||member.elevatorTrip) {
      if(['input','interact','action','elevatorFloor'].includes(msg.type))return
    }
    if(this.world&&msg.type==='npcCommand') {
      const result=issueNpcCommand(this,member,this.npcActors.get(msg.target),msg.action)
      member.commandResult={seq:(member.commandResult?.seq??0)+1,message:result??(msg.action==='follow'?'Follow order accepted':'Stop following order accepted'),ok:!result}
      return !result
    }
    if (this.world && msg.type==='action') {
      if(member.manualWork) return msg.action==='stopWork'||msg.action==='standUp'||msg.action==='getUp'?this.stopManualWork(member):false
      if (msg.action==='standUp' || msg.action==='getUp') return this.standUp(member)
      if(member.p.vehicleId || !member.p.grounded || member.p.seated || member.p.lying) return
      const target=aimedInteraction(this.world,member.p,this.openDoors)
      if(!target || target.object.id!==msg.target || target.slot.id!==msg.slot) return
      return this.performAction(id,msg.action,msg.target,msg.slot)
    }
    if(this.world&&msg.type==='elevatorFloor')return this.elevators?.choose(this,member,msg.floor)
    if (this.world && msg.type==='interact') {
      if(member.manualWork) return this.stopManualWork(member)
      if(member.p.seated || member.p.lying) return this.standUp(member)
      // An aboard player must be able to disembark even beside a door.
      if(member.p.vehicleId)return this.fleet.interact(id,member)
      const target = nearbyDoor(this.world,member.p)
      if(target?.door.elevator||this.elevators?.locate(this.world,member.p)?.inside)return this.elevators.call(this,member)
      if (!target) return this.fleet.interact(id,member)
      return this.setDoor(target,!this.openDoors.has(target.id),member)
    }
    if (!this.world || msg.type!=='input' || !Number.isFinite(msg.yaw) || !Number.isFinite(msg.pitch)
      || !Array.isArray(msg.keys) || msg.keys.length>codes.size || !msg.keys.every(k=>codes.has(k))) return
    if(member.manualWork) {
      if(msg.jump||msg.keys.some(k=>['KeyW','KeyA','KeyS','KeyD'].includes(k))) this.stopManualWork(member)
      if(member.manualWork) return
    }
    member.keys = new Set(msg.keys)
    member.jump ||= msg.jump===true
    member.p.yaw = msg.yaw%(2*Math.PI)
    member.p.pitch = Math.max(-1.54,Math.min(1.54,msg.pitch))
    member.age = 0
    if((member.p.seated || member.p.lying) && (member.jump || ['KeyW','KeyA','KeyS','KeyD'].some(k=>member.keys.has(k)))) this.standUp(member)
  }

  actors() { return [...this.members.values(),...this.npcActors.values()] }

  // Closing a business does not lock people inside; employees can always
  // enter their own workplace to reopen it. Other callers cannot enter.
  canOpenDoor(target,actor) {
    if(target.door.elevator)return false
    // Prison permissions follow the NPC's actual assigned facility, not
    // its current shift, position or temporary command. Human players retain
    // their sandbox access. All prison door indices share this rule.
    if(target.site.type==='prison'&&actor?.record)
      return !!actor.record.job?.id?.startsWith('prison:'+target.site.id+':')
    if(!this.lockedEntrances.has(target.id)) return true
    if(!actor?.p) return false
    const site=target.site,local=localPoint(site,actor.p.x,actor.p.z)
    return local.z<target.door.z||!!actor.record?.job?.id?.startsWith(site.type+':'+site.id+':')
  }

  setWorkplaceClosed(site,closed) {
    const id=doorId(site,0)
    if(closed===this.lockedEntrances.has(id)) return
    this.fixtureVersion++
    if(closed) {
      this.lockedEntrances.add(id)
      const door=lowRiseDesigns[site.type]?.model.doors[0]
      if(door&&this.openDoors.has(id)) {
        const target={id,site,door}
        if(!this.setDoor(target,false)) this.pendingEntrances.set(id,target)
      }
    } else {
      this.lockedEntrances.delete(id)
      this.pendingEntrances.delete(id)
    }
  }

  setDoor(target,opening,actor,rollbackPass=false) {
    const {site,door}=target
    if(door.elevator)return false
    if(opening&&(!rollbackPass||site.type==='prison')&&!this.canOpenDoor(target,actor)) return false
    if(this.openDoors.has(target.id)===opening) return true
    for(const {p} of this.actors()) {
      if(!p||p.vehicleId||Math.abs(p.y-site.y-doorElevation(door))>1.3) continue
      const point=localPoint(site,p.x,p.z)
      if(doorHit(point.x,point.z,opening,.3,door)) return false
    }
    if(opening) {
      this.openDoors.add(target.id)
      if(this.lockedEntrances.has(target.id)) this.pendingEntrances.set(target.id,target)
    } else {
      this.openDoors.delete(target.id)
      this.pendingEntrances.delete(target.id)
    }
    return true
  }

  setTelevision(id,on) {
    if(this.televisions.has(id)===on)return
    if(on)this.televisions.add(id);else this.televisions.delete(id)
    this.fixtureVersion++
  }

  setFridge(id,open) {
    if(this.openFridges.has(id)===open) return
    if(open)this.openFridges.add(id)
    else this.openFridges.delete(id)
    this.fixtureVersion++
  }

  reserveOverrideSlots(actor,slots) {
    if(!Array.isArray(slots)||slots.some(slot=>!slot||typeof slot.target!=='string'||typeof slot.slot!=='string'||
      this.seatOccupied(slot.target,slot.slot,actor))) return false
    for(const slot of slots) this.overrideReservations.set(slot.target+'/'+slot.slot,actor)
    return true
  }

  releaseOverrideSlot(actor,slot) {
    const key=slot.target+'/'+slot.slot
    if(this.overrideReservations.get(key)===actor) this.overrideReservations.delete(key)
  }

  releaseOverrideSlots(actor) {
    for(const [key,owner] of this.overrideReservations) if(owner===actor) this.overrideReservations.delete(key)
  }

  seatOccupied(target,slot,except) {
    const key=target+'/'+slot,owner=this.overrideReservations.get(key)
    return (owner&&owner!==except)||this.dormantBeds?.has(key) || this.actors().some(m=>m!==except&&
      (m.seat?.id===target&&m.seat.slot===slot||m.work?.target===target&&m.work.slot===slot))
  }

  // A shared household should not be darkened by its first resident to bed.
  // Dormant sleepers do not participate; human players can still use switches.
  canSwitchOffHome(actor) {
    const home=actor.record.home?.id
    const present=this.lightingOccupancy?.homes.get(home)?.occupants
    return !home||[...this.npcActors.values()].every(other=>
      other===actor||other.record.home?.id!==home||present&&!present.has(other.id)||
      other.p.lying?.sleeping||
      (other.activityId==='sleepAtHome'&&other.activity&&other.stepIndex<=2))
  }

  reserveWork(member,station) {
    if(member.work) return member.work.target===station.target&&member.work.slot===station.slot
    if(this.seatOccupied(station.target,station.slot)||member.p.seated||member.p.lying||member.p.vehicleId) return false
    member.work={target:station.target,slot:station.slot,role:station.role,state:'Heading to work station'}
    return true
  }

  // General coverage rule for explicitly scheduled shift teams: allow
  // one off-site break only when another actual coworker can remain on duty
  // until the planned return. On-site meals count as available/on-call.
  lunchCoverage(actor,returnAt) {
    if(!actor.record?.job?.shift) return 'allowed'
    const team=this.workplaceTeams?.get(actor.workplaceTeam)??[]
    if(team.some(other=>other!==actor&&other.work?.away)) return 'wait'
    const covered=team.some(other=>other!==actor&&other.action==='doWork'&&other.work&&!other.work.away&&
      other.actionState.phase&&secondsAtMinute(other.activity?.bindings.untilMinute)>=returnAt)
    return covered?'allowed':'onsite'
  }

  waitForShiftRelief(actor,minute,until) {
    const job=actor.record?.job
    if(job?.reliefSlot===undefined||minute>=until+job.handoverMinutes) return false
    const relief=[...this.npcActors.values()].find(other=>other.record.job?.id===job.id&&
      other.record.job.slot===job.reliefSlot)
    if(!relief?.opportunities.some(option=>option.activity==='workShift')) return false
    // At shared posts, a successor waiting safely nearby is ready for
    // handover even though the incumbent still owns the station.
    if(job.sharedStation&&relief.record.job.station===job.station)
      return !(relief.action==='doWork'||relief.action==='arriveWork'&&relief.actionState.handoverReady)
    if(relief.action!=='doWork') return true
    return !(relief.work&&!relief.work.away&&relief.actionState.phase)
  }

  releaseWork(member) {
    if(member.seat&&!this.standUp(member)) return false
    member.work=null
    delete member.p.workPose
    return true
  }

  startManualWork(member,target) {
    const {site,slot,object}=target
    let station=workplaceStation(site,slot.jobRole,slot.jobIndex)
    if(!station||station.target!==object.id||station.slot!==slot.id) return false
    const p=member.p
    // Seated jobs can be entered from either validated approach to the same seat.
    if(station.pose!=='standing') {
      const [x,y,z]=target.approaches[0]
      station={...station,point:{x,y,z}}
    }
    const point=station.point
    const same=Math.hypot(p.x-point.x,p.z-point.z)<1e-5&&Math.abs(p.y-point.y)<.2
    // The validated interaction approach is usually already the station.
    // Use the same walk collision for any short approach instead of snapping.
    const near=target.approaches.some(([x,y,z])=>Math.hypot(x-point.x,z-point.z)<1e-5&&Math.abs(y-point.y)<.2)
    const route=same?null:near?[{x:p.x,y:p.y,z:p.z},point]:
      localWalkRoute(this.world,p,point,this.openDoors)
    if(!same&&!route?.length) return false
    if(!this.reserveWork(member,station)) return false
    member.manualWork={station,route:same?null:near?route:[{x:p.x,y:p.y,z:p.z},...route],memory:{},phase:same?'job':'approach'}
    member.keys.clear();member.jump=false
    return true
  }

  stopManualWork(member) {
    if(!this.releaseWork(member)) return false
    member.manualWork=null
    member.keys.clear();member.jump=false
    return true
  }

  advanceManualWork(member) {
    const job=member.manualWork
    const context={island:this,actor:member,memory:job.memory}
    const result=job.phase==='approach'?
      npcActions.walkRoute.run({...context,step:{route:'trip',direction:1,label:'Approaching work station'},bindings:{trip:job.route}}):
      npcActions.doWork.run({...context,step:{station:'station'},bindings:{station:job.station}})
    if(result==='failed') this.stopManualWork(member)
    else if(result==='done') {
      if(job.phase==='approach') {job.phase='job';job.memory={}}
      else this.stopManualWork(member)
    }
  }

  // Common power executor: validated switch clicks and NPC presence events
  // both use the same authoritative master and probabilistic porch state.
  setLightCircuit(site,circuit,off) {
    if(!circuit) return
    const changed=this.offLights.has(circuit)!==off
    if(off) this.offLights.add(circuit)
    else this.offLights.delete(circuit)
    const porch=porchCircuit(site)
    // A real master-circuit transition is the only trigger. Repeated
    // commands do not reroll, and an already matching porch stays put.
    if(changed && porch && circuit===buildingCircuit(site)) {
      const count=(this.porchSwitchCounts.get(porch)??0)+1
      this.porchSwitchCounts.set(porch,count)
      if(this.offLights.has(porch)!==off &&
        npcRandom(this.world.seed,porch,'porch-switch:'+count)<porchFollowChance) {
        if(off) this.offLights.add(porch)
        else this.offLights.delete(porch)
      }
    }
  }

  curtainClosed(object) {return curtainClosed(this.world.seed,object,this.curtainMasks)}

  // Players and the roaming NPC share seat reservation and action validation.
  performAction(id,action,targetId,slotId) {
    const member=this.members.get(id)??this.npcActors.get(id)
    if(!member || !this.world) return false
    if(action==='standUp' || action==='getUp') return this.standUp(member)
    // A lying actor may transition to sleeping without releasing their slot.
    if(action==='sleep' && member.p.lying?.target===targetId && member.p.lying.slot===slotId) {
      if(!member.seat?.canSleep) return false
      member.p.lying.sleeping=true
      return true
    }
    const target=nearbyInteraction(this.world,member.p,targetId,slotId,this.openDoors)
    if(!target || !target.slot.actions.includes(action)) return false
    const {object,slot,site,approaches}=target, p=member.p
    if(action==='work'&&slot.jobRole&&this.members.has(id)) return this.startManualWork(member,target)
    if(object.model==='lightSwitch' && (action==='turnOn'||action==='turnOff')) {
      this.setLightCircuit(site,object.circuit,action==='turnOff')
      // Send an authoritative gesture with a short lifetime, not a client
      // animation command. Every observer sees the same left arm point.
      member.point={target:[...slot.anchor],ticks:84}
      return true
    }
    if(object.model==='television'&&(action==='turnOn'||action==='turnOff')) {
      if(this.seatOccupied(object.id,slot.id,member))return false
      this.setTelevision(object.id,action==='turnOn');member.point={target:[...slot.anchor],ticks:84};return true
    }
    if(['kitchenBin','outdoorBin'].includes(object.model)&&action==='use') {
      member.carriedLitter=0;member.point={target:[...slot.anchor],ticks:84};return true
    }
    if(object.model==='refrigerator'&&(action==='open'||action==='close')) {
      if(this.seatOccupied(object.id,slot.id,member)) return false
      this.setFridge(object.id,action==='open')
      member.point={target:[...slot.anchor],ticks:84}
      return true
    }
    if(object.model==='curtain'&&(action==='open'||action==='close')) {
      const closed=action==='close'
      if(this.curtainClosed(object)!==closed) {
        const key=curtainSiteId(site),mask=[...(this.curtainMasks.get(key)??initialCurtainMask(this.world.seed,site))]
        this.curtainMasks.set(key,setMaskClosed(mask,object.windowIndex,closed))
        this.curtainVersion++
        member.point={target:[...slot.anchor],ticks:84}
      }
      return true
    }
    const lying=slot.pose==='lying' && (action==='lieDown'||action==='sleep')
    const exercising=action==='exercise'&&!!slot.exercise
    if(member.seat||(action!=='sit'&&!lying&&!exercising) || this.seatOccupied(object.id,slot.id,member)) return false
    const [x,y,z]=slot.anchor, floor=approaches[0][1]
    const yaw=Math.atan2(-slot.facing[0],-slot.facing[2])
    const exit=lying?slot.exit:approaches[0]
    if(!exit || !clearApproach(site,exit,this.openDoors)) return false
    member.seat={id:object.id,slot:slot.id,site,canSleep:slot.actions.includes('sleep'),
      approaches:lying?[exit]:[...approaches,...slot.approaches]}
    // Exercise uses the existing exclusive rest-slot lifecycle; stance tells
    // the renderer whether to animate at standing or seated height.
    const pose={target:object.id,slot:slot.id,height:exercising?Math.max(0,y-floor):y-floor,yaw,approach:[...exit],
      ...(exercising?{exercise:slot.exercise,stance:slot.pose}:{})}
    // Lying faces toward the headboard; body rig points its head in that
    // direction with the actor centred on the mattress.
    Object.assign(p,{x,y:floor,z,yaw,vy:0,grounded:true,supportY:floor,
      seated:lying?null:pose,lying:lying?{...pose,sleeping:action==='sleep'}:null})
    member.keys.clear()
    member.jump=false
    member.point=null
    return true
  }

  standUp(member) {
    if(!member?.seat) return false
    const {p,seat}=member
    const exit=seat.approaches.find(point=>clearApproach(seat.site,point,this.openDoors))
    if(!exit) return false
    const [x,y,z]=exit
    Object.assign(p,{x,y,z,vy:0,supportY:y,grounded:true,seated:null,lying:null})
    member.seat=null
    member.jump=false
    return true
  }

  advance(profile) {
    if (!this.world) return
    let at=profile?performance.now():0
    const phase=key=>{if(profile){const now=performance.now();profile[key]=now-at;at=now}}
    for (const m of this.members.values()) {
      if (++m.age>60) m.keys.clear()
      if(m.point && --m.point.ticks<=0) m.point=null
      if(m.chatSession) { m.keys.clear() }
      else if(m.elevatorTrip&&!m.following) { /* committed elevator ride finishes safely */ }
      else if(advancePlayerFollow(this,m)) { /* automatic observation walking */ }
      else if(m.manualWork) this.advanceManualWork(m)
      else if (!m.p.vehicleId && !m.p.seated && !m.p.lying) {
        const {x,z} = m.p
        step(m.p,this.world,m.keys,m.jump,this.openDoors)
        if (this.fleet.overlaps(m.p.x,m.p.y,m.p.z) && !this.fleet.overlaps(x,m.p.y,z)) {
          Object.assign(m.p,{x,z})
          if (m.p.grounded) m.p.y = ground(this.world.heights,x,z)
        }
      }
      m.jump = false
    }
    this.fleet.advance(this.members,this.npcActors)
    this.fleet.traffic.advance(this.members,this.nearbyResidents,this.petActors,this.fleet.vehicles[0],!!this.trafficProfiling)
    // Accumulate base ticks, including the half-step when changing rates.
    // Never discard or double-count elapsed movement on a live switch.
    let npcTicks=0
    if(this.members.size&&++this.npcPendingTicks>=120/this.npcHz) {
      npcTicks=this.npcPendingTicks
      this.npcPendingTicks=0
    }
    this.elevators?.advance(this,npcTicks)
    phase('players')
    if(npcTicks) {
      this.npcStepTicks=npcTicks
      this.npcDecisionClock+=npcTicks
      try {
        const minute=scheduleClock(this.worldTime()).absolute
        if(minute>this.needsMinute) {
          const elapsed=minute-this.needsMinute
          for(const actor of this.npcActors.values()) advanceNeeds(actor,elapsed)
          for(const target of this.pendingEntrances.values()) this.setDoor(target,false)
          this.needsMinute=minute
        }
        phase('needs')
        this.admissions.advance(this,minute)
        phase('admissions')
        const seconds=this.worldTime()
        this.nearbyResidents.advance(this.npcActors,npcTicks)
        phase('neighbors')
        if(profile) {
          Object.assign(profile,{controller:0,movement:0,steering:0,gestures:0,lighting:0,moved:0,stationary:0,sleeping:0,seated:0,restSleep:0,restSeat:0,restLying:0,restGestures:0,decisionSelection:0,decisionGate:0,decisionCalls:0,decisionDeadline:0,decisionPending:0,decisionStaggered:0})
          this.npcProfile=profile
        }
        const socialStarted=profile?performance.now():0
        this.conversations?.advance(this,seconds,npcTicks/120)
        if(profile)profile.controller+=performance.now()-socialStarted
        for(const actor of this.npcActors.values()) {
          const {x,y,z}=actor.p
          let t=profile?performance.now():0
          const resting=skipRest(this,actor,minute,seconds)
          if(!resting) {
            const gateStart=profile&&this.separatedNpcDecisions?performance.now():0
            const deferred=this.separatedNpcDecisions&&skipNpcDecision(this,actor,minute,seconds,this.npcDecisionClock)
            if(profile&&this.separatedNpcDecisions) {
              profile.decisionGate+=performance.now()-gateStart
              if(deferred)profile[deferred==='deadline'?'decisionDeadline':deferred==='pending'?'decisionPending':'decisionStaggered']++
            }
            if(!deferred) {
              beginRecoveryTick(actor)
              advanceNpc(this,actor)
              endRecoveryTick(this,actor)
            }
          } else if(profile)profile[actor.p.lying?.sleeping?'restSleep':actor.p.lying?'restLying':'restSeat']++
          if(profile){const now=performance.now();profile.controller+=now-t;t=now}
          const stationary=x===actor.p.x&&y===actor.p.y&&z===actor.p.z
          if(profile) {
            profile[stationary?'stationary':'moved']++
            if(actor.p.lying?.sleeping)profile.sleeping++
            if(actor.p.seated)profile.seated++
            t=performance.now()
          }
          if(resting&&skipRestGestures(actor,minute,seconds)){if(profile)profile.restGestures++}
          else advanceIdleGestures(this,actor,minute,seconds,stationary)
          if(profile){const now=performance.now();profile.gestures+=now-t;t=now}
          this.lightingOccupancy?.update(this,actor)
          if(profile)profile.lighting+=performance.now()-t
        }
        if(profile){this.npcProfile=null;at=performance.now()}
        for(const actor of this.petActors.values())advancePet(this,actor,seconds)
        phase('pets')
      } finally {
        delete this.npcStepTicks
        this.npcProfile=null
      }
    }
    return npcTicks>0
  }

  snapshot() {
    const players = []
    for (const [id,member] of this.members) {
      const {p,point,work,commandResult,teleport}=member
      if (!p) continue
      const {x,y,z,yaw,pitch,grounded} = p
      const nearby = !work && !p.vehicleId && !p.seated && !p.lying && this.fleet.nearby(p)
      const boardAs = nearby ? (nearby.pilot ? 'passenger' : 'pilot') : null
      // A seated player has no active door target, just like one far from a door.
      const site = work || p.seated || p.lying ? undefined : nearbyDoor(this.world,p)
      const elevator=!work&&!p.seated&&!p.lying?this.elevators?.hint(this.world,p):undefined
      const door = !elevator&&site && (this.openDoors.has(site.id) ? 'Close' : this.canOpenDoor(site,{p})?'Open':'Locked')
      players.push({id,...(member.chatSession?{chatting:true}:{}),...(commandResult?{commandResult}:{}),...(teleport?{teleport}:{}),...(member.following?{following:playerFollowSnapshot(member)}:{}),...(member.elevatorTrip?{autoElevator:true}:{}),door,fixture:site?.door.label,...(elevator?{elevator}:{}),x,y,z,yaw,pitch,grounded,vehicleId:p.vehicleId??null,boardAs,
        ...(work?{work}:{}),...(p.workPose?{workPose:p.workPose}:{}),...(p.seated?{seated:p.seated}:{}),...(p.lying?{lying:p.lying}:{}),...(point?{point:{target:point.target,weight:Math.min(1,(84-point.ticks)/12,point.ticks/18)}}:{})})
    }
    return {revision:this.revision,host:this.host,players,
      ...(this.generation&&{generation:this.generation.state==='building'?
        {id:this.generation.id,state:'building',stage:this.generation.stage,elapsedMs:Math.round(performance.now()-this.generation.started)}:
        this.generation}),
      ...(this.world && {worldTime:Number(this.worldTime().toFixed(3)),npcHz:this.npcHz,restingNpcEvents:this.restingNpcEvents,separatedNpcDecisions:this.separatedNpcDecisions,snapshotWorkerEnabled:this.snapshotWorkerEnabled,pedestrianStopRadius:this.pedestrianStopRadius,carSpeedLevel:this.carSpeedLevel,busSpeedLevel:this.busSpeedLevel,safeTurnBypass:this.safeTurnBypass,crossingPriority:this.crossingPriority,lightweightStoppedVehicles:this.lightweightStoppedVehicles,trafficLightsEnabled:this.trafficLightsEnabled,greenPhaseSeconds:this.greenPhaseSeconds,signalPhases:this.fleet.traffic.signals.phases}),
      ...((this.world?.houses.length || this.world?.houses2?.length || this.world?.houses3?.length || this.world?.houses4?.length || smallHouseKeys.some(key=>this.world?.[key]?.length) || this.world?.mediumHouses1?.length || mediumHouseKeys.some(key=>this.world?.[key]?.length) || restaurantTypes.some(type=>this.world?.[type]?.length) || this.world?.burgerWorlds?.length || this.world?.pubs?.length || this.world?.schools?.length || this.world?.highSchools?.length || this.world?.homelessShelters?.length || this.world?.hospitals?.length || this.world?.policeStations?.length || this.world?.fireStations?.length || this.world?.furnitureStores?.length || this.world?.pocketParks?.length || this.world?.gyms?.length || this.world?.churches?.length || this.world?.officeBuildings1?.length || this.world?.officeBuildings2?.length || this.world?.officeBuildings3?.length || this.world?.prisons.length || this.world?.bungalows.length || this.world?.apartments.length || this.world?.apartments2?.length || apartmentVariantTypes.some(type=>this.world?.[type]?.length)) && {openDoors:[...this.openDoors]}),
      ...(this.fleet && {vehicles:this.fleet.vehicles,fixtureVersion:this.fixtureVersion,furnitureVersion:this.furnitureVersion,furniture:this.furnitureSnapshot,openFridges:[...this.openFridges],televisions:[...this.televisions],litterVersion:this.litter?.version,litter:this.litter?.snapshot(),lockedEntrances:[...this.lockedEntrances],curtainVersion:this.curtainVersion,curtainMasks:[...this.curtainMasks],offLights:[...this.offLights],npcs:[...npcSnapshots(this.npcActors),...npcSnapshots(this.petActors)],npcReservedOverrides:[...this.overrideReservations.keys()]})}
  }
}
