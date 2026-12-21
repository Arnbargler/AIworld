// Only names and stable demographic fields come from world generation.
// Status refreshes do not recreate rows, move them, or reset scroll.
export function sortedResidents(records) {
  const surname=record=>record.lastName??record.name.split(' ').at(-1)
  return records.map((record,index)=>({record,index,
    label:record.lastName&&record.firstName?record.lastName+', '+record.firstName:record.name}))
    .sort((a,b)=>Number(a.record.species!=='human')-Number(b.record.species!=='human')||
      surname(a.record).localeCompare(surname(b.record),'en')||
      (a.record.firstName??a.record.name).localeCompare(b.record.firstName??b.record.name,'en')||
      a.record.id.localeCompare(b.record.id))
}
const fallback=(record,active)=>active?'Loading activity…':record.species==='human'?
  (record.home?'Sleeping at home':'Unhoused · inactive'):'Resting'

export function npcRosterPanel(panel,{onSelect,onClear,onRoute,onOpen=()=>{},routeEnabled=()=>true,read=fetch}={}) {
  const grid=panel.querySelector('#npc-roster-grid'),filter=panel.querySelector('#npc-roster-filter')
  const count=panel.querySelector('#npc-roster-count'),caption=document.querySelector('#npc-route-caption')
  const clear=panel.querySelector('#npc-roster-clear'),close=panel.querySelector('#npc-roster-close')
  const empty=panel.querySelector('#npc-roster-empty')
  let world,rows=[],selected=null,version=0,inflight=null,lastRoster=-Infinity,lastRoute=-Infinity
  const selectedRow=()=>rows.find(row=>row.record.id===selected)
  function updateCaption(route) {
    const row=selectedRow()
    caption.hidden=!row||!routeEnabled()
    if(!row) {caption.textContent='';return}
    const status=route?.activity??row.status.textContent
    const text=row.record.name+' · '+status+' · '+(route?route.path.length?'Cyan: remaining route':route.position?'No current route':'No spawned position':'Loading route…')+' · N roster'
    if(caption.textContent!==text)caption.textContent=text
  }
  function filterRows() {
    const q=filter.value.trim().toLowerCase()
    let n=0
    for(const row of rows) {
      row.button.hidden=!!q&&!row.search.includes(q)&&!row.status.textContent.toLowerCase().includes(q)
      if(!row.button.hidden)n++
    }
    count.textContent=(q?n+' of ':'')+rows.length+' residents & animals'
    empty.hidden=n!==0
  }
  function statusRows(activities) {
    let changed=false
    for(const row of rows) {
      const status=activities[row.index]??'Unknown'
      if(row.status.textContent!==status) {
        row.status.textContent=status
        row.button.title=row.label+' · '+status
        changed=true
      }
    }
    if(changed&&filter.value.trim())filterRows()
  }
  function select(row) {
    selected=row.record.id
    for(const r of rows)r.button.setAttribute('aria-pressed',String(r===row))
    clear.disabled=false
    panel.hidden=true
    version++;lastRoute=-Infinity
    onRoute(null)
    onSelect(row.record)
    updateCaption()
    poll()
  }
  function clearSelection() {
    selected=null
    for(const row of rows)row.button.setAttribute('aria-pressed','false')
    clear.disabled=true
    version++;lastRoute=-Infinity
    onRoute(null)
    onClear?.()
    caption.hidden=true
  }
  async function poll(now=performance.now()) {
    const roster=!panel.hidden&&now-lastRoster>=1000
    const route=!!selected&&routeEnabled()&&now-lastRoute>=400
    if(!world||inflight||(!roster&&!route))return
    const token=version,revision=world.revision,chosen=route?selected:null
    const query=new URLSearchParams({revision:String(revision)})
    if(roster)query.set('roster','1')
    if(chosen)query.set('selected',chosen)
    const request=new AbortController()
    inflight=request
    try {
      const response=await read('/npc-monitor?'+query,{signal:request.signal})
      if(!response.ok)throw Error('Monitor unavailable')
      const data=await response.json()
      if(token!==version||data.revision!==revision)return
      if(roster&&Array.isArray(data.activities)) {
        lastRoster=now
        statusRows(data.activities)
        if(count.textContent.startsWith('Roster update unavailable'))filterRows()
      }
      if(chosen===selected&&route&&routeEnabled()) {
        lastRoute=now
        onRoute(data.selected??null)
        updateCaption(data.selected)
      }
    } catch {
      if(token!==version)return
      if(roster){lastRoster=now;count.textContent='Roster update unavailable · retrying'}
      if(route){lastRoute=now;onRoute(null);updateCaption(null)}
    } finally {
      if(inflight===request)inflight=null
    }
  }
  function enter(next) {
    inflight?.abort();inflight=null
    version++;world=next;selected=null;rows=[];lastRoster=lastRoute=-Infinity
    panel.hidden=true;caption.hidden=true;clear.disabled=true;filter.value=''
    const active=new Set([...(next.population?next.npcActive??[]:[]).map(n=>n.id),...(next.petActive??[])])
    const fragment=document.createDocumentFragment()
    for(const {record,index,label} of sortedResidents(next.population?.npcs??[])) {
      const button=document.createElement('button'),name=document.createElement('span'),status=document.createElement('span')
      button.type='button';button.className='npc-roster-row'
      button.dataset.gender=record.gender??'animal'
      button.setAttribute('aria-pressed','false')
      name.className='npc-roster-name';name.textContent=label
      status.className='npc-roster-activity';status.textContent=fallback(record,active.has(record.id))
      button.title=label+' · '+status.textContent
      button.append(name,status)
      const row={record,index,label,button,status,search:(record.name+' '+label).toLowerCase()}
      button.onclick=()=>select(row)
      rows.push(row);fragment.append(button)
    }
    grid.replaceChildren(fragment)
    grid.scrollTop=0
    filterRows()
  }
  function hide(){panel.hidden=true}
  function show() {
    if(!world)return
    panel.hidden=false;lastRoster=-Infinity
    onOpen()
    poll()
  }
  close.onclick=hide
  clear.onclick=clearSelection
  filter.oninput=filterRows
  return {enter,show,hide,toggle:()=>panel.hidden?show():hide(),get open(){return !panel.hidden},
    get selection(){return selected},poll,
    showRoute(enabled){caption.hidden=!enabled||!selected;if(enabled){lastRoute=-Infinity;poll()}else onRoute(null)},
    offline(){inflight?.abort();inflight=null;version++;world=null;selected=null;panel.hidden=true;caption.hidden=true;onRoute(null)}
  }
}
