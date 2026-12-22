import * as T from 'three'

// The ground patch is adequate on foot but covers very little of a city
// from a helicopter. Choose a bounded, stepped footprint proportional to
// altitude, shifted toward the ground seen in the rendered camera.
const direction=new T.Vector3()
export function flightShadowRegion(camera,p,terrain,previous=130) {
  const altitude=Math.max(0,p.y-terrain(p.x,p.z))
  const widths=[130,260,520,1040],thresholds=[30,65,140]
  let tier=Math.max(0,widths.indexOf(previous))
  // Hysteresis avoids reallocating the projection as an aircraft hovers
  // around an altitude threshold.
  while(tier<3&&altitude>thresholds[tier]*1.08)tier++
  while(tier>0&&altitude<thresholds[tier-1]*.92)tier--
  const width=widths[tier]
  camera.getWorldDirection(direction)
  const horizontal=Math.hypot(direction.x,direction.z)
  const shift=Math.min(width*.35,altitude*horizontal/Math.max(.22,-direction.y))
  const x=p.x+(horizontal>.001?direction.x/horizontal*shift:0)
  const z=p.z+(horizontal>.001?direction.z/horizontal*shift:0)
  return {anchor:{x,y:terrain(x,z),z},width}
}

// Generate the cached depth map with full architecture, independent of the
// main camera's LOD/culling choice. Three gathers lights even if the color
// camera sees no objects; its shadow pass culls against the light's own
// camera. The 1x1 offscreen color pass is discarded, never displayed.
export function cachedSunPass() {
  const camera=new T.PerspectiveCamera(40,1,.1,1)
  camera.position.set(0,10000,0)
  let target,refreshes=0,lastMs=0
  return {
    refresh(renderer,scene,eye,sun,withCasters) {
      if(!sun.castShadow||!sun.shadow.needsUpdate)return false
      target??=new T.WebGLRenderTarget(1,1)
      camera.layers.mask=eye.layers.mask
      const before=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
      const started=performance.now()
      const draw=()=>{
        renderer.setRenderTarget(target)
        renderer.render(scene,camera)
      }
      try {
        if(withCasters)withCasters(draw)
        else draw()
      } finally {renderer.setRenderTarget(before,face,level)}
      refreshes++;lastMs=performance.now()-started
      return true
    },
    stats:()=>({refreshes,lastMs}),
    dispose(){target?.dispose()}
  }
}
