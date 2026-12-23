// Phase 2: non-boardable autonomous test fleet. No resident schedule,
// physics engine, per-tick route search, parking, or watchdog.
import { carLength,carWidth,lanePose,trafficPreview } from './traffic-network.js'
import { inspectTraffic } from './traffic-inspector.js'
import { trafficRuns } from './traffic-runs.js'
import { carGap as gap,carContains } from './vehicle-footprint.js'

export const trafficHz=20
const dt=1/trafficHz,cruise=7,turnSpeed=3.4,brake=4
export { carContains }

class Driver {
  constructor(graph,id,lane,distance,solo=false){
    this.graph=graph;this.id=id;this.solo=solo
    this.travelled=0;this.turns=0;this.yieldSeconds=0;this.visits=new Map()
    this.lane=lane
    this.distance=distance
    this.waitSince=null;this.wait=0;this.reason=null
    this.chooseTurn()
    this.car={id,type:'car',y:this.lane.y,...lanePose(this.lane,this.distance),yaw:0,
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
  preferred(lane,count){
    // Individual deterministic tie breaks prevent the whole fleet from
    // selecting the same road whenever it first visits an intersection.
    if(this.solo)return lane.turns.reduce((a,b)=>count(b.to)<count(a.to)?b:a)
    const rank=t=>((Math.imul(t.to+1,1103515245)^Math.imul(this.id+1,2654435761))>>>0)
    return lane.turns.reduce((a,b)=>count(b.to)<count(a.to)||count(b.to)===count(a.to)&&rank(b)<rank(a)?b:a)
  }
  get path(){return this.turning?this.next:this.lane}

  // Probe the current path and committed next connector/road, without
  // mutating the route or planning again. Used only at the traffic tick.
  ahead(s){
    let progress=this.distance+s,lane=this.lane,next=this.next,turning=this.turning,p=this.path,virtual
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
        next=this.preferred(lane,count)
        virtual.set(lane.id,(virtual.get(lane.id)??0)+1)
        turning=false;p=lane
      }
    }
    return {...lanePose(p,progress),y:lane.y}
  }
  publish(){Object.assign(this.car,{...lanePose(this.path,this.distance),y:this.lane.y})}

  step(members,nearby,pets,aircraft,traffic){
    const car=this.car
    const range=car.speed**2/(2*brake)+carLength+3
    // Reuse the existing spatial grid; there is no extra resident scan.
    const residents=nearby?.query({p:car},range,1.5)??[]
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
    let free=Infinity
    const horizon=car.speed**2/(2*brake)+1.3
    const clearances=obstacles.map(p=>gap(car,p))
    for(let s=.25;obstacles.length&&s<=horizon+.5;s+=.25){
      const pose=this.ahead(s)
      if(obstacles.some((p,i)=>{
        const nextGap=gap(pose,p),pad=p===aircraft?1.4:.48
        // A pedestrian already beside/behind the car must not pin it in
        // place forever. Permit separation or parallel motion only if the
        // physical body is not being entered; never drive toward them.
        const blocked=nextGap<=pad&&(clearances[i]<0||nextGap<clearances[i]-.005)
        if(blocked&&sources)this.personBlocker=sources[i]
        return blocked
      })){free=s;break}
    }
    const pedestrianFree=free
    const queueFree=this.queueFree??Infinity,junctionFree=this.junctionFree??Infinity
    const vehicleFree=traffic.vehicleClearance(this,horizon)
    const trafficFree=Math.min(queueFree,junctionFree,vehicleFree)
    const remaining=this.path.length-this.distance
    const desired=this.turning?turnSpeed:Math.min(cruise,Math.sqrt(turnSpeed**2+2*brake*remaining))
    const target=Math.min(desired,Math.sqrt(2*brake*Math.max(0,free-.55)),Math.sqrt(2*brake*Math.max(0,trafficFree)))
    const speed=Math.max(0,Math.min(car.speed+2*dt,Math.max(car.speed-brake*dt,target)))
    // Final swept clearance bound: never advance into a person during
    // the braking interval, even if they suddenly step out.
    let movement=Math.min(speed*dt,Math.max(0,free-.5),Math.max(0,trafficFree))
    if(!traffic.solo&&this.turning&&traffic.external(this.lane,this.next)){
      const receiving=traffic.byLane.get(this.next.to).run
      if(!receiving.loop)movement=Math.min(movement,remaining+Math.max(0,receiving.length-Math.min(3.2,receiving.length*.85)))
    }
    movement=traffic.safeMovement(this,movement)
    car.braking=speed<car.speed||movement<speed*dt||Number.isFinite(free)&&speed<.05
    car.speed=movement/dt
    this.yielding=Number.isFinite(pedestrianFree)
    this.reason=car.speed>=.05?null:pedestrianFree-.5<=trafficFree&&Number.isFinite(pedestrianFree)?'pedestrian':
      junctionFree<=queueFree&&junctionFree<=vehicleFree&&Number.isFinite(junctionFree)?this.junctionReason:
      queueFree<=vehicleFree&&Number.isFinite(queueFree)?'following':Number.isFinite(vehicleFree)||speed>.05?'vehicle':null
    if(this.reason){this.wait+=dt;this.maxWait=Math.max(this.maxWait??0,this.wait)}else this.wait=0
    if(this.yielding&&car.speed<.05)this.yieldSeconds+=dt
    this.travelled+=movement
    while(movement>0){
      const step=Math.min(movement,this.path.length-this.distance)
      this.distance+=step;movement-=step
      if(this.distance>=this.path.length-1e-7){
        this.distance=0
        if(this.turning){
          if(traffic.external(this.lane,this.next)){
            this.crossings=(this.crossings??0)+1
            const lock=traffic.locks.get(this.lane.to)
            if(lock?.d===this)lock.clearAt=this.travelled-movement+2.1
          }
          this.lane=this.graph.lanes[this.next.to];this.turning=false;this.chooseTurn();this.turns++;traffic.visited.add(this.lane.id)
        }
        else this.turning=true
      }
    }
    this.publish()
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
export function carsOverlap(a,b,pad=.08){
  if(Math.abs(a.y-b.y)>1.5||Math.abs(a.x-b.x)>4||Math.abs(a.z-b.z)>4)return false
  const ax=-Math.sin(a.yaw),az=-Math.cos(a.yaw),bx=-Math.sin(b.yaw),bz=-Math.cos(b.yaw)
  const x=b.x-a.x,z=b.z-a.z,L=carLength/2,W=carWidth/2
  const dot=Math.abs(ax*bx+az*bz),cross=Math.abs(ax*bz-az*bx)
  return Math.abs(x*ax+z*az)<L+L*dot+W*cross+pad&&
    Math.abs(-x*az+z*ax)<W+L*cross+W*dot+pad&&
    Math.abs(x*bx+z*bz)<L+L*dot+W*cross+pad&&
    Math.abs(-x*bz+z*bx)<W+L*cross+W*dot+pad
}

export class Traffic {
  constructor(graph,count=1){
    this.graph=graph;this.requested=count;this.solo=count===1
    this.ticks=0;this.steps=0;this.ms=0;this.peakMs=0
    this.grid=new CarGrid();this.drivers=[];this.cars=[]
    this.pedestrianDetours=0;this.pedestrianRejoins=0;this.pedestrianRefuges=0
    this.visited=new Set();this.locks=new Map();this.grants=0;this.safetyStops=0;this.probes=0
    const network=trafficRuns(graph);Object.assign(this,network)
    if(!count||graph?.start==null)return
    const spawn=(lane,distance,turn=null)=>{
      const d=new Driver(graph,this.cars.length+2,lane,distance,this.solo)
      if(turn){d.next=turn;d.turning=true;d.publish()}
      if([...this.grid.near(d.car.x,d.car.z,6)].some(c=>carsOverlap(d.car,c,1)))return
      d.cell=this.grid.set(d.car);this.drivers.push(d);this.cars.push(d.car);this.visited.add(d.lane.id)
    }
    if(count===1){const l=graph.lanes[graph.start];spawn(l,l.length/2);return}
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
    for(let round=0;round<Math.max(1,...candidates.map(q=>q.length))&&this.cars.length<count;round++){
      for(const q of candidates){
        if(q[round]){const p=q[round];spawn(p.lane,p.distance,p.turn)}
        if(this.cars.length===count)break
      }
    }
    if(!this.cars.length){const l=graph.lanes[graph.start];spawn(l,l.length/2)}
  }
  get car(){return this.cars[0]}
  get travelled(){return this.drivers.reduce((n,d)=>n+d.travelled,0)}
  get visits(){return this.drivers[0]?.visits??new Map()}
  ahead(s){return this.drivers[0]?.ahead(s)}
  external(l,t){return this.internal.get(l.id)!==t}
  *nearCars(p,range){
    if(!this.cars.length)return
    const r2=range*range
    for(const c of this.grid.near(p.x,p.z,range))
      if(Math.abs(p.y-c.y)<=1.5&&(p.x-c.x)**2+(p.z-c.z)**2<=r2)yield c
  }
  overlaps(x,y,z){
    for(const c of this.grid.near(x,z,2.5))if(carContains(c,{x,y,z}))return true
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
          const gap=b.s-a.s+(i===q.length-1?run.length:0)-carLength-1.2
          const free=Math.max(0,gap)
          if(this.diagnosing&&free<a.d.queueFree)a.d.queueBlocker=b.d.car
          a.d.queueFree=Math.min(a.d.queueFree,free)
        }
      }
    }
    return queues
  }
  junctions(queues){
    const requests=new Map()
    for(const [node,lock] of this.locks){
      if(lock.clearAt!=null&&lock.d.travelled>=lock.clearAt)this.locks.delete(node)
    }
    for(const d of this.drivers){
      if(d.turning&&this.external(d.lane,d.next))continue
      const pos=this.position(d)
      if(pos.run.loop){d.waitSince=null;continue}
      const remaining=pos.run.length-pos.s
      // Stop relative to the whole continuous run, not the final chord.
      // A procedural curve may end in a centimetre-scale road segment;
      // the stop line must still leave room for a turning vehicle.
      const terminal=pos.run.parts.at(-1).lane
      const stopMargin=Math.min(3.2,pos.run.length*.85)
      d.junctionFree=Math.max(0,remaining-stopMargin);d.junctionReason='junction'
      if(remaining>stopMargin+2.4||d.queueFree<Math.max(0,remaining-stopMargin)){d.waitSince=null;continue}
      const node=terminal.to
      if(this.diagnosing)d.approachNode=node
      if(this.locks.get(node)?.d===d){d.junctionFree=Infinity;d.waitSince=null;continue}
      d.waitSince??=this.steps
      const selected=()=>d.lane===terminal?d.next:d.approachLane===terminal.id?d.approachTurn:d.preferred(terminal,id=>d.visits.get(id)??0)
      let exitBlocker
      const available=t=>{
        const target=this.byLane.get(t.to).run
        return !(queues.get(target.id)??[]).some(q=>{
          const blocked=q.d!==d&&q.s<carLength+3.5
          if(blocked&&this.diagnosing)exitBlocker=q.d.car
          return blocked
        })
      }
      let turn=selected()
      if(!available(turn)){
        const preferredBlocker=exitBlocker
        const alternatives=terminal.turns.filter(available)
        if(!alternatives.length){d.junctionReason='downstream';if(this.diagnosing)d.exitBlocker=preferredBlocker;continue}
        turn=d.preferred({...terminal,turns:alternatives},id=>d.visits.get(id)??0)
      }
      if(d.lane===terminal)d.next=turn
      else {d.approachLane=terminal.id;d.approachTurn=turn}
      if(!requests.has(node))requests.set(node,[])
      requests.get(node).push(d)
    }
    for(const [node,list] of requests){
      if(this.locks.has(node))continue
      list.sort((a,b)=>a.waitSince-b.waitSince||a.car.id-b.car.id)
      const d=list[0];this.locks.set(node,{d,clearAt:null})
      d.junctionFree=Infinity;d.waitSince=null;this.grants++
    }
  }
  vehicleClearance(d,horizon){
    const car=d.car,range=horizon+5
    d.nearCars=[...this.grid.near(car.x,car.z,range)].filter(c=>c!==car&&Math.abs(c.y-car.y)<1.5&&Math.hypot(c.x-car.x,c.z-car.z)<range)
    if(!d.nearCars.length)return Infinity
    // Limit previews to the actual permitted approach; an unreserved turn
    // must not brake indefinitely for vehicles on the perpendicular road.
    const end=Math.min(horizon+.5,d.junctionFree+.15,d.queueFree+.5)
    for(let s=.25;s<=end;s+=.25){
      const p=d.ahead(s)
      if(d.nearCars.some(c=>{
        this.probes++;const blocked=carsOverlap(p,c,.18)
        if(blocked&&this.diagnosing)d.vehicleBlocker=c
        return blocked
      }))return Math.max(0,s-.35)
    }
    return Infinity
  }
  safeMovement(d,s){
    if(!s||!d.nearCars.length)return s
    // At 20 Hz the maximum step is 35 cm. Check midpoint and endpoint
    // against live positions, not stale beginning-of-tick poses.
    const safe=distance=>!d.nearCars.some(c=>{
      const blocked=carsOverlap(d.ahead(distance),c,.08)
      if(blocked&&this.diagnosing)d.safetyBlocker=c
      return blocked
    })
    if(safe(s/2)&&safe(s))return s
    this.safetyStops++;return 0
  }
  step(members,nearby,pets,aircraft,diagnose=false){
    this.steps++
    const wasDiagnosing=this.diagnosing
    this.diagnosing=diagnose
    // References are tick-local; never retained as stale blockers.
    if(diagnose||wasDiagnosing)for(const d of this.drivers){
      d.personBlocker=d.queueBlocker=d.vehicleBlocker=d.exitBlocker=d.safetyBlocker=null
      d.approachNode=null
    }
    if(!this.solo){const queues=this.queues();this.junctions(queues)}
    for(const d of this.drivers){
      d.step(members,nearby,pets,aircraft,this)
      d.cell=this.grid.set(d.car,d.cell)
    }
  }
  advance(members,nearby,pets,aircraft,profile=false){
    if(!this.cars.length||!members.size||++this.ticks<120/trafficHz)return
    this.ticks=0
    const start=profile?performance.now():0
    this.step(members,nearby,pets,aircraft,profile)
    if(profile){const elapsed=performance.now()-start;this.ms+=elapsed;this.samples=(this.samples??0)+1;this.peakMs=Math.max(this.peakMs,elapsed)}
  }
  inspector(selected){return inspectTraffic(this,selected)}
  debugJSON(){return this.previewJSON??=JSON.stringify(trafficPreview(this.graph))}
  stats(){
    const g=this.graph,car=this.car,d=this.drivers[0],reasons={}
    let moving=0,speed=0,turns=0,crossings=0,yieldSeconds=0,maxWait=0,longestWait=0
    for(const d of this.drivers){
      moving+=Number(d.car.speed>=.05);speed+=d.car.speed;turns+=d.turns
      crossings+=d.crossings??0;yieldSeconds+=d.yieldSeconds
      maxWait=Math.max(maxWait,d.wait);longestWait=Math.max(longestWait,d.maxWait??0)
      if(d.reason)reasons[d.reason]=(reasons[d.reason]??0)+1
    }
    return {lanes:g?.lanes.length??0,usable:g?.usable??0,junctions:g?.junctions??0,rejected:g?.rejected??0,runs:this.runs.length,
      car:car?{x:car.x,z:car.z,speed:car.speed,lane:d.lane.id,state:d.yielding?'Yielding':d.turning?'Turning':'Cruising'}:null,
      pedestrianDetours:this.pedestrianDetours,pedestrianRejoins:this.pedestrianRejoins,pedestrianRefuges:this.pedestrianRefuges,requested:this.requested,spawned:this.cars.length,moving,stopped:this.cars.length-moving,avgSpeed:speed/Math.max(1,this.cars.length),
      reasons,locks:this.locks.size,grants:this.grants,crossings,maxWait,longestWait,safetyStops:this.safetyStops,probes:this.probes,
      travelled:this.travelled,turns,visited:this.visited.size,yieldSeconds,
      steps:this.steps,hz:trafficHz,avgMs:this.samples?this.ms/this.samples:0,peakMs:this.peakMs}
  }
}
