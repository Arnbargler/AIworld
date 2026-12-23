// Collapse unambiguous degree-two road chords into continuous directional
// queues. Real intersections and terminal U-turns retain separate connectors.
export function trafficRuns(graph){
  const lanes=graph?.lanes??[],neighbors=new Map(),incoming=new Map(),internal=new Map(),previous=new Map()
  const add=(map,k,v)=>{if(!map.has(k))map.set(k,new Set());map.get(k).add(v)}
  for(const l of lanes){
    add(neighbors,l.from,l.to);add(neighbors,l.to,l.from)
    for(const t of l.turns)add(incoming,t.to,l.id)
  }
  for(const l of lanes){
    const t=l.turns[0]
    if(l.turns.length===1&&neighbors.get(l.to)?.size===2&&incoming.get(t.to)?.size===1){
      internal.set(l.id,t);previous.set(t.to,l.id)
    }
  }
  const runs=[],byLane=new Map()
  function build(first){
    const run={id:runs.length,parts:[],length:0,loop:false};runs.push(run)
    let l=first
    while(l&&!byLane.has(l.id)){
      byLane.set(l.id,{run,offset:run.length})
      run.parts.push({lane:l,offset:run.length});run.length+=l.length
      const t=internal.get(l.id)
      if(!t)break
      run.parts.push({lane:l,turn:t,offset:run.length});run.length+=t.length
      l=lanes[t.to]
    }
    run.loop=!!(l&&byLane.get(l.id)?.offset===0&&l===first&&internal.has(run.parts.at(-1).lane.id)&&run.parts.at(-1).turn)
  }
  for(const l of lanes)if(l.turns.length&&!previous.has(l.id))build(l)
  for(const l of lanes)if(l.turns.length&&!byLane.has(l.id))build(l)
  return {runs,byLane,internal}
}
