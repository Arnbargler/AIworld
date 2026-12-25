// Phase 2: non-boardable autonomous test fleet. No resident schedule,
// physics engine, per-tick route search, parking, or watchdog.
import { lanePose,trafficPreview,pavedCarPose,busPose } from './traffic-network.js'
import { inspectTraffic } from './traffic-inspector.js'
import { trafficRuns } from './traffic-runs.js'
import { TrafficSignals,lockMembers } from './traffic-signals.js'
import { TrafficProfile } from './traffic-profile.js'
import { PedestrianSignals } from './npc-traffic-signals.js'
import { JunctionMovements } from './traffic-movements.js'
import { carGap as gap,carContains,vehicleLength,vehicleWidth,busLength,busWidth,carLength,carWidth } from './vehicle-footprint.js'
import { prepareBusService } from './client/bus-routes.js'
import { trafficCruiseSpeed,validTrafficSpeedLevel } from './client/traffic-speed.js'
import { JunctionStops,approachMargins } from './junction-stops.js'
import { crossingIndex,roadIndex } from './crosswalks.js'
import { steerPose,steeringPlan,steeringState,steeringOffsets,steeringLimit,steeringSpeed } from './traffic-steering.js'

export const trafficHz=20
const dt=1/trafficHz,turnSpeed=3.4,brake=4
const emptyCars=Object.freeze([])
export { carContains }
const personBlocks=(pose,p,clearance,pad)=>{
  const nextGap=gap(pose,p)
  // A pedestrian already alongside may let the car separate or pass
  // parallel, but the car must never enter their body.
  return nextGap<=pad&&(clearance<0||nextGap<clearance-.005)
}

class Driver {
  constructor(graph,id,lane,distance,solo=false,bus=null){
    this.graph=graph;this.id=id;this.solo=solo
    this.travelled=0;this.turns=0;this.yieldSeconds=0;this.visits=new Map()
    this.lane=lane
    this.bus=bus?.route;this.routeIndex=bus?.index??0
    this.distance=distance
    if(bus){
      this.busOffset=bus.offset
      this.busStops=this.bus.stops
      this.nextStopIndex=this.busStops.findIndex(s=>s.offset>=bus.offset-.001)
      this.stopCycle=this.nextStopIndex<0?1:0
      if(this.nextStopIndex<0)this.nextStopIndex=0
    }
    this.waitSince=null;this.wait=0;this.reason=null
    this.chooseTurn()
    this.car={id,type:this.bus?'bus':'car',...(this.bus?{routeId:this.bus.id,doorOpen:false}:{}),y:this.lane.y,...lanePose(this.lane,this.distance),yaw:0,
      grounded:true,pilot:null,passenger:null,speed:0,braking:false}
    this.publish()
  }

  chooseTurn(){
    // Prefer the least-used actual outgoing lane. This is deterministic,
    // keeps the car exploring, and never selects an unvalidated transition.
    this.next=this.approachLane===this.lane.id?this.approachTurn:this.preferred(this.lane,id=>this.visits.get(id)??0)
    if(this.approachLane===this.lane.id){this.approachLane=null;this.approachTurn=null}
    this.visits.set(this.lane.id,(this.visits.get(this.lane.id)??0)+1)
  }
  preferred(lane,count,routeIndex=this.routeIndex){
    if(this.bus){
      const path=this.bus.lanes
      let i=routeIndex
      for(let n=0;n<path.length&&path[i]!==lane.id;n++)i=(i+1)%path.length
      return lane.turns.find(t=>t.to===path[(i+1)%path.length])
    }
    // Individual deterministic tie breaks prevent the whole fleet from
    // selecting the same road whenever it first visits an intersection.
    if(this.solo)return lane.turns.reduce((a,b)=>count(b.to)<count(a.to)?b:a)
    const rank=t=>((Math.imul(t.to+1,1103515245)^Math.imul(this.id+1,2654435761))>>>0)
    return lane.turns.reduce((a,b)=>count(b.to)<count(a.to)||count(b.to)===count(a.to)&&rank(b)<rank(a)?b:a)
  }
  get path(){return this.turning?this.next:this.lane}

  // Probe the current path and committed next connector/road, without
  // mutating the route or planning again. Used only at the traffic tick.
  centerAhead(s){
    let progress=this.distance+s,lane=this.lane,next=this.next,turning=this.turning,p=this.path,virtual,routeIndex=this.routeIndex
    // A short curve chord can be shorter than braking distance. Preview
    // successive deterministic turns with temporary visit counts, without
    // altering the car's committed decision or any authoritative state.
    for(let i=0;progress>p.length&&i<128;i++){
      progress-=p.length
      if(!turning){turning=true;p=next}
      else {
        lane=this.graph.lanes[next.to]
        virtual??=new Map()
        const count=id=>(this.visits.get(id)??0)+(virtual.get(id)??0)
        if(this.bus)routeIndex=(routeIndex+1)%this.bus.lanes.length
        next=this.preferred(lane,count,routeIndex)
        virtual.set(lane.id,(virtual.get(lane.id)??0)+1)
        turning=false;p=lane
      }
    }
    const pose={...lanePose(p,progress),y:lane.y}
    return this.bus?busPose(pose):pose
  }
  ahead(s,plan=this.steering){return steerPose(this.centerAhead(s),plan,this.travelled+s)}
  publish(){const pose={...lanePose(this.path,this.distance),y:this.lane.y};Object.assign(this.car,this.bus?busPose(pose):steerPose(pose,this.steering,this.travelled))}

  step(members,nearby,pets,aircraft,traffic,profile){
    let measured=profile?performance.now():0
    const car=this.car
    let stopFree=Infinity
    if(this.bus){
      if(car.doorOpen){
        if(traffic.steps<this.departAt){car.speed=0;car.braking=true;if(profile)profile.mark('driverControl',measured);return}
        car.doorOpen=false;car.stopId=null
        this.nextStopIndex++
        if(this.nextStopIndex===this.busStops.length){this.nextStopIndex=0;this.stopCycle++}
      }
      stopFree=Math.max(0,this.busStops[this.nextStopIndex].offset+this.stopCycle*this.bus.length-this.busOffset-this.travelled)
      if(stopFree<.00001){
        car.speed=0;car.braking=true;car.doorOpen=true
        car.stopId=this.busStops[this.nextStopIndex].stop
        this.departAt=traffic.steps+6*trafficHz;traffic.busArrivals++
        this.reason=null;this.wait=0;if(profile)profile.mark('driverControl',measured);return
      }
      if(profile)measured=profile.mark('driverControl',measured)
    }
    const range=car.speed**2/(2*brake)+vehicleLength(car)+3
    // Coarse tiles index the same fine resident buckets. Keep exact live
    // obstacle tests and ordering; small pet/player/aircraft scans remain.
    const residents=nearby?.queryVehicle?.({p:car},range,1.5)??nearby?.query({p:car},range,1.5)??[]
    const obstacles=residents.map(a=>a.p)
    // Diagnostics annotate the very same obstacle probes; no second search.
    const sources=traffic.diagnosing?residents:null
    for(const group of [members,pets])for(const [id,actor] of group??[]){
      const p=actor.p
      if(p&&!p.vehicleId&&Math.abs(p.y-car.y)<1.5&&Math.hypot(p.x-car.x,p.z-car.z)<range){
        obstacles.push(p);if(sources)sources.push({actor,id,kind:group===members?'player':'pet'})
      }
    }
    if(aircraft?.grounded&&Math.hypot(aircraft.x-car.x,aircraft.z-car.z)<range){
      obstacles.push(aircraft);if(sources)sources.push({actor:{p:aircraft},id:aircraft.id,kind:'aircraft'})
    }
    const horizon=car.speed**2/(2*brake)+1.3
    const clearances=obstacles.map(p=>gap(car,p))
    const personBlocked=(pose,diagnose=false)=>obstacles.some((p,i)=>{
      const blocked=personBlocks(pose,p,clearances[i],p===aircraft?1.4:.48)
      if(blocked&&diagnose&&sources)this.personBlocker=sources[i]
      return blocked
    })
    const personClearance=()=>{
      for(let s=.25;obstacles.length&&s<=horizon+.5;s+=.25)
        if(personBlocked(this.ahead(s),true))return s
      return Infinity
    }
    if(profile){profile.lifeformCandidates+=obstacles.length;measured=profile.mark('lifeformLookup',measured)}
    let free=personClearance()
    if(profile)measured=profile.mark('lifeformSweep',measured)
    const queueFree=this.queueFree??Infinity,junctionFree=this.junctionFree??Infinity
    let vehicleFree=Infinity
    // Fresh queue/junction bounds and the original live lifeform sweep
    // already prove zero movement. A nonnegative vehicle-clearance limit
    // cannot reduce it further, nor can trySteering start a maneuver:
    // permitted < 2.25 or pedestrianFree - .5 <= 0. Keep the common
    // braking, reason, wait and pose bookkeeping below. No cached
    // clearance, epsilon, retry delay or change to a moving driver.
    if(traffic.lightweightStoppedVehicles&&car.speed===0&&!this.steering&&
      (queueFree===0||junctionFree===0||free<=.5)){
      this.nearCars=emptyCars;this.roadBlocked=false
      if(profile){
        profile[queueFree===0||junctionFree===0?'fastQueueStops':'fastLifeformStops']++
        measured=profile.mark('stoppedGate',measured)
      }
    }else{
      vehicleFree=traffic.vehicleClearance(this,horizon,profile)
      if(profile)measured=profile.mark('carClearance',measured)
      const steered=traffic.trySteering(this,vehicleFree,free,personBlocked,obstacles)
      if(profile)measured=profile.mark('steering',measured)
      if(steered){
        // Re-evaluate the same braking limits on the newly selected curve.
        this.personBlocker=this.vehicleBlocker=null
        free=personClearance()
        if(profile)measured=profile.mark('lifeformSweep',measured)
        vehicleFree=traffic.vehicleClearance(this,horizon,profile)
        if(profile)measured=profile.mark('carClearance',measured)
      }
    }
    const pedestrianFree=free
    const trafficFree=Math.min(queueFree,junctionFree,vehicleFree)
    const remaining=this.path.length-this.distance
    const top=this.bus?traffic.busCruise:traffic.carCruise,turn=Math.min(top,this.bus?2.7:turnSpeed)
    const desired=Math.min(top,this.steering?steeringSpeed:top,this.turning?turn:Math.sqrt(turn**2+2*brake*remaining))
    const target=Math.min(desired,Math.sqrt(2*brake*Math.max(0,free-.55)),Math.sqrt(2*brake*Math.max(0,trafficFree)),Math.sqrt(2*brake*stopFree))
    const speed=Math.max(0,Math.min(car.speed+2*dt,Math.max(car.speed-brake*dt,target)))
    // Final swept clearance bound: never advance into a person during
    // the braking interval, even if they suddenly step out.
    let movement=Math.min(speed*dt,Math.max(0,free-.5),Math.max(0,trafficFree),stopFree)
    if(this.turning&&traffic.external(this.lane,this.next)){
      const receiving=traffic.byLane.get(this.next.to).run
      if(!receiving.loop&&(!traffic.solo||traffic.stops.active.has(receiving.parts.at(-1).lane.to)||traffic.signals.active(receiving.parts.at(-1).lane.to)))
        movement=Math.min(movement,remaining+Math.max(0,receiving.length-(this.bus?receiving.busStopMargin:receiving.stopMargin)))
    }
    this.steeringPersonVeto=false
    if(profile)measured=profile.mark('driverControl',measured)
    movement=traffic.safeMovement(this,movement,personBlocked)
    if(profile)measured=profile.mark('finalSafety',measured)
    car.braking=speed<car.speed||movement<speed*dt||Number.isFinite(free)&&speed<.05
    car.speed=movement/dt
    this.yielding=Number.isFinite(pedestrianFree)
    this.reason=car.speed>=.05?null:this.steeringPersonVeto||pedestrianFree-.5<=trafficFree&&Number.isFinite(pedestrianFree)?'pedestrian':
      junctionFree<=queueFree&&junctionFree<=vehicleFree&&Number.isFinite(junctionFree)?this.junctionReason:
      queueFree<=vehicleFree&&Number.isFinite(queueFree)?'following':this.roadBlocked?'road':Number.isFinite(vehicleFree)||speed>.05?'vehicle':null
    if(this.reason){this.wait+=dt;this.maxWait=Math.max(this.maxWait??0,this.wait)}else this.wait=0
    if(this.yielding&&car.speed<.05)this.yieldSeconds+=dt
    if(this.reason==='stop')traffic.stops.waitSeconds+=dt
    if(this.reason==='signal')traffic.signals.waitSeconds+=dt
    this.travelled+=movement
    while(movement>0){
      const step=Math.min(movement,this.path.length-this.distance)
      this.distance+=step;movement-=step
      if(this.distance>=this.path.length-1e-7){
        this.distance=0
        if(this.turning){
          if(traffic.external(this.lane,this.next)){
            this.stoppedRun=null;this.waitSince=null
            this.crossings=(this.crossings??0)+1
            const lock=traffic.lockFor(this.lane.to,this)
            if(lock){lock.clearAt=this.travelled-movement+vehicleLength(car)/2+.3;if(lock.signal){traffic.signals.crossings++;if(lock.rightOnRed)traffic.signals.rightOnRed++}}
          }
          this.lane=this.graph.lanes[this.next.to];this.turning=false;if(this.bus)this.routeIndex=(this.routeIndex+1)%this.bus.lanes.length;this.chooseTurn();this.turns++;traffic.visited.add(this.lane.id)
        }
        else this.turning=true
      }
    }
    this.publish()
    if(this.steering?.to===0&&this.travelled>=this.steering.start+this.steering.span){
      this.steering=null;traffic.steeringRejoins++
    }
    if(profile)profile.mark('pose',measured)
  }
}

// Local vehicle broad phase, shared with pedestrian collision. No city-wide
// vehicle sweep per sim, and no car-to-car all-pairs checks in the tick.
const cellSize=8,key=(x,z)=>x*4096+z
class CarGrid {
  cells=new Map()
  set(car,old){
    const k=key(Math.floor(car.x/cellSize),Math.floor(car.z/cellSize))
    if(old===k)return k
    if(old!=null){const bucket=this.cells.get(old);bucket.delete(car);if(!bucket.size)this.cells.delete(old)}
    if(!this.cells.has(k))this.cells.set(k,new Set())
    this.cells.get(k).add(car);return k
  }
  *near(x,z,r){
    for(let i=Math.floor((x-r)/cellSize);i<=Math.floor((x+r)/cellSize);i++)
      for(let j=Math.floor((z-r)/cellSize);j<=Math.floor((z+r)/cellSize);j++)
        yield* this.cells.get(key(i,j))??[]
  }
}

// Oriented rectangles, with a small clearance margin. Opposite lanes do
// not block each other merely because the cars are close in world space.
const busRadius=Math.hypot(busLength/2,busWidth/2),carRadius=Math.hypot(carLength/2,carWidth/2)
export function carsOverlap(a,b,pad=.08){
  const ab=a.type==='bus',bb=b.type==='bus'
  const reach=ab||bb?(ab?busRadius:carRadius)+(bb?busRadius:carRadius)+pad:4
  if(Math.abs(a.y-b.y)>1.5||Math.abs(a.x-b.x)>reach||Math.abs(a.z-b.z)>reach)return false
  const al=(ab?busLength:carLength)/2,aw=(ab?busWidth:carWidth)/2,bl=(bb?busLength:carLength)/2,bw=(bb?busWidth:carWidth)/2
  const ax=-Math.sin(a.yaw),az=-Math.cos(a.yaw),bx=-Math.sin(b.yaw),bz=-Math.cos(b.yaw)
  const x=b.x-a.x,z=b.z-a.z
  const dot=Math.abs(ax*bx+az*bz),cross=Math.abs(ax*bz-az*bx)
  return Math.abs(x*ax+z*az)<al+bl*dot+bw*cross+pad&&
    Math.abs(-x*az+z*ax)<aw+bl*cross+bw*dot+pad&&
    Math.abs(x*bx+z*bz)<bl+al*dot+aw*cross+pad&&
    Math.abs(-x*bz+z*bx)<bw+al*cross+aw*dot+pad
}

export class Traffic {
  constructor(graph,count=1,villages=[],world){
    this.graph=graph;this.requested=count
    this.carCruise=trafficCruiseSpeed('car');this.busCruise=trafficCruiseSpeed('bus')
    this.busService=world?.busService??(graph&&world?prepareBusService(graph,{...world,villages}):{routes:[],requested:0,unserved:0})
    this.busArrivals=0;this.busCount=0
    this.solo=count===1&&!this.busService.requested
    this.roads=roadIndex(villages)
    this.stops=new JunctionStops(graph?.junctionPoints,world)
    this.signals=new TrafficSignals(graph,world?.trafficSignals,trafficHz)
    const marked=crossingIndex(villages);this.crosswalkCount=marked.crossings.length
    this.pedestrianSignals=new PedestrianSignals(this.signals,this.roads,marked.crossings,world?.seed)
    this.ticks=0;this.steps=0;this.ms=0;this.peakMs=0
    this.grid=new CarGrid();this.drivers=[];this.cars=[]
    this.pedestrianDetours=0;this.pedestrianRejoins=0;this.pedestrianRefuges=0;this.pedestrianQueuePlans=0;this.pedestrianQueueProbes=0;this.pedestrianForwardRejoins=0;this.pedestrianDirectionChanges=0
    this.pedestrianRefugeVetoes=0;this.pedestrianRefugeRelocations=0;this.pedestrianRefugeFallbacks=0
    this.petRefugeVetoes=0;this.petRefugeRelocations=0;this.petRefugeFallbacks=0;this.refugePreviews=0
    this.petDetours=0;this.petRejoins=0;this.petRefuges=0;this.petQueuePlans=0;this.petQueueProbes=0;this.petForwardRejoins=0;this.petDirectionChanges=0
    this.visited=new Set();this.locks=new Map();this.grants=0;this.safeTurnBypass=false;this.crossingPriority=false;this.queueBypasses=0;this.priorityGrants=0;this.priorityMoves=0;this.safetyStops=0;this.probes=0
    this.lightweightStoppedVehicles=true
    this.steeringAttempts=0;this.steeringStarts=0;this.steeringRejoins=0;this.steeringRejected=0
    this.steeringCandidates=0;this.steeringProbes=0;this.steeringRoadVetoes=0
    const network=trafficRuns(graph);Object.assign(this,network)
    this.movements=new JunctionMovements(this.byLane)
    this.realJunctions=new Set(graph?.junctionPoints?.map(p=>p.id))
    for(const run of this.runs){
      Object.assign(run,approachMargins(run,marked))
      if(this.busService.requested){
        const margins=approachMargins(run,marked,'bus')
        run.busStopMargin=margins.stopMargin;run.busEntryMargin=margins.entryMargin
      }
    }
    if(graph?.start==null)return
    const spawn=(lane,distance,turn=null,bus=null)=>{
      const d=new Driver(graph,this.cars.length+2,lane,distance,this.solo,bus)
      if(turn){d.next=turn;d.turning=true;d.publish()}
      if([...this.grid.near(d.car.x,d.car.z,8)].some(c=>carsOverlap(d.car,c,1)))return
      d.cell=this.grid.set(d.car);this.drivers.push(d);this.cars.push(d.car);this.visited.add(d.lane.id)
      return true
    }
    // Place buses first, at approximately equal arc-length intervals.
    // Prefer a straight lane; never spawn across a junction or into another
    // vehicle. Insufficient safe space is observable, not auto-repaired.
    for(const route of this.busService.routes){
      let offset=0
      const candidates=[]
      for(const [index,id] of route.lanes.entries()){
        const lane=graph.lanes[id],turn=lane.turns.find(t=>t.to===route.lanes[(index+1)%route.lanes.length])
        const run=this.byLane.get(id)
        const add=(path,turning=false)=>{
          const base=run.offset+(turning?lane.length:0)
          for(let s=0;s<path.length;s+=1){
            const at=base+s
            if(!run.run.loop&&(at<busLength/2+.5||at>run.run.length-run.run.busStopMargin))continue
            candidates.push({lane,s,index,turn:turning?turn:null,offset:offset+(turning?lane.length:0)+s})
          }
        }
        add(lane)
        if(!this.external(lane,turn))add(turn,true)
        offset+=lane.length+turn.length
      }
      for(let i=0;i<route.requested;i++){
        const target=(i+.5)*route.length/route.requested
        const diff=p=>Math.min(Math.abs(p.offset-target),route.length-Math.abs(p.offset-target))
        candidates.sort((a,b)=>diff(a)-diff(b))
        if(candidates.some(p=>spawn(p.lane,p.s,p.turn,{route,index:p.index,offset:p.offset})))this.busCount++
        else break
      }
    }
    const targetCount=count+this.busCount
    if(!count)return
    if(count===1){const l=graph.lanes[graph.start];if(spawn(l,l.length/2))return}
    // Spread the first vehicles across separate runs, then fill progressively
    // at 16 m intervals. Leave room before/after actual intersections.
    const candidates=this.runs.map(run=>{
      const points=[]
      const margin=run.loop?4:6
      for(let s=margin;s<=run.length-margin;s+=16){
        const part=run.parts.findLast(p=>p.offset<=s)
        points.push({lane:part.lane,distance:s-part.offset,turn:part.turn})
      }
      return points
    }).filter(q=>q.length)
    // Distribute rather than filling one end of a large city first.
    for(let round=0;round<Math.max(1,...candidates.map(q=>q.length))&&this.cars.length<targetCount;round++){
      for(const q of candidates){
        if(q[round]){const p=q[round];spawn(p.lane,p.distance,p.turn)}
        if(this.cars.length===targetCount)break
      }
    }
    if(!this.cars.length){const l=graph.lanes[graph.start];spawn(l,l.length/2)}
  }
  get car(){return this.cars[0]}
  get travelled(){return this.drivers.reduce((n,d)=>n+d.travelled,0)}
  setRule(rule,enabled){
    if(rule==='lightweightStoppedVehicles'){
      if(typeof enabled!=='boolean')return false
      if(this.lightweightStoppedVehicles!==enabled)this.detailProfile=null
      this.lightweightStoppedVehicles=enabled;return true
    }
    if(rule==='trafficLightsEnabled'&&typeof enabled==='boolean'){
      if(enabled&&!this.signals.enabled)for(const d of this.drivers){
        if(!d.turning||!this.external(d.lane,d.next)||!this.signals.nodes.has(d.lane.to)||this.lockFor(d.lane.to,d))continue
        // Only the unreserved single-car test mode can be here.
        if(!this.locks.has(d.lane.to))this.locks.set(d.lane.to,{d,run:this.position(d).run,turn:d.next,clearAt:null})
      }
      this.signals.setEnabled(enabled,this.steps);return true
    }
    if(!['safeTurnBypass','crossingPriority'].includes(rule)||typeof enabled!=='boolean')return false
    this[rule]=enabled;return true
  }
  setSpeedLevel(vehicle,level){
    if(!validTrafficSpeedLevel(level))return false
    if(vehicle==='car')this.carCruise=trafficCruiseSpeed(vehicle,level)
    else if(vehicle==='bus')this.busCruise=trafficCruiseSpeed(vehicle,level)
    else return false
    return true
  }
  get visits(){return this.drivers[0]?.visits??new Map()}
  ahead(s){return this.drivers[0]?.ahead(s)}
  // Only walkers with an actual blocked route request this preview. Reuse
  // the driver's committed connector and steering instead of pathfinding;
  // the same stationary geometry returns the same immutable sample array.
  refugeSweep(car){
    const d=this.drivers[car.id-2]
    if(!d||d.car!==car)return null
    const old=d.refugePreview
    if(old&&old.lane===d.lane&&old.next===d.next&&old.turning===d.turning&&
      old.distance===d.distance&&old.travelled===d.travelled&&old.steering===d.steering)return old.poses
    // Six metres is local clearance for a passenger car, not a route
    // forecast or permission to enter a junction. Stop on the committed
    // outgoing road rather than speculating about another turn.
    const remaining=d.path.length-d.distance
    const horizon=Math.min(car.type==='bus'?8:6,remaining+(d.turning?this.graph.lanes[d.next.to].length:d.next.length+this.graph.lanes[d.next.to].length))
    const poses=[]
    for(let s=.25;s<horizon;s+=.25)poses.push(d.ahead(s))
    if(horizon>0)poses.push(d.ahead(horizon))
    d.refugePreview={lane:d.lane,next:d.next,turning:d.turning,distance:d.distance,
      travelled:d.travelled,steering:d.steering,poses}
    this.refugePreviews++
    return poses
  }
  external(l,t){return this.internal.get(l.id)!==t}
  *nearCars(p,range){
    if(!this.cars.length)return
    const r2=range*range
    for(const c of this.grid.near(p.x,p.z,range))
      if(Math.abs(p.y-c.y)<=1.5&&(p.x-c.x)**2+(p.z-c.z)**2<=r2)yield c
  }
  overlaps(x,y,z){
    for(const c of this.grid.near(x,z,this.busCount?4:2.5))if(carContains(c,{x,y,z}))return true
    return false
  }
  position(d){
    const {run,offset}=this.byLane.get(d.lane.id)
    return {run,s:offset+(d.turning?d.lane.length:0)+d.distance}
  }
  queues(){
    const queues=new Map(),add=(run,s,d)=>{
      if(!queues.has(run.id))queues.set(run.id,[])
      queues.get(run.id).push({s,d})
    }
    for(const d of this.drivers){
      d.queueFree=Infinity;d.junctionFree=Infinity;d.junctionReason=null
      if(this.crossingPriority)d.crossingFirst=false
      const {run,s}=this.position(d);add(run,s,d)
      if(d.turning&&this.external(d.lane,d.next))
        add(this.byLane.get(d.next.to).run,d.distance-d.next.length,d)
    }
    for(const [id,q] of queues){
      q.sort((a,b)=>a.s-b.s||a.d.car.id-b.d.car.id)
      const run=this.runs[id]
      for(let i=0;i<q.length;i++){
        const a=q[i],b=q[i+1]??(run.loop&&q.length>1?q[0]:null)
        if(b&&b.d!==a.d){
          const gap=b.s-a.s+(i===q.length-1?run.length:0)-(vehicleLength(a.d.car)+vehicleLength(b.d.car))/2-1.2
          const free=Math.max(0,gap)
          if(this.diagnosing&&free<a.d.queueFree)a.d.queueBlocker=b.d.car
          a.d.queueFree=Math.min(a.d.queueFree,free)
        }
      }
    }
    return queues
  }
  lockFor(node,d){
    const lock=this.locks.get(node)
    return lock?.d===d?lock:lock?.extra?.d===d?lock.extra:lock?.more?.find(l=>l.d===d)??null
  }
  committed(d,run,remaining){
    return remaining<=(d.bus?run.busEntryMargin:run.entryMargin)
  }
  // Green-light platoons may follow an already moving vehicle along
  // exactly the same incoming run and connector. Different turns still
  // require disjoint swept corridors; red right turns never form platoons.
  greenFollower(lock,run,turn,d){
    return lock.d!==d&&lock.signal&&!lock.rightOnRed&&lock.run===run&&lock.turn===turn&&
      lock.d.car.speed>=.05&&(lock.clearAt!=null||lock.d.turning&&this.external(lock.d.lane,lock.d.next))
  }
  junctions(queues,profile){
    let measured=profile?performance.now():0
    const requests=new Map()
    const done=l=>l.clearAt!=null&&l.d.travelled>=l.clearAt
    for(const [node,lock] of this.locks){
      const signal=this.signals.active(node)
      if(!signal&&!lock.extra&&!this.crossingPriority){if(done(lock))this.locks.delete(node);continue}
      const members=lockMembers(lock)
      // When a light turns amber, only retract an approaching reservation
      // if the driver can still stop normally before the line. Never take
      // away permission from a vehicle in the crossing or past the line.
      const canStop=l=>{
        if(!signal||signal.stage==='green'||l.clearAt!=null||l.d.turning&&this.external(l.d.lane,l.d.next)||!l.run)return false
        const {run,s}=this.position(l.d)
        if(run!==l.run)return false
        const line=run.length-s-(l.d.bus?run.busStopMargin:run.stopMargin)
        return line>=-.001&&line+.001>=l.d.car.speed**2/(2*brake)
      }
      const live=members.filter(l=>!done(l)&&!canStop(l))
      if(live.length!==members.length){
        if(members.length>1)for(const l of members)if(!live.includes(l)||live.length===1)l.d.sharedJunctions--
        delete lock.extra;delete lock.more
        if(!live.length)this.locks.delete(node)
        else{
          if(live.length>1)live[0].extra=live[1]
          if(live.length>2)live[0].more=live.slice(2)
          this.locks.set(node,live[0])
        }
      }
      if(this.crossingPriority){
        const current=this.locks.get(node)
        if(current)for(const l of lockMembers(current)){
          const d=l.d
          if(l.clearAt!=null||d.turning&&this.external(d.lane,d.next))d.crossingFirst=true
          else{
            const {run,s}=this.position(d)
            if((!l.run||l.run===run)&&this.committed(d,run,run.length-s))d.crossingFirst=true
          }
        }
      }
    }
    this.signals.advance(this.steps,this.locks,this.diagnosing)
    if(profile)measured=profile.mark('junctionLocks',measured)
    for(const d of this.drivers){
      if(d.turning&&this.external(d.lane,d.next))continue
      const pos=this.position(d)
      if(pos.run.loop){d.waitSince=null;d.stoppedRun=null;continue}
      const remaining=pos.run.length-pos.s
      // Stop relative to the whole continuous run, not the final chord.
      // A procedural curve may end in a centimetre-scale road segment;
      // the stop line must still leave room for a turning vehicle.
      const terminal=pos.run.parts.at(-1).lane
      const stopMargin=d.bus?pos.run.busStopMargin:pos.run.stopMargin
      const node=terminal.to,active=this.stops.active.has(node),reservation=this.locks.get(node),held=this.lockFor(node,d),signal=this.signals.active(node)
      const line=remaining-stopMargin
      if(!active)d.stoppedRun=null
      // An active zone closes every incoming approach. A vehicle that
      // has physically entered the protected junction may finish the
      // crossing, but a reservation or crossing the buffered stop line
      // does not grant entry. A car caught between line and entry holds
      // its current position, without reversing.
      const committed=this.committed(d,pos.run,remaining)
      if(this.solo&&!signal&&!held&&(!active||committed)){d.waitSince=null;continue}
      d.junctionFree=Math.max(0,line);d.junctionReason='junction'
      if(active&&!committed){
        d.junctionReason='stop'
        if(this.diagnosing)d.approachNode=node
        if(line<=.01&&d.car.speed<=.001){
          d.waitSince??=this.steps
          if(d.stoppedRun!==pos.run){d.stoppedRun=pos.run;this.stops.completed++}
        }else d.waitSince=null
        // No reservation requests and no release on a full stop or on
        // elapsed wait time. Keep any already-held lock, but deny entry.
        continue
      }
      if(held){d.junctionFree=Infinity;d.waitSince=null;continue}
      const green=signal?.stage==='green'&&this.signals.laneGroups.get(terminal.id)===signal.group
      // Request permission before reaching the braking point, rather than
      // making drivers brake for an otherwise empty green junction. Bound
      // the lookahead at high cruise levels so faraway cars cannot hoard it.
      const requestDistance=green?Math.min(18,Math.max(2.4,d.car.speed**2/(2*brake)+d.car.speed*dt+.25)):2.4
      const stopsBeforeLine=green&&d.bus&&d.busStops[d.nextStopIndex].offset+d.stopCycle*d.bus.length-d.busOffset-d.travelled<line
      if(d.car.doorOpen||stopsBeforeLine||line>requestDistance||d.queueFree<Math.max(0,line)){d.waitSince=null;continue}
      if(this.diagnosing)d.approachNode=node
      d.waitSince??=this.steps
      const selected=()=>d.lane===terminal?d.next:d.approachLane===terminal.id?d.approachTurn:d.preferred(terminal,id=>d.visits.get(id)??0)
      let exitBlocker
      const available=t=>{
        const target=this.byLane.get(t.to).run
        // Account for the entire incoming platoon in the available exit
        // space, including leaders still on the connector (negative s).
        // A stopped or unrelated lead vehicle remains a normal blocker.
        const following=green&&reservation&&target!==pos.run?lockMembers(reservation).filter(l=>this.greenFollower(l,pos.run,t,d)):null
        const reserved=following?.reduce((sum,l)=>sum+vehicleLength(l.d.car)+1.2,0)??0
        if(reserved){
          const storage=target.length-(target.loop?0:Math.max(target.stopMargin,target.busStopMargin??0))
          if(storage<reserved+vehicleLength(d.car)/2+.3)return false
        }
        return !(queues.get(target.id)??[]).some(q=>{
          if(q.d===d||following?.some(l=>l.d===q.d))return false
          const blocked=q.s<reserved+(vehicleLength(d.car)+vehicleLength(q.d.car))/2+3.5
          if(blocked&&this.diagnosing)exitBlocker=q.d.car
          return blocked
        })
      }
      let turn=selected(),signalPriority=null
      if(signal){
        signalPriority=this.signals.admission(signal,terminal,turn,this.graph.lanes[turn.to],committed,line<=.01&&d.car.speed<=.001)
        if(signalPriority===null){d.junctionReason='signal';continue}
      }
      if(!available(turn)){
        const preferredBlocker=exitBlocker
        const alternatives=d.bus||signalPriority===3?[]:terminal.turns.filter(t=>
          (!signal||this.signals.admission(signal,terminal,t,this.graph.lanes[t.to],committed,false)!=null)&&available(t))
        if(!alternatives.length){d.junctionReason='downstream';if(this.diagnosing)d.exitBlocker=preferredBlocker;continue}
        turn=d.preferred({...terminal,turns:alternatives},id=>d.visits.get(id)??0)
        if(signal)signalPriority=this.signals.admission(signal,terminal,turn,this.graph.lanes[turn.to],committed,false)
      }
      if(d.lane===terminal)d.next=turn
      else {d.approachLane=terminal.id;d.approachTurn=turn}
      // Preserve the existing exit selection above, but avoid allocating
      // requests that cannot be considered this tick.
      if(reservation&&!signal&&(!this.safeTurnBypass||!this.realJunctions.has(node)||reservation.extra||reservation.d.steering||reservation.d.sharedJunctions))continue
      if(!requests.has(node))requests.set(node,[])
      requests.get(node).push({d,run:pos.run,turn,committed,signalPriority})
    }
    if(profile)measured=profile.mark('junctionRequests',measured)
    const fifo=(a,b)=>a.d.waitSince-b.d.waitSince||a.d.car.id-b.d.car.id
    const grant=request=>{
      const {d,run,turn,committed}=request
      d.junctionFree=Infinity;d.waitSince=null;this.grants++
      if(this.crossingPriority&&committed)d.crossingFirst=true
      return {d,run,turn,clearAt:null,signal:request.signalPriority!=null,rightOnRed:request.signalPriority===3}
    }
    let signalArbitrationMs=0
    for(const [node,list] of requests){
      const held=this.locks.get(node)
      if(this.signals.active(node)){
        const start=this.diagnosing?performance.now():0
        // Green protected movements first, left turns after opposing
        // through/right traffic, and stopped right-on-red last. Existing
        // swept-corridor cache remains the authority for sharing.
        list.sort((a,b)=>a.signalPriority-b.signalPriority||fifo(a,b))
        let primary=held
        const active=lockMembers(held)
        for(const request of list){
          if(active.length>=6)break
          const green=request.signalPriority===1||request.signalPriority===2
          const follows=l=>green&&this.greenFollower(l,request.run,request.turn,request.d)
          if(active.length&&(request.d.steering||request.d.sharedJunctions||
            active.some(l=>l.d.steering||(!follows(l)&&!this.movements.compatible(l,request)))))continue
          // A procession of left turners must not keep an opposing green
          // through/right request waiting behind the first left turn.
          if(request.signalPriority===2&&active.some(follows)&&list.some(other=>
            other.signalPriority===1&&other.run!==request.run&&!this.movements.compatible(request,other)))continue
          const lock=grant(request)
          if(!primary){primary=lock;this.locks.set(node,primary)}
          else{
            if(active.length===1){primary.extra=lock;primary.d.sharedJunctions=(primary.d.sharedJunctions??0)+1}
            else (primary.more??=[]).push(lock)
            lock.d.sharedJunctions=(lock.d.sharedJunctions??0)+1
            this.signals.concurrentGrants++
          }
          active.push(lock)
        }
        if(this.diagnosing)signalArbitrationMs+=performance.now()-start
        continue
      }
      if(held){
        // Only a real junction, at most two compatible reservations.
        // Existing local steering and all collision vetoes remain authoritative.
        if(!this.safeTurnBypass||!this.realJunctions.has(node)||held.extra||held.d.steering)continue
        list.sort(fifo)
        const eligible=request=>!request.d.steering&&!request.d.sharedJunctions&&!held.d.sharedJunctions&&this.movements.compatible(held,request)
        const first=list.find(eligible)
        if(!first)continue
        const chosen=this.crossingPriority&&!first.committed?(list.find(r=>r.committed&&eligible(r))??first):first
        if(chosen!==first)this.priorityGrants++
        held.extra=grant(chosen)
        held.d.sharedJunctions=(held.d.sharedJunctions??0)+1
        chosen.d.sharedJunctions=(chosen.d.sharedJunctions??0)+1
        this.queueBypasses++
        continue
      }
      list.sort(fifo)
      const first=list[0],chosen=this.crossingPriority?(list.find(r=>r.committed)??first):first
      if(chosen!==first)this.priorityGrants++
      this.locks.set(node,grant(chosen))
    }
    if(this.diagnosing&&this.signals.enabled&&this.signals.nodes.size)this.signals.profileArbitration(signalArbitrationMs)
    if(profile)profile.mark('junctionGrants',measured)
  }
  vehicleClearance(d,horizon,profile){
    const gridStart=profile?performance.now():0
    const car=d.car,permitted=Math.min(d.junctionFree??Infinity,d.queueFree??Infinity)
    const lookahead=car.speed<=3.5&&permitted>=2.25?Math.max(horizon,3.5):horizon
    const range=lookahead+(this.busCount?7:5)
    d.nearCars=[...this.grid.near(car.x,car.z,range)].filter(c=>c!==car&&Math.abs(c.y-car.y)<1.5&&Math.hypot(c.x-car.x,c.z-car.z)<range)
    if(profile){profile.mark('carGrid',gridStart);profile.carCandidates+=d.nearCars.length}
    d.roadBlocked=false
    if(!d.nearCars.length&&!d.steering)return Infinity
    // Limit previews to the actual permitted approach; an unreserved turn
    // must not brake indefinitely for vehicles on the perpendicular road.
    const end=Math.min(lookahead+.5,(d.junctionFree??Infinity)+.15,(d.queueFree??Infinity)+.5)
    for(let s=.25;s<=end;s+=.25){
      const p=d.ahead(s)
      if(d.steering&&!pavedCarPose(this.graph,d.lane.village,p)){
        this.steeringRoadVetoes++;d.roadBlocked=true;return Math.max(0,s-.35)
      }
      if(d.nearCars.some(c=>{
        this.probes++;const blocked=carsOverlap(p,c,.18)
        if(blocked&&this.diagnosing)d.vehicleBlocker=c
        return blocked
      }))return Math.max(0,s-.35)
    }
    return Infinity
  }
  trySteering(d,vehicleFree,pedestrianFree,personBlocked,obstacles){
    if(d.bus||d.sharedJunctions)return false // fixed bus routes and shared swept corridors
    const plan=d.steering
    const permitted=Math.min(d.junctionFree??Infinity,d.queueFree??Infinity)
    const blocked=vehicleFree<Math.min(permitted,pedestrianFree-.5,3.25)
    const returning=plan?.to===0
    const finished=plan&&d.travelled>=plan.start+plan.span
    // Ordinary following, waiting for reservations and yielding to people
    // are not reasons to overtake. Prefer rejoining as soon as there is
    // room. A new obstruction may interrupt an active maneuver at rest.
    if(!(finished&&!returning||blocked&&(!plan||finished||d.car.speed<.05)))return false
    if(d.car.speed>3.5||permitted<2.25||this.steps<(d.nextSteeringCheck??0))return false
    // Local encounter polling, not a stuck-car watchdog. A fixed budget
    // throttles failed geometry probes; wait duration is never consulted.
    d.nextSteeringCheck=this.steps+4
    const range=9,car=d.car
    const neighbors=[...this.nearCars(car,range)].filter(c=>c!==car)
    // Cache failures at unchanged encounter geometry instead of running
    // eight identical searches for a stationary traffic jam every tick.
    const poseKey=p=>[Math.round(p.x*10),Math.round(p.z*10),Math.round(p.y*10),Math.round((p.yaw??0)*20)].join(',')
    const signature=[poseKey(car),d.lane.id,d.next.to,Math.round(permitted*10),Math.round(vehicleFree*10),
      ...neighbors.map(c=>c.id+':'+poseKey(c)).sort(),...obstacles.map(poseKey).sort()].join('|')
    if(d.failedSteering===signature)return false
    this.steeringAttempts++
    const offset=steeringState(plan,d.travelled).offset
    const end=Math.min(4.5,permitted)
    const targets=plan?[0,...(blocked?steeringOffsets.map(v=>(Math.sign(plan.to||offset)||1)*v):[])]:steeringOffsets.flatMap(v=>[v,-v])
    const clear=(candidate,s)=>{
      this.steeringProbes++
      const state=steeringState(candidate,d.travelled+s)
      if(Math.abs(state.offset)>steeringLimit+1e-6||Math.abs(state.rate)>.75)return false
      const pose=d.ahead(s,candidate)
      if(neighbors.some(c=>carsOverlap(pose,c,.18))||personBlocked(pose))return false
      if(!pavedCarPose(this.graph,d.lane.village,pose)){this.steeringRoadVetoes++;return false}
      return true
    }
    for(const to of targets){
      if(Math.abs(to-offset)<.05||plan&&to===plan.to)continue
      const candidate=steeringPlan(plan,d.travelled,car.yaw,to)
      const required=Math.max(candidate.span+.25,blocked?vehicleFree+.6:0)
      if(required>end)continue
      this.steeringCandidates++
      // A stationary car cannot swivel through its neighbor. Validate the
      // entire outward/return ramp, sampled at quarter-metre intervals,
      // before committing it; extra lookahead beyond the ramp is optional.
      let safe=true
      for(let s=0;s<required;s+=.25)if(!clear(candidate,s)){safe=false;break}
      if(!safe||!clear(candidate,required))continue
      d.steering=candidate;d.failedSteering=null
      if(to!==0)this.steeringStarts++
      return true
    }
    d.failedSteering=signature;this.steeringRejected++
    return false
  }
  safeMovement(d,s,personBlocked){
    if(!s||!d.nearCars.length&&!d.steering)return s
    // At 20 Hz check midpoint and endpoint against live positions. An
    // offset never bypasses the pedestrian or paved-road clearance guard.
    const safe=distance=>{
      const p=d.ahead(distance)
      if(d.steering){
        const state=steeringState(d.steering,d.travelled+distance)
        if(Math.abs(state.offset)>steeringLimit+1e-6||!pavedCarPose(this.graph,d.lane.village,p)){
          this.steeringRoadVetoes++;d.roadBlocked=true;return false
        }
        if(personBlocked(p,true)){d.steeringPersonVeto=true;return false}
      }
      return !d.nearCars.some(c=>{
        const blocked=carsOverlap(p,c,.08)
        if(blocked&&this.diagnosing)d.safetyBlocker=c
        return blocked
      })
    }
    if(safe(s/2)&&safe(s))return s
    this.safetyStops++;return 0
  }
  step(members,nearby,pets,aircraft,diagnose=false,profile=null){
    let measured=profile?performance.now():0
    this.steps++
    this.stops.refresh(nearby,diagnose)
    if(profile)measured=profile.mark('stopZones',measured)
    const wasDiagnosing=this.diagnosing
    this.diagnosing=diagnose
    // References are tick-local; never retained as stale blockers.
    if(diagnose||wasDiagnosing)for(const d of this.drivers){
      d.personBlocker=d.queueBlocker=d.vehicleBlocker=d.exitBlocker=d.safetyBlocker=null
      d.approachNode=null
    }
    if(profile)measured=profile.mark('diagnostics',measured)
    if(!this.solo||this.stops.total||this.signals.nodes.size){
      const queues=this.queues()
      if(profile)profile.mark('queues',measured)
      this.junctions(queues,profile)
    }
    const move=d=>{
      const moving=profile&&d.car.speed>=.05
      let start=profile?performance.now():0
      d.step(members,nearby,pets,aircraft,this,profile)
      if(profile){
        start=profile.mark(moving?'movingDrivers':'stoppedDrivers',start)
        profile[moving?'movingCount':'stoppedCount']++
      }
      d.cell=this.grid.set(d.car,d.cell)
      if(profile)profile.mark('gridUpdate',start)
    }
    if(this.crossingPriority){
      for(const d of this.drivers)if(d.crossingFirst){
        const before=d.travelled;move(d)
        if(d.travelled>before)this.priorityMoves++
      }
      for(const d of this.drivers)if(!d.crossingFirst)move(d)
    }else for(const d of this.drivers)move(d)
  }
  advance(members,nearby,pets,aircraft,profile=false){
    if(!profile&&this.detailProfile)this.detailProfile=null
    if((!this.cars.length&&!this.signals.nodes.size)||!members.size||++this.ticks<120/trafficHz)return
    this.ticks=0
    const start=profile?performance.now():0
    const detail=profile?(this.detailProfile??=new TrafficProfile()).begin(this.steps+1,start):null
    if(detail){detail.overlapProbes=-this.probes;detail.steeringProbes=-this.steeringProbes}
    this.step(members,nearby,pets,aircraft,profile,detail)
    if(profile){
      const elapsed=performance.now()-start
      this.ms+=elapsed;this.samples=(this.samples??0)+1;this.peakMs=Math.max(this.peakMs,elapsed)
      if(detail){
        detail.overlapProbes+=this.probes;detail.steeringProbes+=this.steeringProbes
        this.detailProfile.end(detail,elapsed)
      }
    }
  }
  inspector(selected){return inspectTraffic(this,selected)}
  debugJSON(){return this.previewJSON??=JSON.stringify(trafficPreview(this.graph))}
  stats(){
    const g=this.graph,car=this.car,d=this.drivers[0],reasons={}
    let moving=0,speed=0,turns=0,crossings=0,yieldSeconds=0,maxWait=0,longestWait=0,steeringActive=0
    for(const d of this.drivers){
      steeringActive+=Number(!!d.steering)
      moving+=Number(d.car.speed>=.05);speed+=d.car.speed;turns+=d.turns
      crossings+=d.crossings??0;yieldSeconds+=d.yieldSeconds
      maxWait=Math.max(maxWait,d.wait);longestWait=Math.max(longestWait,d.maxWait??0)
      if(d.reason)reasons[d.reason]=(reasons[d.reason]??0)+1
    }
    const mutual=this.diagnosing?this.drivers.filter(d=>{
      const a=d.personBlocker?.actor??d.personBlocker
      return d.reason==='pedestrian'&&a?.vehicleAvoidance?.waiting&&a.vehicleAvoidance.car===d.car
    }).length:0
    return {...this.stops.stats(),...this.signals.stats(),...this.pedestrianSignals.stats(),crosswalkCount:this.crosswalkCount,pedestrianMutualWaits:mutual,lanes:g?.lanes.length??0,usable:g?.usable??0,junctions:g?.junctions??0,rejected:g?.rejected??0,runs:this.runs.length,
      car:car?{x:car.x,z:car.z,speed:car.speed,lane:d.lane.id,state:d.yielding?'Yielding':d.turning?'Turning':'Cruising'}:null,
      refugePreviews:this.refugePreviews,
      petRefugeVetoes:this.petRefugeVetoes,petRefugeRelocations:this.petRefugeRelocations,petRefugeFallbacks:this.petRefugeFallbacks,
      pedestrianRefugeVetoes:this.pedestrianRefugeVetoes,pedestrianRefugeRelocations:this.pedestrianRefugeRelocations,pedestrianRefugeFallbacks:this.pedestrianRefugeFallbacks,
      petDetours:this.petDetours,petRejoins:this.petRejoins,petRefuges:this.petRefuges,petQueuePlans:this.petQueuePlans,petQueueProbes:this.petQueueProbes,petForwardRejoins:this.petForwardRejoins,petDirectionChanges:this.petDirectionChanges,
      pedestrianDetours:this.pedestrianDetours,pedestrianRejoins:this.pedestrianRejoins,pedestrianRefuges:this.pedestrianRefuges,pedestrianQueuePlans:this.pedestrianQueuePlans,pedestrianQueueProbes:this.pedestrianQueueProbes,pedestrianForwardRejoins:this.pedestrianForwardRejoins,pedestrianDirectionChanges:this.pedestrianDirectionChanges,requested:this.requested,spawned:this.cars.length-this.busCount,busRequested:this.busService.requested,busSpawned:this.busCount,busRoutes:this.busService.routes.length,busUnserved:this.busService.unserved,busDwelling:this.drivers.filter(d=>d.bus&&d.car.doorOpen).length,busArrivals:this.busArrivals,moving,stopped:this.cars.length-moving,avgSpeed:speed/Math.max(1,this.cars.length),
      reasons,locks:[...this.locks.values()].reduce((n,l)=>n+1+Number(!!l.extra)+(l.more?.length??0),0),grants:this.grants,queueBypasses:this.queueBypasses,priorityGrants:this.priorityGrants,priorityMoves:this.priorityMoves,crossings,maxWait,longestWait,safetyStops:this.safetyStops,probes:this.probes,
      travelled:this.travelled,turns,visited:this.visited.size,yieldSeconds,
      steeringActive,steeringAttempts:this.steeringAttempts,steeringStarts:this.steeringStarts,steeringRejoins:this.steeringRejoins,
      steeringRejected:this.steeringRejected,steeringCandidates:this.steeringCandidates,steeringProbes:this.steeringProbes,
      steeringRoadVetoes:this.steeringRoadVetoes,
      ...(this.detailProfile?.latest?{workload:this.detailProfile.latest}:{}),
      steps:this.steps,hz:trafficHz,avgMs:this.samples?this.ms/this.samples:0,peakMs:this.peakMs}
  }
}
