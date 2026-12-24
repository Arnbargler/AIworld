import { restaurantTypes } from './assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './assets/buildings/small-house-specs.js'
import { mediumHouseKeys } from './assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './assets/buildings/apartment-specs.js'
import { controls, buildingCategories, categoryControls, categoryKeys, usesBuildingCategories,
  citySpan, maxCitySize, gridSpacings, settings, ruralKey, perVillageKey, requestedResidentialBeds } from './settings.js'
import { requestedJobCapacity } from './job-capacity.js'
import { jobCapacity } from './workplace-shifts.js'

// UI preset; moving test car count is also a validated server control.
// Other low-level generation fallbacks stay separate.
export const generateDefaults = Object.freeze({
  population:1000, cars:0, trafficCars:139, trafficLightDensity:50,
  cities:1, citySize:10,
  density:53, layoutRandomness:71, cityShape:65, culDeSacs:0,
  hills:15, mountains:35, roughness:10, spacing:2,
  island:435, coast:100, lakes:1, lakeSize:1,
  forest:60, pine:100, oak:100, birch:100, 'dead-tree':0, rocks:35, plants:100,
  smallHouses:320, smallHousesRural:20,
  mediumHouses:32, mediumHousesRural:8,
  smallApartments:15, smallApartmentsRural:0,
  restaurants:8, restaurantsRural:0, restaurantsPerVillage:true,
  schools:8, schoolsRural:0, schoolsPerVillage:true,
  homelessShelters:7, homelessSheltersRural:0, homelessSheltersPerVillage:true,
  hospitals:4, hospitalsRural:0, hospitalsPerVillage:true,
  fireStations:3, fireStationsRural:0, fireStationsPerVillage:true,
  policeStations:3, policeStationsRural:0, policeStationsPerVillage:true,
  furnitureStores:1, furnitureStoresRural:0, furnitureStoresPerVillage:true,
  officeBuildings:12, officeBuildingsRural:0, officeBuildingsPerVillage:true,
  churches:8, churchesRural:3, churchesPerVillage:true,
  prisons:1, prisonsRural:1, prisonsPerVillage:true,
  recreation:14, recreationRural:0,
  busStops:21, busStopsRural:0
})

// Live estimates come from the same capacity calculators as the existing
// generation controls. None of these estimates reserve or alter world lots.
export function generationCapacity(config) {
  const residents=Number(config.population)
  const beds=requestedResidentialBeds(config)
  const jobs=requestedJobCapacity(config)
  const cities=Number(config.cities)
  const urban=cities?categoryKeys.reduce((sum,key)=>sum+Number(config[key]??0)*(config[perVillageKey(key)]?cities:1),0):0
  const rural=categoryKeys.reduce((sum,key)=>sum+Number(config[ruralKey(key)]??0),0)
  return {residents,beds,balance:beds.spaces-residents,jobs,urban,rural}
}

export function generationMenu(send,design=()=>{}) {
  const dialog = document.querySelector('dialog')
  const form = dialog.querySelector('form')
  const fields = form.querySelector('fieldset')
  const seed = form.querySelector('#seed')
  const launch = document.querySelector('#generate')
  const cancel = form.querySelector('#cancel')
  const notice = form.querySelector('#notice')
  const status = document.querySelector('#generation-status')
  let current, pending = false, lastJobId, awaitingUntil=0
  const groups = {
    Terrain:['hills','mountains','roughness','spacing'],
    'Coast & water':['island','coast','lakes','lakeSize'],
    'Trees (%)':['forest','pine','oak','birch','dead-tree'],
    'Scenery (%)':['rocks','plants'],
    'Settlements · 6 m roads':['cities','citySize','density','layoutRandomness','cityShape','culDeSacs','trafficLightDensity'],
    'Shared island':['population','cars','trafficCars']
  }
  const panel = form.querySelector('#controls')
  function slider(group,key,[name,min,max,value,step],label=name) {
    const row = document.createElement('label')
    const input = document.createElement('input')
    Object.assign(input,{type:'range',name:key,min,max,value,step})
    if (label!==name) input.setAttribute('aria-label',name+' '+label)
    if(key==='cityShape') {
      input.setAttribute('aria-label','City shape: Regular to Wonky')
      row.title='Round overall footprint; adjust perimeter irregularity and street curves.'
    }
    if(key==='citySize') row.title='1: a single small street. 10: up to 90% of the island diameter, terrain permitting. Maximum size decreases as city count increases.'
    if(key==='trafficLightDensity') row.title='Percentage of eligible intersections with lights, distributed across T and other junctions. Manual city designs use their authored lights.'
    if(key==='culDeSacs') row.title='Target number of rounded dead-end streets per city; limited by available road space.'
    const output = document.createElement('output')
    input.oninput = ()=>{
      output.value = ['density','layoutRandomness','cityShape','trafficLightDensity'].includes(key) ? input.value+'%' :
        key==='spacing' ? gridSpacings[input.value] : key==='mountains' && input.value==='0' ? 'Off' : input.value
    }
    row.append(label,input,output)
    group.append(row)
  }
  for (const [title,keys] of Object.entries(groups)) {
    const group = document.createElement('div')
    group.innerHTML = '<strong>'+title+'</strong>'
    for (const key of keys) {
      // Slider positions index the supported grid spacings.
      const spec = key==='spacing' ? [controls[key][0],0,gridSpacings.length-1,gridSpacings.indexOf(controls[key][3]),1] : controls[key]
      slider(group,key,spec)
    }
    panel.append(group)
  }
  const buildings = document.createElement('div')
  buildings.className = 'building-controls'
  buildings.innerHTML = '<strong>Buildings</strong><div class="building-grid"></div>'
  const buildingGrid = buildings.lastElementChild
  for (const [key,{label,models,roadsideOnly}] of Object.entries(buildingCategories)) {
    const group = document.createElement('div')
    const name = document.createElement('h3')
    name.textContent = label
    group.append(name)
    if (models.length>1 || controls[models[0]][0]!==label) {
      const names = document.createElement('small')
      names.className = 'building-models'
      names.textContent = models.map(model=>controls[model][0]).join(' · ')
      group.append(names)
    }
    slider(group,key,categoryControls[key],'Urban')
    if(roadsideOnly)group.lastElementChild.title='Two autonomous shuttles per placed bus stop, on closed road loops.'
    const scope = document.createElement('label')
    scope.className = 'per-village'
    const checkbox = document.createElement('input')
    Object.assign(checkbox,{type:'checkbox',name:perVillageKey(key),value:'1'})
    checkbox.setAttribute('aria-label',name.textContent+' Urban per city')
    scope.append(checkbox,'Per city')
    group.append(scope)
    if(roadsideOnly) {
      slider(group,ruralKey(key),[label,0,0,0,1],'Rural')
      group.lastElementChild.title='Requires a city road; rural dirt paths do not support buses.'
      group.lastElementChild.querySelector('input').disabled=true
    } else slider(group,ruralKey(key),categoryControls[key],'Rural')
    buildingGrid.append(group)
  }
  panel.append(buildings)
  function villageInfo() {
    const value = key=>Number(form.elements.namedItem(key).value)
    const count = value('cities')
    const sizeField=form.elements.namedItem('citySize')
    sizeField.max=maxCitySize(count)
    sizeField.value=Math.min(Number(sizeField.value),maxCitySize(count))
    sizeField.oninput()
    const config=Object.fromEntries([...form.elements].filter(el=>el.name).map(el=>[el.name,el.type==='checkbox'?el.checked:el.value]))
    const {residents,beds,balance,jobs,urban,rural}=generationCapacity(config)
    const number=n=>n.toLocaleString('en-CA')
    const range=(min,max)=>max===undefined||max===min?number(min):number(min)+'–'+number(max)
    const set=(id,text)=>{form.querySelector('#'+id).textContent=text}
    set('residentCount',number(residents))
    set('bedCount',number(beds.spaces))
    set('housingBalance',(balance>0?'+':'')+number(balance))
    form.querySelector('#housingBalance').dataset.balance=balance<0?'short':balance===0?'even':'spare'
    form.querySelector('#housingBalance').title=balance===0?'Exactly enough bed places':number(Math.abs(balance))+(balance>0?' spare bed places':' bed places short')
    set('jobCount',range(jobs.jobs,jobs.maxJobs))
    set('studentCount',range(jobs.students,jobs.maxStudents))
    set('buildingCount',number(urban)+' / '+number(rural))
    // Keep the detailed mix and settlement limits accessible, but subordinate
    // to the large counters (which remain visible while the form scrolls).
    const mix=[
      beds.singles&&number(beds.singles)+' single',
      beds.doubles&&number(beds.doubles)+' double',
      beds.smallSpaces&&number(beds.smallSpaces)+' small-house places',
      beds.mediumSpaces&&number(beds.mediumSpaces)+' medium-house places',
      beds.apartmentSpaces&&number(beds.apartmentSpaces)+' apartment places'
    ].filter(Boolean)
    set('bedInfo',mix.length?'Bed mix: '+mix.join(' · '):'No residential bed places requested.')
    set('villageInfo',!count?'No cities requested. Rural buildings use standalone lots.':
      count+' '+(count===1?'city':'cities')+' · up to '+citySpan(value('citySize'),value('island'))+' m requested diameter each · maximum city size '+maxCitySize(count)+'.')

  }
  form.addEventListener('input',villageInfo)
  function populate(config) {
    const next=settings({trafficCars:50,...config})
    // Raise the previous city's size ceiling before assigning slider values.
    form.elements.namedItem('citySize').max=maxCitySize(next.cities)
    for (const [key,value] of Object.entries(next)) {
      const field = form.elements.namedItem(key)
      if (!field) continue
      if (field.type==='checkbox') field.checked = value
      else field.value = key==='spacing' ? gridSpacings.indexOf(value) : value
      field.oninput?.()
    }
    villageInfo()
  }
  function show(host) {
    if (dialog.open && fields.disabled===!host) return
    cancel.hidden = !current
    fields.disabled = !host
    notice.textContent = !host ? 'Waiting for the host to create an island…' :
      current ? 'Replacing this island will return everyone to spawn.' : 'Create the first island for everyone in this session.'
    if (host && current?.summary) notice.textContent = current.summary+' '+notice.textContent
    seed.value = current?.seed ?? 'Meadow'
    populate(current?.config ?? generateDefaults)
    if (!dialog.open) dialog.showModal()
  }
  launch.onclick = ()=>{
    if (!document.querySelector('#perf').hidden) document.querySelector('#closePerf').click()
    show(true)
  }
  cancel.onclick = ()=>dialog.close()
  dialog.oncancel = event=>{
    if (!current || pending) event.preventDefault()
  }
  form.querySelector('#defaults').onclick = ()=>populate(generateDefaults)
  form.querySelector('#random').onclick = ()=>{
    seed.value = String(crypto.getRandomValues(new Uint32Array(1))[0])
  }
  function readConfig() {
    const config=Object.fromEntries(new FormData(form))
    config.spacing=gridSpacings[config.spacing]
    return config
  }
  form.querySelector('#design-island')?.addEventListener('click',()=>{
    if(fields.disabled||pending||!form.reportValidity())return
    design({seed:seed.value.trim(),config:readConfig()})
  })
  form.onsubmit = event=>{
    event.preventDefault()
    if (fields.disabled || pending) return
    if (current && !confirm('Replace the island for everyone and return all players to spawn?')) return
    const config=readConfig()
    if(!send({type:'generate',seed:seed.value.trim(),config})) {
      notice.textContent='Connection busy. Please try again.'
      return
    }
    pending = true
    awaitingUntil=performance.now()+3000
    fields.disabled = true
    launch.disabled = true
    notice.textContent = 'Building island…'
    if(current) {
      status.textContent='Starting generation…'
      status.hidden=false
      dialog.close()
    }
  }
  return {
    get open() { return dialog.open },
    update(host,job) {
      // Ignore pre-request snapshots already in flight, but unlock if the
      // request was rejected without starting a new job.
      if(awaitingUntil&&host&&job?.id===lastJobId&&performance.now()<awaitingUntil) return
      awaitingUntil=0
      lastJobId=job?.id
      if(job?.state==='building') {
        pending=true
        launch.disabled=true
        const stage={starting:'Starting worker',terrain:'Building terrain & settlements',
          routes:'Planning resident routes',packaging:'Preparing island download'}[job.stage]??'Building island'
        const label=stage+' · '+Math.floor(job.elapsedMs/1000)+'s'
        if(current) {
          if(dialog.open) dialog.close()
          if(status.textContent!==label) status.textContent=label
          status.hidden=false
        } else {
          if(!dialog.open) show(host)
          fields.disabled=true
          if(notice.textContent!==label) notice.textContent=label
        }
        return
      }
      const wasPending=pending
      pending=false
      launch.disabled=false
      const failed=job?.state==='failed'
      const message='Island generation failed. '+(current?'Current island unchanged. ':'')+(job?.message?job.message+' ':'')+'Try Generate again.'
      if(current) {
        status.hidden=!failed
        if(failed&&status.textContent!==message) status.textContent=message
      } else {
        if(wasPending&&dialog.open) fields.disabled=!host
        else show(host)
        const failedNotice=host?message:'Island generation failed. Waiting for the host to retry…'
        if(failed&&notice.textContent!==failedNotice) notice.textContent=failedNotice
        else if(wasPending&&!failed) notice.textContent=host?'Create the first island for everyone in this session.':'Waiting for the host to create an island…'
      }
    },
    enter({seed,config,villages,houses,houses2=[],houses3=[],houses4=[],mediumHouses1=[],burgerWorlds=[],pubs=[],schools=[],highSchools=[],homelessShelters=[],hospitals=[],policeStations=[],fireStations=[],furnitureStores=[],pocketParks=[],gyms=[],busStops=[],churches=[],officeBuildings1=[],officeBuildings2=[],officeBuildings3=[],prisons=[],bungalows,apartments,apartments2=[],population,hospitalBedCapacity,...other}) {
      const requested = settings(config)
      const categorical = usesBuildingCategories(requested)
      const villageSummary=villages.length+' '+(villages.length===1?'city':'cities')
      const reduced=villages.filter(v=>v.span!==undefined&&v.span<v.targetSpan*.9).length
      const note=other.manualCity?'':(villages.length<requested.cities?' Some requested cities could not fit.':'')+
        (reduced?' Dry land limited the size of '+reduced+' cities.':'')
      const lists = {bungalows,apartments1:apartments,apartments2,...Object.fromEntries([...apartmentVariantTypes,...mediumHouseKeys,...smallHouseKeys,...restaurantTypes].map(type=>[type,other[type]??[]])),houses,houses2,houses3,houses4,mediumHouses1,burgerWorlds,pubs,schools,highSchools,homelessShelters,hospitals,policeStations,fireStations,furnitureStores,pocketParks,gyms,busStops,churches,officeBuildings1,officeBuildings2,officeBuildings3,prisons}
      let urban = 0, rural = 0, missingUrban = 0, missingRural = 0
      for (const [key,{models}] of Object.entries(buildingCategories)) {
        const sites = models.flatMap(model=>lists[model])
        const inside = sites.filter(site=>site.village!==undefined).length
        const outside = sites.length-inside
        urban += inside
        rural += outside
        const ruralField = ruralKey(key), perVillage = perVillageKey(key)
        if (!categorical) {
          const sharedScope = requested[perVillageKey(models[0])]
          const canCombine = models.every(model=>requested[ruralKey(model)]!==undefined &&
            requested[perVillageKey(model)]===sharedScope)
          requested[key] = canCombine ? models.reduce((sum,model)=>sum+requested[model],0) : inside
          requested[ruralField] = canCombine ? models.reduce((sum,model)=>sum+requested[ruralKey(model)],0) : outside
          requested[perVillage] = canCombine && sharedScope
        }
        missingUrban += Math.max(0,requested[key]*(requested[perVillage] ? requested.cities : 1)-inside)
        missingRural += Math.max(0,requested[ruralField]-outside)
      }
      const diameters=villages.map(v=>Math.round(v.diameter??v.span)).filter(Number.isFinite)
      const actualSize=diameters.length?' · '+Math.min(...diameters)+(Math.max(...diameters)!==Math.min(...diameters)?'–'+Math.max(...diameters):'')+' m diameter':''
      const summary = 'Current island · '+villageSummary+actualSize+' · '+urban+' Urban · '+rural+' Rural.'
      const scope = (!other.manualCity&&missingUrban ? ' '+missingUrban+' Urban buildings could not fit.' : '')+
        (missingRural ? ' '+missingRural+' Rural buildings could not fit.' : '')
      let people = ''
      if (population) {
        const studentIds = new Set(population.jobs.filter(job=>job.role==='Student').map(job=>job.id))
        const residents=population.npcs.filter(npc=>npc.species==='human')
        const housed = residents.filter(npc=>npc.home).length
        const capacity=population.residences.reduce((sum,home)=>sum+home.capacity,0)
        const students = population.npcs.filter(npc=>studentIds.has(npc.job?.id)).length
        const employed = population.npcs.filter(npc=>npc.job).length-students
        const available=jobCapacity(population.jobs)
        people = ' Population: '+residents.length+' · '+housed+' housed / '+capacity+' actual bed places · '+
          (residents.length-housed)+' unhoused · '+employed+' employed / '+available.jobs+' jobs ('+(available.jobs-employed)+' vacant) · '+students+' students / '+available.students+' student places · '+(hospitalBedCapacity??hospitals.length*6)+' hospital beds · '+homelessShelters.length*24+' temporary shelter beds.'
      }
      current = {seed,config:requested,summary:summary+note+scope+people}
      pending = false
      awaitingUntil=0
      launch.disabled=false
      status.hidden=true
      dialog.close()
    },
    offline() {
      current = null
      pending = false
      awaitingUntil=0
      lastJobId=undefined
      launch.hidden = true
      launch.disabled=false
      status.hidden=true
      dialog.close()
    }
  }
}
