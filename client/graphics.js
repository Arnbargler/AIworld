// Keep the user's choices local to the browser, without touching the world or
// server-side simulation. Experimental network/debug toggles are not saved.
const storageKey='aiworld.graphics.v1'
const qualityKeys=['scale','aa','shadows','distance','frameCap','lighting','waterQuality','clouds','contactShadows','npcTags']
export const presetOptimizationKeys=['npcDetail','lod','chunks','npcBatching','npcCulling','npcInterpolationLod','npcAnimationLod','npcNameCulling']
// Bulk benchmarking should not change visual quality, uncapped rendering,
// extra trees, hide-models or route display. Detail is a quality setting.
export const optimizationKeys=[
  'npcBatching','npcCulling','npcInterpolationLod','npcStreaming','npcDelta',
  'buildingSpatial','buildingComponents','buildingInterior','buildingGeometryLod',
  'npcGeometryLod','npcAnimationLod','npcNameCulling','lod','terrainGeometryLod','chunks',
  'staticMatrices','npcVisibilityCache','npcDistantInterpolation','dirtyGpuBuffers',
  'staticTraversal','opaqueSortCache','sleepingNpcCache','buildingMixed'
]
export function selectOptimizations(getField,enabled) {
  for(const key of optimizationKeys) {
    const field=getField(key)
    if(field.checked===enabled)continue
    field.checked=enabled
    field.dispatchEvent(new Event('change'))
  }
}
const optimizations={npcDetail:false,lod:true,chunks:true,npcBatching:true,npcCulling:true,npcInterpolationLod:true,npcAnimationLod:true,npcNameCulling:true}
export const qualityPresets={
  low:{scale:75,aa:'Off',shadows:512,distance:500,frameCap:60,lighting:1,waterQuality:0,clouds:false,contactShadows:false,npcTags:true,...optimizations},
  minimum:{scale:50,aa:'Off',shadows:0,distance:250,frameCap:30,lighting:0,waterQuality:0,clouds:false,contactShadows:false,npcTags:false,...optimizations}
}
function setField(field,value) {
  if(field.type==='checkbox') {
    if(typeof value==='boolean')field.checked=value
  } else if(field.tagName==='SELECT'&&Array.from(field.options).some(o=>o.value===String(value))) {
    field.value=String(value)
  }
}
function resetField(field) {
  if(field.type==='checkbox')field.checked=field.defaultChecked
  else if(field.tagName==='SELECT')field.selectedIndex=Array.from(field.options).findIndex(o=>o.defaultSelected)>=0?
    Array.from(field.options).findIndex(o=>o.defaultSelected):0
  else field.value=field.defaultValue
}

export function graphics(onResize) {
  const panel=document.querySelector('#graphics')
  const fields=[...panel.querySelectorAll('input,select')]
  const optimizationFields=presetOptimizationKeys.map(key=>document.getElementById(key))
  const storedFields=[...fields.filter(f=>qualityKeys.includes(f.id)),...optimizationFields]
  const options={}
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey)??'{}')
    for(const field of storedFields)setField(field,saved?.[field.id])
  }catch{} // localStorage may be blocked on a LAN/in private browsing.
  function save() {
    try {
      localStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(storedFields.map(f=>[f.id,f.type==='checkbox'?f.checked:f.value]))))
    }catch{}
  }
  function update() {
    for (const field of fields) {
      options[field.id] = field.type==='checkbox' ? field.checked :
        field.id==='aa' ? field.value : Number(field.value)
      if (field.type==='range') field.nextElementSibling.value = field.value
    }
    document.querySelector('#mode').textContent = options.interpolate ? 'Interpolated' : 'Direct'
    document.querySelector('#timings').hidden = !options.graph
  }
  function changed() {
    update()
    onResize()
    save()
    panel.dispatchEvent(new Event('graphicschange'))
  }
  function preset(values) {
    for(const field of storedFields)if(Object.hasOwn(values,field.id))setField(field,values[field.id])
    for(const field of optimizationFields)field.dispatchEvent(new Event('change'))
    // A benchmark's uncapped mode would defeat a power-saving FPS cap.
    const uncapped=document.getElementById('uncapped')
    if(uncapped.checked){uncapped.checked=false;uncapped.dispatchEvent(new Event('change'))}
    changed()
  }
  update()
  panel.oninput=event=>{
    update()
    if(event.target.id==='scale')onResize()
    save()
    panel.dispatchEvent(new Event('graphicschange'))
  }
  for(const field of optimizationFields)field.addEventListener('change',save)
  document.getElementById('graphics-low').onclick=()=>preset(qualityPresets.low)
  document.getElementById('graphics-minimum').onclick=()=>preset(qualityPresets.minimum)
  document.getElementById('graphics-reset').onclick=()=>{
    for(const field of [...fields,...optimizationFields])resetField(field)
    for(const field of optimizationFields)field.dispatchEvent(new Event('change'))
    changed()
  }
  return options
}

// Gate rendering, not input/network/simulation. Keep a deadline rather than
// counting display refreshes, so 60 FPS on a 144 Hz screen does not become 48.
export function frameLimiter() {
  let limit,next
  return (now,cap,uncapped=false)=>{
    const hz=uncapped?0:cap
    if(hz!==limit){limit=hz;next=now}
    if(!hz)return true
    if(now+.5<next)return false
    const interval=1000/hz
    next+=Math.max(1,Math.floor((now+.5-next)/interval)+1)*interval
    return true
  }
}

export function frameMeter() {
  const canvas = document.querySelector('#timings canvas')
  const ctx = canvas.getContext('2d')
  const label = document.querySelector('#timings span')
  const samples = new Float32Array(120)
  let cursor = 0, count = 0, elapsed = 0, peak = 0
  return (ms,visible,uncapped) => {
    if (ms<=0) return
    samples[cursor] = ms
    cursor = (cursor+1)%samples.length
    count++
    elapsed += ms
    peak = Math.max(peak,ms)
    if (elapsed>=500) {
      document.querySelector('#fps').textContent = Math.round(1000*count/elapsed)+(uncapped?' render FPS':' FPS')
      label.textContent = (elapsed/count).toFixed(1)+' ms avg · '+peak.toFixed(1)+' ms max'
      count = elapsed = peak = 0
    }
    if (!visible) return
    ctx.clearRect(0,0,240,60)
    for (let i=0;i<samples.length;i++) {
      const value = samples[(cursor+i)%samples.length]
      ctx.fillStyle = value>25 ? '#ffb571' : '#92dda8'
      ctx.fillRect(i*2,60,2,-Math.min(60,value*1.2))
    }
    ctx.fillStyle = '#ffffffbb'
    ctx.fillRect(0,40,240,1)
  }
}
