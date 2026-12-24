import * as T from 'three'
import { locatorTexture } from './npc-navigation-debug.js'
import { maxTrafficCars } from '../settings.js'

// Shared size, orientation and draw style for vehicle and resident locators.
export function debugBeacons(capacity,color){
  const marker=new T.InstancedMesh(new T.ConeGeometry(.9,2,4),new T.MeshBasicMaterial({color,depthTest:false}),capacity)
  marker.count=0;marker.frustumCulled=false;marker.renderOrder=100
  marker.instanceMatrix.setUsage(T.DynamicDrawUsage)
  return marker
}
export const beaconHeight=4.1

// Generated only when requested in G; two static line batches, not a
// separate mesh or draw call for each street or intersection.
export function trafficDebug(preview,capacity=maxTrafficCars){
  const root=new T.Group()
  for(const [points,color] of [[preview.lanes,0x55faff],[preview.turns,0xffbb42]]){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
    root.add(new T.LineSegments(geometry,new T.LineBasicMaterial({color})))
  }
  // Large unobtrusive debug beacon, visible from the chopper and top map.
  const marker=debugBeacons(capacity,0xfff24a)
  const matrix=new T.Matrix4()
  root.add(marker)
  return {root,update(states){
    let i=0
    for(const car of Array.isArray(states)?states:states?[states]:[]){
      if(!['car','bus'].includes(car.type)||i>=capacity)continue
      marker.setMatrixAt(i++,matrix.makeRotationZ(Math.PI).setPosition(car.x,car.y+beaconHeight,car.z))
    }
    marker.count=i;marker.instanceMatrix.needsUpdate=true
  }}
}


// A single selected car, independent of the all-lanes overlay. Fixed pixel
// ring is equally legible from ground and map; a tall line helps from afar.
export function trafficLocator(){
  const root=new T.Group();root.name='Selected traffic car';root.visible=false
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([0,0,0],3))
  const marker=new T.Points(geometry,new T.PointsMaterial({map:locatorTexture([255,157,35]),size:54,sizeAttenuation:false,
    transparent:true,alphaTest:.1,depthTest:false,depthWrite:false,fog:false,toneMapped:false}))
  marker.renderOrder=940;marker.frustumCulled=false
  const beam=new T.Line(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([0,0,0,0,30,0],3)),
    new T.LineBasicMaterial({color:0xffa126,depthTest:false,depthWrite:false,fog:false,toneMapped:false}))
  beam.renderOrder=939;root.add(beam,marker)
  return {root,update(p,overhead,observer){
    root.visible=!!p
    if(!p)return
    root.position.set(p.x,p.y+1.6,p.z)
    marker.position.y=overhead?0:.8
    beam.visible=!overhead&&!!observer&&root.position.distanceTo(observer)>25
  },dispose(){marker.material.map.dispose()}}
}
