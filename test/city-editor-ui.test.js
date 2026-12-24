import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cityEditor } from '../client/city-editor.js'
import { compileCity,emptyBlueprint,snapBuilding } from '../client/city-blueprint.js'

// Exercise the actual editor's event handlers without a WebGL context or
// external browser dependency. Pixel appearance is a separate live playtest.
test('manual editor prepares, draws, places, undoes, saves, loads and starts a city',async()=>{
  const requests=[],frames=[],elements=new Map()
  let download,observe
  const context=new Proxy({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)})},{
    get:(target,key)=>target[key]??(()=>{}),
    set:(target,key,val)=>(target[key]=val,true)
  })
  class El {
    constructor(tag='div'){
      this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.style={};this.value='';this.listeners={}
      this.classList={toggle(){}};this.checked=false;this.open=false;this.attrs={}
    }
    append(...items){this.children.push(...items)}
    replaceChildren(...items){this.children=items}
    querySelectorAll(s){return this.children.flatMap(c=>[...(c.tagName===s.toUpperCase()||s==='[data-city-tool]'&&c.dataset.cityTool?[c]:[]),...c.querySelectorAll(s)])}
    setAttribute(n,v){this.attrs[n]=v}
    setPointerCapture(){}
    addEventListener(n,f){this.listeners[n]=f}
    getContext(){return context}
    getBoundingClientRect(){return {left:0,top:0,width:1000,height:600}}
    focus(){}
    click(){return this.onclick?.()}
    showModal(){this.open=true}
    close(){this.open=false;this.listeners.close?.()}
  }
  const $=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id)}
  for(const tool of ['select','roads','building','lamp','busRoute','signal']){
    const b=new El('button');b.dataset.cityTool=tool;$('city-editor').append(b)
  }
  const tools=$('city-editor').querySelectorAll('[data-city-tool]')
  $('city-grid').checked=$('city-autoface').checked=$('city-road-snap').checked=true
  $('city-width').value=300
  const globals={document:{getElementById:$,createElement:tag=>new El(tag)},devicePixelRatio:1,
    ResizeObserver:class{observe(){}},IntersectionObserver:class{constructor(cb){observe=cb} observe(){} unobserve(){} disconnect(){}},requestAnimationFrame:f=>{frames.push(f);return frames.length},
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
    const chooseMode=tool=>tools.find(b=>b.dataset.cityTool===tool).click()
    assert.equal($('city-building-options').hidden,true)
    chooseMode('building')
    assert.equal($('city-building-options').hidden,false)
    assert.equal($('city-road-options').hidden,true)
    const sections=()=>$('city-models').querySelectorAll('details')
    assert.deepEqual(sections().map(d=>d.children[0].textContent),['Residential','Recreational','Public services','Restaurants','Shops & offices','Religious','Transport'])
    assert.equal($('city-models').querySelectorAll('button').length,42)
    const residential=sections().find(d=>d.dataset.category==='residential')
    const services=sections().find(d=>d.dataset.category==='services')
    assert.equal(residential.open,true);assert.equal(services.open,false)
    residential.open=false;residential.ontoggle()
    services.open=true;services.ontoggle()
    const card=$('city-models').querySelectorAll('button').find(b=>b.dataset.model==='house')
    assert.equal(card.children[0].tagName,'CANVAS')
    assert.equal(card.children[1].textContent,'House1')
    observe([{isIntersecting:true,target:card.children[0]}])
    assert.equal(card.children[0].dataset.drawn,'true')
    $('city-search').value='House1';$('city-search').oninput()
    const cached=$('city-models').querySelectorAll('button').find(b=>b.dataset.model==='house')
    assert.equal(cached.children[0],card.children[0])
    assert.equal(sections().length,1);assert.equal(sections()[0].open,true)
    $('city-search').value='';$('city-search').oninput()
    assert.equal(sections().find(d=>d.dataset.category==='residential').open,false)
    assert.equal(sections().find(d=>d.dataset.category==='services').open,true)
    chooseMode('roads')
    assert.equal($('city-catalogue-title').textContent,'Road catalogue')
    assert.equal($('city-road-options').hidden,false)
    assert.equal($('city-building-options').hidden,true)
    const roadCards=$('city-road-models').querySelectorAll('button')
    assert.deepEqual(roadCards.map(b=>b.children[1].textContent),['Straight road','Curved road','Turnaround'])
    const zoom=600/360
    const click=(x,z)=>$('city-canvas').onpointerdown({button:0,clientX:500+x*zoom,clientY:300+z*zoom})
    const choose=tool=>{const card=roadCards.find(b=>b.dataset.roadKind===tool);if(card){chooseMode('roads');card.click()}else chooseMode(tool)}
    const gesture=(x,z,dx=0,dy=0,cancelled=false)=>{
      const event={button:2,pointerId:2,clientX:500+x*zoom,clientY:300+z*zoom,preventDefault(){}}
      $('city-canvas').onpointerdown(event)
      const release={...event,clientX:event.clientX+dx,clientY:event.clientY+dy}
      if(dx||dy)$('city-canvas').onpointermove(release)
      if(cancelled)$('city-canvas').onpointercancel(release)
      else $('city-canvas').onpointerup(release)
    }
    const count=label=>{const children=$('city-totals').children;return +children[children.findIndex(c=>c.textContent===label)+1].textContent}
    choose('curve');click(-100,-50);click(-70,-30)
    assert.equal($('city-tool-tip').textContent,'Click the end point.')
    gesture(-50,-30,22,8) // pan must NOT cancel the curve
    assert.equal($('city-tool-tip').textContent,'Click the end point.')
    $('city-fit').click()
    gesture(-50,-30,1,1) // minor movement is still a right click
    assert.match($('city-tool-tip').textContent,/Click start, bend control point/)
    assert.equal(count('Roads'),0)
    assert.equal($('city-catalogue-title').textContent,'Road catalogue')
    gesture(-50,-30) // idle right click exits the tool
    assert.equal($('city-catalogue-title').textContent,'Selection')
    chooseMode('roads')
    assert.equal(roadCards.find(b=>b.dataset.roadKind==='curve').attrs['aria-pressed'],'true')
    click(-100,-50);gesture(-50,-30,0,0,true)
    assert.match($('city-tool-tip').textContent,/Click the curve control point/)
    gesture(-50,-30)
    choose('straight');click(-100,0);click(100,0)
    assert.equal(count('Roads'),1,$('city-status').textContent)
    const hover=(x,z)=>$('city-canvas').onpointermove({clientX:500+x*zoom,clientY:300+z*zoom})
    const draw=()=>{for(const callback of frames.splice(0))callback()}
    hover(94,6);draw()
    assert.match($('city-map-info').textContent,/Road end · snapped/)
    click(94,6);click(100,60)
    assert.equal(count('Roads'),2,$('city-status').textContent)
    hover(.7,6);draw()
    assert.match($('city-map-info').textContent,/Street centre · snapped/)
    click(.7,6);click(.7,-60)
    assert.equal(count('Roads'),3,$('city-status').textContent)
    hover(.8,3);draw()
    assert.match($('city-map-info').textContent,/Junction · snapped/)
    $('city-road-snap').checked=false;hover(94,6);draw()
    assert.equal($('city-map-info').dataset.snapped,'false')
    $('city-road-snap').checked=true

    choose('signal')
    assert.equal($('city-signal-options').hidden,false)
    click(.7,0)
    assert.equal(count('Signalized junctions'),1,$('city-status').textContent)
    click(.7,0);assert.equal(count('Signalized junctions'),0)
    $('city-undo').click();assert.equal(count('Signalized junctions'),1)
    $('city-redo').click();assert.equal(count('Signalized junctions'),0)
    click(.7,0);assert.equal(count('Signalized junctions'),1)
    choose('building')
    assert.equal($('city-building-options').hidden,false)
    assert.equal(sections().find(d=>d.dataset.category==='residential').open,false)
    gesture(-40,15)
    assert.equal($('city-catalogue-title').textContent,'Selection')
    assert.equal(count('Buildings'),0)
    choose('building');click(-40,15)
    assert.equal(count('Buildings'),1,$('city-status').textContent)
    choose('lamp')
    assert.equal($('city-lamp-options').hidden,false)
    assert.equal($('city-building-options').hidden,true)
    click(30,8)
    // Cancelling a duplication preserves the original object and adds nothing.
    gesture(30,8);click(30,5);$('city-duplicate').click()
    assert.match($('city-tool-tip').textContent,/place a copy/)
    gesture(50,8);assert.equal(count('Streetlights'),1)
    assert.equal(count('Streetlights'),1,$('city-status').textContent)
    $('city-undo').click();assert.equal(count('Streetlights'),0)
    $('city-redo').click();assert.equal(count('Streetlights'),1)
    for(const draw of frames.splice(0))draw()
    $('city-save').click()
    const data=JSON.parse(await download.text())
    assert.equal(data.blueprint.roads.length,3)
    assert.ok(Math.hypot(data.blueprint.roads[1].points[0].x-100,data.blueprint.roads[1].points[0].z)<1e-6)
    // The raw x=.7 wins over 2 m grid snap when connecting to a street.
    assert.ok(Math.hypot(data.blueprint.roads[2].points[0].x-.7,data.blueprint.roads[2].points[0].z)<1e-6)
    assert.equal(data.blueprint.buildings.length,1)
    assert.equal(data.blueprint.lamps.length,1)
    assert.equal(data.blueprint.trafficSignals.length,1)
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

    // Load an authored square with a stop, then draw an actual route
    // using editor pointer events; no direct writes of the route record.
    editor.open(source)
    const pad={x:0,z:0,hx:150,hz:150,y:10},p=(x,z)=>({x,z})
    const square=emptyBlueprint(),corners=[p(-60,-60),p(60,-60),p(60,60),p(-60,60)]
    square.roads=corners.map((a,i)=>({id:'s'+i,kind:'straight',points:[a,corners[(i+1)%4]]}))
    const {roads}=compileCity(square,pad)
    square.buildings.push({id:'stop',...snapBuilding('busStop',p(0,-48),roads)})
    await $('city-file').onchange({target:{files:[new Blob([JSON.stringify({...data,blueprint:square})])],value:'x'}})
    choose('busRoute')
    assert.equal($('city-catalogue-title').textContent,'Bus routes')
    const stop=square.buildings[0]
    click(stop.x,stop.z);assert.equal($('city-bus-finish').disabled,false)
    gesture(stop.x,stop.z);assert.equal($('city-bus-finish').disabled,true)
    click(stop.x,stop.z);click(58,0);$('city-bus-finish').click()
    assert.equal(count('Bus routes'),1,$('city-status').textContent)
    $('city-undo').click();assert.equal(count('Bus routes'),0)
    $('city-redo').click();assert.equal(count('Bus routes'),1)
    $('city-save').click()
    const withRoute=JSON.parse(await download.text())
    assert.equal(withRoute.blueprint.busRoutes[0].points.length,2)
    await $('city-file').onchange({target:{files:[download],value:'x'}})
    assert.equal(count('Bus routes'),1)
    choose('busRoute')
    $('city-bus-routes').children[0].click()
    $('city-delete').click()
    assert.equal(count('Bus routes'),0)
  }finally{
    URL.createObjectURL=create;URL.revokeObjectURL=revoke
    for(const [key,desc] of old)if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key]
  }
})
