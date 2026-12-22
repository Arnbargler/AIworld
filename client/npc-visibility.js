import * as T from 'three'

// Only real opaque architecture is eligible. A light-occluder is already
// an oriented box in rendered world coordinates. Shrink slightly so tangent
// rays, seams and the edges of the door geometry stay visible.
const margin=.015,axes=['x','y','z']
function hierarchy(items) {
  if(!items.length) return null
  const bounds=new T.Box3()
  for(const item of items) bounds.union(item.bounds)
  if(items.length<=8) return {bounds,items}
  const size=bounds.getSize(new T.Vector3())
  const axis=size.x>=size.y&&size.x>=size.z?'x':size.y>=size.z?'y':'z'
  items.sort((a,b)=>a.origin[axis]-b.origin[axis])
  const mid=items.length>>1
  return {bounds,left:hierarchy(items.slice(0,mid)),right:hierarchy(items.slice(mid))}
}

// The shadow volume cast by one convex opaque box from an eye point is
// convex. Prove that every corner of the complete target AABB is behind
// the SAME box, not merely that its centre or a few surface samples hit
// arbitrary walls. This deliberately leaves uncertain/partial cases visible.
export function architectureOcclusion(boxes) {
  const tree=hierarchy([...boxes]),open=new Set()
  const current=box=>box.doorId&&open.has(box.doorId)?box.opened:box
  const ray=new T.Ray(),hit=new T.Vector3(),center=new T.Vector3()
  const start=new T.Vector3(),end=new T.Vector3(),delta=new T.Vector3()
  let lengthSq=0,clip
  function behind(box,camera,target) {
    // Never claim an occluder that intersects the camera near plane. Its
    // front face could be clipped away even though its analytic box blocks.
    if(clip) {
      const {normal:n,constant}=clip,{min,max}=box.bounds
      const nearest=constant+n.x*(n.x>=0?min.x:max.x)+n.y*(n.y>=0?min.y:max.y)+n.z*(n.z>=0?min.z:max.z)
      if(nearest<=margin) return false
    }
    const half=box.half
    if(Math.min(half.x,half.y,half.z)<=margin) return false
    start.copy(camera).sub(box.origin).applyQuaternion(box.inverse)
    // Do not use interior surfaces as occluders if the camera clips a wall.
    if(Math.abs(start.x)<=half.x+margin&&Math.abs(start.y)<=half.y+margin&&Math.abs(start.z)<=half.z+margin) return false
    function crosses(x,y,z) {
      end.set(x,y,z).sub(box.origin).applyQuaternion(box.inverse)
      delta.copy(end).sub(start)
      let near=0,far=1
      for(const axis of axes) {
        const h=half[axis]-margin,d=delta[axis],a=start[axis]
        if(Math.abs(d)<1e-9) {
          if(Math.abs(a)>=h) return false
        } else {
          const t1=(-h-a)/d,t2=(h-a)/d
          near=Math.max(near,Math.min(t1,t2))
          far=Math.min(far,Math.max(t1,t2))
          if(near>=far) return false
        }
      }
      return near>0&&far<1
    }
    const {min,max}=target
    for(let i=0;i<8;i++) if(!crosses(i&1?max.x:min.x,i&2?max.y:min.y,i&4?max.z:min.z)) return false
    return true
  }
  function visit(node,camera,target) {
    if(!node||!ray.intersectBox(node.bounds,hit)||hit.distanceToSquared(camera)>lengthSq) {
      // Ray.intersectBox returns the exit for an origin already inside the
      // AABB; that exit can be beyond the target, while a child still blocks.
      if(!node?.bounds.containsPoint(camera)) return false
    }
    if(node.items) {
      for(const box of node.items) {
        const actual=current(box)
        // A blocker that covers the entire target must cover its centre.
        const bounds=actual.bounds
        if(!bounds.containsPoint(camera)&&
          (!ray.intersectBox(bounds,hit)||hit.distanceToSquared(camera)>lengthSq)) continue
        if(behind(actual,camera,target)) return box
      }
      return false
    }
    return visit(node.left,camera,target)||visit(node.right,camera,target)
  }
  return {
    syncDoors(ids) {open.clear();for(const id of ids) open.add(id)},
    stillBlocked(camera,target,previous,nearPlane) {
      clip=nearPlane
      return !!previous&&!target.containsPoint(camera)&&behind(current(previous),camera,target)
    },
    blocker(camera,target,previous,nearPlane) {
      clip=nearPlane
      if(!tree||target.containsPoint(camera)) return false
      if(previous&&behind(current(previous),camera,target)) return previous
      target.getCenter(center)
      ray.origin.copy(camera)
      ray.direction.copy(center).sub(camera)
      lengthSq=ray.direction.lengthSq()
      if(lengthSq<1e-8) return false
      ray.direction.normalize()
      return visit(tree,camera,target)
    },
    hidden(camera,target) {return !!this.blocker(camera,target)}
  }
}

// A pose-independent, conservative envelope from the actual authored
// mesh vertices and joint-to-hip reach. Cache per geometry template, not
// appearance. Lying is a fixed pose: use a much tighter authored box so
// a sleeping NPC does not acquire an artificial standing-height shadow.
export function npcEnvelope(model) {
  const {root,joints,shadow}=model
  if(!joints) return null
  const hip=joints[0],hipHeight=hip.position.y
  const jointSet=new Set(joints),parts=[],saved=[]
  const point=new T.Vector3(),center=new T.Vector3()
  root.updateMatrixWorld(true)
  let radius=0,unsupported=false
  root.traverse(o=>{
    saved.push({o,position:o.position.clone(),rotation:o.quaternion.clone(),visible:o.visible})
    if(!o.isMesh||o===shadow) return
    parts.push(o)
    let pivot=o.parent
    while(pivot&&!jointSet.has(pivot)) pivot=pivot.parent
    if(!pivot) {unsupported=true;return}
    let reach=0
    for(let p=pivot;p!==hip;p=p.parent) reach+=p.position.length()
    center.setFromMatrixPosition(pivot.matrixWorld)
    const pos=o.geometry.attributes.position
    for(let i=0;i<pos.count;i++) {
      point.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld)
      radius=Math.max(radius,reach+point.distanceTo(center))
    }
  })
  if(unsupported) return null
  // Sample the same authored lying pose used at runtime, then restore the
  // original bind transforms before the optional mesh batching step.
  model.pose({x:0,y:0,z:0,yaw:0,lying:{yaw:-Math.PI,height:0}},false,()=>0)
  root.updateMatrixWorld(true)
  const lying=new T.Box3()
  for(const part of parts) lying.expandByObject(part,true)
  for(const {o,position,rotation,visible} of saved) {
    o.position.copy(position);o.quaternion.copy(rotation);o.visible=visible
  }
  root.updateMatrixWorld(true)
  return {hipHeight,radius:radius+.025,lying:lying.expandByScalar(.025)}
}

export function npcBodyBounds(p,envelope,box=new T.Box3(),transform=new T.Matrix4()) {
  if(p.lying) {
    transform.makeRotationY(p.lying.yaw+Math.PI).setPosition(p.x,p.y+p.lying.height,p.z)
    return box.copy(envelope.lying).applyMatrix4(transform)
  }
  const exercise=p.seated?.exercise,standing=p.seated?.stance==='standing'
  const r=envelope.radius+(exercise?.2:0), y=p.y+(p.seated?p.seated.height+(standing?envelope.hipHeight:.06):envelope.hipHeight)
  // Walking hip offsets vary with stride and running; the contact shadow
  // is also within this envelope (or absent when seated).
  box.min.set(p.x-r,y-r-(p.seated?0:.2),p.z-r)
  box.max.set(p.x+r,y+r+(p.seated?0:.03),p.z+r)
  if(!p.seated||standing) {
    box.min.y=Math.min(box.min.y,p.y)
    box.max.y=Math.max(box.max.y,p.y+.016)
  }
  return box
}

export function npcVisibility(boxes=[]) {
  const frustum=new T.Frustum(),matrix=new T.Matrix4(),eye=new T.Vector3()
  const right=new T.Vector3(),up=new T.Vector3(),point=new T.Vector3()
  const bodyBox=new T.Box3(),tagBox=new T.Box3(),interpolationBox=new T.Box3(),transform=new T.Matrix4()
  let occlusion,revision=0,extended=false
  let counters={queries:0,exact:0,guards:0,proofs:0}
  const guardBox=new T.Box3()
  const previousView=new T.Matrix4(),cache=new WeakMap()
  const classify=(box,previous)=>{
    counters.queries++
    if(!frustum.intersectsBox(box)) return {state:'offscreen',blocker:previous}
    const blocker=occlusion.blocker(eye,box,previous,frustum.planes[5])
    return {state:blocker?'occluded':'visible',blocker}
  }
  // Cache only hidden results for a larger region when the complete
  // region is provably outside the frustum or behind one opaque blocker.
  // Any pose/label can move inside it safely; camera/door revisions revoke
  // every guard, and uncertain or partially visible results are retested.
  function classifyGuarded(box,previous,kind) {
    const blocker=previous?.[kind+'Blocker'],guard=previous?.[kind+'Guard']
    if(extended&&previous?.revision===revision) {
      if(previous[kind+'Bounds']?.equals(box)) {
        counters.exact++
        return {state:previous.result[kind==='tag'?'label':'body'],blocker,guard}
      }
      if(guard?.bounds.containsBox(box)) {
        counters.guards++
        return {state:guard.state,blocker,guard}
      }
      const state=previous.result[kind==='tag'?'label':'body']
      if(state==='offscreen'||state==='occluded') {
        guardBox.copy(box).expandByScalar(.35)
        counters.proofs++
        const proven=state==='offscreen'?!frustum.intersectsBox(guardBox):
          occlusion.stillBlocked(eye,guardBox,blocker,frustum.planes[5])
        if(proven)return {state,blocker,guard:{state,bounds:guardBox.clone()}}
      }
    }
    return classify(box,blocker)
  }
  return {
    stats:()=>counters,
    blocker(camera,target) {
      occlusion??=architectureOcclusion(boxes)
      return occlusion.blocker(camera,target)
    },
    syncDoors(ids) {
      occlusion??=architectureOcclusion(boxes)
      occlusion.syncDoors(ids)
      revision++
    },
    begin(camera,useGuards=false) {
      extended=useGuards
      counters={queries:0,exact:0,guards:0,proofs:0}
      occlusion??=architectureOcclusion(boxes)
      camera.updateMatrixWorld(true)
      matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      if(matrix.equals(previousView)&&revision>0) return
      previousView.copy(matrix);revision++
      frustum.setFromProjectionMatrix(matrix)
      eye.setFromMatrixPosition(camera.matrixWorld)
      right.setFromMatrixColumn(camera.matrixWorld,0)
      up.setFromMatrixColumn(camera.matrixWorld,1)
    },
    interpolationFilter(selectedId) {
      // Bound both snapshot endpoints AND the held render pose. Five metres
      // covers all current body/posture/tag extents with a generous edge margin.
      // Near residents, passengers and the selected route always stay smooth.
      return (p,previous,held)=>{
        if(p.vehicleId!=null||p.id===selectedId)return true
        interpolationBox.min.set(Math.min(p.x,previous.x,held.x),Math.min(p.y,previous.y,held.y),Math.min(p.z,previous.z,held.z))
        interpolationBox.max.set(Math.max(p.x,previous.x,held.x),Math.max(p.y,previous.y,held.y),Math.max(p.z,previous.z,held.z))
        interpolationBox.expandByScalar(5)
        return interpolationBox.distanceToPoint(eye)<15||frustum.intersectsBox(interpolationBox)
      }
    },
    classify(p,envelope,label,wantsTag=true) {
      const previous=cache.get(label),yaw=p.lying?.yaw,height=p.lying?.height,seat=p.seated?.height,exercise=p.seated?.exercise,stance=p.seated?.stance
      const tagKey=wantsTag?[label.position.x,label.position.y,label.position.z,label.scale.x,label.scale.y,label.center.x,label.center.y]:null
      // Exact reuse only while eye/projection, door state and the relevant
      // interpolated pose are unchanged. Never reuse stale occlusion after
      // moving, turning, opening a door or changing posture.
      if(previous?.revision===revision&&previous.x===p.x&&previous.y===p.y&&previous.z===p.z&&
        previous.yaw===yaw&&previous.height===height&&previous.seat===seat&&previous.exercise===exercise&&previous.stance===stance&&
        previous.envelope===envelope&&previous.wantsTag===wantsTag&&(!wantsTag||tagKey.every((v,i)=>v===previous.tagKey?.[i]))) {
        counters.exact+=Number(!!envelope)+Number(wantsTag)
        return previous.result
      }
      const body=envelope?classifyGuarded(npcBodyBounds(p,envelope,bodyBox,transform),previous,'body'):{state:'visible'}
      // The tag is a depth-tested camera-facing sprite with its origin at
      // the bottom. Test it separately; a visible name must not disappear
      // just because the body is behind a sill or partition.
      let tag={state:'hidden',blocker:previous?.tagBlocker}
      if(wantsTag) {
        tagBox.makeEmpty()
        for(let i=0;i<4;i++) {
          point.copy(label.position)
            .addScaledVector(right,((i&1?1:0)-label.center.x)*label.scale.x)
            .addScaledVector(up,((i&2?1:0)-label.center.y)*label.scale.y)
          tagBox.expandByPoint(point)
        }
        tagBox.expandByScalar(.015)
        tag=classifyGuarded(tagBox,previous,'tag')
      }
      const result={body:body.state,label:tag.state}
      cache.set(label,{revision,x:p.x,y:p.y,z:p.z,yaw,height,seat,exercise,stance,envelope,wantsTag,tagKey,
        result,bodyBlocker:body.blocker,tagBlocker:tag.blocker,
        bodyBounds:extended&&envelope?(previous?.bodyBounds??new T.Box3()).copy(bodyBox):null,tagBounds:extended&&wantsTag?(previous?.tagBounds??new T.Box3()).copy(tagBox):null,
        bodyGuard:body.guard,tagGuard:tag.guard})
      return result
    }
  }
}
