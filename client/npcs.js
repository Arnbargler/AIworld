import * as T from 'three'
import { explorer } from './assets/people/explorer.js'
import { female1 } from './assets/people/female1.js'
import { resident } from './assets/people/residents.js'
import { dog1 } from './assets/animals/dog1.js'
import { cat1 } from './assets/animals/cat1.js'

export function createNpcModel(model) {
  if (model==='male1') return explorer()
  if (model==='female1') return female1()
  if (model==='dog1') return dog1()
  if (model==='cat1') return cat1()
  return resident(model)
}

// A stationary NPC needs only one opaque draw. Pose the shared joint rig
// once and bake its coloured parts into a mesh local to the NPC's origin.
function standingCharacter(site,terrain,material) {
  const npc = createNpcModel(site.model)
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
  const lines = firstName && lastName ? [firstName,lastName] : [name]
  const lineHeight = 48
  const canvas = document.createElement('canvas')
  canvas.width = 256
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
  const sprite = new T.Sprite(new T.SpriteMaterial({map:texture,depthWrite:false,
    toneMapped:false,fog:false}))
  sprite.name = name+' label'
  sprite.center.y = 0
  sprite.scale.set(1.40,1.40*canvas.height/canvas.width,1)
  return sprite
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
