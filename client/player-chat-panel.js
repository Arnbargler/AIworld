// Server-authoritative state and one-shot speech events. All spoken content
// is rendered as text, never interpreted as HTML or input commands.
export function playerChatPanel(panel,{send,focusWorld,releaseWorld,onEngage}={}) {
  const $=id=>panel.querySelector('#'+id)
  const log=$('chat-log'),target=$('chat-target'),start=$('chat-start'),end=$('chat-end'),
    form=$('chat-form'),input=$('chat-message'),submit=$('chat-send'),status=$('chat-status'),collapse=$('chat-collapse')
  let state={targets:[]},pending='',lastSeq=0,signature='',sentText=''
  const expanded=value=>{
    panel.classList.toggle('collapsed',!value)
    collapse.textContent=value?'−':'+'
    collapse.setAttribute('aria-expanded',String(value))
    collapse.setAttribute('aria-label',value?'Collapse chat history':'Expand chat history')
  }
  const render=()=>{
    const active=state.active,engaged=!!active||pending==='start'
    panel.classList.toggle('engaged',engaged);document.body.classList.toggle('chatting',engaged)
    const options=active?[{id:active.id,name:active.name}]:state.targets??[]
    const nextSignature=JSON.stringify(options)
    if(nextSignature!==signature) {
      const previous=target.value
      target.replaceChildren()
      if(!options.length)target.add(new Option('No nearby residents',''))
      else {
        if(!active)target.add(new Option('Choose a nearby resident',''))
        for(const person of options)target.add(new Option(person.name,person.id))
        if([...target.options].some(o=>o.value===previous))target.value=previous
      }
      signature=nextSignature
    }
    if(active)target.value=active.id
    target.disabled=engaged||!options.length;start.hidden=engaged;start.disabled=!target.value||!!pending
    end.hidden=!engaged;end.disabled=pending==='end'
    input.disabled=!active||active.state!=='ready'||!!pending
    submit.disabled=input.disabled||!input.value.trim()
    input.placeholder=active?'Say something to '+active.name:'Choose someone to talk to'
    status.textContent=pending==='start'?'Starting conversation…':pending==='end'?'Ending conversation…':
      active?.state==='thinking'?'Waiting for '+active.name+' to reply…':active?.state==='queued'?'Waiting for Colossus AI…':
      state.notice||(active?'Talking to '+active.name+' · Esc to end':'Listen within 8 m · Talk within 5 m')
  }
  function request(action,fields={}) {
    if(!send({type:'playerChat',action,...fields})){
      status.textContent='Disconnected or network busy. Try again.'
      return false
    }
    // A rejected command may leave server state unchanged; server sends an
    // explicit acknowledgement even then (see session playerChat dispatch).
    pending=action;render();return true
  }
  function finish() {
    if(!state.active&&pending!=='start')return false
    if(pending!=='end')request('end')
    return true
  }
  function focus() {
    if(panel.hidden)return
    expanded(true);releaseWorld()
    if(state.active&&!input.disabled)input.focus()
    else if(!target.disabled)target.focus()
    else log.focus()
  }
  target.addEventListener('change',render)
  input.addEventListener('input',render)
  function startConversation(id) {
    if(!id||panel.hidden||state.active||pending)return false
    expanded(true);releaseWorld()
    if(!request('start',{target:id}))return false
    onEngage?.()
    return true
  }
  start.addEventListener('click',()=>startConversation(target.value))
  end.addEventListener('click',finish)
  form.addEventListener('submit',event=>{
    event.preventDefault()
    const text=input.value.trim()
    if(!text||submit.disabled)return
    if(request('say',{text})){sentText=text;input.value='';render()}
  })
  collapse.addEventListener('click',()=>expanded(panel.classList.contains('collapsed')))
  return {
    get engaged(){return !!state.active||pending==='start'||pending==='end'},
    contains:element=>panel.contains(element),
    focus,finish,startConversation,
    enter(){
      state={targets:[]};pending='';lastSeq=0;signature='';sentText='';input.value='';log.replaceChildren()
      panel.hidden=false;expanded(true);render()
    },
    offline(){
      state={targets:[]};pending='';render();panel.hidden=true
    },
    update(packet) {
      if(!packet)return
      const before=state.active,wasPending=pending
      if(packet.state) {
        const ack=packet.state.ack!==state.ack
        state=packet.state
        if(ack||(!state.active&&before))pending=''
        if(wasPending==='say'&&!pending&&state.active?.state==='ready'&&state.notice&&sentText)input.value=sentText
        if(!pending)sentText=''
      }
      const stick=log.scrollHeight-log.scrollTop-log.clientHeight<20
      for(const e of packet.events??[]) {
        if(e.seq<=lastSeq)continue
        lastSeq=e.seq
        const line=document.createElement('div'),time=document.createElement('time'),name=document.createElement('b')
        line.className='chat-line'+(e.own?' own':'');time.textContent=e.time;name.textContent=e.name+': '
        line.append(time,name,document.createTextNode(e.text));log.append(line)
        while(log.children.length>100)log.firstChild.remove()
      }
      if(stick)log.scrollTop=log.scrollHeight
      render()
      if(!before&&state.active){expanded(true);releaseWorld();onEngage?.();input.focus()}
      else if(before&&!state.active){focusWorld?.()}
      else if(state.active?.state==='ready'&&before?.state!=='ready'&&!input.disabled)input.focus()
    }
  }
}
