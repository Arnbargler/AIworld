import { defaultPedestrianStopRadius,maxPedestrianStopRadius } from './settings.js'
import { minTrafficSpeedLevel,defaultTrafficSpeedLevel,maxTrafficSpeedLevel,trafficCruiseSpeed,validTrafficSpeedLevel } from './traffic-speed.js'
import { trafficInspectorPanel } from './traffic-inspector.js'
import { gpuTimer } from './gpu-timer.js'
import { presetOptimizationKeys,optimizationKeys,selectOptimizations } from './graphics.js'

const byId=id=>document.getElementById(id)
const number=n=>Math.round(n).toLocaleString()
const fmt=(n,digits=2)=>Number.isFinite(n)?n.toFixed(digits):'—'
const pair=values=>values?values.map(n=>fmt(n)).join(' / '):'—'
const row=(label,value)=>'<div>'+label+'<span>'+value+'</span></div>'
const group=title=>'<b>'+title+'</b>'
const rows=items=>items.map(([label,value])=>row(label,value)).join('')
const frameKeys=['total','interpolate','npcSync','npcPose','buildingCull','submit','other']
function bucket(keys) {return Object.fromEntries(keys.map(k=>[k,{sum:0,peak:0}]))}
function record(values,target) {
  for(const [key,b] of Object.entries(target)) {
    const n=Math.max(0,values[key]??0)
    b.sum+=n;b.peak=Math.max(b.peak,n)
  }
}
const read=(target,key,count)=>count?[target[key].sum/count,target[key].peak]:null

// Busy time and attempted/completed search rates use deltas of cumulative
// worker counters, not one instantaneous running/idle observation.
export function workerRates(previous,current) {
  if(!previous||!current||!(current.ageMs>previous.ageMs)||current.busyMs<previous.busyMs||
    current.requests<previous.requests||current.searches<previous.searches)return null
  const ms=current.ageMs-previous.ageMs
  return {busy:Math.max(0,Math.min(100,(current.busyMs-previous.busyMs)/ms*100)),
    requests:(current.requests-previous.requests)*1000/ms,searches:(current.searches-previous.searches)*1000/ms,
    searchAvg:current.searches===previous.searches?null:(current.searchMs-previous.searchMs)/(current.searches-previous.searches)}
}

// Attribute completed search elapsed time to route kinds, using the same
// elapsed window as the aggregate worker rate. A long ongoing job is
// separately identified by the last/peak search labels.
const kindLabels={leisureTrip:'Leisure',inspectionTour:'Inspection / chores',furnitureMove:'Furniture moves',residentTrip:'Admission',
  buildingTransfer:'Ward transfer',commandTrip:'Commands',unhousedTrip:'Unhoused trips',unhousedWander:'Unhoused wandering',unhousedReposition:'Unhoused short walks',
  petTrip:'Pets',outdoor:'Outdoor',local:'Local',recoverRoute:'Route recovery'}
export function workerBreakdown(previous,current) {
  if(!workerRates(previous,current))return []
  const elapsed=(current.ageMs-previous.ageMs)/1000
  return Object.entries(current.kinds??{}).map(([kind,counts])=>{
    const old=previous.kinds?.[kind]??{}
    return {kind,label:kindLabels[kind]??'Other',searches:(counts.searches-(old.searches??0))/elapsed,
      ms:counts.ms-(old.ms??0),rejected:(counts.rejected-(old.rejected??0))/elapsed,
      noRoute:counts.noRoute-(old.noRoute??0)}
  }).filter(k=>k.ms>0||k.searches>0||k.rejected>0).sort((a,b)=>b.ms-a.ms||b.rejected-a.rejected)
}

// Inference duty is HTTP time in flight, not accelerator utilization.
export function inferenceRates(previous,current) {
  if(!previous||!current||current.ageMs<=previous.ageMs||current.requests<previous.requests)return null
  const ms=current.ageMs-previous.ageMs
  return {busy:Math.min(100,Math.max(0,(current.busyMs-previous.busyMs)*100/ms)),
    tokens:(current.outputTokens-previous.outputTokens)*1000/ms}
}

// Read the already rendered DOM, not the viewport or a screenshot. This
// includes every off-screen metric even when the B panel is scrolled.
export function performanceReport(get,context) {
  const lines=['AIworld — Performance B export','Last panel refresh: '+context.capturedAt,
    'Island: '+context.seed+' · revision '+context.revision,'World seconds: '+context.worldTime,
    '', 'Simulation settings']
  for(const [key,value] of Object.entries(context.settings??{}))lines.push(key+': '+value)
  lines.push('', 'Summary')
  for(const [name,id] of [['Browser','rate'],['GPU','gpuRate'],['Server','serverRate'],['Residents','populationRate']])
    lines.push(name+': '+get(id).textContent)
  if(get('comparison').textContent)lines.push(get('comparison').textContent)
  lines.push('', 'Traffic inspector (latest available sample)')
  for(const id of ['traffic-waiters','traffic-detail']) {
    const el=get(id)
    if(el.hidden)continue
    if(el.children.length)for(const child of el.children) {
      if(child.tagName!=='BUTTON'||id==='traffic-waiters')lines.push(child.textContent)
    }
    else if(el.textContent)lines.push(el.textContent)
  }
  for(const [title,id] of [['Server simulation','serverStats'],['Routes & network','workerStats'],['Browser CPU & scene','clientStats']]) {
    lines.push('', '=== '+title+' ===')
    for(const child of get(id).children) {
      const value=child.querySelector('span')
      if(value)lines.push(child.firstChild.textContent.trim()+': '+value.textContent)
      else lines.push('',child.textContent)
    }
  }
  lines.push('', 'Timing notes: 1 s windows; rotating 1 in 8 physics ticks; avg / peak in ms; decision rows are subsets of NPC routine/controller. Worker busy is time in flight; GPU time is separate.')
  if(context.serverProfile)lines.push('', 'Raw server profile (same displayed sample)',JSON.stringify(context.serverProfile,null,2))
  if(context.trafficWorkload)lines.push('', 'Raw recent traffic workload (same displayed sample)',JSON.stringify(context.trafficWorkload,null,2))
  return lines.join('\n')+'\n'
}

export function performancePanel(apply,gl,stream=()=>{},delta=()=>{},profileServer=()=>{},setNpcHz=()=>{},inspectTraffic=()=>{},showTrafficMap=()=>{},locateResident=()=>false,setStopRadius=()=>{},setRestingEvents=()=>{},setTrafficSpeed=()=>{},setTrafficRule=()=>{},setSignalTiming=()=>{},setSeparatedDecisions=()=>{},setSnapshotWorker=()=>{}) {
  const panel=byId('perf'),toggle=byId('devToggle'),settingsPanel=byId('settings-panel'),settingsToggle=byId('settingsToggle')
  const canvas=panel.querySelector('canvas'),ctx=canvas.getContext('2d')
  let elapsed=0,baseline,latest,samples=[],world,info,serverProfile,previousPath,previousAi,refreshCost
  let frameRows=bucket(frameKeys),messageRows=bucket(['decode','apply']),npcMessageRows=bucket(['occupancy','tracks']),frames=0,messages=0,npcMessages=0
  const history=[]
  const options={lod:false,chunks:false,uncapped:false,nav:false,npcBatching:true,npcDetail:true,npcCulling:true,npcInterpolationLod:true,hideNpcModels:false,npcStreaming:true,npcDelta:true,buildingSpatial:false,buildingComponents:false,staticMatrices:false,npcVisibilityCache:false,npcDistantInterpolation:false,dirtyGpuBuffers:false,staticTraversal:false,opaqueSortCache:false,sleepingNpcCache:false,buildingMixed:false,buildingInterior:false,buildingGeometryLod:false,npcGeometryLod:false,terrainGeometryLod:false,npcAnimationLod:true,npcNameCulling:true}
  const carInspector=trafficInspectorPanel({onSelect:id=>{
    options.trafficSelected=id
    if(world&&!panel.hidden)inspectTraffic(id,world.revision)
  },onMap:()=>{showTrafficMap();if(!panel.hidden)togglePanel()},
    onLocateResident:id=>{if(locateResident(id)&&!panel.hidden)togglePanel()}})
  for(const key of presetOptimizationKeys)if(typeof byId(key).checked==='boolean')options[key]=byId(key).checked
  function clearWindow() {
    samples=[];elapsed=0;frames=0;messages=0;npcMessages=0
    frameRows=bucket(frameKeys);messageRows=bucket(['decode','apply']);npcMessageRows=bucket(['occupancy','tracks'])
  }
  function resetSamples() {
    options.gpu?.reset()
    options.gpu=panel.hidden?null:gpuTimer(gl)
    options.frameProfile=null
    byId('gpuRate').textContent='Sampling…'
    clearWindow()
    latest=null
    byId('baseline').disabled=true
    byId('exportPerf').disabled=true
  }
  function toggleSettings() {
    settingsPanel.hidden=!settingsPanel.hidden
    settingsToggle.setAttribute('aria-expanded',String(!settingsPanel.hidden))
    // Settings require a cursor; opening them releases mouse capture without
    // closing the stats panel or resetting the profiling window.
    if(!settingsPanel.hidden&&document.pointerLockElement)document.exitPointerLock?.()
  }
  function togglePanel() {
    panel.hidden=!panel.hidden
    toggle.setAttribute('aria-expanded',String(!panel.hidden))
    serverProfile=null;previousPath=null;previousAi=null
    byId('rate').textContent='Sampling…'
    byId('serverRate').textContent='Sampling…'
    byId('populationRate').textContent='—'
    for(const id of ['serverStats','workerStats','clientStats'])byId(id).textContent='Sampling…'
    resetSamples()
    profileServer(!panel.hidden)
    if(!panel.hidden){
      carInspector.reset(false)
      if(options.trafficSelected!=null&&world)inspectTraffic(options.trafficSelected,world.revision)
    }
  }
  gl.canvas.addEventListener('webglcontextrestored',resetSamples)
  toggle.onclick=togglePanel
  byId('closePerf').onclick=togglePanel
  settingsToggle.onclick=toggleSettings
  byId('closeSettings').onclick=toggleSettings
  byId('graphics').addEventListener('graphicschange',resetSamples)
  let bulkChange=false
  for(const key of [...optimizationKeys,'uncapped','nav','trafficNav','npcDetail','hideNpcModels'])byId(key).onchange=event=>{
    options[key]=event.target.checked
    if(key==='npcStreaming')stream(options[key])
    if(key==='npcDelta')delta(options[key])
    if(!bulkChange)resetSamples()
  }
  function bulkOptimizations(enabled) {
    bulkChange=true
    try {selectOptimizations(byId,enabled)}
    finally {bulkChange=false;resetSamples()}
  }
  byId('optimizations-all').onclick=()=>bulkOptimizations(true)
  byId('optimizations-none').onclick=()=>bulkOptimizations(false)
  byId('npcHz').onchange=event=>{
    if(!event.target.disabled)setNpcHz(Number(event.target.value))
  }
  byId('restingNpcEvents').onchange=event=>{
    if(!event.target.disabled)setRestingEvents(event.target.checked)
  }
  byId('separatedNpcDecisions').onchange=event=>{
    if(!event.target.disabled)setSeparatedDecisions(event.target.checked)
  }
  byId('snapshotWorkerEnabled').onchange=event=>{
    if(!event.target.disabled)setSnapshotWorker(event.target.checked)
  }
  const radiusInput=byId('pedestrianStopRadius'),radiusLabel=byId('pedestrianStopRadiusValue')
  radiusInput.max=String(maxPedestrianStopRadius)
  const showRadius=value=>{radiusLabel.textContent=Number(value)?value+' m':'Off'}
  let editingRadius=false,pendingRadius=null
  radiusInput.oninput=()=>{editingRadius=true;showRadius(radiusInput.value)}
  radiusInput.onchange=()=>{
    editingRadius=false
    if(!radiusInput.disabled){
      pendingRadius=Number(radiusInput.value)
      if(setStopRadius(pendingRadius)===false){
        pendingRadius=null;radiusInput.value=String(info?.pedestrianStopRadius??defaultPedestrianStopRadius)
        showRadius(radiusInput.value)
      }
    }
  }
  radiusInput.onblur=()=>{editingRadius=false}
  const speedSliders=['car','bus'].map(vehicle=>{
    const field=vehicle+'SpeedLevel',input=byId(field),label=byId(field+'Value')
    input.min=String(minTrafficSpeedLevel);input.max=String(maxTrafficSpeedLevel)
    let editing=false,pending=null
    const show=level=>{
      if(label.textContent!==String(level)||!label.title){
        label.textContent=String(level)
        label.title=(trafficCruiseSpeed(vehicle,Number(level))*3.6).toFixed(1)+' km/h cruise target'
      }
    }
    const reset=()=>{editing=false;pending=null}
    const update=(s,host)=>{
      const level=s?.[field]
      input.disabled=!host||!validTrafficSpeedLevel(level)
      if(input.disabled)reset()
      else if(level===pending)pending=null
      if(!editing&&pending===null){
        const value=String(validTrafficSpeedLevel(level)?level:defaultTrafficSpeedLevel)
        if(input.value!==value)input.value=value
        show(value)
      }
    }
    input.oninput=()=>{if(!input.disabled){editing=true;show(input.value)}}
    input.onchange=()=>{
      editing=false
      if(input.disabled)return
      pending=Number(input.value)
      if(!validTrafficSpeedLevel(pending)||setTrafficSpeed(vehicle,pending)===false){
        reset();update(info,true)
      }
    }
    input.onblur=()=>{editing=false}
    return {reset,update}
  })
  const trafficRules=['safeTurnBypass','crossingPriority','trafficLightsEnabled','lightweightStoppedVehicles'].map(rule=>{
    const input=byId(rule)
    let pending=null
    const reset=()=>{pending=null}
    const update=(s,host)=>{
      const enabled=s?.[rule]
      input.disabled=!host||typeof enabled!=='boolean'
      if(input.disabled||enabled===pending)reset()
      if(pending===null)input.checked=enabled===true
    }
    input.onchange=()=>{
      if(input.disabled)return
      pending=input.checked
      if(setTrafficRule(rule,pending)===false){reset();update(info,true)}
    }
    return {reset,update}
  })
  const greenInput=byId('greenPhaseSeconds'),greenOutput=byId('greenPhaseSecondsValue')
  let greenPending=null,greenEditing=false
  const greenControl={
    reset(){greenPending=null;greenEditing=false},
    update(s,host){
      const value=s?.greenPhaseSeconds
      greenInput.disabled=!host||!Number.isInteger(value)
      if(greenInput.disabled)this.reset()
      if(value===greenPending)greenPending=null
      if(!greenEditing&&greenPending===null){greenInput.value=value??20;greenOutput.textContent=greenInput.value+' s'}
    }
  }
  greenInput.oninput=()=>{greenEditing=true;greenOutput.textContent=greenInput.value+' s'}
  greenInput.onchange=()=>{greenEditing=false;greenPending=Number(greenInput.value);if(setSignalTiming(greenPending)===false){greenControl.reset();greenControl.update(info,true)}}
  greenInput.onblur=()=>{greenEditing=false}
  byId('extraTrees').onchange=event=>{apply(Number(event.target.value));resetSamples()}
  byId('baseline').onclick=()=>{baseline=latest}
  byId('exportPerf').onclick=()=>{
    if(!latest||byId('exportPerf').disabled)return
    const report=performanceReport(byId,latest.report)
    const url=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'}))
    const link=document.createElement('a')
    link.href=url;link.download='AIworld-B-'+latest.report.capturedAt.replace(/[:.]/g,'-')+'.txt'
    link.click()
    // Let the browser finish initiating the download before releasing it.
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return {
    options,
    profiling:()=>!panel.hidden,
    profileMessage(decode,apply) {
      if(!panel.hidden){messages++;record({decode,apply},messageRows)}
    },
    profileNpcSnapshot(occupancy,tracks) {
      if(!panel.hidden){npcMessages++;record({occupancy,tracks},npcMessageRows)}
    },
    beginFrame() {
      options.frameProfile=panel.hidden?null:{}
      return options.frameProfile
    },
    toggle:()=>toggle.click(),
    toggleSettings:()=>settingsToggle.click(),
    enter(w) {
      world=w;carInspector.reset();toggle.hidden=settingsToggle.hidden=false;history.length=0;baseline=null;serverProfile=null;previousPath=null;previousAi=null
      byId('comparison').textContent=''
      editingRadius=false;pendingRadius=null
      for(const control of [...speedSliders,...trafficRules,greenControl])control.reset()
      byId('extraTrees').value='0'
      resetSamples()
    },
    offline(){
      panel.hidden=toggle.hidden=settingsPanel.hidden=settingsToggle.hidden=true
      toggle.setAttribute('aria-expanded','false');settingsToggle.setAttribute('aria-expanded','false')
      carInspector.reset();serverProfile=null;previousPath=null;previousAi=null;resetSamples()
      for(const control of [...speedSliders,...trafficRules,greenControl]){control.reset();control.update(null,false)}
    },
    snapshot(s,host=false){
      if(info?.npcHz!==s.npcHz||info?.restingNpcEvents!==s.restingNpcEvents||info?.separatedNpcDecisions!==s.separatedNpcDecisions||info?.lightweightStoppedVehicles!==s.lightweightStoppedVehicles||info?.snapshotWorkerEnabled!==s.snapshotWorkerEnabled||info?.snapshotWorkerStatus!==s.snapshotWorkerStatus) {
        serverProfile=null;previousPath=null;previousAi=null
        resetSamples()
      }
      info=s
      byId('npcHz').disabled=!host||!s.npcHz
      byId('npcHz').value=String(s.npcHz??60)
      byId('restingNpcEvents').disabled=!host||typeof s.restingNpcEvents!=='boolean'
      byId('restingNpcEvents').checked=s.restingNpcEvents===true
      byId('separatedNpcDecisions').disabled=!host||typeof s.separatedNpcDecisions!=='boolean'
      byId('separatedNpcDecisions').checked=s.separatedNpcDecisions===true
      byId('snapshotWorkerEnabled').disabled=!host||typeof s.snapshotWorkerEnabled!=='boolean'
      byId('snapshotWorkerEnabled').checked=s.snapshotWorkerEnabled===true
      radiusInput.disabled=!host||s.pedestrianStopRadius===undefined
      const radius=s.pedestrianStopRadius??defaultPedestrianStopRadius
      if(radiusInput.disabled){editingRadius=false;pendingRadius=null}
      else if(radius===pendingRadius)pendingRadius=null
      if(!editingRadius&&pendingRadius===null){radiusInput.value=String(radius);showRadius(radius)}
      for(const control of [...speedSliders,...trafficRules,greenControl])control.update(s,host)
      if(s.profile&&!panel.hidden)serverProfile=s.profile
      if(s.trafficInspector&&!panel.hidden)carInspector.update(s.trafficInspector)
    },
    frame(ms,renderer,view,traffic,profile) {
      if(panel.hidden||ms<=0||!info)return
      if(profile) {
        profile.other=Math.max(0,profile.total-frameKeys.filter(k=>!['total','other'].includes(k)).reduce((n,k)=>n+(profile[k]??0),0))
        record(profile,frameRows);frames++
      }
      history.push(ms)
      if(history.length>150)history.shift()
      elapsed+=ms;samples.push(ms)
      if(elapsed<1000)return
      const refreshStart=performance.now(),avg=elapsed/samples.length
      samples.sort((a,b)=>a-b)
      const p95=samples[Math.ceil(samples.length*.95)-1]
      const stats=view.stats(),{triangles,calls}=renderer.info.render
      const timing=info.serverTiming,p=serverProfile,path=info.pathfinding
      const rates=workerRates(previousPath,path),breakdown=workerBreakdown(previousPath,path)
      const rejectedRate=rates?(path.rejected-previousPath.rejected)*1000/(path.ageMs-previousPath.ageMs):null
      const cache=rates&&path.cache&&previousPath.cache?
        [path.cache.hits-previousPath.cache.hits,path.cache.misses-previousPath.cache.misses,path.cache.noRouteHits-previousPath.cache.noRouteHits]:null
      previousPath=path
      const ai=info.ai,gpu=info.serverGpu,aiRates=inferenceRates(previousAi,ai)
      previousAi=ai
      const trafficStats=info.trafficStats
      const workload=trafficStats?.workload
      const trafficTime=values=>values?values.map(n=>fmt(n,3)).join(' / '):'—'
      const trafficPhase=(name,key)=>[name,trafficTime(workload?.phases?.[key])]
      const trafficRate=(...keys)=>workload?keys.map(key=>fmt(workload.counts?.[key],1)).join(' / '):'—'
      const trafficPair=(...keys)=>trafficStats?keys.map(k=>number(trafficStats[k]??0)).join(' / '):'—'
      const trafficWait=(...keys)=>trafficStats?keys.map(k=>number(trafficStats.reasons?.[k]??0)).join(' / '):'—'
      const recovery=info.recovery,recoveryJobs=path?.kinds?.recoverRoute
      const leisure=info.leisure
      const leisurePair=(...keys)=>leisure?keys.map(key=>number(leisure[key]??0)).join(' / '):'—'
      const nc=stats.npcCounts
      latest={avg,triangles,calls,spacing:world.config.spacing,report:{
        capturedAt:new Date().toISOString(),seed:world.seed??'—',revision:world.revision??info.revision,
        worldTime:info.worldTime??'—',settings:Object.fromEntries(
          ['npcHz','restingNpcEvents','separatedNpcDecisions','snapshotWorkerEnabled','snapshotWorkerStatus','pedestrianStopRadius','carSpeedLevel','busSpeedLevel',
            'safeTurnBypass','crossingPriority','trafficLightsEnabled','lightweightStoppedVehicles','greenPhaseSeconds'].map(k=>[k,info[k]??'—'])),
        serverProfile:p,trafficWorkload:workload}}
      byId('baseline').disabled=false
      byId('rate').textContent=number(1000/avg)+(options.uncapped?' render FPS':' FPS')+' · '+fmt(avg,1)+' / '+fmt(p95,1)+' ms p95'
      byId('gpuRate').textContent=options.gpu?.read()??'—'
      byId('serverRate').textContent=p?fmt(p.updateAvgMs,1)+' / 33.3 ms · '+fmt(p.stepsPerSecond,0)+' physics / '+fmt(p.npcStepsPerSecond,0)+' NPC Hz':'Sampling…'
      byId('populationRate').textContent=number(info.npcSummary?.total??info.npcs?.length??0)+' active · '+number(info.npcs?.length??0)+' streamed · '+nc.visible+' visible'+(options.hideNpcModels?' · hidden':'')

      const step=(name,key)=>[name,pair(p?.samples?p.step[key]:null)]
      const update=(name,key)=>[name,pair(p?.updates?p.update[key]:null)]
      const worker=p?.snapshotWorker
      const workerTime=(name,key)=>[name,pair((key==='handoff'?worker?.submitted:worker?.completed)?worker[key]:null)]
      byId('serverStats').innerHTML=group('Per physics tick · avg / sampled peak (ms)')+rows([
        ['Step avg / 10s peak',fmt(p?.stepAvgMs??info.stepMs,3)+' / '+fmt(timing?.stepPeakMs)],
        ['Detailed sample count',p?p.samples+' / '+p.steps+' · '+p.npcSamples+' NPC':'—'],
        ['Moved / stationary NPCs',p?.npcSamples?number(p.counts.moved)+' / '+number(p.counts.stationary):'—'],
        ['Sleeping / seated NPCs',p?.npcSamples?number(p.counts.sleeping)+' / '+number(p.counts.seated):'—'],
        ['Event-driven resting Sims',info.restingNpcEvents===true?'On':info.restingNpcEvents===false?'Off':'—'],
        ['Controller skips · sleeping / seated / lying',p?.npcSamples?[p.counts.restSleep,p.counts.restSeat,p.counts.restLying].map(n=>number(n??0)).join(' / '):'—'],
        ['Rest controller / gesture calls saved per sec',p?.npcSamples?number(Math.round(((p.counts.restSleep??0)+(p.counts.restSeat??0)+(p.counts.restLying??0))*p.npcStepsPerSecond))+' / '+number(Math.round((p.counts.restGestures??0)*p.npcStepsPerSecond)):'—'],
        step('NPC routine/controller','routine'),
        ['Separated NPC decisions',info.separatedNpcDecisions===true?'On · 10 Hz retry slots':info.separatedNpcDecisions===false?'Off':'—'],
        ['↳ Decision selection',p?.npcDecision?.selection?.map(n=>fmt(n,3)).join(' / ')??'—'],
        ['↳ Action / routine execution (excl. walk)',p?.npcDecision?.action?.map(n=>fmt(n,3)).join(' / ')??'—'],
        ['↳ Decision gate overhead',p?.npcDecision?.gate?.map(n=>fmt(n,3)).join(' / ')??'—'],
        ['Decision selections / sec',p?.npcSamples?number((p.counts.decisionCalls??0)*p.npcStepsPerSecond):'—'],
        ['Decision skips · deadline / pending / staggered',p?.npcSamples?['decisionDeadline','decisionPending','decisionStaggered'].map(k=>number(p.counts[k]??0)).join(' / '):'—'],
        ['Decision controller calls saved / sec',p?.npcSamples?number(['decisionDeadline','decisionPending','decisionStaggered'].reduce((n,k)=>n+(p.counts[k]??0),0)*p.npcStepsPerSecond):'—'],
        step('NPC walk / collision','walking'),
        step('Pedestrian steering','steering'),step('Nearby resident grid','neighbors'),
        step('Gestures','gestures'),step('Occupancy lighting','lighting'),step('Needs / doors','needs'),
        step('Admissions','admissions'),step('Players / vehicles','players'),step('Pets','pets'),step('Other / sampling overhead','other')
      ])+group('Complete server update · avg / peak (ms)')+rows([
        update('Simulation ticks','ticks'),update('Snapshot + shared context','snapshot'),
        update('Interest / deltas (all peers)','interest'),update('JSON / sends (all peers)','encode'),update('Other','other'),
        ['Update avg / peak (10s)',fmt(p?.updateAvgMs)+' / '+fmt(timing?.updatePeakMs)],
        ['Update gap / map peak',fmt(timing?.gapPeakMs)+' / '+fmt(timing?.mapPeakMs)],
        ['Main update duty (wall time)',p?fmt(p.mainBusyPercent,1)+'%':'—']
      ])+group('Snapshot worker · last profile window')+rows([
        ['Dedicated snapshot worker',info.snapshotWorkerStatus??'—'],
        ['Frames submitted / completed / skipped (busy)',worker?[worker.submitted,worker.completed,worker.skipped].map(number).join(' / '):'—'],
        ['Peer packets sent / discarded',worker?[worker.sent,worker.discarded].map(number).join(' / '):'—'],
        workerTime('Main binary handoff (ms)','handoff'),
        workerTime('Worker binary unpack (ms)','unpack'),
        workerTime('Worker shared context (ms)','context'),
        workerTime('Worker interest / deltas (ms)','interest'),
        workerTime('Worker JSON encoding (ms)','encode'),
        workerTime('Worker total (ms)','total'),
        workerTime('Round trip incl. scheduling (ms)','roundTrip'),
        workerTime('Main delivery / sends (ms)','delivery')
      ])+group('Traffic CPU · recent sampled tick · avg / peak (ms)')+rows([
        ['Detailed samples / span',workload?workload.samples+' / '+fmt(workload.spanMs/1000,1)+' s (1 in '+workload.stride+' ticks)':'—'],
        ['Actual traffic Hz / est. main-thread duty',workload?fmt(workload.hz,1)+' Hz / '+fmt(workload.estimatedBusyPercent,1)+'%':'—'],
        ['Total fleet tick',trafficTime(workload?.total)],
        trafficPhase('Pedestrian stop-zone scan','stopZones'),
        trafficPhase('Inspector reference reset','diagnostics'),
        trafficPhase('Lane queue build / sort','queues'),
        trafficPhase('Junction lock upkeep / signal clock','junctionLocks'),
        trafficPhase('Junction requests / exit-space checks','junctionRequests'),
        trafficPhase('Junction arbitration / grants','junctionGrants'),
        trafficPhase('Lifeform obstacle lookup','lifeformLookup'),
        trafficPhase('Lifeform swept clearance','lifeformSweep'),
        ['Lightweight stopped vehicles',info.lightweightStoppedVehicles===true?'On':info.lightweightStoppedVehicles===false?'Off':'—'],
        trafficPhase('Stopped fast path / bookkeeping','stoppedGate'),
        trafficPhase('Car spatial grid query','carGrid'),
        trafficPhase('Car swept clearance','carClearance'),
        trafficPhase('Local vehicle steering','steering'),
        trafficPhase('Speed / braking / bus stop control','driverControl'),
        trafficPhase('Final collision / pavement checks','finalSafety'),
        trafficPhase('Movement / pose update','pose'),
        trafficPhase('Car spatial grid update','gridUpdate'),
        trafficPhase('Other / bookkeeping / timing overhead','other'),
        ['Driver step (moving at start)',trafficTime(workload?.drivers?.movingDrivers)],
        ['Driver step (stopped at start)',trafficTime(workload?.drivers?.stoppedDrivers)],
        ['Avg moving / stopped drivers sampled',trafficRate('movingCount','stoppedCount')],
        ['Stopped fast path · queue/junction / lifeform',trafficRate('fastQueueStops','fastLifeformStops')],
        ['Stopped full controller / fast path (%)',workload&&workload.counts?.fastQueueStops!=null?fmt(workload.counts.stoppedCount-workload.counts.fastQueueStops-workload.counts.fastLifeformStops,1)+' / '+fmt(100*(workload.counts.fastQueueStops+workload.counts.fastLifeformStops)/Math.max(1,workload.counts.stoppedCount),1)+'%':'—'],
        ['Car / lifeform candidates per tick',trafficRate('carCandidates','lifeformCandidates')],
        ['Overlap / steering probes per tick',trafficRate('overlapProbes','steeringProbes')]
      ])+group('Autonomous traffic · phase 2')+rows([
        ['Spawned / requested test cars',trafficPair('spawned','requested')],
        ['Buses spawned / requested',trafficPair('busSpawned','busRequested')],
        ['Bus loops / stops unserved',trafficPair('busRoutes','busUnserved')],
        ['Buses at stop / total arrivals',trafficPair('busDwelling','busArrivals')],
        ['Moving / stopped (all traffic)',trafficPair('moving','stopped')],
        ['Mean speed (km/h)',trafficStats?fmt(trafficStats.avgSpeed*3.6,1):'—'],
        ['Stopped · following / vehicle clearance',trafficWait('following','vehicle')],
        ['Stopped · junction / exit full / pedestrian',trafficWait('junction','downstream','pedestrian')],
        ['Crosswalks generated',trafficPair('crosswalkCount')],
        [(trafficStats?.stopRadius===0?'Stop zones off':(trafficStats?.stopRadius??info.pedestrianStopRadius??defaultPedestrianStopRadius)+' m junctions')+' · closed / total',trafficPair('activeStopJunctions','stopJunctions')],
        ['Closure · stopped / stop arrivals',trafficWait('stop')+' / '+trafficPair('mandatoryStops')],
        ['Traffic lights · active / installed',trafficPair('signalsActive','signalCount')],
        ['Waiting at signals',trafficWait('signal')],
        ['Pedestrian signal waits / person-seconds',trafficPair('pedSignalWaits')+' / '+(trafficStats?fmt(trafficStats.pedSignalWaitSeconds,1):'—')],
        ['Pedestrian signal entries · legal / violations',trafficPair('pedSignalEntries','pedSignalViolations')],
        ['Signal wait (car-seconds)',trafficStats?fmt(trafficStats.signalWaitSeconds,1):'—'],
        ['Signal crossings / right on red',trafficPair('signalCrossings','signalRightOnRed')],
        ['Signal crossings / min (run avg)',trafficStats?fmt(trafficStats.signalThroughput,1):'—'],
        ['Green phases with held reservations',trafficPair('signalOccupiedGreens')],
        ['Compatible concurrent grants',trafficPair('signalConcurrentGrants')],
        ['Signal clock avg / peak (ms)',trafficStats?fmt(trafficStats.signalAvgMs,3)+' / '+fmt(trafficStats.signalPeakMs,3):'—'],
        ['Signal grants avg / peak (ms)',trafficStats?fmt(trafficStats.signalArbitrationAvgMs,3)+' / '+fmt(trafficStats.signalArbitrationPeakMs,3):'—'],
        ['Closure wait (car-seconds)',trafficStats?fmt(trafficStats.closureWaitSeconds,1):'—'],
        ['Stop-zone scan avg / peak (ms)',trafficStats?fmt(trafficStats.stopScanAvgMs,3)+' / '+fmt(trafficStats.stopScanPeakMs,3):'—'],
        ['Direct Sim / car mutual waits',trafficPair('pedestrianMutualWaits')],
        ['Active junction reservations',trafficPair('locks')],
        ['Granted / completed crossings',trafficPair('grants','crossings')],
        ['Safe turn queue bypasses',trafficPair('queueBypasses')],
        ['Crossing priority · grants / moving steps',trafficPair('priorityGrants','priorityMoves')],
        ['Longest current / historical wait (s)',trafficStats?fmt(trafficStats.maxWait,1)+' / '+fmt(trafficStats.longestWait,1):'—'],
        ['Safety vetoes / local overlap probes',trafficPair('safetyStops','probes')],
        ['Car steering · active / starts / rejoins',trafficPair('steeringActive','steeringStarts','steeringRejoins')],
        ['Steering decisions / no safe detour',trafficPair('steeringAttempts','steeringRejected')],
        ['Steering candidates / pose probes',trafficPair('steeringCandidates','steeringProbes')],
        ['Steering pavement vetoes / stopped',trafficPair('steeringRoadVetoes')+' / '+trafficWait('road')],
        ['Usable / total lanes / continuous queues',trafficPair('usable','lanes','runs')],
        ['Junctions / rejected turns',trafficPair('junctions','rejected')],
        ['Fleet distance / completed turns',trafficStats?fmt(trafficStats.travelled,1)+' m / '+number(trafficStats.turns):'—'],
        ['Distinct lanes visited',trafficPair('visited')],
        ['Stopped pedestrian yield (car-seconds)',trafficStats?fmt(trafficStats.yieldSeconds,1)+' s':'—'],
        ['Sim car bypass plans / cleared / refuges',trafficPair('pedestrianDetours','pedestrianRejoins','pedestrianRefuges')],
        ['Sim queue bypasses / forward rejoins / probes',trafficPair('pedestrianQueuePlans','pedestrianForwardRejoins','pedestrianQueueProbes')],
        ['Sim alternate bypass directions',trafficPair('pedestrianDirectionChanges')],
        ['Sim refuge sweep vetoes / relocations / fallbacks',trafficPair('pedestrianRefugeVetoes','pedestrianRefugeRelocations','pedestrianRefugeFallbacks')],
        ['Pet car bypass plans / cleared / refuges',trafficPair('petDetours','petRejoins','petRefuges')],
        ['Pet queue bypasses / forward rejoins / probes',trafficPair('petQueuePlans','petForwardRejoins','petQueueProbes')],
        ['Pet alternate bypass directions',trafficPair('petDirectionChanges')],
        ['Pet refuge sweep vetoes / relocations / fallbacks',trafficPair('petRefugeVetoes','petRefugeRelocations','petRefugeFallbacks')],
        ['On-demand car refuge previews',trafficPair('refugePreviews')],
        ['Road vehicle pose payload / snapshot (bytes)',trafficPair('poseBytes')],
        ['Traffic target Hz / steps',trafficStats?trafficStats.hz+' Hz / '+number(trafficStats.steps):'—'],
        ['Fleet tick avg / peak (B lifetime, ms)',trafficStats?fmt(trafficStats.avgMs,3)+' / '+fmt(trafficStats.peakMs,3):'—']
      ])+group('Resident free time · global')+rows([
        ['Walking / scenery pauses',leisurePair('walking','scenery')],
        ['Leisure visits / at venue',leisurePair('visits','atVenue')],
        ['Park / gym / church',leisure?['visitPark','visitGym','visitChurch'].map(k=>number(leisure.venues[k]??0)).join(' / '):'—'],
        ['Restaurant / pub',leisure?['visitRestaurant','visitPub'].map(k=>number(leisure.venues[k]??0)).join(' / '):'—'],
        ['Unemployed on leisure',leisurePair('joblessLeisure')],
        ['Planning / last choice no trip',leisurePair('planning','noTrip')],
        ['Failed leisure choices (total)',leisurePair('failedChoices')],
        ['Intentional outdoor idle',leisurePair('idleOutside')],
        ['Movable furniture / active moves',info.furnitureStats?number(info.furnitureStats.eligible)+' / '+number(info.furnitureStats.active):'—'],
        ['Furniture completed / returned',info.furnitureStats?number(info.furnitureStats.completed)+' / '+number(info.furnitureStats.rolledBack):'—'],
        ['Longest standing outside (observed)',leisure?fmt(leisure.longestOutside,1)+' s':'—']
      ])

      byId('workerStats').innerHTML=group('Background path worker')+rows([
        ['Worker / queued',path?path.state+' · '+path.queued+' / '+(path.limit??64):'—'],
        ['Busy during window',rates?fmt(rates.busy,1)+'%':'—'],
        ['Requests / searches per sec',rates?fmt(rates.requests,1)+' / '+fmt(rates.searches,1):'—'],
        ['Search avg / last / peak (ms)',rates&&path?fmt(rates.searchAvg,1)+' / '+fmt(path.lastMs,1)+' / '+fmt(path.peakMs,1):'—'],
        ['Completed / no path / errors',path?path.completed+' / '+path.noRoute+' / '+path.failed:'—'],
        ['Rejected total / per sec',path?number(path.rejected)+' / '+fmt(rejectedRate,1):'—'],
        ['Cancelled requests',path?number(path.cancelled??0):'—'],
        ['Last / peak search kind',path?.lastKind?(kindLabels[path.lastKind]??'Other')+' / '+(kindLabels[path.peakKind]??'Other'):'—'],
        ['Outdoor cache hit / miss / no path',cache?cache.map(number).join(' / '):'—']
      ])+group('Top worker jobs · searches/s / reply ms / no path')+
        (breakdown.length?rows(breakdown.slice(0,3).map(k=>[k.label,fmt(k.searches,1)+' / '+fmt(k.ms,0)+' / '+number(k.noRoute)])):row('No completed searches','—'))+
        group('NPC route recovery · since generation')+rows([
        ['Currently stuck / pending searches',recovery?number(recovery.stuck)+' / '+number(recovery.pending):'—'],
        ['Recovered / exhausted attempts',recovery?number(recovery.recovered)+' / '+number(recovery.failed):'—'],
        ['Fan / grid rejoins',recovery?number(recovery.fan??0)+' / '+number(recovery.grid??0):'—'],
        ['Outdoor / clearance bridge rejoins',recovery?number(recovery.outdoor??0)+' / '+number(recovery.bridge??0):'—'],
        ['Temporary escape moves',recovery?number(recovery.escapes??0):'—'],
        ['Searches / total worker ms',recoveryJobs?number(recoveryJobs.searches)+' / '+fmt(recoveryJobs.ms,1):'0 / 0'],
        ['Average recovery search (ms)',recoveryJobs?.searches?fmt(recoveryJobs.ms/recoveryJobs.searches,2):'—']
      ])+group('Synchronous local planning (subset of routine)')+rows([
        ['Attempts / sec',fmt(p?.local.callsPerSecond,1)],
        ['ms / update · max attempt',fmt(p?.local.msPerUpdate,3)+' / '+fmt(p?.local.peakMs)]
      ])+group('Colossus AI · conversations')+rows([
        ['Inference / active pairs',ai?ai.state+' · '+ai.pairs+(ai.lastError?' · '+ai.lastError:''):'Not configured'],
        ['Outings · active / completed / cancelled',ai?number(ai.outings??0)+' / '+number(ai.outingsCompleted??0)+' / '+number(ai.outingsCancelled??0):'—'],
        ['Known pairs (player) / names / recaps',ai?number(ai.knownPairs??0)+' ('+number(ai.playerPairs??0)+') / '+number(ai.knownNames??0)+' / '+number(ai.storedRecaps??0):'—'],
        ['Repeat chats / memory recalls',ai?number(ai.repeatChats??0)+' / '+number(ai.recallChats??0):'—'],
        ['Player chats · active / queued / replies',ai?number(ai.playerChats??0)+' / '+number(ai.playerChatQueued??0)+' / '+number(ai.playerChatTurns??0):'—'],
        ['AI requests / ok / failed',ai?number(ai.requests)+' / '+number(ai.completed)+' / '+number(ai.failed):'—'],
        ['Inference in flight',aiRates?fmt(aiRates.busy,1)+'%':'—'],
        ['Last / peak reply (ms)',ai?fmt(ai.lastMs,0)+' / '+fmt(ai.peakMs,0):'—'],
        ['Tokens in / out · out/s',ai?.usageReplies?number(ai.promptTokens)+' / '+number(ai.outputTokens)+' · '+fmt(aiRates?.tokens,1):'—'],
        ['GPU busy / VRAM MiB',gpu?.state==='available'?(gpu.busy===null?'—':fmt(gpu.busy,0)+'%')+' / '+(gpu.used===null?'—':fmt(gpu.used/1048576,0)+(gpu.total?'/'+fmt(gpu.total/1048576,0):'')):'Not exposed']
      ])+group('Transport & generation')+rows([
        ['WS ↓ / ↑ KiB/s',fmt(traffic.down,1)+' / '+fmt(traffic.up,1)],
        ['NPC wire records',info.npcWire?.delta&&!info.npcWire.keyframe?info.npcWire.records+' Δ · '+info.npcWire.removed+' left':(info.npcWire?.records??0)+' full'],
        ['NPC stream radius',info.npcStream?.enabled?info.npcStream.radius+' m + buffer':'Unlimited'],
        ['Players / vehicles',info.players.length+' / '+(info.vehicles?.length??0)],
        ['Generation',info.generation?.state==='building'?(info.generation.elapsedMs/1000).toFixed(1)+' s · working':info.generation?.state==='ready'?fmt(info.generation.elapsedMs/1000,2)+' s total':info.generation?.state??'—'],
        ['Gen worker / install',info.generation?.state==='ready'?fmt(info.generation.workerMs/1000,2)+' s / '+fmt(info.generation.installMs,1)+' ms':'—']
      ])

      const cpu=(name,key)=>[name,pair(read(frameRows,key,frames))]
      byId('clientStats').innerHTML=group('Browser frame · CPU wall time avg / peak (ms)')+rows([
        cpu('Frame work (excl. panel refresh)','total'),cpu('NPC interpolation','interpolate'),
        cpu('NPC model / stream sync','npcSync'),cpu('NPC cull + pose + labels','npcPose'),
        cpu('Building visibility','buildingCull'),cpu('WebGL render submission','submit'),
        cpu('Other frame work','other'),['Last panel refresh',fmt(refreshCost,1)+' ms']
      ])+group('Snapshot message · avg / peak (ms)')+rows([
        ['JSON parse + NPC delta decode',pair(read(messageRows,'decode',messages))],
        ['Apply snapshot / scene state',pair(read(messageRows,'apply',messages))],
        ['↳ NPC occupancy rebuild',pair(read(npcMessageRows,'occupancy',npcMessages))],
        ['↳ NPC track/inspector update',pair(read(npcMessageRows,'tracks',npcMessages))],
        ['Messages / second',fmt(messages*1000/elapsed,1)]
      ])+group('Rendered scene')+rows([
        ['Triangles / calls',number(triangles)+' / '+number(calls)],
        ['Meshes / instances¹',number(stats.meshes)+' / '+number(stats.instances)],
        ['Building tris / batches¹',number(stats.buildings?.triangles??0)+' / '+(stats.buildings?.visible??0)+' of '+(stats.buildings?.batches??0)],
        ['Component draws before / after¹',options.buildingComponents?number(stats.components?.before??0)+' / '+number(stats.components?.after??0):'Off'],
        ['Component draws saved / active pools',number(stats.components?.saved??0)+' / '+number(stats.components?.activePools??0)],
        ['Matching component batches / pools',options.buildingComponents?number(stats.components?.eligible??0)+' / '+number(stats.components?.pools??0):'Off'],
        ['Interiors hidden / off / total',number(stats.interiors?.hidden??0)+' / '+number(stats.interiors?.offscreen??0)+' / '+number(stats.interiors?.eligible??0)],
        ['Interior triangles skipped',number(stats.interiors?.triangles??0)],
        ['Building LOD full / medium / far',options.buildingGeometryLod?[stats.buildingLod?.near??0,stats.buildingLod?.medium??0,stats.buildingLod?.far??0].map(number).join(' / '):'Off'],
        ['Building LOD triangles omitted (world)',number(stats.buildingLod?.skipped??0)],
        ['Terrain LOD full / medium / far',options.terrainGeometryLod?[stats.terrainLod?.near??0,stats.terrainLod?.medium??0,stats.terrainLod?.far??0].join(' / '):'Off'],
        ['Terrain LOD triangles omitted (world)',number(stats.terrainLod?.skipped??0)],
        ['NPC visible / off / occluded',nc.visible+' / '+nc.offscreen+' / '+nc.occluded+(options.hideNpcModels?' · '+(nc.hidden??0)+' hidden':'')],
        ['NPC interpolation samples / reused',(nc.interpolated??0)+' / '+(nc.interpolationReused??0)],
        ['Distant gait samples / reused',options.npcDistantInterpolation?(nc.distantSampled??0)+' / '+(nc.distantReused??0):'Off'],
        ['Visibility queries / exact hits',number(nc.visibilityCache?.queries??0)+' / '+number(nc.visibilityCache?.exact??0)],
        ['Visibility guard hits / proofs',options.npcVisibilityCache?number(nc.visibilityCache?.guards??0)+' / '+number(nc.visibilityCache?.proofs??0):'Off'],
        ['NPC pose updates / reused',nc.updated+' / '+nc.reused],
        ['NPC geom LOD full / simple / tiny',options.npcGeometryLod?(nc.lodFull??0)+' / '+(nc.lodSimple??0)+' / '+(nc.subpixel??0):'Off'],
        ['NPC LOD triangles omitted',number(nc.lodSkipped??0)],
        ['NPC tags / textures',nc.tagsVisible+' / '+nc.tagTextures],
        ['NPC contact shadows (15 m)',number(nc.contactShadows??0)],
        ['Anti-aliasing / render cap',(stats.aa??'—')+' / '+(stats.frameCap??'Display')],
        ['Static matrix visits skipped / roots',options.staticTraversal?number(stats.staticTraversal?.nodes??0)+' / '+number(stats.staticTraversal?.roots??0):'Off'],
        ['Opaque sort reuses / sorts / items',options.opaqueSortCache?[stats.opaqueSort?.hits??0,stats.opaqueSort?.sorts??0,stats.opaqueSort?.items??0].map(number).join(' / '):'Off'],
        ['Sleeping tracks / joint poses reused',options.sleepingNpcCache?number(nc.sleepTrackReused??0)+' / '+number(nc.sleepPoseReused??0):'Off'],
        ['Sleeping LOD bodies reused',options.sleepingNpcCache?number(nc.sleepLodReused??0):'Off'],
        ['Mixed component draws before / after',options.buildingMixed?number(stats.mixedBuildings?.before??0)+' / '+number(stats.mixedBuildings?.after??0):'Off'],
        ['Mixed component draws saved / pools',options.buildingMixed?number(stats.mixedBuildings?.saved??0)+' / '+number(stats.mixedBuildings?.pools??0):'Off'],
        ['Mixed extra buffers / vertices updated',options.buildingMixed?fmt((stats.mixedBuildings?.bytes??0)/1048576,2)+' MiB / '+number(stats.mixedBuildings?.vertices??0):'Off'],
        ['Static transforms cached / roots',(options.staticMatrices||options.staticTraversal)?number(stats.staticMatrices?.objects??0)+' / '+number(stats.staticMatrices?.roots??0):'Off'],
        ['Tracked buffer marks / skipped',options.dirtyGpuBuffers?number(stats.bufferWrites?.marked??0)+' / '+number(stats.bufferWrites?.skipped??0):'Off'],
        ['Buffer upload avoided (since toggle)',options.dirtyGpuBuffers?fmt((stats.bufferWrites?.avoidedBytes??0)/1048576,2)+' MiB (est.)':'Off'],
        ['Geometry buffers',fmt(stats.bytes/1048576,1)+' MiB'],
        ['Textures / sun shadows',renderer.info.memory.textures+' / '+(stats.shadowStatus==='active'||!stats.shadowStatus?stats.shadow+' MiB':stats.shadowStatus)],
        ['Sun coverage / texel',stats.shadowStatus==='active'?number(stats.shadowCoverage)+' m / '+fmt(stats.shadowTexel,3)+' m':'—'],
        ['Sun refreshes / last CPU ms',stats.shadowPasses?number(stats.shadowPasses.refreshes)+' / '+fmt(stats.shadowPasses.lastMs,2):'—'],
        ['Grid / pixels',world.config.spacing+' m · '+renderer.domElement.width+' × '+renderer.domElement.height]
      ])
      if(baseline)byId('comparison').textContent='Baseline '+baseline.spacing+' m · '+fmt(baseline.avg,1)+' ms · '+number(baseline.triangles)+' tris · '+baseline.calls+' calls · Δ '+fmt(avg-baseline.avg,1)+' ms · Δ '+number(triangles-baseline.triangles)+' tris · Δ '+number(calls-baseline.calls)+' calls'
      const h=canvas.height,w=canvas.width
      ctx.clearRect(0,0,w,h)
      const scale=h/Math.max(h,...history)
      history.forEach((v,i)=>{
        ctx.fillStyle=v>33.33?'#ff9469':'#96db9d'
        ctx.fillRect(w-2*(history.length-i),h,2,-v*scale)
      })
      ctx.fillStyle='#fff'
      ctx.fillRect(0,Math.round(h-33.33*scale),w,1)
      refreshCost=performance.now()-refreshStart
      byId('exportPerf').disabled=false
      clearWindow()
    }
  }
}
