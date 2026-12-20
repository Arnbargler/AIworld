import { controls, buildingCategories, categoryControls, categoryKeys, usesBuildingCategories,
  villageSizes, gridSpacings, settings, ruralKey, perVillageKey, requestedResidentialBeds } from './settings.js'

const defaults = {
  population:20,
  smallVillages:1, mediumVillages:1, largeVillages:1, hugeVillages:1, cities:0,
  lakes:0,
  smallHouses:110, smallHousesRural:20,
  mediumHouses:27, mediumHousesRural:8,
  smallApartments:10, smallApartmentsRural:0,
  restaurants:1, restaurantsRural:0, restaurantsPerVillage:true,
  schools:1, schoolsRural:0, schoolsPerVillage:true,
  hospitals:0, hospitalsRural:0,
  policeStations:0, policeStationsRural:0,
  furnitureStores:0, furnitureStoresRural:0,
  prisons:0, prisonsRural:0
}

export function generationMenu(send) {
  const dialog = document.querySelector('dialog')
  const form = dialog.querySelector('form')
  const fields = form.querySelector('fieldset')
  const seed = form.querySelector('#seed')
  const launch = document.querySelector('#generate')
  const cancel = form.querySelector('#cancel')
  const notice = form.querySelector('#notice')
  let current, pending = false
  const groups = {
    Terrain:['hills','mountains','roughness','spacing'],
    'Coast & water':['island','coast','lakes','lakeSize'],
    'Trees (%)':['forest','pine','oak','birch','dead-tree'],
    'Scenery (%)':['rocks','plants'],
    'Settlements · 6 m roads':[...villageSizes.map(size=>size.key),'roadRatio','density','layoutRandomness'],
    'Shared island':['population','cars']
  }
  const panel = form.querySelector('#controls')
  function slider(group,key,[name,min,max,value,step],label=name) {
    const row = document.createElement('label')
    const input = document.createElement('input')
    Object.assign(input,{type:'range',name:key,min,max,value,step})
    if (label!==name) input.setAttribute('aria-label',name+' '+label)
    const output = document.createElement('output')
    input.oninput = ()=>{
      output.value = ['density','layoutRandomness','roadRatio'].includes(key) ? input.value+'%' :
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
    if (keys.includes('roadRatio')) {
      const info = document.createElement('small')
      info.id = 'villageInfo'
      group.append(info)
    }
    if(keys.includes('population')) {
      const info=document.createElement('small')
      info.id='bedInfo'
      group.append(info)
    }
    panel.append(group)
  }
  const buildings = document.createElement('div')
  buildings.className = 'building-controls'
  buildings.innerHTML = '<strong>Buildings</strong><div class="building-grid"></div>'
  const buildingGrid = buildings.lastElementChild
  for (const [key,{label,models}] of Object.entries(buildingCategories)) {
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
    const scope = document.createElement('label')
    scope.className = 'per-village'
    const checkbox = document.createElement('input')
    Object.assign(checkbox,{type:'checkbox',name:perVillageKey(key),value:'1'})
    checkbox.setAttribute('aria-label',name.textContent+' Urban per village or city')
    scope.append(checkbox,'Per village/city')
    group.append(scope)
    slider(group,ruralKey(key),categoryControls[key],'Rural')
    buildingGrid.append(group)
  }
  panel.append(buildings)
  function villageInfo() {
    const value = key=>Number(form.elements.namedItem(key).value)
    const count = villageSizes.reduce((total,size)=>total+value(size.key),0)
    const capacity = villageSizes.reduce((total,size)=>total+(value(size.key)?value(size.key)*size.capacity:0),0)
    const urban = categoryKeys.reduce((sum,key)=>sum+
      value(key)*(form.elements.namedItem(perVillageKey(key)).checked ? count : 1),0)
    const config=Object.fromEntries([...form.elements].filter(el=>el.name).map(el=>[el.name,el.type==='checkbox'?el.checked:el.value]))
    const beds=requestedResidentialBeds(config),balance=beds.spaces-value('population')
    form.querySelector('#bedInfo').textContent='Requested beds: '+beds.spaces+' sleeping places ('+
      beds.singles+' single, '+beds.doubles+' double) · '+(balance>=0?balance+' extra places':(-balance)+' short')+
      '. Actual capacity depends on lots that fit.'
    form.querySelector('#villageInfo').textContent = !capacity ? 'Urban buildings require settlements. Rural buildings use standalone lots.' :
      !urban ? 'Set an Urban building count to populate settlements.' :
      urban+' Urban buildings requested · '+(Number.isFinite(capacity)?'Space for up to '+capacity+' before terrain limits.':'City capacity depends on available dry land.')
  }
  form.addEventListener('input',villageInfo)
  function populate(config) {
    for (const [key,value] of Object.entries(settings(config))) {
      const field = form.elements.namedItem(key)
      if (!field) continue
      if (field.type==='checkbox') field.checked = value
      else field.value = key==='spacing' ? gridSpacings.indexOf(value) : value
      field.dispatchEvent(new Event('input'))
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
    populate(current?.config ?? defaults)
    if (!dialog.open) dialog.showModal()
  }
  launch.onclick = ()=>{
    document.querySelector('#graphics').open = false
    show(true)
  }
  cancel.onclick = ()=>dialog.close()
  dialog.oncancel = event=>{
    if (!current || pending) event.preventDefault()
  }
  form.querySelector('#defaults').onclick = ()=>populate(defaults)
  form.querySelector('#random').onclick = ()=>{
    seed.value = String(crypto.getRandomValues(new Uint32Array(1))[0])
  }
  form.onsubmit = event=>{
    event.preventDefault()
    if (fields.disabled || pending) return
    if (current && !confirm('Replace the island for everyone and return all players to spawn?')) return
    const config = Object.fromEntries(new FormData(form))
    config.spacing = gridSpacings[config.spacing]
    send({type:'generate',seed:seed.value.trim(),config})
    pending = true
    fields.disabled = true
    notice.textContent = 'Building island…'
  }
  return {
    get open() { return dialog.open },
    wait(host) { if (!pending) show(host) },
    enter({seed,config,villages,houses,houses2=[],houses3=[],houses4=[],mediumHouses1=[],burgerWorlds=[],pubs=[],schools=[],hospitals=[],policeStations=[],furnitureStores=[],prisons=[],bungalows,apartments,population}) {
      const requested = settings(config)
      const categorical = usesBuildingCategories(requested)
      const counts = villageSizes.map(size=>villages.filter(v=>v.size===size.label.toLowerCase()).length)
      const villageSummary = villages.some(v=>v.size) ?
        counts.map((count,i)=>count?count+' '+(villageSizes[i].key==='cities'?(count===1?'city':'cities'):villageSizes[i].label.toLowerCase()+(count===1?' village':' villages')):'').filter(Boolean).join(', ') :
        villages.length+' villages'
      const reduced = villages.filter(v=>v.roadRatio<requested.roadRatio).length
      const note = reduced ? ' Dry land limited extra roads in '+reduced+' of these settlements.' : ''
      const lists = {bungalows,apartments1:apartments,houses,houses2,houses3,houses4,mediumHouses1,burgerWorlds,pubs,schools,hospitals,policeStations,furnitureStores,prisons}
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
        missingUrban += Math.max(0,requested[key]*(requested[perVillage] ? Math.max(1,villages.length) : 1)-inside)
        missingRural += Math.max(0,requested[ruralField]-outside)
      }
      const summary = 'Current island · '+villageSummary+' · '+urban+' Urban · '+rural+' Rural.'
      const scope = (missingUrban ? ' '+missingUrban+' Urban buildings could not fit.' : '')+
        (missingRural ? ' '+missingRural+' Rural buildings could not fit.' : '')
      let people = ''
      if (population) {
        const studentIds = new Set(population.jobs.filter(job=>job.role==='Student').map(job=>job.id))
        const patientIds = new Set(population.jobs.filter(job=>job.role==='Patient').map(job=>job.id))
        const residents=population.npcs.filter(npc=>npc.species==='human')
        const housed = residents.filter(npc=>npc.home).length
        const capacity=population.residences.reduce((sum,home)=>sum+home.capacity,0)
        const students = population.npcs.filter(npc=>studentIds.has(npc.job?.id)).length
        const patients = population.npcs.filter(npc=>patientIds.has(npc.job?.id)).length
        const employed = population.npcs.filter(npc=>npc.job).length-students-patients
        people = ' Population: '+residents.length+' · '+housed+' housed / '+capacity+' actual bed places · '+
          (residents.length-housed)+' unhoused · '+employed+' employed · '+students+' students · '+patients+' patients.'
      }
      current = {seed,config:requested,summary:summary+note+scope+people}
      pending = false
      dialog.close()
    },
    offline() {
      current = null
      pending = false
      launch.hidden = true
      dialog.close()
    }
  }
}
