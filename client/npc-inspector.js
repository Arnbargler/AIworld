// Static records plus live snapshots; expanded roster inspection can fetch
// just the selected actor even outside the ordinary proximity stream.
import { clockText } from './day-cycle.js'
const labels={techAffinity:'Tech affinity',visitPub:'Visit pub',visitRestaurant:'Visit restaurant',visitPark:'Visit park',
  visitChurch:'Visit church',visitGym:'Work out',goForWalk:'Go for a walk',workShift:'Attend assigned job',
  sleepAtHome:'Sleep at home',homeTask:'Household activity',inspectSurroundings:'Inspect surroundings',stayHome:'Relax at home'}
const label=key=>labels[key]??(key.charAt(0).toUpperCase()+key.slice(1)).replace(/([a-z])([A-Z])/g,'$1 $2')
const clock=minutes=>Number.isFinite(minutes)?[Math.floor(minutes%1440/60),minutes%60].map(n=>String(Math.floor(n)).padStart(2,'0')).join(':'):'—'
const coords=p=>[p?.x,p?.y,p?.z].every(Number.isFinite)?[p.x,p.y,p.z].map(n=>n.toFixed(2)).join(', ')+' m':undefined
const windowText=w=>w?clock(w.depart)+' – '+clock(w.end):undefined
const readable=value=>Array.isArray(value)?value.join(', '):value&&typeof value==='object'?
  Object.entries(value).map(([k,v])=>label(k)+': '+readable(v)).join(' · '):String(value)
export function residentDetails(record,job,home,state,previous,active) {
  const live=!!state&&state.active!==false
  const value=state??previous
  return {name:record.name,occupation:job?job.role+(record.job.shift?' ('+record.job.shift+')':''):record.species&&record.species!=='human'?'Animal':'Unemployed',
    workplace:job?.address??job?.building,home:home?.address,
    status:live?'Live':active?(previous?'Out of range · last observed':'Out of range'):'Dormant · not simulated',
    activity:value?.state??(active?'Unknown':record.home?'Resting at home':'Inactive'),routine:value?.activityLabel,
    destination:value?.leisureAddress,override:value?.override?.status,
    traits:Object.entries(record.traits??{}),needs:Object.entries(value?.needs??{}),
    preferences:Object.entries(record.preferences??{}),social:value?.social,
    facts:[['Resident ID',record.id],['Species',record.species],['Gender',record.gender],['Avatar',record.model],
      ['Walking speed',record.walkingSpeedPercent!==undefined?record.walkingSpeedPercent.toFixed(1)+'% of normal':undefined],
      ['Actual walking speed',Number.isFinite(value?.walkingSpeed)?value.walkingSpeed.toFixed(2)+' m/s':undefined],
      ['Home',home?.address],['Bed',record.home?.bed?.slot],['Employer',job?.address??job?.building],
      ['Job station',record.job?.station??record.job?.slot],['Appearance',record.appearance]],
    schedule:record.schedule?[
      ['Wake',clock(record.schedule.wake)],['Bedtime',clock(record.schedule.bed)],['Shift',record.schedule.shift],
      ['Work',windowText(record.schedule.work)],['Lunch',windowText(record.schedule.lunch)],['Walk',windowText(record.schedule.walk)]
    ]:[],
    live:[['Position (X, Y, Z)',coords(value)],['Current action',value?.action],['Routine',value?.activityLabel],
      ['Destination',value?.leisureAddress],['Next waypoint',coords(value?.next)],
      ['Next scheduled activity',value?.scheduleNext?value.scheduleNext.label+' · '+clock(value.scheduleNext.minute):undefined],
      ['Until',Number.isFinite(value?.untilMinute)?clock(value.untilMinute):undefined],
      ['Remaining',Number.isFinite(value?.remaining)?value.remaining+' s':undefined],['Completed routines',value?.cycles],
      ['Posture',value?.lying?(value.lying.sleeping?'Sleeping':'Lying down'):value?.seated?'Seated':value?.grounded?'Standing / walking':undefined],
      ['Furniture',value?.seated?.target??value?.lying?.target],['Work',value?.work?.state],['Vehicle',value?.vehicleId],
      ['Gesture',value?.gesture],['Command',value?.command],['Override',value?.override],
      ['Conversation partner',value?.conversation?.partner??value?.chat?.with],['Speaking',value?.chat?.text],
      ['Shared outing',value?.sharedOuting],['Unhoused routine',value?.unhousedPhase]]
  }
}
export function npcInspector(panel,{read=fetch}={}) {
  let roster=new Map(),jobs=new Map(),homes=new Map(),active=new Set(),states=[],world
  let selected,previous,rendered,traitSignature,needSignature,socialSignature,full=false,remote,inflight,version=0,lastPoll=-Infinity
  const $=id=>panel.querySelector(id)
  const text=(id,value)=>{$(id).textContent=value??''}
  function close(){version++;inflight?.abort();inflight=null;selected=previous=rendered=traitSignature=needSignature=socialSignature=remote=undefined;full=false;lastPoll=-Infinity;panel.hidden=true}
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
  function facts(element,values) {
    const nodes=[]
    for(const [key,value] of values)if(value!==undefined&&value!==null&&value!=='') {
      const dt=document.createElement('dt'),dd=document.createElement('dd')
      dt.textContent=key;dd.textContent=readable(value);nodes.push(dt,dd)
    }
    if(!nodes.length){const dt=document.createElement('dt');dt.textContent='Not available';nodes.push(dt)}
    element.replaceChildren(...nodes)
  }
  function socialMemory(social) {
    const signature=JSON.stringify(social)
    if(signature===socialSignature)return
    socialSignature=signature
    const section=$('#inspect-social'),list=$('#inspect-contacts')
    section.hidden=!social
    if(!social)return
    text('#inspect-social-count',social.totalContacts?
      social.totalContacts+' contacts · '+social.knownNames+' names learned'+
      (social.totalContacts>social.detailedContacts?' · '+social.detailedContacts+' recent shown':''):
      'No conversations remembered yet')
    const openIds=new Set([...list.querySelectorAll('details[open]')].map(node=>node.dataset.id))
    list.replaceChildren(...social.contacts.map((contact,index)=>{
      const card=document.createElement('details'),head=document.createElement('summary')
      card.dataset.id=contact.id;card.open=openIds.has(contact.id)||(!openIds.size&&index===0)
      head.textContent=contact.name+' · '+contact.relationship+(contact.connection?' / '+contact.connection:'')+' · '+contact.conversations+' chats'
      const recognition=document.createElement('small')
      recognition.textContent=(contact.knowsName?'Knows their name':'Name not learned')+' · Last met '+clockText(contact.lastEncounter)
      const scores=document.createElement('div');scores.className='inspect-contact-scores'
      scores.textContent='Familiarity '+contact.familiarity+' · Affection '+contact.affection+' · Trust '+contact.trust
      const recaps=document.createElement('ul')
      for(const recap of contact.recaps) {
        const item=document.createElement('li'),time=document.createElement('small')
        time.textContent=clockText(recap.at)+' · '
        item.append(time,document.createTextNode(recap.summary));recaps.append(item)
      }
      card.append(head,recognition,scores,recaps);return card
    }))
  }
  function render() {
    if(!selected)return
    const record=roster.get(selected),streamed=states.find(n=>n.id===selected)
    const state=full&&remote?remote:streamed
    if(state)previous=state
    const details=residentDetails(record,jobs.get(record.job?.id),homes.get(record.home?.id),state,previous,active.has(selected))
    const signature=JSON.stringify(full?details:{...details,live:null})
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
    if(full) {
      socialMemory(details.social)
      facts($('#inspect-facts'),details.facts)
      facts($('#inspect-schedule'),details.schedule)
      bars($('#inspect-preferences'),details.preferences)
      facts($('#inspect-live'),details.live)
    }
  }
  async function poll(now=performance.now()) {
    if(!full||!selected||!world||inflight||now-lastPoll<1000)return
    const token=version,id=selected,revision=world.revision,request=new AbortController()
    lastPoll=now;inflight=request
    try {
      const response=await read('/npc-monitor?'+new URLSearchParams({revision:String(revision),stats:id}),{signal:request.signal})
      if(!response.ok)throw Error('Stats unavailable')
      const data=await response.json()
      if(version!==token||data.revision!==revision||data.stats?.id!==id)return
      remote=data.stats;render()
    } catch {
      if(version===token){remote=undefined;render()}
    } finally {if(inflight===request)inflight=null}
  }
  function open(id,poses,expanded=false) {
    if(!roster.has(id))return false
    close()
    states=poses;selected=id;full=expanded
    panel.classList.toggle('expanded',full);$('#inspect-full').hidden=!full
    panel.hidden=false;$('#inspect-social').hidden=true;render()
    if(full)poll()
    return true
  }
  $('#inspect-close').onclick=close
  return {close,poll,enter(next) {
    close();world=next
    roster=new Map((next.population?.npcs??[]).map(n=>[n.id,n]))
    jobs=new Map((next.population?.jobs??[]).map(j=>[j.id,j]))
    homes=new Map((next.population?.residences??[]).map(h=>[h.id,h]))
    active=new Set([...(next.npcActive??[]).map(n=>n.id),...(next.petActive??[])])
    states=[]
  },update(poses) {
    states=poses
    if(selected&&(!full||!remote))render()
  },select(id,poses) {
    if(!roster.has(id))return false
    if(selected===id){close();return true}
    return open(id,poses)
  },showStats(id,poses){return open(id,poses,true)}}
}
