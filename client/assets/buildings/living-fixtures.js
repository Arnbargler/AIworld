import * as T from 'three'
import { model } from '../models.js'
import { part } from '../shapes.js'
import { assembly } from './kit.js'
import { signText } from './restaurant-kit.js'
import { restaurantTypes } from './restaurant-specs.js'
import { doorId } from '../../buildings.js'

export const signedWorkplaces=new Set(['pub','burgerWorld',...restaurantTypes,'furnitureStore','gym','school','highSchool'])

function batch(root,name,parts,count,material) {
  const mesh=new T.InstancedMesh(model(name,0,parts),material??new T.MeshStandardMaterial({vertexColors:true,flatShading:true}),count)
  mesh.name=name;mesh.userData.componentBatch=name;root.add(mesh)
  return mesh
}

// Closed leaf pivot is at the right jamb. All refrigerator sizes share the
// same geometry and differ only by instance scale. The light panel and
// a short-range emitter reuse the world lamp grid, not dynamic Three.js lights.
export function addLivingFixtures(root,sites,design,lift,registry,fixtures) {
  const type=sites[0].type??'bungalow'
  const fridges=(design.interactions??[]).filter(o=>o.model==='refrigerator'&&o.fridgeScale)
  if(fridges.length) {
    const count=sites.length*fridges.length
    const doors=batch(root,'refrigerator doors',[
      part('box','zinc',1.66,2.35,.075,-.83,1.175,0),
      part('box','steel',1.58,.035,.035,-.83,1.66,.046),
      part('box','steel',.05,.62,.08,-1.36,1.3,.055)
    ],count)
    const lights=batch(root,'refrigerator interior light',[
      part('box',0xfffaf0,1.15,.055,.24,0,2.17,.02)
    ],count,new T.MeshBasicMaterial({vertexColors:true}))
    for(const [i,site] of sites.entries()) for(const [j,o] of fridges.entries()) {
      const index=i*fridges.length+j,[sx,sy,sz]=o.fridgeScale
      const {anchor:[x,y,z],facing:[fx,,fz]}=o.slots[0]
      const yaw=Math.atan2(-fx,-fz)
      const right=[Math.cos(yaw),-Math.sin(yaw)],front=[Math.sin(yaw),Math.cos(yaw)]
      const cx=x+right[0]*.53*sx-front[0]*.526*sz,cz=z+right[1]*.53*sx-front[1]*.526*sz
      const siteMatrix=new T.Matrix4().makeRotationY(site.yaw??(site.turn??0)*Math.PI/2).setPosition(site.x,site.y+lift,site.z)
      const base=siteMatrix.multiply(new T.Matrix4().makeRotationY(yaw).setPosition(cx,y-1.3*sy,cz))
        .multiply(new T.Matrix4().makeScale(sx,sy,sz))
      const hinge=base.clone().multiply(new T.Matrix4().makeTranslation(.83,0,.49))
      const opened=hinge.clone().multiply(new T.Matrix4().makeRotationY(Math.PI/2))
      const id=type+'/'+site.id+'/'+o.id
      fixtures.push({site,position:new T.Vector3(0,2.05,.42).applyMatrix4(base),
        direction:new T.Vector3(0,-.5,1).transformDirection(base),range:2.2,power:5.5,
        color:0xfff1cf,angle:1.3,kind:'fridge',fixtureSwitch:id,alwaysOn:true})
      registry.fridges.set(id,open=>{
        doors.setMatrixAt(index,open?opened:hinge)
        lights.setMatrixAt(index,open?base:base.clone().scale(new T.Vector3(0,0,0)))
        for(const mesh of [doors,lights]) {mesh.instanceMatrix.needsUpdate=true;mesh.boundingSphere=null}
      })
      registry.fridges.get(type+'/'+site.id+'/'+o.id)(false)
    }
  }
  if(!signedWorkplaces.has(type)||!design.doors?.[0]) return
  const door=design.doors[0],count=sites.length
  const sign=(label,color)=>{
    const sign=assembly()
    sign.box(0x243c40,1.08,.30,.06,0,0,0)
    signText(sign,label,0,0,.049,.025,1,color)
    return batch(root,'business '+label,sign.parts,count,new T.MeshBasicMaterial({vertexColors:true}))
  }
  const opened=sign('OPEN',0xb9f6b1),closed=sign('CLOSED',0xffa49b)
  for(const [i,site] of sites.entries()) {
    const base=new T.Matrix4().makeRotationY(site.yaw??(site.turn??0)*Math.PI/2)
      .setPosition(site.x,site.y,site.z)
      .multiply(new T.Matrix4().makeTranslation(door.x+door.width/2,door.height+.18,door.z+.16))
    const hidden=base.clone().scale(new T.Vector3(0,0,0))
    registry.signs.set(doorId(site,0),isClosed=>{
      opened.setMatrixAt(i,isClosed?hidden:base);closed.setMatrixAt(i,isClosed?base:hidden)
      for(const mesh of [opened,closed]) {mesh.instanceMatrix.needsUpdate=true;mesh.boundingSphere=null}
    })
    registry.signs.get(doorId(site,0))(false)
  }
}
export function syncLivingFixtures(registry,previous,ids,kind) {
  const next=new Set(ids),map=registry[kind]
  for(const id of previous) if(!next.has(id)) map.get(id)?.(false)
  for(const id of next) if(!previous.has(id)) map.get(id)?.(true)
  return next
}
