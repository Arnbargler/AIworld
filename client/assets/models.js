import { shadowNormals } from '../shadow-normals.js'
import { finish, patterns } from './buildings/finishes.js'
import { buildingMaterial } from './buildings/surface.js'
import * as T from 'three'
import { catalogue } from './catalogue.js'

// All primitives fit a unit diameter or unit box before applying part dimensions.
function primitive(shape, variant) {
  switch (shape) {
    case 'gable':
    case 'shed-gable': {
      const outline = new T.Shape()
      outline.moveTo(-.5,0)
      outline.lineTo(shape==='gable' ? 0 : -.5,1)
      outline.lineTo(.5,0)
      outline.closePath()
      return new T.ExtrudeGeometry(outline,{depth:1,bevelEnabled:false}).translate(0,0,-.5)
    }
    case 'box': return new T.BoxGeometry()
    case 'round': return new T.CylinderGeometry(.5,.5,1,12)
    case 'pole': return new T.CylinderGeometry(.39,.5,1,6)
    case 'pyramid': return new T.ConeGeometry(Math.SQRT1_2,1,4).rotateY(Math.PI/4)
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
  const positions = [], colors = [], partRanges = []
  const surface = parts.some(p=>typeof p.color==='string' || p.face) ? [] : null
  const circuitUnits=parts.some(p=>p.circuitUnit!==undefined)?[]:null
  for (const {shape,color,scale,position,tilt,yaw=0,face,circuitUnit=0} of parts) {
    const start=positions.length/3
    const geometry = primitive(shape,variant)
    geometry.scale(...scale).rotateZ(tilt).rotateY(yaw).translate(...position)
    const points = geometry.attributes.position
    function coating(name) {
      const {color,pattern} = finish(name)
      return {tint:new T.Color(color),style:patterns[pattern]}
    }
    const primary = coating(color)
    const override = face && coating(face.finish)
    const direction = face && new T.Vector3(...face.normal)
      .applyAxisAngle(new T.Vector3(0,0,1),tilt)
      .applyAxisAngle(new T.Vector3(0,1,0),yaw)
    const n = new T.Vector3()
    const normal = geometry.attributes.normal
    for (let i=0; i<(geometry.index?.count ?? points.count); i++) {
      const j = geometry.index ? geometry.index.getX(i) : i
      positions.push(points.getX(j),points.getY(j),points.getZ(j))
      const {tint,style} = face && n.fromBufferAttribute(normal,j).dot(direction)>.99 ? override : primary
      colors.push(tint.r,tint.g,tint.b)
      if(circuitUnits) circuitUnits.push(circuitUnit)
      if (surface) {
        // Project the dominant face onto local metres before instancing.
        const x = points.getX(j), y = points.getY(j), z = points.getZ(j)
        const side = Math.abs(normal.getX(j))>.7
        const flat = Math.abs(normal.getY(j))>.7
        surface.push(side?z:x,flat?z:y,style)
      }
    }
    partRanges.push([start,positions.length/3-start])
  }
  const geometry = new T.BufferGeometry()
  geometry.userData.partRanges=partRanges
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  if (surface) geometry.setAttribute('surface',new T.Float32BufferAttribute(surface,3))
  if(circuitUnits) geometry.setAttribute('circuitUnit',new T.Float32BufferAttribute(circuitUnits,1))
  return shadowNormals(geometry)
}

export function scenery(props,lampLevel) {
  const group = new T.Group()
  const batches = Map.groupBy(props,p=>p.type+'/'+p.variant)
  for (const list of batches.values()) {
    const {type,variant,radius} = list[0]
    const geometry = model(type,variant)
    const material = geometry.attributes.surface ? buildingMaterial(lampLevel) :
      new T.MeshStandardMaterial({flatShading:true,vertexColors:true})
    const mesh = new T.InstancedMesh(geometry,material,list.length)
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
    mesh.castShadow = radius>0 || type==='car'
    mesh.receiveShadow = true
    group.add(mesh)
  }
  return group
}
