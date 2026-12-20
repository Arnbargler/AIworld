// Remove surplus streets after lot placement. Work on junction-to-junction
// links rather than individual chords: a curved approach is one road link.
const key=(x,z)=>Math.round(x*1e5)+','+Math.round(z*1e5)
const end=(r,sign)=>key(r.x+sign*r.length/2*Math.cos(r.angle),r.z+sign*r.length/2*Math.sin(r.angle))

export function pruneUnusedRoads(roads,occupiedIndices) {
  const nodes=new Map(),links=[],edges=[]
  function node(id) {
    if(!nodes.has(id))nodes.set(id,{edges:[],links:[]})
    return nodes.get(id)
  }
  for(const [i,r] of roads.entries()) {
    const a=node(end(r,-1)),b=node(end(r,1)),e={a,b,i}
    a.edges.push(e);b.edges.push(e);edges.push(e)
  }
  const visited=new Set()
  function trace(a,e) {
    let b=a,length=0
    const indices=[]
    while(e&&!visited.has(e)) {
      visited.add(e);indices.push(e.i);length+=roads[e.i].length
      b=e.a===b?e.b:e.a
      if(b.edges.length!==2||b===a)break
      e=b.edges.find(next=>!visited.has(next))
    }
    const link={a,b,length,indices}
    a.links.push(link)
    if(a!==b)b.links.push(link)
    links.push(link)
  }
  for(const n of nodes.values())if(n.edges.length!==2)
    for(const e of n.edges)if(!visited.has(e))trace(n,e)
  for(const e of edges)if(!visited.has(e))trace(e.a,e)

  const occupied=new Set(occupiedIndices)
  const served=links.filter(l=>l.indices.some(i=>occupied.has(i)))
  const frontageNodes=new Set(served.flatMap(l=>[l.a,l.b]))
  // Keep access to actual lots, short local connections within developed
  // blocks, and explicitly requested cul-de-sacs (including the whole bulb).
  const kept=new Set(links.filter(l=>l.indices.some(i=>occupied.has(i)||roads[i].culDeSac!==undefined)||
    (frontageNodes.has(l.a)&&frontageNodes.has(l.b))))
  if(!served.length) {
    const main=links.filter(l=>l.indices.some(i=>roads[i].culDeSac===undefined))
    if(main.length)kept.add(main.reduce((a,b)=>a.length>=b.length?a:b))
    else if(!kept.size&&links.length)kept.add(links[0])
  }

  function reachable() {
    const seen=new Set()
    if(kept.size)seen.add(kept.values().next().value.a)
    for(const n of seen)for(const l of n.links)if(kept.has(l))seen.add(l.a===n?l.b:l.a)
    return seen
  }
  // Preserve a real side-street junction at each requested cul-de-sac
  // mouth, rather than turning the bulb into the end of a through street.
  for(const e of edges) {
    const r=roads[e.i]
    if(r.culDeSac===undefined||r.turnaround)continue
    const approaches=e.a.links.filter(l=>l.indices.some(i=>{
      const road=roads[i]
      return road.culDeSac===undefined&&(edges[i].a===e.a||edges[i].b===e.a)&&
        Math.abs(Math.sin(road.angle-r.angle))>.1
    }))
    if(approaches.length&&!approaches.some(l=>kept.has(l)))
      kept.add(approaches.reduce((a,b)=>a.length<=b.length?a:b))
  }
  // Grow a connected backbone by repeatedly finding the least additional
  // road length needed to reach another protected component. All unused
  // branches and loops outside the developed blocks can then be discarded.
  const terminals=new Set([...kept].flatMap(l=>[l.a,l.b]))
  while(kept.size) {
    const seen=reachable()
    if([...terminals].every(n=>seen.has(n)))break
    const distances=new Map([...seen].map(n=>[n,0])),previous=new Map(),done=new Set()
    let target
    while(true) {
      let next,best=Infinity
      for(const [n,d] of distances)if(!done.has(n)&&d<best){next=n;best=d}
      if(!next)break
      if(terminals.has(next)&&!seen.has(next)){target=next;break}
      done.add(next)
      for(const l of next.links) {
        const other=l.a===next?l.b:l.a,d=best+l.length
        if(d<(distances.get(other)??Infinity)) {
          distances.set(other,d);previous.set(other,{from:next,link:l})
        }
      }
    }
    // A malformed or disconnected input must not lose building access.
    if(!target){for(const l of links)kept.add(l);break}
    while(!seen.has(target)) {
      const {from,link}=previous.get(target)
      kept.add(link);target=from
    }
  }
  const indices=new Set([...kept].flatMap(l=>l.indices))
  const streets=new Map()
  for(const [i,r] of roads.entries()) {
    if(!streets.has(r.street))streets.set(r.street,[])
    streets.get(r.street).push(i)
  }
  const remaining=[]
  let streetCount=0
  // If an old street is cut in two, give each independent run its own
  // street ID so paint/lamps do not continue across the missing section.
  for(let chain of streets.values()) {
    const closed=end(roads[chain[0]],-1)===end(roads[chain.at(-1)],1)
    const cut=chain.findIndex(i=>!indices.has(i))
    if(closed&&cut>=0)chain=[...chain.slice(cut+1),...chain.slice(0,cut+1)]
    let street
    for(const [j,i] of chain.entries()) {
      if(!indices.has(i)){street=undefined;continue}
      const r={...roads[i]}
      if(street===undefined)street='city:'+streetCount++
      r.street=street
      if(j>0&&!indices.has(chain[j-1]))delete r.startMiter
      if(j+1<chain.length&&!indices.has(chain[j+1]))delete r.endMiter
      if(closed&&cut>=0&&(j===0||j===chain.length-1)) {
        if(j===0)delete r.startMiter
        if(j===chain.length-1)delete r.endMiter
      }
      remaining.push(r)
    }
  }
  // Reflect only actual retained junctions, not the pre-cleanup network.
  // Endpoints of different streets share the same graph nodes.
  const incident=new Map(),junctions=new Set()
  let crossroads=0
  for(const r of remaining)for(const sign of [-1,1]) {
    const id=end(r,sign)
    if(!incident.has(id))incident.set(id,[])
    incident.get(id).push(r)
  }
  for(const roads of incident.values()) {
    if(roads.length>=3)crossroads++
    for(const [i,a] of roads.entries())for(const b of roads.slice(i+1)) {
      if(a.street===b.street)continue
      const angle=Math.round(Math.acos(Math.min(1,Math.abs(Math.cos(a.angle-b.angle))))*360/Math.PI)/2
      if(angle>0)junctions.add(angle)
    }
  }
  return {roads:remaining,streetCount,junctions:[...junctions].sort((a,b)=>a-b),
    stats:{removedLinks:links.length-kept.size,removedLength:Math.round(links.filter(l=>!kept.has(l)).reduce((n,l)=>n+l.length,0)),
      crossroadsBefore:[...nodes.values()].filter(n=>n.edges.length>=3).length,crossroadsAfter:crossroads}}
}
