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

export function npcRosterPanel(panel,{onSelect,onFollow,onStats,onClear,onRoute,onPositions,onOpen=()=>{},routeEnabled=()=>true,read=fetch}={}) {
  const grid=panel.querySelector('#npc-roster-grid'),filter=panel.querySelector('#npc-roster-filter')
  const count=panel.querySelector('#npc-roster-count'),caption=document.querySelector('#npc-route-caption')
  const clear=panel.querySelector('#npc-roster-clear'),close=panel.querySelector('#npc-roster-close')
  const empty=panel.querySelector('#npc-roster-empty')
  const menu=panel.querySelector('#npc-roster-menu'),menuName=panel.querySelector('#npc-roster-menu-name')
  const follow=panel.querySelector('#npc-roster-follow')
  let world,rows=[],selected=null,actionRow=null,version=0,inflight=null,lastRoster=-Infinity,lastRoute=-Infinity
  let positionsEnabled=false,positionsVersion=0,lastPositions=-Infinity
  function dismissMenu() {actionRow=null;menu.hidden=true}
  function showMenu(row,event) {
    actionRow=row
    menuName.textContent=row.record.name
    follow.disabled=!row.spawned
    follow.title=row.spawned?'Teleport nearby and automatically follow':'No spawned position'
    menu.hidden=false
    const rect=row.button.getBoundingClientRect(),size=menu.getBoundingClientRect()
    const x=event?.clientX||rect.left,y=event?.clientY||rect.bottom
    menu.style.left=Math.max(8,Math.min(innerWidth-size.width-8,x+8))+'px'
    menu.style.top=Math.max(8,Math.min(innerHeight-size.height-8,y+8))+'px'
  }
  panel.querySelector('#npc-roster-menu-close').onclick=dismissMenu
  panel.querySelector('#npc-roster-path').onclick=()=>{if(actionRow)select(actionRow)}
  follow.onclick=()=>{
    if(!actionRow?.spawned)return
    const record=actionRow.record;hide();onFollow?.(record)
  }
  panel.querySelector('#npc-roster-stats').onclick=()=>{
    if(!actionRow)return
    const record=actionRow.record;hide();onStats?.(record)
  }
  panel.addEventListener('click',event=>{
    if(actionRow&&!menu.contains(event.target)&&!event.target.closest?.('.npc-roster-row'))dismissMenu()
  })
  panel.addEventListener('contextmenu',event=>event.preventDefault())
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
    hide()
    version++;lastRoute=-Infinity
    onRoute(null)
    onSelect(row.record)
    updateCaption()
    poll()
  }
  function clearSelection() {
    selected=null
    for(const row of rows)row.button.setAttribute('aria-pressed','false')
    dismissMenu()
    clear.disabled=true
    version++;lastRoute=-Infinity
    onRoute(null)
    onClear?.()
    caption.hidden=true
  }
  async function poll(now=performance.now()) {
    const roster=!panel.hidden&&now-lastRoster>=1000
    const route=!!selected&&routeEnabled()&&now-lastRoute>=400
    const positions=positionsEnabled&&now-lastPositions>=400
    if(!world||inflight||(!roster&&!route&&!positions))return
    const token=version,revision=world.revision,chosen=route?selected:null,positionToken=positionsVersion
    const query=new URLSearchParams({revision:String(revision)})
    if(roster)query.set('roster','1')
    if(positions)query.set('positions','1')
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
      if(positions&&positionsEnabled&&positionToken===positionsVersion&&Array.isArray(data.positions)){
        lastPositions=now;onPositions?.(data.positions)
      }
      if(chosen===selected&&route&&routeEnabled()) {
        lastRoute=now
        onRoute(data.selected??null)
        updateCaption(data.selected)
      }
    } catch {
      if(token!==version)return
      if(roster){lastRoster=now;count.textContent='Roster update unavailable · retrying'}
      if(positions&&positionsEnabled&&positionToken===positionsVersion){lastPositions=now;onPositions?.(null)}
      if(route){lastRoute=now;onRoute(null);updateCaption(null)}
    } finally {
      if(inflight===request)inflight=null
    }
  }
  function enter(next) {
    inflight?.abort();inflight=null
    positionsVersion++;lastPositions=-Infinity;onPositions?.(null)
    version++;world=next;selected=null;rows=[];lastRoster=lastRoute=-Infinity;dismissMenu()
    panel.hidden=true;caption.hidden=true;clear.disabled=true;filter.value=''
    const active=new Set([...(next.population?next.npcActive??[]:[]).map(n=>n.id),...(next.petActive??[])])
    const spawned=new Set([...active,...(next.spawnNpcs??[]).map(n=>n.npcId)])
    const fragment=document.createDocumentFragment()
    for(const {record,index,label} of sortedResidents(next.population?.npcs??[])) {
      const button=document.createElement('button'),name=document.createElement('span'),status=document.createElement('span')
      button.type='button';button.className='npc-roster-row'
      button.dataset.gender=record.gender??'animal'
      button.setAttribute('aria-pressed','false')
      button.setAttribute('aria-haspopup','true')
      name.className='npc-roster-name';name.textContent=label
      status.className='npc-roster-activity';status.textContent=fallback(record,active.has(record.id))
      button.title=label+' · '+status.textContent
      button.append(name,status)
      const row={record,index,label,button,status,spawned:spawned.has(record.id),search:(record.name+' '+label).toLowerCase()}
      button.onclick=event=>showMenu(row,event)
      button.oncontextmenu=event=>{event.preventDefault();showMenu(row,event)}
      rows.push(row);fragment.append(button)
    }
    grid.replaceChildren(fragment)
    grid.scrollTop=0
    filterRows()
  }
  function hide(){dismissMenu();panel.hidden=true}
  function show() {
    if(!world)return
    panel.hidden=false;lastRoster=-Infinity
    onOpen()
    poll()
  }
  close.onclick=hide
  clear.onclick=clearSelection
  filter.oninput=()=>{dismissMenu();filterRows()}
  return {enter,show,hide,locate(id){
    const row=rows.find(r=>r.record.id===id)
    if(!row)return false
    select(row);return true
  },toggle:()=>panel.hidden?show():hide(),get open(){return !panel.hidden},
    togglePositions(){
      positionsEnabled=!positionsEnabled;positionsVersion++;lastPositions=-Infinity
      onPositions?.(positionsEnabled?[]:null)
      if(positionsEnabled)poll()
      return positionsEnabled
    },
    get selection(){return selected},get menuOpen(){return !!actionRow},dismissMenu,poll,
    showRoute(enabled){caption.hidden=!enabled||!selected;if(enabled){lastRoute=-Infinity;poll()}else onRoute(null)},
    offline(){positionsVersion++;lastPositions=-Infinity;onPositions?.(null);inflight?.abort();inflight=null;version++;world=null;selected=null;hide();caption.hidden=true;onRoute(null)}
  }
}
