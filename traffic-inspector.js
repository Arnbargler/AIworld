// Read-only dependency view of the last profiled traffic step. All blocker
// references come from existing queue, reservation or collision decisions.
import { lockMembers } from './traffic-signals.js'
import { steeringState } from './traffic-steering.js'
const round=n=>Math.round(n*10)/10
const pose=p=>({x:round(p.x),y:round(p.y),z:round(p.z)})
const maxChain=12

export function inspectTraffic(traffic,selected){
  if(!traffic.diagnosing)return null
  const drivers=new Map(traffic.drivers.map(d=>[d.id,d]))
  const held=new Map()
  for(const [node,primary] of traffic.locks)for(const lock of lockMembers(primary)){
    if(!held.has(lock.d.id))held.set(lock.d.id,[])
    held.get(lock.d.id).push({node,phase:lock.clearAt==null?'crossing':'rear clearing'})
  }
  function cause(d){
    // A real final swept veto is more specific than the speed-limit reason.
    if(d.reason==='vehicle'&&d.safetyBlocker)return {kind:'car',type:d.safetyBlocker.type,id:d.safetyBlocker.id,via:'safety veto'}
    const car=d.reason==='following'?d.queueBlocker:d.reason==='vehicle'?d.vehicleBlocker:
      d.reason==='downstream'?d.exitBlocker:d.reason==='junction'?traffic.locks.get(d.approachNode)?.d.car:null
    if(car&&car!==d.car)return {kind:'car',type:car.type,id:car.id,via:d.reason}
    if(d.reason==='stop'){
      const witness=traffic.stops.witnesses.get(d.approachNode)
      if(witness){
        const {actor:a,position,state,junction,distance}=witness
        const avoid=a.vehicleAvoidance
        return {kind:'resident',id:a.id??a.record?.id,name:a.record?.name,state,via:'junction closure',
          position:pose(position),junctionPosition:pose(junction),junctionDistance:round(distance),
          waitingForCar:avoid?.waiting?avoid.car?.id:undefined}
      }
    }
    if(d.reason==='pedestrian'&&d.personBlocker){
      const ref=d.personBlocker,a=ref.actor??ref
      const kind=ref.kind??'resident',id=ref.id??a.id
      const avoid=a.vehicleAvoidance
      return {kind,id,name:a.record?.name??(kind==='aircraft'?'Landed gyro':kind==='player'?'Player':undefined),
        state:a.state,waitingForCar:avoid?.waiting?avoid.car?.id:undefined,
        avoidingCar:avoid?.plan?avoid.car?.id:undefined,position:pose(a.p),
        waypoint:avoid?.target?pose(avoid.target):undefined,refuge:avoid?.waiting&&avoid.plan?.points?.length?pose(avoid.plan.points.at(-1)):undefined}
    }
    return null
  }
  function describe(d){
    const run=traffic.byLane.get(d.lane.id)?.run
    const light=traffic.signals.active(d.approachNode),group=traffic.signals.laneGroups.get(run?.parts.at(-1)?.lane.id)
    const signal=light?{stage:light.stage,aspect:light.stage!=='allred'&&group===light.group?light.stage:'red'}:undefined
    return {id:d.id,type:d.car.type,route:d.car.routeId,signal,doorOpen:d.car.doorOpen,wait:round(d.wait),speed:round(d.car.speed*3.6),reason:d.reason,
      position:pose(d.car),lane:d.lane.id,run:run?.id,turning:!!d.turning,
      nextLane:d.next?.to,approachNode:d.approachNode,held:held.get(d.id)??[],blocker:cause(d),
      steering:d.steering?{offset:Math.round(steeringState(d.steering,d.travelled).offset*100)/100,target:d.steering.to}:null}
  }
  function chain(d){
    const nodes=[],seen=new Set()
    let cycle=false,truncated=false
    while(d&&nodes.length<maxChain){
      if(seen.has(d.id)){cycle=true;break}
      seen.add(d.id)
      const node=describe(d);nodes.push(node)
      const b=node.blocker
      if(b?.kind==='car')d=drivers.get(b.id)
      else if(b?.waitingForCar!=null)d=drivers.get(b.waitingForCar)
      else d=null
    }
    if(d&&!cycle){
      if(seen.has(d.id))cycle=true
      else truncated=true
    }
    // In a pedestrian/vehicle cycle the resident's observed wait is shown
    // on its parent node, so the chain never fabricates a car-only cause.
    return {nodes,cycle,truncated}
  }
  const longest=traffic.drivers.filter(d=>d.reason&&d.wait>0)
    .sort((a,b)=>b.wait-a.wait||a.id-b.id).slice(0,5)
  return {steps:traffic.steps,longest:longest.map(chain),selected:drivers.has(selected)?chain(drivers.get(selected)):null}
}
