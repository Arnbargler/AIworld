import * as T from 'three'
import { FXAAShader } from './FXAAShader.js'
import { scenery } from './assets/models.js'
import { waterSurface } from './water.js'
import { terrainBuffers } from './ground.js'

export function createRenderer(canvas) {
  const renderer = new T.WebGLRenderer({canvas, antialias:true})
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap

  return renderer
}

// Render FXAA from a single-sample target. The default path draws straight
// to the multisampled canvas and needs no extra full-resolution buffer.
function fxaaPass() {
  const target = new T.WebGLRenderTarget(1,1)
  const material = new T.ShaderMaterial({
    ...FXAAShader,
    uniforms:T.UniformsUtils.clone(FXAAShader.uniforms),
    fragmentShader:FXAAShader.fragmentShader.replace('void main()', 'void filterImage()')+`
      void main() {
        filterImage();
        #include <colorspace_fragment>
      }`
  })
  material.uniforms.tDiffuse.value = target.texture
  const quad = new T.Mesh(new T.PlaneGeometry(2,2),material)
  const camera = new T.OrthographicCamera(-1,1,1,-1,0,2)
  camera.position.z = 1
  return {
    draw(renderer,scene,view) {
      const {width,height} = renderer.domElement
      target.setSize(width,height)
      material.uniforms.resolution.value.set(1/width,1/height)
      renderer.setRenderTarget(target)
      renderer.render(scene,view)
      renderer.setRenderTarget(null)
      renderer.render(quad,camera)
    },
    dispose() {
      target.dispose()
      material.dispose()
      quad.geometry.dispose()
    }
  }
}

export function landscape(world) {
  let filter
  const scene = new T.Scene()
  scene.background = new T.Color(0x9bd5f4)
  const mist = new T.FogExp2(0xd8edee,0.0026)
  const eye = new T.PerspectiveCamera(72,1,0.08,1800)
  const map = new T.OrthographicCamera(-1,1,1,-1,1,1400)
  map.position.y = 900
  map.rotation.x = -Math.PI/2
  const sun = new T.DirectionalLight(0xffebca,2.35)
  sun.position.set(65,110,45)
  sun.castShadow = true
  Object.assign(sun.shadow.camera,{left:-65,right:65,top:65,bottom:-65,far:300})
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias = 0.11
  // Static scenery only needs a new shadow map when leaving the central patch.
  sun.shadow.autoUpdate = false
  sun.shadow.needsUpdate = true
  scene.add(sun,sun.target,new T.HemisphereLight(0xe4f4ff,0xffdfba,1.65))

  const {positions,indices} = terrainBuffers(world.heights)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setIndex(indices)
  const palette = {
    beach:0xe6cb91, wetland:0x829948, meadow:0x9cbb5c, forest:0x54854b,
    rock:0x847e76, highland:0x868c66, water:0xc5b882
  }
  const colors = new Float32Array(world.heights.length*3)
  const color = new T.Color()
  world.biomes.forEach((biome,i)=>{
    color.setHex(palette[biome]).multiplyScalar(.92+.08*Math.sin(world.heights[i]*.5))
    color.toArray(colors,3*i)
  })
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const land = new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,flatShading:true}))
  land.receiveShadow = true
  const water = waterSurface(world)
  scene.add(land,water)

  scene.add(scenery(world.props))
  const marker = new T.Mesh(new T.ConeGeometry(12,36,3),new T.MeshBasicMaterial({color:0xff452a}))
  scene.add(marker)

  return {
    draw(renderer,p,overhead,options) {
      const aspect = innerWidth/innerHeight
      scene.fog = overhead ? null : mist
      marker.visible = overhead
      sun.castShadow = !overhead && options.shadows>0
      if (sun.castShadow && sun.shadow.mapSize.x!==options.shadows) {
        sun.shadow.map?.dispose()
        sun.shadow.map = null
        sun.shadow.mapSize.setScalar(options.shadows)
        sun.shadow.needsUpdate = true
      }
      if (sun.target.position.distanceTo(p) > 15) {
        sun.target.position.set(p.x,p.y,p.z)
        sun.position.copy(sun.target.position).add(new T.Vector3(65,110,45))
        sun.shadow.needsUpdate = true
      }
      if (overhead) {
        map.top = 520*Math.max(innerHeight/Math.max(100,innerHeight-164),1/aspect)
        map.right = map.top*aspect
        map.left = -map.right
        map.bottom = -map.top
        map.updateProjectionMatrix()
        marker.position.set(p.x,200,p.z)
        marker.rotation.set(-Math.PI/2,p.yaw,0,'YXZ')
      } else {
        eye.fov = options.fov
        eye.far = options.distance
        mist.density = Math.max(.0026,2.25/eye.far)
        water.material.uniforms.hazeDensity.value = mist.density
        eye.aspect = aspect
        eye.updateProjectionMatrix()
        eye.position.set(p.x,p.y+1.7,p.z)
        eye.rotation.set(p.pitch,p.yaw,0,'YXZ')
      }
      water.material.uniforms.time.value = performance.now()/1000
      water.material.uniforms.overhead.value = overhead
      const camera = overhead ? map : eye
      if (options.aa==='FXAA') {
        filter ??= fxaaPass()
        filter.draw(renderer,scene,camera)
      } else {
        filter?.dispose()
        filter = null
        renderer.render(scene,camera)
      }
    },
    dispose() {
      filter?.dispose()
      scene.traverse(obj=>{
        obj.geometry?.dispose()
        obj.material?.dispose()
        obj.dispose?.()
      })
      sun.shadow.dispose()
    }
  }
}
