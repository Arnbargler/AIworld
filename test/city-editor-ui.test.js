import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cityEditor } from '../client/city-editor.js'

// Exercise the actual editor's event handlers without a WebGL context or
// external browser dependency. Pixel appearance is a separate live playtest.
test('manual editor prepares, draws, places, undoes, saves, loads and starts a city',async()=>{
  const requests=[],frames=[],elements=new Map()
  let download
  const context=new Proxy({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)})},{
    get:(target,key)=>target[key]??(()=>{}),
    set:(target,key,val)=>(target[key]=val,true)
  })
  class El {
    constructor(tag='div'){
      this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.style={};this.value='';this.listeners={}
      this.classList={toggle(){}};this.checked=false;this.open=false
    }
    append(...items){this.children.push(...items)}
    replaceChildren(...items){this.children=items}
    querySelectorAll(s){return this.children.flatMap(c=>[...(s==='button'&&c.tagName==='BUTTON'||s==='[data-city-tool]'&&c.dataset.cityTool?[c]:[]),...c.querySelectorAll(s)])}
    setAttribute(){}
    addEventListener(n,f){this.listeners[n]=f}
    getContext(){return context}
    getBoundingClientRect(){return {left:0,top:0,width:1000,height:600}}
    focus(){}
    click(){return this.onclick?.()}
    showModal(){this.open=true}
    close(){this.open=false;this.listeners.close?.()}
  }
  const $=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id)}
  for(const tool of ['select','straight','curve','turnaround','building','lamp']){
    const b=new El('button');b.dataset.cityTool=tool;$('city-editor').append(b)
  }
  const tools=$('city-editor').querySelectorAll('[data-city-tool]')
  $('city-grid').checked=$('city-autoface').checked=true
  $('city-width').value=300
  const globals={document:{getElementById:$,createElement:tag=>new El(tag)},devicePixelRatio:1,
    ResizeObserver:class{observe(){}},requestAnimationFrame:f=>{frames.push(f);return frames.length},
    confirm:()=>true,fetch:async(url,opts)=>{
      requests.push({url,data:JSON.parse(opts.body)})
      return {ok:true,json:async()=>url==='/design-preview'?{pad:{x:0,z:0,hx:150,hz:150,y:10},width:300,size:2,colors:[5,5,5,5]}:{accepted:true}}
    }}
  const old=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL
  URL.createObjectURL=blob=>{download=blob;return 'blob:mock'}
  URL.revokeObjectURL=()=>{}
  try{
    const editor=cityEditor(),source={seed:'Editor',config:{population:12}}
    editor.sync({id:7,host:true,revision:4})
    editor.open(source)
    await $('city-prepare').click()
    assert.equal($('city-workspace').hidden,false)
    assert.equal(requests[0].data.width,300)
    const zoom=600/360
    const click=(x,z)=>$('city-canvas').onpointerdown({button:0,clientX:500+x*zoom,clientY:300+z*zoom})
    const choose=tool=>tools.find(b=>b.dataset.cityTool===tool).click()
    const count=label=>{const children=$('city-totals').children;return +children[children.findIndex(c=>c.textContent===label)+1].textContent}
    choose('straight');click(-100,0);click(100,0)
    assert.equal(count('Roads'),1,$('city-status').textContent)
    choose('building');click(-40,15)
    assert.equal(count('Buildings'),1,$('city-status').textContent)
    choose('lamp');click(30,8)
    assert.equal(count('Streetlights'),1,$('city-status').textContent)
    $('city-undo').click();assert.equal(count('Streetlights'),0)
    $('city-redo').click();assert.equal(count('Streetlights'),1)
    for(const draw of frames.splice(0))draw()
    $('city-save').click()
    const data=JSON.parse(await download.text())
    assert.equal(data.blueprint.roads.length,1)
    assert.equal(data.blueprint.buildings.length,1)
    assert.equal(data.blueprint.lamps.length,1)
    await $('city-file').onchange({target:{files:[download],value:'x'}})
    assert.equal(count('Buildings'),1)
    $('city-close').click();editor.open(source)
    assert.equal(count('Streetlights'),1)
    await $('city-start').click()
    const start=requests.at(-1)
    assert.equal(start.url,'/design-start')
    assert.equal(start.data.id,7)
    assert.equal(start.data.revision,4)
    assert.deepEqual(start.data.blueprint,data.blueprint)
    assert.equal($('city-editor').open,false)
  }finally{
    URL.createObjectURL=create;URL.revokeObjectURL=revoke
    for(const [key,desc] of old)if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key]
  }
})
