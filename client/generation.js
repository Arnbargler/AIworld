import { controls, villageSizes, gridSpacings, settings, buildingCountKeys, perVillageKey } from './settings.js'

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
    'Villages · 6 m roads':[...villageSizes.map(size=>size.key),'roadRatio','density','layoutRandomness'],
    Buildings:buildingCountKeys,
    'Shared island':['cars']
  }
  for (const [title,keys] of Object.entries(groups)) {
    const group = document.createElement('div')
    group.innerHTML = '<strong>'+title+'</strong>'
    for (const key of keys) {
      // Slider positions index the supported grid spacings.
      const [label,min,max,value,step] = key==='spacing' ? [controls[key][0],0,gridSpacings.length-1,gridSpacings.indexOf(controls[key][3]),1] : controls[key]
      const row = document.createElement('label')
      row.innerHTML = label+'<input type="range" name="'+key+'" min="'+min+'" max="'+max+
        '" step="'+step+'" value="'+value+'"><output></output>'
      row.firstElementChild.oninput = ({target})=>{
        target.nextElementSibling.value = ['density','layoutRandomness','roadRatio'].includes(key) ? target.value+'%' :
          key==='spacing' ? gridSpacings[target.value] : key==='mountains' && target.value==='0' ? 'Off' : target.value
      }
      group.append(row)
      if (buildingCountKeys.includes(key)) {
        const scope = document.createElement('label')
        scope.className = 'per-village'
        const checkbox = document.createElement('input')
        checkbox.type = 'checkbox'
        checkbox.name = perVillageKey(key)
        checkbox.value = '1'
        checkbox.setAttribute('aria-label',label+' per village')
        scope.append(checkbox,'Per village')
        group.append(scope)
      }
    }
    if (keys.includes('roadRatio')) {
      const info = document.createElement('small')
      info.id = 'villageInfo'
      group.append(info)
    }
    form.querySelector('#controls').append(group)
  }
  function villageInfo() {
    const value = key=>Number(form.elements.namedItem(key).value)
    const count = villageSizes.reduce((total,size)=>total+value(size.key),0)
    const capacity = villageSizes.reduce((total,size)=>total+value(size.key)*size.capacity,0)
    const total = buildingCountKeys.reduce((sum,key)=>{
      const local = form.elements.namedItem(perVillageKey(key)).checked
      // Island-wide prisons use their own compounds outside villages.
      return sum+(local ? count*value(key) : key==='prisons' ? 0 : value(key))
    },0)
    form.querySelector('#villageInfo').textContent = !capacity ? 'Villages off · Building counts apply to the whole island.' :
      !total ? 'Add buildings below.' :
      'Up to '+Math.min(total,capacity)+' of '+total+' requested village buildings, subject to dry land.'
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
    populate(current?.config ?? settings())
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
  form.querySelector('#defaults').onclick = ()=>populate(settings())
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
    enter({seed,config,villages,houses,houses2=[],mediumHouses1=[],burgerWorlds=[],schools=[],prisons=[],bungalows,apartments,population}) {
      const requested = settings(config)
      const counts = villageSizes.map(size=>villages.filter(v=>v.size===size.label.toLowerCase()).length)
      const villageSummary = villages.some(v=>v.size) ?
        counts.map((count,i)=>count+' '+villageSizes[i].label.toLowerCase()).join(', ')+' villages' :
        villages.length+' villages'
      const summary = villageSizes.some(size=>requested[size.key]) ?
        'Current island · '+villageSummary+' · '+houses.length+' House1 · '+houses2.length+' House2 · '+mediumHouses1.length+' Medium house 1 · '+
        bungalows.length+' bungalows · '+apartments.length+' apartment buildings · '+burgerWorlds.length+' Burger World · '+
        schools.length+' schools · '+prisons.length+' prisons.' : ''
      const reduced = villages.filter(v=>v.roadRatio<config.roadRatio).length
      const note = reduced ? ' Dry land limited extra roads in '+reduced+' of these villages.' : ''
      const lists = {bungalows,apartments1:apartments,houses,houses2,mediumHouses1,burgerWorlds,schools,prisons}
      const shortfall = villages.length && buildingCountKeys.some(key=>
        requested[perVillageKey(key)] && villages.some(v=>
          lists[key].filter(site=>site.village===v.id).length<requested[key]))
      const scope = shortfall ? ' Some per-village counts could not fit.' : ''
      let people = ''
      if (population?.npcs.length) {
        const studentIds = new Set(population.jobs.filter(job=>job.role==='Student').map(job=>job.id))
        const housed = population.npcs.filter(npc=>npc.home).length
        const students = population.npcs.filter(npc=>studentIds.has(npc.job?.id)).length
        const employed = population.npcs.filter(npc=>npc.job).length-students
        people = ' NPCs · '+housed+' housed · '+employed+' employed · '+students+' students.'
      }
      current = {seed,config,summary:summary+note+scope+people}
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
