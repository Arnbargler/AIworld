import * as T from 'three'
import { catalogue } from './catalogue.js'

// All primitives fit a unit diameter or unit box before applying part dimensions.
function primitive(shape, variant) {
  switch (shape) {
    case 'box': return new T.BoxGeometry()
    case 'pole': return new T.CylinderGeometry(.39,.5,1,6)
    case 'cone': return new T.ConeGeometry(.5,1,8)
    case 'blade': return new T.ConeGeometry(.5,1,3)
    case 'bud': return new T.OctahedronGeometry(.5)
    case 'crown': return new T.DodecahedronGeometry(.5)
    case 'stone':
    case 'crag': {
      const geometry = shape==='stone' ? new T.DodecahedronGeometry(.5) : new T.IcosahedronGeometry(.5)
      const points = geometry.attributes.position
      const v = new T.Vector3()
      for (let i=0; i<points.count; i++) {
        v.fromBufferAttribute(points,i)
        v.multiplyScalar(.89+.11*Math.sin(8*v.x+14*v.y-4*v.z+variant*2))
        points.setXYZ(i,v.x,v.y,v.z)
      }
      return geometry
    }
    default: throw Error('Unknown primitive '+shape)
  }
}

// Bake all coloured parts into one triangle buffer per model variant.
export function model(type,variant,parts=catalogue[type].parts) {
  const positions = [], colors = []
  for (const {shape,color,scale,position,tilt} of parts) {
    const geometry = primitive(shape,variant)
    geometry.scale(...scale).rotateZ(tilt).translate(...position)
    const points = geometry.attributes.position
    const tint = new T.Color(color)
    for (let i=0; i<(geometry.index?.count ?? points.count); i++) {
      const j = geometry.index ? geometry.index.getX(i) : i
      positions.push(points.getX(j),points.getY(j),points.getZ(j))
      colors.push(tint.r,tint.g,tint.b)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return geometry
}

export function scenery(props) {
  const group = new T.Group()
  const batches = Map.groupBy(props,p=>p.type+'/'+p.variant)
  for (const list of batches.values()) {
    const {type,variant,radius} = list[0]
    const material = new T.MeshStandardMaterial({flatShading:true,vertexColors:true})
    const mesh = new T.InstancedMesh(model(type,variant),material,list.length)
    const matrix = new T.Matrix4()
    list.forEach(({x,y,z,size,angle,slope=0},i)=>{
      matrix.makeRotationY(angle).scale(new T.Vector3(size,size,size))
      matrix.elements[1] = slope
      matrix.setPosition(x,y,z)
      mesh.setMatrixAt(i,matrix)
      const tint = .84+.16*Math.sin(x+z)
      mesh.setColorAt(i,new T.Color(tint,tint*.97+.04,tint))
    })
    mesh.name = type
    mesh.castShadow = radius>0 || type==='house' || type==='car'
    mesh.receiveShadow = true
    group.add(mesh)
  }
  return group
}
