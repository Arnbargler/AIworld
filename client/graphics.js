export function graphics(onResize) {
  const panel = document.querySelector('#graphics')
  const options = {}
  function update() {
    for (const field of panel.querySelectorAll('input,select')) {
      options[field.id] = field.type==='checkbox' ? field.checked :
        field.id==='aa' ? field.value : Number(field.value)
      if (field.type==='range') field.nextElementSibling.value = field.value
    }
    document.querySelector('#mode').textContent = options.interpolate ? 'Interpolated' : 'Direct'
    document.querySelector('#timings').hidden = !options.graph
  }
  update()
  panel.oninput = event => {
    update()
    if (event.target.id==='scale') onResize()
  }
  panel.querySelector('button').onclick = () => {
    for (const field of panel.querySelectorAll('input,select')) {
      if (field.type==='checkbox') field.checked = field.defaultChecked
      else if (field.tagName==='SELECT') field.selectedIndex = 0
      else field.value = field.defaultValue
    }
    update()
    onResize()
  }
  return options
}

export function frameMeter() {
  const canvas = document.querySelector('#timings canvas')
  const ctx = canvas.getContext('2d')
  const label = document.querySelector('#timings span')
  const samples = new Float32Array(120)
  let cursor = 0, count = 0, elapsed = 0, peak = 0
  return (ms,visible,uncapped) => {
    if (ms<=0) return
    samples[cursor] = ms
    cursor = (cursor+1)%samples.length
    count++
    elapsed += ms
    peak = Math.max(peak,ms)
    if (elapsed>=500) {
      document.querySelector('#fps').textContent = Math.round(1000*count/elapsed)+(uncapped?' render FPS':' FPS')
      label.textContent = (elapsed/count).toFixed(1)+' ms avg · '+peak.toFixed(1)+' ms max'
      count = elapsed = peak = 0
    }
    if (!visible) return
    ctx.clearRect(0,0,240,60)
    for (let i=0;i<samples.length;i++) {
      const value = samples[(cursor+i)%samples.length]
      ctx.fillStyle = value>25 ? '#ffb571' : '#92dda8'
      ctx.fillRect(i*2,60,2,-Math.min(60,value*1.2))
    }
    ctx.fillStyle = '#ffffffbb'
    ctx.fillRect(0,40,240,1)
  }
}
