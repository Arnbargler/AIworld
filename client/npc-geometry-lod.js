import * as T from 'three'
import { focalPixels,distanceTier } from './geometry-lod.js'
import { residentPalette } from './assets/people/residents.js'
import { gpuBufferWrites } from './gpu-buffer-writes.js'

export const npcLodTriangles=84
const parts=7
// One shared, world-lit draw for all lightweight humans. No joint rig,
// name-tag texture or separate per-person mesh is created for this tier.
export function npcGeometryLod(capacity,bufferWrites=gpuBufferWrites()) {
  const root=new T.Group()
  root.name='NPC geometry LOD'
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial({flatShading:true}),Math.max(1,capacity*parts))
  mesh.count=0;mesh.receiveShadow=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  root.add(mesh)
  const matrix=new T.Matrix4(),parent=new T.Matrix4(),local=new T.Matrix4(),color=new T.Color()
  const pos=new T.Vector3(),scale=new T.Vector3(),rotation=new T.Quaternion(),euler=new T.Euler()
  const palettes=new WeakMap()
  let sleepCache=new WeakMap(),sleepEnabled=false,sleepReused=0,capture
  let camera,focal,enabled,selected,observer,matrices,colors,previousCount=0
  const tintValues=[0,0,0]
  function writeBox(matrixValues,tintValues) {
    const slot=mesh.count++
    matrices.write(slot,matrixValues)
    if(!colors) {
      if(!mesh.instanceColor)mesh.setColorAt(0,new T.Color(0xffffff))
      colors=bufferWrites.writer(mesh.instanceColor)
    }
    colors.write(slot,tintValues)
  }
  function box(x,y,z,w,h,d,tint,angle=0) {
    pos.set(x,y,z);scale.set(w,h,d)
    rotation.setFromEuler(euler.set(angle,0,0))
    local.compose(pos,rotation,scale)
    matrix.multiplyMatrices(parent,local)
    color.set(tint).toArray(tintValues)
    writeBox(matrix.elements,tintValues)
    if(capture)capture.push([Float32Array.from(matrix.elements),Float32Array.from(tintValues)])
  }
  return {root,mesh,
    begin(view,height,on,selectedId,player,cacheSleep=false) {
      if(sleepEnabled&&!cacheSleep)sleepCache=new WeakMap()
      sleepEnabled=cacheSleep;sleepReused=0
      camera=view;enabled=on&&view.isPerspectiveCamera;selected=selectedId;observer=player
      focal=enabled?focalPixels(view,height):0
      previousCount=mesh.count;mesh.count=0;root.visible=!!enabled
      matrices=bufferWrites.writer(mesh.instanceMatrix);colors=null
    },
    classify(p,site,previous) {
      if(!enabled||site.id===selected||!p||!camera)return 0
      // Keep the full rig wherever interaction or contact shadows matter,
      // even if the chase camera itself is far away.
      if(observer&&Math.hypot(p.x-observer.x,p.y-observer.y,p.z-observer.z)<=35)return 0
      const distance=Math.hypot(p.x-camera.position.x,p.y-camera.position.y,p.z-camera.position.z)
      const pet=site.species==='dog'||site.species==='cat'
      const height=pet?(site.species==='dog'?.85:.5):1.8
      const tier=distanceTier(distance,focal*height,previous,26,2.5,35)
      return pet&&tier===1?0:tier
    },
    add(p,site) {
      if(mesh.count+parts>mesh.instanceMatrix.count)return false
      const lying=p.lying
      const resting=sleepEnabled&&lying&&!p.seated&&!p.vehicleId&&!p.gesture&&!p.chat&&!p.point&&!p.workPose
      const cached=resting?sleepCache.get(site):undefined
      if(cached&&cached.x===p.x&&cached.y===p.y&&cached.z===p.z&&cached.yaw===lying.yaw&&cached.height===lying.height) {
        for(const [matrix,tint] of cached.boxes)writeBox(matrix,tint)
        sleepReused++;return true
      }
      capture=resting?[]:undefined
      if(!palettes.has(site))palettes.set(site,residentPalette(site.model,site.appearance))
      const {top,pants,skin,hair,hipHeight,shoulderWidth}=palettes.get(site)
      const hip=hipHeight??.9,shoulders=(shoulderWidth??.21)*2
      const seated=p.seated&&p.seated.stance!=='standing'
      const yaw=lying?lying.yaw+Math.PI:p.seated?.yaw??p.yaw??0
      parent.makeRotationY(yaw)
      if(lying)parent.multiply(local.makeRotationX(Math.PI/2))
      parent.setPosition(p.x,p.y+(lying?lying.height+.12:seated?p.seated.height+.06:hip+(p.seated?.height??0)),p.z)
      const torso=.58,head=.23,leg=hip-.08
      const sway=seated||lying?0:Math.sin(p.phase??0)*Math.min(1,Math.hypot(p.forward??0,p.side??0)/2)*.27
      box(0,torso*.46,0,shoulders*.94,torso,.23,top)
      box(0,torso+.11,0,.21,head,.21,skin)
      box(0,torso+.23,.008,.22,.08,.22,hair)
      for(const side of [-1,1]) {
        box(side*shoulders*.56,torso*.37,0,.125,.54,.14,top,-side*sway)
        if(seated)box(side*shoulders*.22,-.17,-.19,.16,.56,.18,pants,1)
        else box(side*shoulders*.22,-leg*.51,0,.16,leg,.17,pants,side*sway)
      }
      if(capture) {
        sleepCache.set(site,{x:p.x,y:p.y,z:p.z,yaw:lying.yaw,height:lying.height,boxes:capture})
        capture=undefined
      }
      return true
    },
    sleepReused:()=>sleepReused,
    end() {
      mesh.visible=mesh.count>0&&root.visible
      if(mesh.visible) {
        const moving=matrices.flush()
        colors.flush()
        if(moving||previousCount!==mesh.count) {
          mesh.boundingSphere=null;mesh.boundingBox=null
        }
      }
    }
  }
}
