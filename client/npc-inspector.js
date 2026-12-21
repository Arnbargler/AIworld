// Read only: all displayed traits live in the immutable resident roster and
// needs/activity come from the existing reconstructed NPC snapshots.
const labels={techAffinity:'Tech affinity'}
const label=key=>labels[key]??key.charAt(0).toUpperCase()+key.slice(1)
export function residentDetails(record,job,home,state,previous,active) {
  const live=!!state
  const value=state??previous
  return {name:record.name,occupation:job?job.role+(record.job.shift?' ('+record.job.shift+')':''):'Unemployed',
    workplace:job?.address??job?.building,home:home?.address,
    status:live?'Live':active?(previous?'Out of range · last observed':'Out of range'):'Dormant · not simulated',
    activity:value?.state??(active?'Unknown':'Resting at home'),routine:value?.activityLabel,
    destination:value?.leisureAddress,override:value?.override?.status,
    traits:Object.entries(record.traits??{}),needs:Object.entries(value?.needs??{})}
}
export function npcInspector(panel) {
  let roster=new Map(),jobs=new Map(),homes=new Map(),active=new Set(),states=[]
  let selected,previous,rendered,traitSignature,needSignature
  const $=id=>panel.querySelector(id)
  const text=(id,value)=>{$(id).textContent=value??''}
  function close(){selected=previous=rendered=traitSignature=needSignature=undefined;panel.hidden=true}
  function bars(element,values) {
    element.replaceChildren(...values.map(([key,n])=>{
      const row=document.createElement('div'),name=document.createElement('span')
      name.textContent=label(key)
      const meter=document.createElement('meter')
      meter.min=0;meter.max=100;meter.value=n;meter.setAttribute('aria-label',name.textContent)
      const score=document.createElement('span');score.textContent=n+'/100'
      row.append(name,meter,score);return row
    }))
  }
  function render() {
    if(!selected)return
    const record=roster.get(selected),state=states.find(n=>n.id===selected)
    if(state)previous=state
    const details=residentDetails(record,jobs.get(record.job?.id),homes.get(record.home?.id),state,previous,active.has(selected))
    const signature=JSON.stringify(details)
    if(signature===rendered)return
    rendered=signature
    text('#inspect-name',details.name)
    text('#inspect-job',[details.occupation,details.workplace].filter(Boolean).join(' · '))
    text('#inspect-home',details.home??'No residence')
    text('#inspect-status',details.status)
    text('#inspect-action',[details.override,details.activity,details.routine!==details.activity?details.routine:null,details.destination].filter(Boolean).join(' · '))
    const traits=JSON.stringify(details.traits),needs=JSON.stringify(details.needs)
    if(traits!==traitSignature){bars($('#inspect-traits'),details.traits);traitSignature=traits}
    if(needs!==needSignature){bars($('#inspect-needs'),details.needs);needSignature=needs}
    $('#inspect-no-needs').hidden=details.needs.length>0
  }
  $('#inspect-close').onclick=close
  return {close,enter(world) {
    close()
    roster=new Map((world.population?.npcs??[]).filter(n=>n.species==='human').map(n=>[n.id,n]))
    jobs=new Map((world.population?.jobs??[]).map(j=>[j.id,j]))
    homes=new Map((world.population?.residences??[]).map(h=>[h.id,h]))
    active=new Set((world.npcActive??[]).map(n=>n.id))
    states=[]
  },update(poses) {
    // Skip work entirely without a selection except retaining the snapshot.
    states=poses
    if(selected)render()
  },select(id,poses) {
    if(!roster.has(id))return false
    if(selected===id){close();return true}
    states=poses;selected=id;previous=rendered=undefined
    panel.hidden=false;render();return true
  }}
}
