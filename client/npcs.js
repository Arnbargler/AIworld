import * as T from 'three'
import { worldTag } from './world-tags.js'
import { explorer } from './assets/people/explorer.js'
import { female1 } from './assets/people/female1.js'
import { resident } from './assets/people/residents.js'
import { dog1 } from './assets/animals/dog1.js'
import { cat1 } from './assets/animals/cat1.js'

export function createNpcModel(model,appearance={}) {
  if (model==='male1') return explorer(appearance)
  if (model==='female1') return female1(appearance)
  if (model==='dog1') return dog1()
  if (model==='cat1') return cat1()
  return resident(model,appearance)
}

// A stationary NPC needs only one opaque draw. Pose the shared joint rig
// once and bake its coloured parts into a mesh local to the NPC's origin.
function standingCharacter(site,terrain,material) {
  const npc = createNpcModel(site.model,site.appearance)
  npc.pose(site,false,terrain)
  npc.root.updateMatrixWorld(true)

  const inverseRoot = npc.root.matrixWorld.clone().invert()
  const transform = new T.Matrix4(), vertex = new T.Vector3()
  const positions = [], colors = []
  npc.root.traverse(part=>{
    if (!part.isMesh || part===npc.shadow) return
    const {geometry,material} = part
    const {index} = geometry
    const points = geometry.attributes.position
    const tint = material.vertexColors ? geometry.attributes.color : null
    const {r,g,b} = material.color
    transform.multiplyMatrices(inverseRoot,part.matrixWorld)
    for (let i=0;i<(index?.count??points.count);i++) {
      const source = index ? index.getX(i) : i
      vertex.fromBufferAttribute(points,source).applyMatrix4(transform)
      positions.push(vertex.x,vertex.y,vertex.z)
      colors.push(r*(tint?.getX(source)??1),g*(tint?.getY(source)??1),b*(tint?.getZ(source)??1))
    }
    geometry.dispose()
    material.dispose()
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.computeBoundingBox()
  const body = new T.Mesh(geometry,material)
  body.receiveShadow = true

  const figure = new T.Group()
  figure.name = site.name
  figure.position.copy(npc.root.position)
  figure.rotation.copy(npc.root.rotation)
  figure.add(body,npc.shadow)
  return {figure,height:geometry.boundingBox.max.y}
}

function nameTag({name,firstName,lastName}) {
  return worldTag({name,lines:firstName && lastName ? [firstName,lastName] : [name]})
}

export function spawnCharacters(sites,terrain) {
  const root = new T.Group(), labels = new T.Group()
  root.name = 'Spawn characters'
  labels.name = 'NPC names'
  root.add(labels)
  if (sites.length) {
    const material = new T.MeshStandardMaterial({vertexColors:true,flatShading:true})
    for (const site of sites) {
      const {figure,height} = standingCharacter(site,terrain,material)
      root.add(figure)
      const label = nameTag(site)
      label.position.set(site.x,site.y+height+.105,site.z)
      labels.add(label)
    }
  }
  return {root,labels}
}

// Animate only the selected roaming resident. Stationary roster entries
// remain baked and cheap; this actor uses the same humanoid gait and seats.
export function roamingCharacter(site) {
  const root=new T.Group(),model=createNpcModel(site.model,site.appearance),label=nameTag(site)
  root.name=site.name
  root.add(model.root,label)
  root.visible=false
  return {root,update(p,overhead,time) {
    root.visible=!!p&&!overhead
    if(!root.visible) return
    model.pose(p,false,()=>p.y,time)
    label.position.set(p.x,p.y+(p.lying?p.lying.height+.55:p.seated?p.seated.height+1.35:2.05),p.z)
  }}
}
