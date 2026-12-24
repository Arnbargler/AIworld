import test from 'node:test'
import assert from 'node:assert/strict'
import { generateDefaults } from '../client/generation.js'
import { settings,requestedResidentialBeds,categoryKeys,ruralKey,perVillageKey,citySpan,maxCitySize } from '../client/settings.js'

test('Generate startup and Defaults share the specified city preset, with 457 urban buildings and 950 requested beds',()=>{
  const config=settings(generateDefaults)
  assert.deepEqual([config.cities,config.citySize],[1,10])
  assert.equal(citySpan(1,435),96)
  assert.equal(citySpan(10,435),783)
  assert.deepEqual(categoryKeys.map(key=>[key,config[key],config[ruralKey(key)],config[perVillageKey(key)]]),[
    ['smallHouses',320,20,false],['mediumHouses',32,8,false],['smallApartments',15,0,false],
    ['restaurants',8,0,true],['schools',8,0,true],['homelessShelters',7,0,true],['hospitals',4,0,true],
    ['fireStations',3,0,true],['policeStations',3,0,true],['furnitureStores',1,0,true],['prisons',1,1,true],['churches',8,3,true],['officeBuildings',12,0,true],['recreation',14,0,false],['busStops',21,0,false]
  ])
  assert.equal(categoryKeys.reduce((sum,key)=>sum+config[key]*(config[perVillageKey(key)]?config.cities:1),0),457)
  assert.deepEqual(requestedResidentialBeds(config),{singles:0,doubles:0,smallSpaces:680,mediumSpaces:120,apartmentSpaces:150,spaces:950})
  assert.equal(config.population,1000)
  assert.equal(config.cars,0)
  assert.equal(config.trafficCars,139)
  assert.deepEqual([config.hills,config.mountains,config.roughness,config.spacing,config.island,config.coast,config.lakes,config.lakeSize],[15,35,10,2,435,100,1,1])
  assert.deepEqual([config.forest,config.pine,config.oak,config.birch,config['dead-tree'],config.rocks,config.plants],[60,100,100,100,0,35,100])
  assert.deepEqual([config.density,config.layoutRandomness,config.cityShape],[53,71,65])
  assert.ok(!Object.hasOwn(config,'roadRatio'))
  assert.equal(config.culDeSacs,0)
  assert.equal(settings().culDeSacs,0)
  assert.equal(settings({culDeSacs:'10'}).culDeSacs,10)
  for(const culDeSacs of [-1,11,1.5,true]) assert.throws(()=>settings({culDeSacs}),RangeError)
  assert.equal(settings().cityShape,0,'older API presets keep regular orthogonal streets')
  assert.equal(settings({cityShape:'100'}).cityShape,100)
  for(const cityShape of [-1,101,1.5,true]) assert.throws(()=>settings({cityShape}),RangeError)
  assert.equal(settings().population,20,'legacy server fallback is not the UI preset')
})

test('requested jobs count shifts and per-city workers separately from student places',async()=>{
  const {requestedJobCapacity}=await import('../client/job-capacity.js')
  const {jobCapacity,workplaceRoles}=await import('../workplace-shifts.js')
  assert.deepEqual(requestedJobCapacity(settings(generateDefaults)),{jobs:662,students:80,maxJobs:776})
  assert.deepEqual(requestedJobCapacity(settings({...generateDefaults,cities:0})),{jobs:23,students:0})
  assert.deepEqual(requestedJobCapacity(settings({...generateDefaults,cities:2})),{jobs:1287,students:160,maxJobs:1473})
  assert.deepEqual(jobCapacity(workplaceRoles.hospital),{jobs:9,students:0})
  assert.deepEqual(jobCapacity(workplaceRoles.school),{jobs:3,students:10})
})

test('city count constrains diameter consistently for UI and server',()=>{
  for(const [count,max] of [[0,10],[1,10],[2,5],[4,4],[7,3],[12,2],[20,1]]) {
    assert.equal(maxCitySize(count),max)
    assert.equal(settings({cities:count,citySize:10}).citySize,max)
  }
  assert.equal(settings({cities:2,citySize:3}).citySize,3)
})

test('live Generate counters preserve estimator semantics for edited population, beds, jobs and cities',async()=>{
  const {generationCapacity}=await import('../client/generation.js')
  const estimate=changes=>generationCapacity(settings({...generateDefaults,...changes}))
  const standard=estimate({})
  assert.deepEqual([standard.residents,standard.beds.spaces,standard.balance,standard.urban,standard.rural],[1000,950,-50,457,32])
  assert.deepEqual([standard.jobs.jobs,standard.jobs.maxJobs,standard.jobs.students],[662,776,80])
  assert.equal(estimate({population:950}).balance,0)
  assert.equal(estimate({smallHouses:300}).balance,-90)
  assert.deepEqual(estimate({officeBuildings:3}).jobs,{jobs:320,students:80,maxJobs:398})
  const two=estimate({cities:2})
  assert.equal(two.urban,512)
  assert.equal(two.jobs.students,160)
  const rural=estimate({cities:0})
  assert.deepEqual([rural.urban,rural.rural,rural.beds.spaces,rural.balance,rural.jobs.jobs,rural.jobs.students],[0,32,64,-936,23,0])
})

test('Generate input changes refresh fixed counters and Defaults restores city size after a constrained map',async t=>{
  const {generationMenu}=await import('../client/generation.js')
  // Small DOM fixture exercising the actual menu setup, control handlers and
  // counter text without requiring a graphical browser on the server.
  class Element {
    children=[];dataset={};name='';type='';_value='';_max=Infinity;min=0
    constructor(tag){this.tagName=tag}
    append(...children){this.children.push(...children.filter(child=>typeof child==='object'))}
    get lastElementChild(){return this.children.at(-1)}
    set innerHTML(html){if(html.includes('building-grid'))this.append(new Element('div'))}
    setAttribute(){}
    set max(value){this._max=Number(value);if(this.type==='range'&&Number(this._value)>this._max)this.value=this._max}
    get max(){return this._max}
    set value(value){this._value=String(this.type==='range'?Math.min(this._max,Math.max(Number(this.min),Number(value))):value)}
    get value(){return this._value}
    addEventListener(type,callback){this['event_'+type]=callback}
    querySelector(selector){
      const match=node=>selector.startsWith('#')?node.id===selector.slice(1):node.tagName===selector
      if(match(this))return this
      for(const child of this.children){const found=child.querySelector(selector);if(found)return found}
    }
    get elements(){
      const inputs=[]
      const visit=node=>{if(node.tagName==='input'||node.tagName==='output')inputs.push(node);node.children.forEach(visit)}
      visit(this)
      inputs.namedItem=name=>inputs.find(el=>el.name===name||el.id===name)
      return inputs
    }
  }
  const create=(tag,id)=>Object.assign(new Element(tag),{id})
  const document=new Element('document'),dialog=create('dialog'),form=create('form'),fields=create('fieldset')
  const input=create('input','seed'),controls=create('div','controls')
  const ids=['residentCount','bedCount','housingBalance','jobCount','studentCount','buildingCount','bedInfo','villageInfo']
  const {readFileSync}=await import('node:fs')
  const html=readFileSync(new URL('../client/index.html',import.meta.url),'utf8')
  const header=html.slice(html.indexOf('class="generation-top"'),html.indexOf('<fieldset>',html.indexOf('class="generation-top"')))
  for(const id of ids)assert.ok(header.includes('id="'+id+'"'),id+' must be in the fixed header')
  document.append(dialog,create('button','generate'),create('div','generation-status'))
  dialog.append(form);dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false}
  form.append(create('p','notice'),...ids.map(id=>create('output',id)),fields)
  fields.append(input,controls,create('button','defaults'),create('button','cancel'),create('button','random'))
  document.createElement=tag=>new Element(tag)
  const previous=globalThis.document;globalThis.document=document;t.after(()=>{globalThis.document=previous})
  const menu=generationMenu(()=>true)
  menu.update(true)
  const text=id=>form.querySelector('#'+id).textContent
  const edit=(name,value)=>{
    const el=form.elements.namedItem(name)
    if(el.type==='checkbox')el.checked=value
    else el.value=value
    el.oninput?.();form.event_input()
  }
  assert.deepEqual(ids.slice(0,6).map(text),['1,000','950','-50','662–776','80','457 / 32'])
  assert.equal(form.elements.namedItem('trafficCars').value,'139')
  assert.equal(form.elements.namedItem('culDeSacs').value,'0')
  assert.equal(form.elements.namedItem('busStops').value,'21')
  assert.equal(form.elements.namedItem('busStopsPerVillage').checked,false)
  edit('smallHouses',300)
  assert.equal(text('bedCount'),'910')
  assert.equal(text('housingBalance'),'-90')
  assert.equal(form.querySelector('#housingBalance').dataset.balance,'short')
  edit('population',900)
  assert.equal(text('housingBalance'),'+10')
  edit('officeBuildings',3)
  assert.equal(text('jobCount'),'320–398')
  edit('cities',20)
  assert.equal(form.elements.namedItem('citySize').value,'1')
  edit('trafficCars',0)
  edit('culDeSacs',5)
  edit('busStops',3)
  edit('busStopsPerVillage',true)
  form.querySelector('#defaults').onclick()
  assert.equal(form.elements.namedItem('citySize').value,'10')
  assert.deepEqual(ids.slice(0,6).map(text),['1,000','950','-50','662–776','80','457 / 32'])
  assert.equal(form.elements.namedItem('trafficCars').value,'139')
  assert.equal(form.elements.namedItem('culDeSacs').value,'0')
  assert.equal(form.elements.namedItem('busStops').value,'21')
  assert.equal(form.elements.namedItem('busStopsPerVillage').checked,false)
  edit('cities',2)
  edit('restaurantsPerVillage',false)
  assert.equal(text('jobCount'),'1,263–1,425')
  assert.equal(text('studentCount'),'160')
  edit('cities',0)
  assert.equal(text('buildingCount'),'0 / 32')
  assert.equal(text('bedCount'),'64')
  assert.equal(text('housingBalance'),'-936')
})
