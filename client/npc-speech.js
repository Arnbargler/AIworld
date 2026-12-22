import * as T from 'three'

export const speechRadius=24

export function speechLines(text,measure,maxWidth) {
  const lines=[]
  let line=''
  for(const word of text.split(/\s+/)) {
    if(!word)continue
    if(line&&measure(line+' '+word)>maxWidth){lines.push(line);line=''}
    // Even a single very long word must not overflow the bubble.
    let rest=word
    while(measure(rest)>maxWidth) {
      let end=1
      while(end<rest.length&&measure(rest.slice(0,end+1))<=maxWidth)end++
      if(line){lines.push(line);line=''}
      lines.push(rest.slice(0,end));rest=rest.slice(end)
    }
    line=line?line+' '+rest:rest
  }
  if(line)lines.push(line)
  return lines
}

function texture(text) {
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  ctx.font='500 28px system-ui'
  const lines=speechLines(text,line=>ctx.measureText(line).width,416)
  const width=Math.max(128,Math.ceil(Math.max(...lines.map(line=>ctx.measureText(line).width)))+40)
  const height=lines.length*35+38
  canvas.width=width;canvas.height=height
  ctx.font='500 28px system-ui'
  ctx.fillStyle='#f5f7f3';ctx.strokeStyle='#334952';ctx.lineWidth=3
  ctx.beginPath();ctx.roundRect(2,2,width-4,height-20,13);ctx.fill();ctx.stroke()
  ctx.beginPath();ctx.moveTo(width/2-10,height-19);ctx.lineTo(width/2,height-3)
  ctx.lineTo(width/2+10,height-19);ctx.closePath();ctx.fill()
  ctx.fillStyle='#162e35';ctx.textAlign='center';ctx.textBaseline='middle'
  for(const [i,line] of lines.entries())ctx.fillText(line,width/2,19+17+i*35)
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
  return map
}

export function npcSpeech() {
  let sprite,text
  const clear=()=>{
    if(!sprite)return
    sprite.material.map?.dispose();sprite.material.dispose();sprite.removeFromParent()
    sprite=null;text=null
  }
  return {update(root,p,label,visible,observer) {
    const next=p?.chat?.text
    if(!visible||!next||!observer||Math.hypot(p.x-observer.x,p.y-observer.y,p.z-observer.z)>speechRadius){clear();return}
    if(!sprite) {
      sprite=new T.Sprite(new T.SpriteMaterial({depthWrite:false,toneMapped:false,fog:false}))
      sprite.name='NPC speech';sprite.center.y=0;sprite.renderOrder=3;root.add(sprite)
    }
    if(next!==text) {
      sprite.material.map?.dispose()
      const map=texture(next)
      sprite.material.map=map;sprite.material.needsUpdate=true
      const width=Math.min(2.4,map.image.width/192)
      sprite.scale.set(width,width*map.image.height/map.image.width,1)
      text=next
    }
    // Keep the bubble above the nameplate, even when its lazy texture is hidden.
    sprite.position.copy(label.position)
    sprite.position.y+=label.visible?label.scale.y+.05:.04
  },clear,get visible(){return !!sprite}}
}
