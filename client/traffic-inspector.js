// Small live panel, updated only when a sampled inspector packet arrives.
const label={following:'Following',vehicle:'Vehicle clearance',junction:'Junction reservation',signal:'Waiting at traffic light',
  downstream:'All exits full',pedestrian:'Yielding to person / obstacle',stop:'Intersection closed · pedestrian nearby',road:'Steering pavement clearance'}
const reason=n=>n.doorOpen?'At bus stop':label[n.reason]??(n.speed>0?'Moving':'Stopped, no recorded wait')
const position=p=>p?'X '+p.x+' · Y '+p.y+' · Z '+p.z+' m':'—'
const car=(id,type)=>(type==='bus'?'Bus #':'Car #')+id
function blockerText(b){
  if(!b)return 'No specific blocker recorded'
  if(b.kind==='car')return car(b.id,b.type)+(b.via==='safety veto'?' (swept safety veto)':'')
  return (b.name??b.kind)+(b.state?' · '+b.state:'')+
    (b.waitingForCar!=null?' · waiting for '+car(b.waitingForCar):b.avoidingCar!=null?' · bypassing '+car(b.avoidingCar):'')+' · '+position(b.position)
}
export function trafficInspectorPanel({onSelect,onMap,onLocateResident}){
  const byId=id=>document.getElementById(id)
  const rows=byId('traffic-waiters'),detail=byId('traffic-detail'),actions=byId('traffic-inspector-actions')
  let selected=null,sample=null,selectedDetail=null
  function button(text,action){
    const b=document.createElement('button')
    b.type='button';b.textContent=text;b.onclick=action;return b
  }
  function select(id){
    selected=id
    selectedDetail=sample?.longest.find(c=>c.nodes[0]?.id===id)??null
    onSelect(id);render()
  }
  function render(){
    rows.replaceChildren()
    if(!sample)rows.textContent='Sampling live traffic…'
    else if(!sample.longest.length)rows.textContent='No vehicles currently waiting.'
    else for(const chain of sample.longest){
      const n=chain.nodes[0]
      const b=button(car(n.id,n.type)+' · '+n.wait.toFixed(1)+' s · '+reason(n),()=>select(n.id))
      b.setAttribute('aria-pressed',String(selected===n.id));rows.append(b)
    }
    detail.replaceChildren()
    detail.hidden=actions.hidden=selected==null
    if(selected==null)return
    const line=text=>{const el=document.createElement('div');el.textContent=text;detail.append(el)}
    const chain=selectedDetail
    const n=chain?.nodes[0]
    if(!n){line(car(selected)+' · awaiting live details (locator stays selected)');return}
    line(car(n.id,n.type)+' · '+reason(n)+' · '+n.wait.toFixed(1)+' s · '+n.speed.toFixed(1)+' km/h · '+position(n.position))
    line('Lane '+n.lane+' / run '+n.run+(n.turning?' · turning':'')+' → lane '+n.nextLane+
      ' · junction '+(n.approachNode??'—')+' · held: '+(n.held.map(r=>r.node+' ('+r.phase+')').join(', ')||'none'))
    if(n.route)line('Bus route: '+n.route)
    if(n.signal)line('Traffic light: '+n.signal.aspect+(n.signal.stage==='allred'?' · all-red clearance':''))
    if(n.steering)line('Local steering: '+n.steering.offset.toFixed(2)+' m → '+n.steering.target.toFixed(2)+' m ('+
      (n.steering.target===0?'returning to lane':n.steering.target>0?'right':'left')+')')
    if(n.reason&&n.reason!=='signal')line('Immediate blocker: '+blockerText(n.blocker))
    if(chain.nodes.length>1||n.blocker?.waitingForCar!=null){
      line('Wait chain: '+chain.nodes.map(c=>car(c.id,c.type)+' ['+reason(c)+']'+
        (c.blocker&&c.blocker.kind!=='car'?' → '+blockerText(c.blocker):'')).join(' → ')+
        (chain.cycle?' → mutual wait / cycle':chain.truncated?' → … (sample limit)':''))
    }else if(chain.cycle)line('Mutual wait / cycle')
    const rootBlocker=chain.nodes.at(-1)?.blocker
    const closure=chain.nodes.find(c=>c.blocker?.via==='junction closure')?.blocker
    if(closure){
      line('Closure trigger: '+(closure.name??'Resident')+' · '+closure.junctionDistance.toFixed(1)+' m from junction · one sampled pedestrian')
      line('Junction centre: '+position(closure.junctionPosition))
    }
    const resident=closure??rootBlocker
    if(resident?.kind==='resident'&&resident.id!=null&&onLocateResident)
      detail.append(button('Locate '+(resident.name??'resident'),()=>onLocateResident(resident.id)))
    if(rootBlocker?.waypoint)line('Blocking '+(rootBlocker.kind==='pet'?'pet':'Sim')+' waypoint: '+position(rootBlocker.waypoint)+
      (rootBlocker.refuge?' · refuge: '+position(rootBlocker.refuge):''))
    if(n.reason==='downstream')line('No permitted exit had enough receiving space.')
    for(const c of chain.nodes.slice(1))detail.append(button('Locate '+car(c.id,c.type),()=>select(c.id)))
    const last=chain.nodes.at(-1)?.blocker
    if(last?.kind==='car'&&!chain.nodes.some(c=>c.id===last.id))detail.append(button('Locate '+car(last.id,last.type),()=>select(last.id)))
  }
  byId('traffic-map').onclick=()=>{if(selected!=null)onMap()}
  byId('traffic-clear').onclick=()=>select(null)
  return {update(data){
    if(!data)return
    const next=data.selected?.nodes[0]?.id===selected?data.selected:data.longest.find(c=>c.nodes[0]?.id===selected)
    if(next?.nodes[0]?.id===selected)selectedDetail=next
    sample=data
    render()
  },reset(clear=true){
    sample=selectedDetail=null
    if(clear){selected=null;onSelect(null)}
    render()
  }}
}
