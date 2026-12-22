import { shadowNormals } from './shadow-normals.js'
import { npcSpeech } from './npc-speech.js'
import * as T from 'three'
import { npcNameTag } from './npc-name-tags.js'
import { explorer } from './assets/people/explorer.js'
import { female1 } from './assets/people/female1.js'
import { resident } from './assets/people/residents.js'
import { hasDetailedAvatar } from './assets/people/detail-residents.js'
import { batchNpcBody } from './assets/people/batch.js'
import { npcEnvelope,npcBodyBounds } from './npc-visibility.js'
import { npcPoseSampler } from './npc-animation-lod.js'
import { dog1 } from './assets/animals/dog1.js'
import { cat1 } from './assets/animals/cat1.js'

export function createNpcModel(model,appearance={},detail=true) {
  if (model==='male1') return explorer(appearance)
  if (model==='female1') return female1(appearance)
  if (model==='dog1') return dog1()
  if (model==='cat1') return cat1()
  return resident(model,appearance,detail)
}

// NPC contact shadows are decorative, local-only and independent of the
// sun shadow map. Use the player's feet in three dimensions, not the
// camera, so chase views and aircraft do not extend the 15 m radius.
export const npcContactShadowRadius=15
function limitContactShadow(shadow,poseVisible,position,observer,overhead=false) {
  const near=!observer||(position.x-observer.x)**2+(position.y-observer.y)**2+
    (position.z-observer.z)**2<=npcContactShadowRadius**2
  return shadow.visible=poseVisible&&!overhead&&near
}

// A stationary NPC needs only one opaque draw. Pose the shared joint rig
// once and bake its coloured parts into a mesh local to the NPC's origin.
function standingCharacter(site,terrain,material,detail=true) {
  const npc = createNpcModel(site.model,site.appearance,detail)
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
  shadowNormals(geometry)
  geometry.computeBoundingBox()
  const body = new T.Mesh(geometry,material)
  body.receiveShadow = true

  const figure = new T.Group()
  figure.name = site.name
  figure.position.copy(npc.root.position)
  figure.rotation.copy(npc.root.rotation)
  figure.add(body,npc.shadow)
  return {figure,height:geometry.boundingBox.max.y,shadowVisible:npc.shadow.visible}
}

export function spawnCharacters(sites,terrain,detail=true) {
  const root = new T.Group(), labels = new T.Group(), entries=[]
  root.name = 'Spawn characters'
  labels.name = 'NPC names'
  root.add(labels)
  if (sites.length) {
    const material = new T.MeshStandardMaterial({vertexColors:true,flatShading:true})
    for (const site of sites) {
      const {figure,height,shadowVisible} = standingCharacter(site,terrain,material,detail)
      root.add(figure)
      const tag=npcNameTag(site)
      tag.label.position.set(site.x,site.y+height+.105,site.z)
      labels.add(tag.label)
      entries.push({id:site.npcId,figure,tag,shadowVisible})
    }
  }
  return {root,labels,*pickTargets() {for(const {id,figure,tag} of entries)yield {id,body:figure,shadow:figure.children[1],tag:tag.label}},updateTags(filter,overhead,stats,observer,contactShadows=true) {
    for(const {figure,tag,shadowVisible} of entries) {
      tag.apply(overhead?'hold':filter?.(tag.label.position),!overhead)
      tag.count(stats)
      if(limitContactShadow(figure.children[1],shadowVisible&&contactShadows,figure.position,observer,overhead)&&stats.contactShadows!==undefined)
        stats.contactShadows++
    }
  }}
}

// Dormant residents remain at their real beds in the world data. Bake
// only nearby sleepers, not 1,000 individual rigs and name-tag textures.
export function homeCharacters(sites,terrain,apply=()=>{}) {
  const root=new T.Group(),loaded=new Map()
  root.name='Dormant residents'
  const material=new T.MeshStandardMaterial({vertexColors:true,flatShading:true})
  let last,detail=true
  function remove(id,entry) {
    root.remove(entry.figure)
    entry.figure.traverse(o=>{
      if(o.isMesh) {o.geometry?.dispose();if(o.material!==material)o.material?.dispose()}
    })
    entry.tag.dispose()
    loaded.delete(id)
  }
  return {root,*pickTargets() {if(root.visible)for(const [id,{figure,tag}] of loaded)yield {id,body:figure,shadow:figure.children[1],tag:tag.label}},update(p,overhead,enabled=true) {
    root.visible=!overhead
    if(overhead) return
    if(detail!==enabled) {
      detail=enabled
      for(const [id,entry] of loaded) if(hasDetailedAvatar(entry.model))remove(id,entry)
      last=null
    }
    if(last&&Math.hypot(p.x-last.x,p.z-last.z)<3&&Math.abs(p.y-last.y)<1.5) return
    last={x:p.x,y:p.y,z:p.z}
    const nearby=sites.map(site=>({site,d:Math.hypot(site.x-p.x,site.z-p.z)}))
      .filter(({site,d})=>d<32&&Math.abs(site.y-p.y)<5)
      .sort((a,b)=>a.d-b.d).slice(0,48).map(v=>v.site)
    const ids=new Set(nearby.map(site=>site.npcId))
    for(const [id,entry] of loaded) if(!ids.has(id)) remove(id,entry)
    for(const site of nearby) if(!loaded.has(site.npcId)) {
      const {figure,height,shadowVisible}=standingCharacter(site,terrain,material,detail)
      const tag=npcNameTag(site)
      tag.label.position.set(site.x,site.y+height+.105,site.z)
      apply(figure)
      root.add(figure,tag.label)
      loaded.set(site.npcId,{figure,tag,shadowVisible,model:site.model})
    }
  },updateTags(filter,overhead,stats,observer,contactShadows=true) {
    for(const {figure,tag,shadowVisible} of loaded.values()) {
      tag.apply(overhead?'hold':filter?.(tag.label.position),!overhead)
      tag.count(stats)
      if(limitContactShadow(figure.children[1],shadowVisible&&contactShadows,figure.position,observer,overhead)&&stats.contactShadows!==undefined)
        stats.contactShadows++
    }
  },dispose() {
    for(const [id,entry] of loaded) remove(id,entry)
    material.dispose()
  }}
}

// Animate only the bounded active residents. Dormant roster entries
// remain baked and cheap; this actor uses the same humanoid gait and seats.
const envelopes=new Map()
export function roamingCharacter(site,batched=true,detail=true) {
  const root=new T.Group(),tag=npcNameTag(site),label=tag.label,speech=npcSpeech()
  let model,envelope,poseUpdated=false,pose,riding=false,poseShadowVisible=false,tier=0,bodyTriangles=0,restPose,sleepPoseReused=false
  const sampler=npcPoseSampler(site.id??site.npcId??site.name)
  const detailCapable=hasDetailedAvatar(site.model)
  detail=detailCapable&&detail
  function create() {
    sampler.reset();restPose=undefined
    model=createNpcModel(site.model,site.appearance,detail)
    poseShadowVisible=false
    const key=site.model+(detail?'@detail':'')
    if(!envelopes.has(key)) envelopes.set(key,npcEnvelope(model))
    envelope=envelopes.get(key)
    if(batched) batchNpcBody(model)
    bodyTriangles=0
    model.root.traverse(o=>{if(o.isMesh&&o!==model.shadow)bodyTriangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3})
    root.add(model.root)
  }
  function disposeModel() {
    model.root.removeFromParent()
    model.root.traverse(o=>{
      o.geometry?.dispose()
      o.material?.dispose()
      o.skeleton?.dispose()
    })
  }
  function configure(batch,enabled,apply=()=>{}) {
    const nextDetail=detailCapable&&enabled
    if(batch===batched&&nextDetail===detail)return
    disposeModel()
    batched=batch;detail=nextDetail
    create()
    apply(model.root)
  }
  root.name=site.name
  create()
  root.add(label)
  root.visible=false
  return {root,pickTarget() {
    if(!root.visible||!pose)return null
    return {id:site.id,body:(model.root.parent===root||riding)&&model.root.visible?model.root:null,shadow:model.shadow,tag:label,bounds:!riding&&envelope?npcBodyBounds(pose,envelope):null}
  },setBatching(enabled,apply) {configure(enabled,detail,apply)},
  setDetail(enabled,apply) {configure(batched,enabled,apply)},
  configure,get geometryTier(){return tier},get bodyTriangles(){return bodyTriangles},get poseUpdated() {return poseUpdated},get sleepPoseReused(){return sleepPoseReused},countTags:stats=>tag.count(stats),
  get contactShadowVisible(){return model.root.visible&&model.shadow.visible&&!riding&&model.root.parent===root&&root.visible},
  // Passenger rigs are parented to the vehicle rather than streamedActors.root.
  // Their visibility must follow the diagnostic switch independently.
  hidePassengerModel(hidden) {if(riding)model.root.visible=!hidden},
  update(p,overhead,time,visibility,animationEye,tagFilter,seat,observer,contactShadows=true,geometryLod,sleepCache=false) {
    poseUpdated=false;sleepPoseReused=false
    pose=p
    root.visible=!!p&&!overhead
    if(!root.visible) {tier=0;model.root.removeFromParent();riding=false;sampler.reset();restPose=undefined;tag.apply('hold',false);speech.clear();return 'absent'}
    if(seat) {
      tier=0;restPose=undefined
      speech.clear()
      riding=true
      if(model.root.parent!==seat)seat.add(model.root)
      model.root.visible=true
      model.sit(p,false)
      seat.updateWorldMatrix(true,false)
      label.position.set(0,1.45,0).applyMatrix4(seat.matrixWorld)
      tag.setStatus(p.override);tag.setActivity(p.state)
      tag.apply(tagFilter?.(label.position)??'all',true)
      poseUpdated=true
      return 'visible'
    }
    if(riding) {riding=false;model.root.removeFromParent();sampler.reset();restPose=undefined}

    const petHeight=site.species==='dog'?(p.gesture==='petNap'?.52:.90):site.species==='cat'?(p.gesture==='petNap'?.35:.57):null
    label.position.set(p.x,p.y+(petHeight??(p.lying?p.lying.height+.55:p.seated?p.seated.height+(p.seated.stance==='standing'?2.05:1.35):2.05)),p.z)
    tag.setStatus(p.override)
    tag.setActivity(p.state??p.activityLabel)
    const mode=tagFilter?.(label.position)??'all'
    const eligible=mode==='all'||mode==='show'
    const state=visibility?.classify(p,envelope,label,eligible)??{body:'visible',label:'visible'}
    tier=state.body==='visible'?(geometryLod?.classify(p,site,tier)??0):0
    if(tier===1&&!geometryLod.add(p,site))tier=0
    model.root.visible=state.body==='visible'&&tier===0
    tag.apply(mode,state.label==='visible')
    speech.update(root,p,label,state.body==='visible'&&tier!==2,observer)
    root.visible=model.root.visible||label.visible||speech.visible
    if(model.root.visible) {
      if(model.root.parent!==root) {
        root.add(model.root)
        sampler.reset();restPose=undefined
      }
      const resting=sleepCache&&site.species!=='dog'&&site.species!=='cat'&&p.lying&&!p.gesture&&!p.chat&&!p.point&&!p.workPose
      const same=resting&&restPose&&p.x===restPose.x&&p.y===restPose.y&&p.z===restPose.z&&
        p.lying.height===restPose.height&&p.lying.yaw===restPose.yaw
      if(same) {
        // All joint transforms and the lying body orientation are identical.
        // Visibility, tag/speech, tier and contact shadow were still checked.
        sleepPoseReused=true
      } else if(restPose||resting||sampler.due(p,animationEye,time)) {
        // Force one evaluation on both entry and exit, even between animation
        // LOD buckets. Reset when hidden, rebuilt, boarded or switched off.
        if(restPose||resting)sampler.reset()
        restPose=resting?{x:p.x,y:p.y,z:p.z,height:p.lying.height,yaw:p.lying.yaw}:undefined
        model.pose(p,false,()=>p.y,time)
        poseShadowVisible=model.shadow.visible
        poseUpdated=true
      } else {
        // Hold the joint pose, not the location or heading. NPC shadows
        // use a flat surface at the authoritative foot height (p.y), so
        // the cached contact shadow moves correctly with the root too.
        model.root.position.set(p.x,p.y,p.z)
        model.root.rotation.y=p.lying?p.lying.yaw+Math.PI:p.seated?p.seated.yaw:p.yaw
      }
      // Recheck distance even when a joint pose is reused; the player's
      // movement must restore nearby shadows without waiting for pose LOD.
      // Keep the rig's own seated/lying shadow suppression intact.
      limitContactShadow(model.shadow,poseShadowVisible&&contactShadows,p,observer)
    } else {
      model.root.removeFromParent()
      sampler.reset();restPose=undefined
    }
    return tier===2?'subpixel':state.body
  },visitDetached(visitor) {
    // Detached rigs still retain their buffers; include them in memory stats.
    if(!model.root.parent) model.root.traverse(visitor)
  },dispose() {
    disposeModel()
    speech.clear()
    tag.dispose()
    root.removeFromParent()
  }}
}

// Membership is a complete replacement on each snapshot. No rigs for
// unstreamed residents, and no stale pose or GPU resources after removal.
export function streamedCharacters(records,apply=()=>{}) {
  const root=new T.Group(),loaded=new Map()
  root.name='Streamed active residents'
  let batching=true,detail=true
  return {root,loaded,sync(poses,batch,enabled=true) {
    const current=new Map(poses.map(p=>[p.id,p]))
    for(const [id,character] of loaded) if(!current.has(id)) {
      character.dispose()
      loaded.delete(id)
    }
    if(batch!==batching||enabled!==detail) {
      batching=batch;detail=enabled
      for(const character of loaded.values()) character.configure(batch,detail,apply)
    }
    for(const id of current.keys()) if(!loaded.has(id)&&records.has(id)) {
      const character=roamingCharacter(records.get(id),batch,detail)
      apply(character.root)
      root.add(character.root)
      loaded.set(id,character)
    }
    return current
  },dispose() {
    for(const character of loaded.values()) character.dispose()
    loaded.clear()
    root.removeFromParent()
  }}
}
