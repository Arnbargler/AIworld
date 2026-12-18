import { controls, gridSpacings, settings } from './settings.js'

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
    'Shared island':['walkers','houses','cars']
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
        target.nextElementSibling.value = key==='spacing' ? gridSpacings[target.value] : key==='mountains' && target.value==='0' ? 'Off' : target.value
      }
      group.append(row)
    }
    form.querySelector('#controls').append(group)
  }
  function populate(config) {
    for (const [key,value] of Object.entries(config)) {
      const field = form.elements.namedItem(key)
      field.value = key==='spacing' ? gridSpacings.indexOf(value) : value
      field.dispatchEvent(new Event('input'))
    }
  }
  function show(host) {
    if (dialog.open && fields.disabled===!host) return
    cancel.hidden = !current
    fields.disabled = !host
    notice.textContent = !host ? 'Waiting for the host to create an island…' :
      current ? 'Replacing this island will return everyone to spawn.' : 'Create the first island for everyone in this session.'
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
    enter({seed,config}) {
      current = {seed,config}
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
