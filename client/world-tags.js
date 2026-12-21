import * as T from 'three'

// Shared camera-facing, depth-tested world labels.
export function worldTagTexture(lines,canvasWidth=256) {
  const lineHeight = 48
  const canvas = document.createElement('canvas')
  canvas.width = canvasWidth
  canvas.height = lineHeight*lines.length+16
  const ctx = canvas.getContext('2d')
  ctx.font = '600 42px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const width = Math.min(canvas.width,Math.ceil(Math.max(...lines.map(line=>ctx.measureText(line).width)))+32)
  ctx.fillStyle = 'rgba(15,28,40,.88)'
  ctx.beginPath()
  ctx.roundRect((canvas.width-width)/2,2,width,canvas.height-4,13)
  ctx.fill()
  ctx.fillStyle = '#f6f8f9'
  for (const [i,line] of lines.entries())
    ctx.fillText(line,canvas.width/2,32+i*lineHeight,width-32)

  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  return texture
}

export function worldTag({name,lines=[name],width:worldWidth=1.40,deferTexture=false}) {
  const sprite = new T.Sprite(new T.SpriteMaterial({map:deferTexture?null:worldTagTexture(lines),depthWrite:false,
    toneMapped:false,fog:false}))
  // Transparent window batches are depth-sorted as a whole, not pane by
  // pane. Draw labels after those surfaces so a distant curtain cannot
  // paint over a nearer label. Keep depth testing against real occluders.
  sprite.renderOrder = 2
  sprite.name = name+' label'
  sprite.center.y = 0
  sprite.scale.set(worldWidth,worldWidth*(48*lines.length+16)/256,1)
  return sprite
}
