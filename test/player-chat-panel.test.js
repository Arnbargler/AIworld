import test from 'node:test'
import assert from 'node:assert/strict'
import { playerChatPanel } from '../client/player-chat-panel.js'

class Node {
  children=[];listeners={};value='';hidden=false;disabled=false;scrollHeight=0;scrollTop=0;clientHeight=100
  constructor(text=''){this.textContent=text
    const names=new Set()
    this.classList={toggle:(name,on)=>on?names.add(name):names.delete(name),contains:name=>names.has(name)}
  }
  get options(){return this.children}
  get firstChild(){return this.children[0]}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node)}}
  add(node){this.append(node);if(this.children.length===1)this.value=node.value}
  replaceChildren(...nodes){this.children=[];this.value='';this.append(...nodes)}
  remove(){this.parent.children=this.parent.children.filter(n=>n!==this)}
  addEventListener(name,fn){this.listeners[name]=fn}
  event(name){this.listeners[name]?.({preventDefault(){}})}
  setAttribute(){}
  focus(){this.focused=true}
  contains(node){return node===this||this.children.includes(node)}
}

test('chat panel dropdown, acknowledgement, typed text, one-shot events, busy state and Escape/end flow',()=>{
  const saved={document:globalThis.document,Option:globalThis.Option}
  const body=new Node(),panel=new Node(),nodes={}
  for(const id of ['chat-log','chat-target','chat-start','chat-end','chat-form','chat-message','chat-send','chat-status','chat-collapse'])nodes[id]=new Node()
  panel.querySelector=id=>nodes[id.slice(1)]
  panel.append(...Object.values(nodes))
  globalThis.document={body,createElement:()=>new Node(),createTextNode:text=>new Node(text)}
  globalThis.Option=class extends Node{constructor(text,value){super(text);this.value=value}}
  try {
    const commands=[]
    let released=0,focused=0
    const chat=playerChatPanel(panel,{send:msg=>(commands.push(msg),true),releaseWorld:()=>released++,focusWorld:()=>focused++})
    chat.enter()
    chat.update({state:{ack:0,targets:[{id:'npc:a',name:'Susan Smith'}]}})
    const target=nodes['chat-target'],input=nodes['chat-message'],status=nodes['chat-status'],log=nodes['chat-log']
    assert.equal(target.options[1].textContent,'Susan Smith')
    assert.equal(nodes['chat-start'].disabled,true)
    target.value='npc:a';target.event('change');nodes['chat-start'].event('click')
    assert.equal(chat.engaged,true)
    assert.deepEqual(commands[0],{type:'playerChat',action:'start',target:'npc:a'})
    chat.update({state:{ack:1,targets:[],active:{id:'npc:a',name:'Susan Smith',state:'ready'}}})
    assert.equal(input.disabled,false);assert.ok(input.focused);assert.ok(released)
    input.value='Hello <b>literal text</b>';input.event('input');nodes['chat-form'].event('submit')
    assert.equal(input.disabled,true)
    assert.equal(commands[1].text,'Hello <b>literal text</b>')
    chat.update({state:{ack:2,targets:[],active:{id:'npc:a',name:'Susan Smith',state:'thinking'}},
      events:[{seq:1,time:'09:30',name:'You',text:commands[1].text,own:true}]})
    assert.match(status.textContent,/Waiting/)
    const reply={seq:2,time:'09:30',name:'Susan Smith',text:'Hello!'}
    chat.update({state:{ack:2,targets:[],active:{id:'npc:a',name:'Susan Smith',state:'ready'}},events:[reply]})
    chat.update({events:[reply]})
    assert.equal(log.children.length,2)
    assert.equal(log.children[0].children[2].textContent,commands[1].text,'text not HTML')
    assert.equal(input.disabled,false)
    assert.equal(chat.finish(),true)
    assert.equal(commands[2].action,'end')
    chat.update({state:{ack:3,targets:[],notice:'Conversation ended'}})
    assert.equal(chat.engaged,false);assert.equal(focused,1);assert.equal(input.disabled,true)
    chat.enter();assert.equal(log.children.length,0)
    // Right-click does not rely on a fresh dropdown snapshot.
    assert.equal(chat.startConversation('npc:out-of-date-dropdown'),true)
    assert.deepEqual(commands[3],{type:'playerChat',action:'start',target:'npc:out-of-date-dropdown'})
    assert.equal(chat.engaged,true)
    chat.update({state:{ack:1,targets:[],notice:'Resident is no longer available or close enough'}})
    assert.equal(chat.engaged,false);assert.equal(input.disabled,true)
    assert.match(status.textContent,/no longer available/)
  }finally{
    for(const [k,v] of Object.entries(saved))if(v===undefined)delete globalThis[k];else globalThis[k]=v
  }
})
