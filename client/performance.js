import { gpuTimer } from './gpu-timer.js'

const byId = id=>document.getElementById(id)
const number = n=>Math.round(n).toLocaleString()

export function performancePanel(apply,gl,stream=()=>{},delta=()=>{}) {
  const panel = byId('perf'), toggle = byId('devToggle')
  const canvas = panel.querySelector('canvas'), ctx = canvas.getContext('2d')
  let elapsed = 0, baseline, latest, samples = [], world, info, shadows = '2048'
  const history = []
  const options = {lod:false,chunks:false,uncapped:false,nav:false,npcBatching:true,npcCulling:true,npcStreaming:true,npcDelta:true,buildingSpatial:false,npcAnimationLod:true,npcNameCulling:true}
  function resetSamples() {
    options.gpu?.reset()
    options.gpu = panel.hidden ? null : gpuTimer(gl)
    byId('gpuRate').textContent = 'GPU · Sampling…'
    samples = []
    elapsed = 0
    latest = null
    byId('baseline').disabled = true
  }
  gl.canvas.addEventListener('webglcontextrestored',resetSamples)
  toggle.onclick = ()=>{
    panel.hidden = !panel.hidden
    byId('graphics').open = false
    byId('devShadows').checked = shadow.value!=='0'
    resetSamples()
  }
  byId('closePerf').onclick = toggle.onclick
  byId('graphics').addEventListener('toggle',()=>{ if (byId('graphics').open && !panel.hidden) { panel.hidden = true; resetSamples() } })
  const shadow = byId('shadows')
  byId('devShadows').onchange = event=>{
    if (shadow.value!=='0') shadows = shadow.value
    shadow.value = event.target.checked ? shadows : '0'
    shadow.dispatchEvent(new Event('input',{bubbles:true}))
    resetSamples()
  }
  for (const key of ['lod','chunks','uncapped','nav','npcBatching','npcCulling','npcStreaming','npcDelta','buildingSpatial','npcAnimationLod','npcNameCulling']) byId(key).onchange = event=>{
    options[key] = event.target.checked
    if(key==='npcStreaming') stream(options[key])
    if(key==='npcDelta') delta(options[key])
    resetSamples()
  }
  byId('extraTrees').onchange = event=>{
    apply(Number(event.target.value))
    resetSamples()
  }
  byId('baseline').onclick = ()=>{ baseline = latest }
  return {
    options,
    toggle:()=>toggle.click(),
    enter(w) {
      world = w
      toggle.hidden = false
      history.length = 0
      byId('comparison').textContent = ''
      byId('extraTrees').value = '0'
      resetSamples()
    },
    offline() { panel.hidden = toggle.hidden = true; resetSamples() },
    snapshot(s) { info = s },
    frame(ms,renderer,view,traffic) {
      if (panel.hidden || ms<=0 || !info) return
      history.push(ms)
      if (history.length>150) history.shift()
      elapsed += ms
      samples.push(ms)
      if (elapsed<1000) return
      const avg = elapsed/samples.length
      samples.sort((a,b)=>a-b)
      const p95 = samples[Math.ceil(samples.length*.95)-1]
      const stats = view.stats()
      const {triangles,calls} = renderer.info.render
      latest = {avg,triangles,calls,spacing:world.config.spacing}
      byId('baseline').disabled = false
      byId('devShadows').checked = shadow.value!=='0'
      byId('rate').textContent = number(1000/avg)+(options.uncapped?' render FPS · ':' FPS · ')+avg.toFixed(1)+' ms avg · '+p95.toFixed(1)+' ms p95'
      byId('gpuRate').textContent = 'GPU · '+options.gpu.read()
      byId('stats').innerHTML = [
        ['Triangles / calls',number(triangles)+' / '+number(calls)],
        ['Meshes / instances¹',number(stats.meshes)+' / '+number(stats.instances)],
        ['Building tris / batches¹',number(stats.buildings?.triangles??0)+' / '+(stats.buildings?.visible??0)+' of '+(stats.buildings?.batches??0)],
        ['NPC streamed / active',(info.npcs?.length??0)+' / '+(info.npcSummary?.total??info.npcs?.length??0)],
        ['NPC stream radius',info.npcStream?.enabled?info.npcStream.radius+' m · +20 m buffer':'Unlimited'],
        ['NPC wire records',info.npcWire?.delta&&!info.npcWire.keyframe?info.npcWire.records+' changed · '+info.npcWire.removed+' left':(info.npcWire?.records??0)+' full'],
        ['NPC visible / offscreen / occluded',stats.npcCounts.visible+' / '+stats.npcCounts.offscreen+' / '+stats.npcCounts.occluded],
        ['NPC pose updates / reused',stats.npcCounts.updated+' / '+stats.npcCounts.reused],
        ['NPC tags shown / textures',stats.npcCounts.tagsVisible+' / '+stats.npcCounts.tagTextures],
        ['Geometry buffers',(stats.bytes/1048576).toFixed(1)+' MiB'],
        ['Textures / shadow est.',renderer.info.memory.textures+' / '+stats.shadow+' MiB'],
        ['Players / vehicles',info.players.length+' / '+info.vehicles.length],
        ['Simulation step',(info.stepMs??0).toFixed(3)+' ms'],
        ['Server step peak (10 s)',info.serverTiming?info.serverTiming.stepPeakMs.toFixed(2)+' ms':'—'],
        ['Server update peak (10 s / map)',info.serverTiming?info.serverTiming.updatePeakMs.toFixed(2)+' / '+info.serverTiming.mapPeakMs.toFixed(2)+' ms':'—'],
        ['Server update gap peak (10 s)',info.serverTiming?info.serverTiming.gapPeakMs.toFixed(2)+' ms':'—'],
        ['Island generation',info.generation?.state==='building'?(info.generation.elapsedMs/1000).toFixed(1)+' s · working':
          info.generation?.state==='ready'?(info.generation.elapsedMs/1000).toFixed(2)+' s total':info.generation?.state??'—'],
        ['Gen worker / install',info.generation?.state==='ready'?(info.generation.workerMs/1000).toFixed(2)+' s / '+info.generation.installMs.toFixed(1)+' ms':'—'],
        ['Path worker',info.pathfinding?info.pathfinding.state+' · '+info.pathfinding.running+' running / '+info.pathfinding.queued+' queued':'—'],
        ['Routes done / no path / errors',info.pathfinding?info.pathfinding.completed+' / '+info.pathfinding.noRoute+' / '+info.pathfinding.failed:'—'],
        ['Route worker last / peak',info.pathfinding?info.pathfinding.lastMs.toFixed(1)+' / '+info.pathfinding.peakMs.toFixed(1)+' ms':'—'],
        ['WS ↓ / ↑ KiB/s',traffic.down.toFixed(1)+' / '+traffic.up.toFixed(1)],
        ['Grid / pixels',world.config.spacing+' m · '+renderer.domElement.width+' × '+renderer.domElement.height]
      ].map(([label,value])=>'<div>'+label+'<span>'+value+'</span></div>').join('')
      if (baseline) byId('comparison').textContent = 'Base ('+baseline.spacing+' m) '+baseline.avg.toFixed(1)+' ms · '+number(baseline.triangles)+' tris · '+baseline.calls+' calls · Δ '+(avg-baseline.avg).toFixed(1)+' ms'
      ctx.clearRect(0,0,300,54)
      const scale = 54/Math.max(54,...history)
      history.forEach((v,i)=>{
        ctx.fillStyle = v>33.33 ? '#ff9469' : '#96db9d'
        ctx.fillRect(300-2*(history.length-i),54,2,-v*scale)
      })
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,Math.round(54-33.33*scale),300,1)
      byId('comparison').title = 'Lower frame times are faster'
      elapsed = 0
      samples = []
    }
  }
}
