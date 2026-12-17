import * as T from './three.module.js'
import { terrainBuffers, edge } from './ground.js'

export function createRenderer(canvas) {
  const renderer = new T.WebGLRenderer({canvas, antialias:true})
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
  return renderer
}

export function landscape(world) {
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
  const colors = []
  for (const y of world.heights) {
    const color = new T.Color(0xe3ce94)
      .lerp(new T.Color(0x90b858),T.MathUtils.smoothstep(y,0.4,2.4))
      .lerp(new T.Color(0x528658),T.MathUtils.smoothstep(y,6,32))
    colors.push(...color.toArray())
  }
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const land = new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,flatShading:true}))
  land.receiveShadow = true
  const lake = new T.Mesh(new T.PlaneGeometry(edge*2,edge*2),
    new T.MeshPhongMaterial({color:0x218fba,transparent:true,opacity:0.83,shininess:60}))
  lake.rotation.x = -Math.PI/2
  lake.position.y = world.water
  scene.add(land,lake)

  const trees = world.props.filter(p=>p.type==='tree')
  const rocks = world.props.filter(p=>p.type==='rock')
  function batch(list,shape,palette,width,height,offset) {
    const mesh = new T.InstancedMesh(shape,new T.MeshStandardMaterial({flatShading:true}),list.length)
    const dummy = new T.Object3D()
    list.forEach(({x,y,z,size,angle},i)=>{
      dummy.position.set(x,y+offset*size,z)
      dummy.rotation.y = angle
      dummy.scale.set(width*size,height*size,width*size)
      dummy.updateMatrix()
      mesh.setMatrixAt(i,dummy.matrix)
      mesh.setColorAt(i,new T.Color(palette[Math.floor(angle*10)%palette.length]))
    })
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
  batch(trees,new T.CylinderGeometry(0.65,1,1,7),[0x674530],0.045,0.68,0.24)
  batch(trees,new T.ConeGeometry(1,1,8),[0x205d46,0x386940,0x457e43],0.23,0.56,0.53)
  batch(trees,new T.ConeGeometry(1,1,8),[0x307854,0x528547,0x659745],0.17,0.54,0.73)
  const stone = new T.DodecahedronGeometry(1)
  const vertices = stone.attributes.position
  for (let i=0;i<vertices.count;i++) {
    const v = new T.Vector3().fromBufferAttribute(vertices,i)
    v.multiplyScalar(0.87+0.13*Math.sin(4*v.x+7*v.y-2*v.z)).toArray(vertices.array,i*3)
  }
  batch(rocks,stone,[0x857f75,0x797d81,0xa89c87],1,0.85,0.16)
  const marker = new T.Mesh(new T.ConeGeometry(12,36,3),new T.MeshBasicMaterial({color:0xff452a}))
  scene.add(marker)

  return {
    draw(renderer,p,overhead) {
      const aspect = innerWidth/innerHeight
      scene.fog = overhead ? null : mist
      marker.visible = overhead
      sun.castShadow = !overhead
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
        marker.position.set(p.x,70,p.z)
        marker.rotation.set(-Math.PI/2,p.yaw,0,'YXZ')
      } else {
        eye.aspect = aspect
        eye.updateProjectionMatrix()
        eye.position.set(p.x,p.y+1.7,p.z)
        eye.rotation.set(p.pitch,p.yaw,0,'YXZ')
      }
      renderer.render(scene,overhead?map:eye)
    },
    dispose() {
      scene.traverse(obj=>{
        obj.geometry?.dispose()
        obj.material?.dispose()
        obj.dispose?.()
      })
      sun.shadow.dispose()
    }
  }
}
