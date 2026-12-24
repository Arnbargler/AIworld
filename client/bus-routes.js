// Shared static route compiler. Routes follow the real directed traffic lanes,
// not a second traffic network. All bus footprint checks happen at generation
// or while editing; the live driver follows the compiled cycle.
import { lanePose,pavedCarPose,busPose } from './traffic-network.js'
import { busDoorAlong } from './vehicle-footprint.js'

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const fail=message=>{throw new RangeError(message)}
export const maxBusRoutes=100,maxBusWaypoints=200
export function busNetwork(graph){
  const safe=(lane,path)=>{
    const n=Math.max(1,Math.ceil(path.length/.10))
    for(let i=0;i<=n;i++)
      if(!pavedCarPose(graph,lane.village,busPose(lanePose(path,path.length*i/n))))return false
    return true
  }
  const lanes=graph.lanes,valid=lanes.map(l=>l.turns.length>0&&safe(l,l))
  const edges=lanes.map(l=>valid[l.id]?l.turns.filter(t=>valid[t.to]&&safe(l,t)):[])
  // Strongly connected components (iterative Kosaraju). Only lanes with
  // a genuine return path can support a permanent loop.
  const seen=new Set(),order=[],reverse=lanes.map(()=>[])
  for(const l of lanes)for(const t of edges[l.id])reverse[t.to].push(l.id)
  for(const l of lanes){
    if(seen.has(l.id)||!edges[l.id].length)continue
    const stack=[[l.id,0]];seen.add(l.id)
    while(stack.length){
      const top=stack.at(-1),next=edges[top[0]][top[1]++]
      if(!next){order.push(top[0]);stack.pop();continue}
      if(!seen.has(next.to)){seen.add(next.to);stack.push([next.to,0])}
    }
  }
  const component=new Map(),singletons=[];let id=0
  for(const first of order.reverse()){
    if(component.has(first))continue
    const stack=[first],members=[];component.set(first,id)
    while(stack.length){
      const n=stack.pop();members.push(n)
      for(const from of reverse[n])if(!component.has(from)){component.set(from,id);stack.push(from)}
    }
    if(members.length===1&&!edges[first].some(t=>t.to===first))singletons.push(first)
    id++
  }
  for(const first of singletons)component.delete(first)
  return {graph,edges,component}
}

function project(l,p){
  const [x,z]=l.points[0],s=Math.max(0,Math.min(l.length,(p.x-x)*l.d[0]+(p.z-z)*l.d[1]))
  return {lane:l.id,s,...lanePose(l,s)}
}
export function snapBusWaypoint(net,p,radius=6){
  let best
  for(const l of net.graph.lanes){
    if(!net.component.has(l.id))continue
    const q=project(l,p),d=distance(q,p)
    if(d<=radius&&(!best||d<best.distance))best={...q,distance:d}
  }
  return best
}

// Put the single front-right door at the stop's sidewalk boarding point.
// Do not dock in a connector or stop across an intersection.
export function busDocks(net,stops){
  const docks=[]
  for(const stop of stops){
    const p=stop.boarding
    if(!p)continue
    let best
    for(const l of net.graph.lanes){
      if(l.village!==(stop.village??0)||!net.component.has(l.id))continue
      const nx=-l.d[1],nz=l.d[0]
      // The boarding point faces the road; the vehicle door faces it.
      if(nx*Math.sin(p.yaw)+nz*Math.cos(p.yaw)>-.94)continue
      const target={x:p.x-l.d[0]*busDoorAlong,z:p.z-l.d[1]*busDoorAlong}
      const raw=project(l,target)
      const junction=net.graph.junctionPoints.some(n=>n.id===l.to)
      const approach=net.graph.junctionPoints.some(n=>n.id===l.from)
      const min=approach?3:.05,max=l.length-(junction?4:.05)
      if(max<min)continue
      const s=Math.max(min,Math.min(max,raw.s)),q={lane:l.id,s,...lanePose(l,s)}
      const side=(p.x-q.x)*nx+(p.z-q.z)*nz
      const forward=(p.x-q.x)*l.d[0]+(p.z-q.z)*l.d[1]
      if(Math.abs(side-2.25)>.35||Math.abs(forward-busDoorAlong)>8)continue
      // The lane's trimmed ends keep its validated footprint on asphalt.
      // At actual junctions the bus must also leave the crosswalk clear.
      const error=Math.abs(side-2.25)+Math.abs(forward-busDoorAlong)
      if(!best||error<best.error)best={...q,stop:stop.id,error}
    }
    if(best)docks.push(best)
  }
  return docks
}

// Dijkstra with a binary heap, bounded to a connected component. Excludes
// the starting lane from the returned path; a same-lane leg can request a
// genuine cycle rather than a zero-distance trip.
function leg(net,from,to,cycle=false){
  if(!net.component.has(from)||net.component.get(from)!==net.component.get(to))return null
  if(from===to&&!cycle)return []
  const costs=new Map(),prev=new Map(),heap=[]
  const push=(id,cost,parent)=>{
    if(cost>=(costs.get(id)??Infinity))return
    costs.set(id,cost);prev.set(id,parent)
    let i=heap.length;heap.push({id,cost})
    while(i){const p=(i-1)>>1;if(heap[p].cost<=cost)break;heap[i]=heap[p];i=p}
    heap[i]={id,cost}
  }
  const pop=()=>{
    const first=heap[0],last=heap.pop();if(heap.length){
      let i=0
      while(i*2+1<heap.length){
        let c=i*2+1;if(c+1<heap.length&&heap[c+1].cost<heap[c].cost)c++
        if(heap[c].cost>=last.cost)break
        heap[i]=heap[c];i=c
      }
      heap[i]=last
    }return first
  }
  const component=net.component.get(from)
  const expand=(id,cost,parent)=>{
    for(const t of net.edges[id])if(net.component.get(t.to)===component)
      push(t.to,cost+t.length+net.graph.lanes[t.to].length,parent)
  }
  expand(from,0,null)
  while(heap.length){
    const q=pop();if(costs.get(q.id)!==q.cost)continue
    if(q.id===to){
      const path=[];let n=to
      while(n!=null){path.push(n);n=prev.get(n)}
      return path.reverse()
    }
    expand(q.id,q.cost,q.id)
  }
  return null
}
function cycle(net,anchors){
  const path=[anchors[0]]
  for(let i=1;i<=anchors.length;i++){
    const to=anchors[i%anchors.length],from=path.at(-1)
    const next=leg(net,from,to,i===anchors.length&&path.length===1)
    if(!next)fail('Bus route has no pavement-safe connection. Try a wider bend or another street.')
    path.push(...next)
  }
  if(path.at(-1)!==path[0]||path.length<2)fail('Bus route needs a closed driving loop.')
  path.pop()
  return path
}
function route(net,id,lanes,docks){
  const assigned=new Set(),stops=[]
  let length=0
  for(const [index,lane] of lanes.entries()){
    const l=net.graph.lanes[lane],t=net.edges[lane].find(t=>t.to===lanes[(index+1)%lanes.length])
    if(!t)fail('Bus route contains an invalid turn.')
    for(const d of docks.filter(d=>d.lane===lane).sort((a,b)=>a.s-b.s)){
      if(assigned.has(d.stop))continue
      assigned.add(d.stop);stops.push({index,s:d.s,stop:d.stop,offset:length+d.s})
    }
    length+=l.length+t.length
  }
  if(!stops.length)fail('Bus route must pass a bus stop on its curbside lane.')
  return {id,lanes,stops,length,requested:stops.length*2}
}
export function busRouteLanes(net,design){
  if(!Array.isArray(design.points)||!design.points.length||design.points.length>maxBusWaypoints)fail('Invalid bus route waypoints.')
  const anchors=design.points.map(p=>{
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.z))fail('Invalid bus route point.')
    const q=snapBusWaypoint(net,p,1.25)
    if(!q)fail('Bus route waypoint no longer lies on a usable lane.')
    return q.lane
  })
  return cycle(net,anchors)
}
export function compileBusRoute(net,design,docks){
  return route(net,design.id,busRouteLanes(net,design),docks)
}
export function routePoints(net,route){
  return route.lanes.flatMap((id,i)=>{
    const lane=net.graph.lanes[id],turn=net.edges[id].find(t=>t.to===route.lanes[(i+1)%route.lanes.length])
    return [...lane.points,...turn.points]
  })
}
export function prepareBusService(graph,world){
  const stops=world.busStops??[]
  if(!stops.length)return {requested:0,routes:[],unserved:0}
  const net=busNetwork(graph),docks=busDocks(net,stops),routes=[],assigned=new Set()
  for(const [village,site] of world.villages.entries()){
    const local=docks.filter(d=>graph.lanes[d.lane].village===village)
    if(site.busRoutes?.length){
      for(const design of site.busRoutes){
        const r=compileBusRoute(net,design,local)
        // A stop is served by the first authored route using its lane.
        r.stops=r.stops.filter(d=>!assigned.has(d.stop))
        if(!r.stops.length)continue
        r.requested=r.stops.length*2;r.stops.forEach(d=>assigned.add(d.stop));routes.push(r)
      }
    }else{
      const groups=new Map()
      for(const dock of local){
        const c=net.component.get(dock.lane)
        if(!groups.has(c))groups.set(c,[])
        groups.get(c).push(dock)
      }
      for(const [id,docks] of groups){
        const left=[...docks],ordered=[left.shift()]
        while(left.length){
          left.sort((a,b)=>distance(a,ordered.at(-1))-distance(b,ordered.at(-1))||a.lane-b.lane)
          ordered.push(left.shift())
        }
        const r=route(net,'auto-'+village+'-'+id,cycle(net,ordered.map(d=>d.lane)),docks)
        r.stops.forEach(d=>assigned.add(d.stop));routes.push(r)
      }
    }
  }
  return {requested:stops.length*2,routes,unserved:stops.length-assigned.size}
}
