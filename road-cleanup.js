// Remove surplus streets after lot placement. Work on junction-to-junction
// links rather than individual chords: a curved approach is one road link.
import { roadWidth,sidewalkWidth } from './client/settings.js'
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
    for(const i of indices)edges[i].link=link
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
  const required=new Set(links.filter(l=>l.indices.some(i=>occupied.has(i)||roads[i].culDeSac!==undefined)))
  if(!served.length) {
    const main=links.filter(l=>l.indices.some(i=>roads[i].culDeSac===undefined))
    if(main.length)kept.add(main.reduce((a,b)=>a.length>=b.length?a:b))
    else if(!kept.size&&links.length)kept.add(links[0])
    for(const l of kept)required.add(l)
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
  // A connected spanning backbone is not sufficient for a street plan:
  // its leaves are unwanted dead ends. Restore short *original* road
  // connections, so no new pavement can cross a placed lot or water.
  // A turnaround is a self-loop: count both incidences at its mouth.
  const degree=n=>n.links.reduce((k,l)=>k+(kept.has(l)?(l.a===l.b?2:1):0),0)
  const leaf=n=>degree(n)===1&&n.edges.length>1
  const deadEndsBefore=[...nodes.values()].filter(leaf).length
  function closeEnds() {
    while(true) {
      const leaves=new Set([...nodes.values()].filter(leaf))
      if(!leaves.size)break
      // Join adjacent dead ends first, without creating any extra junctions.
      const direct=links.filter(l=>!kept.has(l)&&leaves.has(l.a)&&leaves.has(l.b))
        .sort((a,b)=>a.length-b.length)[0]
      if(direct){kept.add(direct);continue}
      const source=leaves.values().next().value
      const distances=new Map([[source,0]]),previous=new Map(),done=new Set()
      let nearest,partner
      while(true) {
        let next,best=Infinity
        for(const [n,d] of distances)if(!done.has(n)&&d<best){next=n;best=d}
        if(!next||(nearest&&best>2*distances.get(nearest)))break
        done.add(next)
        if(next!==source&&degree(next)>0) {
          nearest??=next
          if(leaves.has(next)){partner=next;break}
          continue // Rejoin the existing network, not through it.
        }
        for(const l of next.links) {
          if(kept.has(l))continue
          const other=l.a===next?l.b:l.a,d=best+l.length
          if(d<(distances.get(other)??Infinity)) {
            distances.set(other,d);previous.set(other,{from:next,link:l})
          }
        }
      }
      let target=partner??nearest
      if(target) {
        while(target!==source) {
          const {from,link}=previous.get(target)
          kept.add(link);target=from
        }
      } else {
        // A loop may join only this node rather than reach another kept
        // road. Find the shortest original closed excursion through the
        // unused component: a non-tree edge plus its two paths back to
        // the source. Never restore a whole empty subdivision just to give
        // an occupied approach one turnaround.
        let bestCycle,bestLength=Infinity
        for(const l of links) {
          if(kept.has(l)||!done.has(l.a)||!done.has(l.b)||
            previous.get(l.a)?.link===l||previous.get(l.b)?.link===l)continue
          const cycle=new Set([l])
          for(let node of [l.a,l.b])while(node!==source) {
            const step=previous.get(node)
            if(!step)break
            cycle.add(step.link);node=step.from
          }
          const length=[...cycle].reduce((sum,link)=>sum+link.length,0)
          if(length<bestLength){bestCycle=cycle;bestLength=length}
        }
        if(bestCycle)for(const l of bestCycle)kept.add(l)
        // Degenerate inputs: do not loop forever on malformed graphs.
        if(leaf(source)){for(const l of links)kept.add(l);break}
      }
    }
  }
  closeEnds()

  // A pruned T/crossroads can become a two-way bend. The two old flat
  // end caps leave a square of grass in the outside corner. Give the
  // surviving strips a shared miter, exactly as for pre-existing curves.
  // Do not shorten/rotate the centreline: lot entrances depend on it.
  const half=roadWidth/2+sidewalkWidth
  function cornerMiters() {
    const repairs=new Map()
    for(const n of nodes.values()) {
      const pair=n.edges.filter(e=>kept.has(e.link))
      if(pair.length!==2)continue
      if(n.edges.length===2&&roads[pair[0].i].street===roads[pair[1].i].street)continue
      const [a,b]=pair
      const angle=e=>roads[e.i].angle+(e.a===n?0:Math.PI)
      const delta=angle(b)-angle(a)
      const m=Math.sin(delta)/(1-Math.cos(delta))
      if(!Number.isFinite(m)||Math.abs(m)>1.0001)continue
      for(const [e,value] of [[a,m],[b,-m]]) {
        if(!repairs.has(e.i))repairs.set(e.i,{})
        repairs.get(e.i)[e.a===n?'startMiter':'endMiter']={value,node:n}
      }
    }
    return repairs
  }
  let repairs
  while(true) {
    repairs=cornerMiters()
    // The inner edge must remain positive-length, including short curve
    // tangent leads. If a miter cannot fit, retain another original road
    // at that junction instead of emitting an inverted road polygon.
    let restored=false
    for(const [i,fix] of repairs) {
      const r=roads[i]
      const a=fix.startMiter?.value??r.startMiter??0,b=fix.endMiter?.value??r.endMiter??0
      if(r.length-half*Math.abs(b-a)>.01)continue
      const n=(fix.startMiter??fix.endMiter).node
      const extra=n.links.filter(l=>!kept.has(l)).sort((a,b)=>a.length-b.length)[0]
      if(extra){kept.add(extra);restored=true;break}
    }
    if(!restored)break
    closeEnds()
  }
  // Closing leaves can restore a whole empty block or a lollipop of
  // several blocks. Reverse-delete optional links and trim the resulting
  // vacant tails as one transaction. Keep occupied frontages, all real
  // turnarounds, and useful shortcuts between developed parts of the city.
  const beforeTrim=new Set(kept)
  const optional=[...kept].filter(l=>!required.has(l)).sort((a,b)=>b.length-a.length)
  const validMiters=trial=>[...trial].every(([i,fix])=>{
    const r=roads[i],a=fix.startMiter?.value??r.startMiter??0,b=fix.endMiter?.value??r.endMiter??0
    return r.length-half*Math.abs(b-a)>.01
  })
  // Measure utilitarian connections between occupied frontages rather
  // than junctions in empty fields. A vacant cross street always has a
  // longer alternative around the block, even if nobody needs that trip.
  // The endpoints of required links conservatively stand in for building
  // access points; the links and their actual entrances remain unchanged.
  const destinations=[...new Set([...required].flatMap(l=>[l.a,l.b]))]
  function routesFrom(source) {
    const distance=new Map([[source,0]]),previous=new Map(),heap=[]
    function push(item) {
      let i=heap.length;heap.push(item)
      while(i) {
        const p=(i-1)>>1
        if(heap[p][0]<=item[0])break
        heap[i]=heap[p];i=p
      }
      heap[i]=item
    }
    function pop() {
      const first=heap[0],last=heap.pop()
      if(heap.length) {
        let i=0
        while(2*i+1<heap.length) {
          let c=2*i+1
          if(c+1<heap.length&&heap[c+1][0]<heap[c][0])c++
          if(last[0]<=heap[c][0])break
          heap[i]=heap[c];i=c
        }
        heap[i]=last
      }
      return first
    }
    push([0,source])
    while(heap.length) {
      const [d,n]=pop()
      if(d!==distance.get(n))continue
      for(const l of n.links)if(kept.has(l)) {
        const other=l.a===n?l.b:l.a,next=d+l.length
        if(next<(distance.get(other)??Infinity)) {
          distance.set(other,next);previous.set(other,{from:n,link:l})
          push([next,other])
        }
      }
    }
    const used=new Set(),visited=new Set([source])
    for(let n of destinations)while(!visited.has(n)) {
      visited.add(n)
      const step=previous.get(n)
      if(!step)break
      used.add(step.link);n=step.from
    }
    return {distances:destinations.map(n=>distance.get(n)??Infinity),used}
  }
  // Fixed reference distances avoid a series of small deletions silently
  // adding a large detour. Allow at most 20% (with a 30 m minimum and
  // 60 m maximum); this is a generation-only centreline approximation.
  const demand=destinations.map(source=>{
    const routes=routesFrom(source)
    return {source,routes,limits:routes.distances.map(d=>d+Math.min(60,Math.max(30,d*.2)))}
  })
  let demandChecks=0
  function checkDemand(removed) {
    const changed=[],cut=[...removed]
    for(const record of demand) {
      if(!cut.some(l=>record.routes.used.has(l)))continue
      const routes=routesFrom(record.source)
      demandChecks++
      if(routes.distances.some((d,i)=>d>record.limits[i]+.01))return null
      changed.push([record,routes])
    }
    return changed
  }
  function tryRemove(candidates) {
    const removed=new Set(),affected=new Set()
    function remove(l) {
      kept.delete(l);removed.add(l);affected.add(l.a);affected.add(l.b)
    }
    for(const l of candidates)if(kept.has(l))remove(l)
    if(!removed.size)return false
    // A cut can open several streets at once. Trim those empty tails as
    // part of the same transaction, not as permanent dead ends.
    let tails=true,valid=true
    while(tails&&valid) {
      tails=false
      for(const n of affected)if(degree(n)===1) {
        const last=n.links.find(l=>kept.has(l))
        if(required.has(last)) {
          if(n.edges.length>1){valid=false;break}
        } else {remove(last);tails=true}
      }
    }
    if(valid&&kept.size) {
      const anchor=required.values().next().value??kept.values().next().value
      const seen=new Set([anchor.a])
      for(const n of seen)for(const l of n.links)if(kept.has(l))seen.add(l.a===n?l.b:l.a)
      for(const l of kept)if(!seen.has(l.a)) {
        if(required.has(l)){valid=false;break}
        remove(l)
      }
    } else valid=false
    if(valid) {
      const trial=cornerMiters()
      if(validMiters(trial)) {
        const changes=checkDemand(removed)
        if(changes) {
          for(const [record,routes] of changes)record.routes=routes
          repairs=trial;return true
        }
      }
    }
    for(const l of removed)kept.add(l)
    return false
  }
  // Try a whole connected vacant subdivision at once, stopping at
  // actual frontage/turnaround endpoints. It may touch several useful
  // streets; multiple attachments alone do not justify keeping a grid.
  const destinationSet=new Set(destinations)
  function vacantGroups() {
    const seen=new Set(),groups=[]
    for(const first of optional)if(kept.has(first)&&!seen.has(first)) {
      const group=new Set([first])
      for(const l of group)for(const n of [l.a,l.b])if(!destinationSet.has(n))
        for(const next of n.links)if(kept.has(next)&&!required.has(next))group.add(next)
      for(const l of group)seen.add(l)
      if(group.size>1)groups.push([...group])
    }
    return groups.sort((a,b)=>b.length-a.length)
  }
  let trimmed=true
  while(trimmed) {
    trimmed=false
    for(const group of vacantGroups())if(tryRemove(group))trimmed=true
    for(const candidate of optional)if(tryRemove([candidate]))trimmed=true
  }
  const extraTrimmed=[...beforeTrim].filter(l=>!kept.has(l))
  const indices=new Set([...kept].flatMap(l=>l.indices))
  const streets=new Map()
  for(const [i,r] of roads.entries()) {
    if(!streets.has(r.street))streets.set(r.street,[])
    streets.get(r.street).push(i)
  }
  const remaining=[],sourceIndices=[]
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
      for(const [field,{value}] of Object.entries(repairs.get(i)??{}))r[field]=value
      remaining.push(r);sourceIndices.push(i)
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
  return {roads:remaining,sourceIndices,streetCount,junctions:[...junctions].sort((a,b)=>a-b),
    stats:{demandChecks,emptyLoopLinksRemoved:extraTrimmed.length,emptyLoopLengthRemoved:Math.round(extraTrimmed.reduce((n,l)=>n+l.length,0)),removedLinks:links.length-kept.size,removedLength:Math.round(links.filter(l=>!kept.has(l)).reduce((n,l)=>n+l.length,0)),
      crossroadsBefore:[...nodes.values()].filter(n=>n.edges.length>=3).length,crossroadsAfter:crossroads,
      deadEndsReconnected:deadEndsBefore-[...nodes.values()].filter(leaf).length,deadEndsAfter:[...incident.values()].filter(r=>r.length===1).length,
      repairedCorners:new Set([...repairs.values()].flatMap(f=>Object.values(f).map(v=>v.node))).size}}
}

// Cut whole road links at inland obstacles, never individual curve chords.
// Keep the largest connected dry district, so every allocated lot has a
// continuous route to every other lot in this city.
export function dryRoadNetwork(roads,clear) {
  const eligible=roads.map(clear)
  if(eligible.every(Boolean))return roads
  const nodes=new Map(),edges=roads.map((r,i)=>{
    const a=end(r,-1),b=end(r,1),e={i,a,b}
    for(const k of [a,b]) {
      if(!nodes.has(k))nodes.set(k,[])
      nodes.get(k).push(e)
    }
    return e
  })
  const seen=new Set()
  function trace(e,start) {
    const link=[]
    let at=start
    while(e&&!seen.has(e.i)) {
      seen.add(e.i);link.push(e.i)
      at=e.a===at?e.b:e.a
      const adjacent=nodes.get(at)
      if(adjacent.length!==2)break
      e=adjacent.find(next=>!seen.has(next.i))
    }
    if(link.some(i=>!eligible[i]))for(const i of link)eligible[i]=false
  }
  for(const [k,es] of nodes)if(es.length!==2)for(const e of es)trace(e,k)
  for(const e of edges)trace(e,e.a)
  const badBulbs=new Set(roads.filter((r,i)=>!eligible[i]&&r.culDeSac!==undefined).map(r=>r.culDeSac))
  for(const [i,r] of roads.entries())if(badBulbs.has(r.culDeSac))eligible[i]=false
  const visited=new Set()
  let best=[],length=0
  for(const e of edges) {
    if(!eligible[e.i]||visited.has(e.i))continue
    const component=new Set([e.i])
    for(const i of component) {
      visited.add(i)
      for(const k of [edges[i].a,edges[i].b])for(const next of nodes.get(k))
        if(eligible[next.i])component.add(next.i)
    }
    const score=[...component].reduce((sum,i)=>sum+roads[i].length,0)
    if(score>length){best=[...component];length=score}
  }
  return best.sort((a,b)=>a-b).map(i=>roads[i])
}
