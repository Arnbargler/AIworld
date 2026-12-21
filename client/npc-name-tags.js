import * as T from 'three'
import { worldTag,worldTagTexture } from './world-tags.js'

// The 15–30 m band is a narrow cone centred on the rendered camera's
// crosshair. All tests use 3D distance (also when looking from an aircraft).
const gazeCos2=Math.cos(8*Math.PI/180)**2
export function npcTagMode(position,eye,direction) {
  const dx=position.x-eye.x,dy=position.y-eye.y,dz=position.z-eye.z
  const d2=dx*dx+dy*dy+dz*dz
  if(d2<=15**2) return 'show'
  if(d2>35**2) return 'drop' // small retention buffer; labels still hide at 30
  if(d2>30**2) return 'hold'
  const dot=dx*direction.x+dy*direction.y+dz*direction.z
  return dot>0&&dot*dot>=d2*gazeCos2?'show':'hold'
}

export function npcNameTagView(camera) {
  const eye=camera.getWorldPosition(new T.Vector3())
  const direction=camera.getWorldDirection(new T.Vector3())
  return position=>npcTagMode(position,eye,direction)
}

// Keep a cheap sprite with fixed bounds for visibility tests, but create
// its canvas/texture only when it will be shown. Preserve the texture
// while turning within range, and release it beyond the retention radius.
// Debug and furniture labels use worldTag directly and are unaffected.
// One sprite / texture for all text. Fixed dimensions keep existing
// frustum/occlusion cache valid across a status change.
const detailWidth=384,detailHeight=192,worldWidth=2.1
function residentTexture(name,jobTitle,workplace,status,activity) {
  const canvas=document.createElement('canvas')
  canvas.width=detailWidth
  canvas.height=detailHeight
  const ctx=canvas.getContext('2d')
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  const lines=[{text:name,font:'600 40px system-ui',height:46,color:'#f6f8f9'},
    {text:jobTitle,font:'500 27px system-ui',height:31,color:'#d8e6ef'},
    ...(workplace?[{text:workplace,font:'500 25px system-ui',height:28,color:'#d8e6ef'}]:[]),
    ...(status?[{text:status,font:'600 27px system-ui',height:31,color:'#ffda91'}]:[]),
    ...(activity?[{text:activity,font:'500 25px system-ui',height:28,color:'#aee4c5'}]:[])]
  const height=lines.reduce((sum,line)=>sum+line.height,0)+16
  const width=Math.min(detailWidth,Math.ceil(Math.max(...lines.map(line=>{
    ctx.font=line.font
    return ctx.measureText(line.text).width
  })))+24)
  let y=detailHeight-height+8
  ctx.fillStyle='rgba(15,28,40,.88)'
  ctx.beginPath()
  ctx.roundRect((detailWidth-width)/2,detailHeight-height,width,height-2,13)
  ctx.fill()
  for(const line of lines) {
    ctx.font=line.font
    ctx.fillStyle=line.color
    ctx.fillText(line.text,detailWidth/2,y+line.height/2,width-24)
    y+=line.height
  }
  const texture=new T.CanvasTexture(canvas)
  texture.colorSpace=T.SRGBColorSpace
  return texture
}
export function npcNameTag({name,firstName,lastName,species,jobTitle,workplace,state,lying}) {
  const lines=firstName&&lastName?[firstName,lastName]:[name]
  const label=worldTag({name,lines,deferTexture:true})
  const human=species==='human'||!!jobTitle
  if(human) label.scale.set(worldWidth,worldWidth*detailHeight/detailWidth,1)
  let status='',drawnStatus,activity=state??(lying?'Sleeping':''),drawnActivity
  label.visible=false
  return {label,
    setStatus(override) {
      status=override?.status?(override.status+(override.destination?' · '+override.destination:'')):''
    },
    setActivity(state) {activity=state??''},
    apply(mode='all',visible=true) {
      label.visible=visible&&(mode==='all'||mode==='show')
      const material=label.material
      if(label.visible&&(!material.map||((human&&status!==drawnStatus||activity!==drawnActivity)))) {
        material.map?.dispose()
        const petLines=activity?[...lines,activity]:lines
        material.map=human?residentTexture(name,jobTitle??'Unemployed',workplace,status,activity):worldTagTexture(petLines)
        if(!human) label.scale.set(1.4,1.4*(48*petLines.length+16)/256,1)
        drawnStatus=status
        drawnActivity=activity
        material.needsUpdate=true
      } else if(mode==='drop'&&material.map) {
        material.map.dispose()
        material.map=null
        material.needsUpdate=true
      }
    },
    count(stats) {
      if(label.visible) stats.tagsVisible++
      if(label.material.map) stats.tagTextures++
    },
    dispose() {
      label.material.map?.dispose()
      label.material.dispose()
      label.removeFromParent()
    }
  }
}
