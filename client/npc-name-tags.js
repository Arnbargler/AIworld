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
export function npcNameTag({name,firstName,lastName}) {
  const lines=firstName&&lastName?[firstName,lastName]:[name]
  const label=worldTag({name,lines,deferTexture:true})
  label.visible=false
  return {label,
    apply(mode='all',visible=true) {
      label.visible=visible&&(mode==='all'||mode==='show')
      const material=label.material
      if((label.visible||mode==='all')&&!material.map) {
        material.map=worldTagTexture(lines)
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
