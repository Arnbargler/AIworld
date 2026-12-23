// Phase 1: one non-boardable autonomous test car. No resident schedule,
// physics engine, per-tick route search, parking, or watchdog.
import { carLength,carWidth,lanePose,trafficPreview } from './traffic-network.js'

export const trafficHz=20
const dt=1/trafficHz,cruise=7,turnSpeed=3.4,brake=4
const forward=(yaw)=>[-Math.sin(yaw),-Math.cos(yaw)]

function gap(car,p){
  if(!car||Math.abs(car.y-p.y)>1.5)return Infinity
  const [dx,dz]=forward(car.yaw),x=p.x-car.x,z=p.z-car.z
  return Math.max(Math.abs(x*dx+z*dz)-carLength/2,Math.abs(-x*dz+z*dx)-carWidth/2)
}
export function carContains(car,p,pad=.3){return gap(car,p)<=pad}

export class Traffic {
  constructor(graph){
    this.graph=graph
    this.ticks=0;this.steps=0;this.ms=0;this.peakMs=0
    this.travelled=0;this.turns=0;this.yieldSeconds=0;this.visits=new Map()
    if(graph?.start==null)return
    this.lane=graph.lanes[graph.start]
    this.distance=this.lane.length/2
    this.chooseTurn()
    this.car={id:2,type:'car',y:this.lane.y,...lanePose(this.lane,this.distance),yaw:0,
      grounded:true,pilot:null,passenger:null,speed:0,braking:false}
    this.publish()
  }

  chooseTurn(){
    // Prefer the least-used actual outgoing lane. This is deterministic,
    // keeps the car exploring, and never selects an unvalidated transition.
    this.next=this.preferred(this.lane,id=>this.visits.get(id)??0)
    this.visits.set(this.lane.id,(this.visits.get(this.lane.id)??0)+1)
  }
  preferred(lane,count){return lane.turns.reduce((a,b)=>count(b.to)<count(a.to)?b:a)}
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

  advance(members,nearby,pets,aircraft,profile=false){
    if(!this.car||!members.size||++this.ticks<120/trafficHz)return
    this.ticks=0
    const start=profile?performance.now():0
    this.step(members,nearby,pets,aircraft)
    this.steps++
    if(profile){const elapsed=performance.now()-start;this.ms+=elapsed;this.samples=(this.samples??0)+1;this.peakMs=Math.max(this.peakMs,elapsed)}
  }

  step(members,nearby,pets,aircraft){
    const car=this.car
    const range=car.speed**2/(2*brake)+carLength+3
    // Reuse the existing spatial grid; there is no extra resident scan.
    const obstacles=(nearby?.query({p:car},range,1.5)??[]).map(a=>a.p)
    for(const group of [members,pets])for(const actor of group?.values()??[]){
      const p=actor.p
      if(p&&!p.vehicleId&&Math.abs(p.y-car.y)<1.5&&Math.hypot(p.x-car.x,p.z-car.z)<range)obstacles.push(p)
    }
    if(aircraft?.grounded&&Math.hypot(aircraft.x-car.x,aircraft.z-car.z)<range)obstacles.push(aircraft)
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
        return nextGap<=pad&&(clearances[i]<0||nextGap<clearances[i]-.005)
      })){free=s;break}
    }
    const remaining=this.path.length-this.distance
    const desired=this.turning?turnSpeed:Math.min(cruise,Math.sqrt(turnSpeed**2+2*brake*remaining))
    const target=Math.min(desired,Math.sqrt(2*brake*Math.max(0,free-.55)))
    const speed=Math.max(0,Math.min(car.speed+2*dt,Math.max(car.speed-brake*dt,target)))
    // Final swept clearance bound: never advance into a person during
    // the braking interval, even if they suddenly step out.
    let movement=Math.min(speed*dt,Math.max(0,free-.5))
    car.braking=speed<car.speed||movement<speed*dt||Number.isFinite(free)&&speed<.05
    car.speed=movement/dt
    this.yielding=Number.isFinite(free)
    if(this.yielding&&car.speed<.05)this.yieldSeconds+=dt
    this.travelled+=movement
    while(movement>0){
      const step=Math.min(movement,this.path.length-this.distance)
      this.distance+=step;movement-=step
      if(this.distance>=this.path.length-1e-7){
        this.distance=0
        if(this.turning){this.lane=this.graph.lanes[this.next.to];this.turning=false;this.chooseTurn();this.turns++}
        else this.turning=true
      }
    }
    this.publish()
  }
  debugJSON(){return this.previewJSON??=JSON.stringify(trafficPreview(this.graph))}

  stats(){
    const g=this.graph,car=this.car
    return {lanes:g?.lanes.length??0,usable:g?.usable??0,junctions:g?.junctions??0,rejected:g?.rejected??0,
      car:car?{x:car.x,z:car.z,speed:car.speed,lane:this.lane.id,state:this.yielding?'Yielding':this.turning?'Turning':'Cruising'}:null,
      travelled:this.travelled,turns:this.turns,visited:this.visits.size,yieldSeconds:this.yieldSeconds,
      steps:this.steps,hz:trafficHz,avgMs:this.samples?this.ms/this.samples:0,peakMs:this.peakMs}
  }
}
