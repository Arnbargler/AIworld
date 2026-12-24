import { shadowNormals } from './shadow-normals.js'
import { cachedSunPass,flightShadowRegion } from './sun-shadow.js'
import { restaurantTypes } from './assets/buildings/restaurant-specs.js'
import { smallHouseKeys } from './assets/buildings/small-house-specs.js'
import { mediumHouseKeys } from './assets/buildings/medium-house-specs.js'
import { apartmentVariantTypes } from './assets/buildings/apartment-specs.js'
import { villageRoads } from './assets/roads.js'
import { dirtPathMesh } from './assets/dirt-paths.js'
import { atmosphere } from './assets/atmosphere.js'
import { buildingScene } from './assets/buildings/render.js'
import { terrainTiles, sceneryDetail } from './detail.js'
import { terrainGeometryLod } from './terrain-geometry-lod.js'
import { npcGeometryLod,npcLodTriangles } from './npc-geometry-lod.js'
import { staticMatrixCache } from './static-matrices.js'
import { opaqueSortCache } from './opaque-sort-cache.js'
import { gpuBufferWrites } from './gpu-buffer-writes.js'
import { distantGaitFilter } from './npc-distant-interpolation.js'
import { npcNavigationDebug } from './assets/npc-navigation-debug.js'
import { residentDebug } from './assets/resident-debug.js'
import { spawnCharacters,homeCharacters,streamedCharacters } from './npcs.js'
import { npcVisibility } from './npc-visibility.js'
import { pickResident } from './npc-picking.js'
import { npcNameTagView } from './npc-name-tags.js'
import { showroomTags } from './showroom-tags.js'
import { extraTrees } from './stress.js'
import { carFleet } from './assets/vehicles/car.js'
import { busFleet } from './assets/vehicles/bus.js'
import { trafficSignalView } from './assets/traffic-signals.js'
import { trafficDebug,trafficLocator } from './assets/traffic-debug.js'
import { gyro } from './assets/vehicles/gyro.js'
import { explorer } from './assets/people/explorer.js'
import * as T from 'three'
import { FXAAShader } from './FXAAShader.js'
import { antiAliasPass } from './render-quality.js'
import { scenery } from './assets/models.js'
import { waterSurface } from './water.js'
import { terrainBuffers, edge, ground } from './ground.js'
import streetlight from './assets/structures/streetlight.js'
import { configureSunShadows, daylightRig, emitters, nightLighting, placeEmitters, streetLightPoints } from './night-lighting.js'

export function createRenderer(canvas) {
  const renderer = new T.WebGLRenderer({canvas, antialias:false})
  renderer.info.autoReset = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap

  return renderer
}

export function landscape(world) {
  const filter=antiAliasPass(FXAAShader)
  let aa='Off',frameCap='Display'
  const scene = new T.Scene()
  const staticMatrices=staticMatrixCache(),bufferWrites=gpuBufferWrites(),opaqueSort=opaqueSortCache()
  scene.background = new T.Color(0x9bd5f4)
  const mist = new T.FogExp2(0xd8edee,0.0026)
  const sky = atmosphere(world.seed,scene.background,mist.color)
  scene.add(sky.root)
  const eye = new T.PerspectiveCamera(72,1,0.08,1800)
  const map = new T.OrthographicCamera(-1,1,1,-1,1,1400)
  map.position.y = 900
  map.rotation.x = -Math.PI/2
  const sun = new T.DirectionalLight(0xffebca,2.35)
  sun.position.set(65,110,45)
  // Static scenery only needs a new shadow map when leaving the central patch.
  configureSunShadows(sun)
  const sunPass=cachedSunPass()
  const fill = new T.HemisphereLight(0xe4f4ff,0xffdfba,1.65)
  scene.add(sun,sun.target,fill)

  const {positions,indices} = terrainBuffers(world.heights)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setIndex(new T.BufferAttribute(indices,1))
  const palette = {
    beach:0xe6cb91, wetland:0x829948, meadow:0x9cbb5c, forest:0x54854b,
    rock:0x847e76, highland:0x868c66, water:0xc5b882
  }
  const colors = new Float32Array(world.heights.length*3)
  const color = new T.Color()
  world.biomes.forEach((biome,i)=>{
    color.setHex(palette[biome]).multiplyScalar(.92+.08*Math.sin(world.heights[i]*.5))
    color.toArray(colors,3*i)
  })
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  shadowNormals(geometry)
  const land = new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,flatShading:true}))
  land.receiveShadow = true
  const water = waterSurface(world)
  scene.add(land,water)
  staticMatrices.register(land)
  if (world.villages.length) {const roads=villageRoads(world.villages);scene.add(roads);staticMatrices.register(roads)}
  if (world.dirtPaths?.length) {const paths=dirtPathMesh(world.dirtPaths,world.heights);scene.add(paths);staticMatrices.register(paths)}

  const signals=trafficSignalView(world.trafficSignals)
  scene.add(signals.root);staticMatrices.register(signals.root)
  const lampLevel = {value:0}
  const props = scenery(world.props,lampLevel)
  scene.add(props)
  staticMatrices.register(props)
  const litterMesh=new T.InstancedMesh(new T.BoxGeometry(.20,.035,.13),new T.MeshStandardMaterial({roughness:1}),2048)
  litterMesh.name='discarded litter';litterMesh.count=0;litterMesh.visible=false;scene.add(litterMesh)
  const litterMatrix=new T.Matrix4(),litterColor=new T.Color(),litterColors=[0xe7dfc5,0xa73432,0xbabfc6]
  function syncLitter(items) {
    litterMesh.count=Math.min(items.length,2048);litterMesh.visible=litterMesh.count>0
    for(let i=0;i<litterMesh.count;i++) {
      const item=items[i]
      litterMesh.setMatrixAt(i,litterMatrix.makeRotationY(item.id*1.618).setPosition(item.x,item.y,item.z))
      litterMesh.setColorAt(i,litterColor.setHex(litterColors[item.kind%3]??litterColors[0]))
    }
    litterMesh.instanceMatrix.needsUpdate=true
    if(litterMesh.instanceColor)litterMesh.instanceColor.needsUpdate=true
    litterMesh.boundingSphere=null
  }
  const homes = world.houses.length || world.houses2?.length || world.houses3?.length || world.houses4?.length || smallHouseKeys.some(key=>world[key]?.length) || world.mediumHouses1?.length || mediumHouseKeys.some(key=>world[key]?.length) || restaurantTypes.some(type=>world[type]?.length) || world.burgerWorlds?.length || world.pubs?.length || world.schools?.length || world.highSchools?.length || world.homelessShelters?.length || world.hospitals?.length || world.policeStations?.length || world.fireStations?.length || world.furnitureStores?.length || world.pocketParks?.length || world.busStops?.length || world.gyms?.length || world.churches?.length || world.officeBuildings1?.length || world.officeBuildings2?.length || world.officeBuildings3?.length || world.bungalows.length || world.apartments.length || world.apartments2?.length || apartmentVariantTypes.some(type=>world[type]?.length) || world.prisons.length ? buildingScene(world,lampLevel,bufferWrites) : null
  if (homes){scene.add(homes.root);staticMatrices.register(homes.root)}
  const streetLamps = emitters(streetlight.parts)
  const fixtures = world.props.filter(p=>p.type==='streetlight')
    .flatMap(p=>placeEmitters(streetLamps,p,p.angle,0,p.size))
  const distantLamps=streetLightPoints(fixtures,lampLevel)
  if(distantLamps){scene.add(distantLamps);staticMatrices.register(distantLamps)}
  const lightFixtures = nightLighting([...fixtures,...(homes?.fixtures??[])],lampLevel,homes?.occluders)
  const lightSky = daylightRig(scene,mist,sun,fill,water,lampLevel,sky)
  let tiles, terrainLod, detail, load, stressDetail, activeCamera
  const human = explorer()
  const visitors = new Map(), vehicles = new Map()
  const models = {gyro}
  let movingCars,movingBuses
  let trafficOverlay,selectedTraffic,trafficRequested=false,disposed=false
  function showVehicles(states,poses,p,dt) {
    if(!movingCars&&states.some(v=>v.type==='car')){
      movingCars=carFleet(world.config?.trafficCars??1);lightFixtures.apply(movingCars.root);scene.add(movingCars.root)
    }
    movingCars?.update(states,dt)
    if(!movingBuses&&states.some(v=>v.type==='bus')){
      movingBuses=busFleet(world.busService?.requested??states.filter(v=>v.type==='bus').length)
      lightFixtures.apply(movingBuses.root);scene.add(movingBuses.root)
    }
    movingBuses?.update(states,dt)
    for (const v of states) {
      if(v.type==='car'||v.type==='bus')continue
      if (!vehicles.has(v.id)) {
        const model = models[v.type]()
        lightFixtures.apply(model.root)
        scene.add(model.root)
        vehicles.set(v.id,model)
      }
      const pilot = p.id===v.pilot ? p : poses.find(other=>other.id===v.pilot)
      vehicles.get(v.id).update(v,pilot??v,dt)
    }
  }
  function disposeObject(obj,disposed=new Set()) {
    for(const resource of [obj.isSprite?obj.material.map:obj.geometry,obj.material,obj.skeleton,obj]) {
      if(resource?.dispose&&!disposed.has(resource)) {
        resource.dispose()
        disposed.add(resource)
      }
    }
  }
  function posePlayer(model,pose,states,firstPerson,overhead) {
    const ride = states.find(v=>v.pilot===pose.id || v.passenger===pose.id)
    const pilot = ride?.pilot===pose.id
    const parent = ride ? vehicles.get(ride.id).seats[pilot ? 'pilot' : 'passenger'] : scene
    if (model.root.parent!==parent) parent.add(model.root)
    model.root.visible = !overhead
    if (ride) model.sit(pose,pilot,firstPerson)
    else model.pose(pose,firstPerson,terrain,performance.now()/1000)
    return ride ? parent : null
  }
  function showVisitors(poses,overhead,states) {
    for (const [id,model] of visitors) {
      if (poses.some(p=>p.id===id)) continue
      model.root.removeFromParent()
      model.root.traverse(disposeObject)
      visitors.delete(id)
    }
    for (const pose of poses) {
      if (!visitors.has(pose.id)) {
        const model = explorer()
        lightFixtures.apply(model.root)
        scene.add(model.root)
        visitors.set(pose.id,model)
      }
      const model = visitors.get(pose.id)
      posePlayer(model,pose,states,false,overhead)
    }
  }
  const clamp = v=>Math.max(-edge,Math.min(edge,v))
  const terrain = (x,z)=>ground(world.heights,clamp(x),clamp(z))
  const jobs=new Map((world.population?.jobs??[]).map(job=>[job.id,job]))
  const roster=new Map((world.population?.npcs??[]).map(n=>{
    const job=jobs.get(n.job?.id)
    return [n.id,{...n,...(n.species==='human'?{jobTitle:job?
      job.role+(n.job.shift?' ('+n.job.shift+')':''):'Unemployed',workplace:job?.address??job?.building}: {})}]
  }))
  const spawns=(world.spawnNpcs??[]).map(n=>({...roster.get(n.npcId),...n}))
  const npcs = spawnCharacters(spawns.filter(n=>!n.lying),terrain)
  scene.add(npcs.root)
  const dormant=homeCharacters(spawns.filter(n=>n.lying),terrain,root=>lightFixtures.apply(root))
  scene.add(dormant.root)
  const active=new Set([...(world.npcActive??[]).map(n=>n.id),...(world.petActive??[])])
  const residents=new Map([...roster].filter(([id])=>active.has(id)))
  const streamedActors=streamedCharacters(residents,root=>lightFixtures.apply(root))
  const roaming=streamedActors.loaded
  scene.add(streamedActors.root)
  const npcLod=npcGeometryLod(residents.size,bufferWrites)
  scene.add(npcLod.root)
  let residentIndicators
  const navigation=npcNavigationDebug()
  scene.add(navigation.root)
  const visibility=npcVisibility(homes?.occluders)
  let npcCounts={visible:0,offscreen:0,occluded:0,absent:0,updated:0,reused:0,tagsVisible:0,tagTextures:0}
  const showroomLabels=showroomTags(world)
  scene.add(showroomLabels.root)
  scene.add(human.root)
  const marker = new T.Mesh(new T.ConeGeometry(12,36,3),new T.MeshBasicMaterial({color:0xff452a}))
  scene.add(marker)
  lightFixtures.apply(scene)

  let offLights=new Set(),hideNpcModels=false,shadowStatus="off"
  return {
    pickNpc(x,y,eligible=()=>true) {
      if(!activeCamera||hideNpcModels)return null
      function* targets() {
        yield* npcs.pickTargets();yield* dormant.pickTargets()
        for(const character of roaming.values()) {const target=character.pickTarget();if(target)yield target}
      }
      return pickResident(activeCamera,x,y,targets(),visibility,id=>eligible(id)&&roster.get(id)?.species==='human')
    },
    syncRoute(selection) {navigation.sync(selection)},
    syncResidentIndicators(positions) {
      if(!residentIndicators&&Array.isArray(positions)&&(world.population?.npcs?.length??0)){
        residentIndicators=residentDebug(world.population.npcs);scene.add(residentIndicators.root)
      }
      residentIndicators?.sync(positions)
    },
    syncLitter,
    syncTrafficSignals:signals.sync,
    syncFurniture(changes) {homes?.syncFurniture(changes)},
    syncLiving(fridges,signs,televisions) {homes?.syncLiving(fridges,signs,televisions);lightFixtures.syncFridges(fridges)},
    syncCurtains(changes) {homes?.syncCurtains(changes)},
    syncLights(ids=[]) {
      if(ids.length===offLights.size && ids.every(id=>offLights.has(id))) return
      offLights=new Set(ids)
      homes?.syncLights(offLights)
      lightFixtures.syncLights(offLights)
    },
    syncDoors(ids) {
      if (homes?.sync(ids)) {
        sun.shadow.needsUpdate = true
        lightFixtures.syncDoors(ids)
        visibility.syncDoors(ids)
      }
    },
    stress(count) {
      if (load) {
        staticMatrices.unregister(load)
        scene.remove(load)
        load.traverse(disposeObject)
      }
      load = count ? extraTrees(world,count) : null
      stressDetail = null
      if (load) {
        lightFixtures.apply(load)
        scene.add(load)
        staticMatrices.register(load)
      }
      sun.shadow.needsUpdate = true
    },
    stats() {
      const frustum = new T.Frustum().setFromProjectionMatrix(
        new T.Matrix4().multiplyMatrices(activeCamera.projectionMatrix,activeCamera.matrixWorldInverse))
      let meshes = 0, instances = 0, bytes = 0
      const buffers = new Set()
      function count(attr) {
        if (!attr || buffers.has(attr.array.buffer)) return
        buffers.add(attr.array.buffer)
        bytes += attr.array.buffer.byteLength
      }
      const geometryBytes=obj=>{
        if (!obj.geometry) return
        for (const attr of Object.values(obj.geometry.attributes)) count(attr)
        count(obj.geometry.index)
        count(obj.instanceMatrix)
        count(obj.instanceColor)
      }
      scene.traverse(geometryBytes)
      terrainLod?.visitGeometries(geometry=>geometryBytes({geometry}))
      homes?.visitLodGeometries(geometry=>geometryBytes({geometry}))
      for(const character of roaming.values()) character.visitDetached(geometryBytes)
      scene.traverseVisible(obj=>{
        if (!obj.isMesh || (obj.frustumCulled && !frustum.intersectsObject(obj))) return
        meshes++
        if (obj.isInstancedMesh) instances += obj.count
      })
      const size = sun.shadow.mapSize
      const shadow = sun.castShadow ? Math.round(size.x*size.y*8/1048576) : 0
      return {meshes,instances,bytes,shadow,shadowStatus,shadowCoverage:sun.shadow.camera.right-sun.shadow.camera.left,shadowTexel:(sun.shadow.camera.right-sun.shadow.camera.left)/size.x,shadowPasses:sunPass.stats(),aa,frameCap,npcCounts,buildings:homes?.stats(frustum),interiors:homes?.interiorStats(),buildingLod:homes?.geometryLodStats(),components:homes?.componentStats(),mixedBuildings:homes?.mixedStats(),staticTraversal:staticMatrices.traversalStats(),opaqueSort:opaqueSort.stats(),terrainLod:terrainLod?.stats(),staticMatrices:staticMatrices.stats(),bufferWrites:bufferWrites.stats()}
    },
    draw(renderer,p,overhead,options,playerView,poses,states,dt,dev,worldTime=0,sampleNpcs=()=>[]) {
      renderer.info.reset()
      staticMatrices.begin(dev.staticMatrices===true,dev.staticTraversal===true)
      bufferWrites.setEnabled(dev.dirtyGpuBuffers===true)
      if (homes?.setSpatial(dev.buildingSpatial===true)) sun.shadow.needsUpdate = true
      if (dev.chunks && !tiles) {
        tiles = terrainTiles(land,world.heights)
        scene.add(tiles)
        staticMatrices.register(tiles)
      }
      const useTerrainLod=dev.terrainGeometryLod===true&&!overhead
      if(useTerrainLod&&!terrainLod) {
        terrainLod=terrainGeometryLod(land,world.heights)
        scene.add(terrainLod.root)
        staticMatrices.register(terrainLod.root)
      }
      land.visible = !dev.chunks&&!useTerrainLod
      if (tiles) tiles.visible = dev.chunks&&!useTerrainLod
      if (dev.lod) {
        detail ??= sceneryDetail(props)
        if (load) stressDetail ??= sceneryDetail(load)
      }
      if (detail?.(p,dev.lod)) sun.shadow.needsUpdate = true
      if (stressDetail?.(p,dev.lod)) sun.shadow.needsUpdate = true
      showVehicles(states,poses,p,dt)
      if(dev.trafficNav&&!trafficOverlay&&!trafficRequested) {
        trafficRequested=true
        fetch('/traffic-lanes?revision='+encodeURIComponent(world.revision)).then(response=>{
          if(!response.ok)throw Error('Traffic lanes unavailable')
          return response.json()
        }).then(preview=>{
          if(disposed)return
          trafficOverlay=trafficDebug(preview,(world.config?.trafficCars??1)+(world.busService?.requested??0))
          trafficOverlay.root.visible=false
          scene.add(trafficOverlay.root)
        }).catch(error=>{if(!disposed)console.warn(error)})
      }
      if(trafficOverlay){
        trafficOverlay.root.visible=!!dev.trafficNav
        if(dev.trafficNav)trafficOverlay.update(states)
      }
      showVisitors(poses,overhead,states)
      const aspect = innerWidth/innerHeight
      scene.fog = overhead ? null : mist
      sky.root.visible = !overhead
      sky.setClouds(options.clouds!==false&&!overhead)
      lightFixtures.setQuality(options.lighting??2)
      water.material.uniforms.detailedWater.value=options.waterQuality!==0
      frameCap=dev.uncapped?'Uncapped':options.frameCap?options.frameCap+' FPS':'Display'
      marker.visible = overhead
      npcs.labels.visible = !overhead
      const profile=dev.frameProfile
      let measuredAt
      const npcDetail=dev.npcDetail!==false
      const hide=dev.hideNpcModels===true
      if(hide!==hideNpcModels) {
        hideNpcModels=hide
        sun.shadow.needsUpdate=true
      }
      showroomLabels.update(p,overhead)
      const firstPerson = playerView===0
      const seat = posePlayer(human,p,states,firstPerson,overhead)
      const eyeHeight=p.lying?p.lying.height+.26:p.seated?p.seated.height+(p.seated.stance==='standing'?1.7:.86):1.7
      if (overhead) {
        map.top = 520*Math.max(innerHeight/Math.max(100,innerHeight-164),1/aspect)
        map.right = map.top*aspect
        map.left = -map.right
        map.bottom = -map.top
        map.updateProjectionMatrix()
        marker.position.set(p.x,200,p.z)
        marker.rotation.set(-Math.PI/2,p.yaw,0,'YXZ')
      } else {
        eye.fov = options.fov
        eye.far = options.distance
        mist.density = Math.max(.0026,2.25/eye.far)
        eye.aspect = aspect
        eye.updateProjectionMatrix()
        if (p.vehicleId) mist.density = Math.max(.0014,1.6/eye.far)
        if (firstPerson) {
          if (seat) {
            // Use the rendered seat so the cockpit follows the aircraft's tilt.
            seat.localToWorld(eye.position.set(0,.78,-.12))
          } else if(p.lying) {
            eye.position.set(p.x-.72*Math.sin(p.lying.yaw),p.y+eyeHeight,p.z-.72*Math.cos(p.lying.yaw))
          } else {
            // Lean forward when looking down so the chest doesn't fill the view.
            const reach = .09+.15*Math.max(0,-p.pitch)
            eye.position.set(p.x-reach*Math.sin(p.yaw),p.y+eyeHeight,p.z-reach*Math.cos(p.yaw))
          }
          eye.rotation.set(p.pitch,p.yaw,0,'YXZ')
        } else if (p.vehicleId) {
          const tilt = Math.max(-.18,Math.min(1.32,.25-p.pitch))
          const offset = 11*Math.cos(tilt)
          const x = p.x+Math.sin(p.yaw)*offset, z = p.z+Math.cos(p.yaw)*offset
          eye.position.set(x,Math.max(terrain(x,z)+1,p.y+2+11*Math.sin(tilt)),z)
          eye.lookAt(p.x,p.y+1.6,p.z)
        } else if(p.lying || p.seated?.approach) {
          // View the seated avatar from its clear approach instead of
          // tracing a chase camera straight through the furniture collider.
          const rest=p.lying??p.seated
          const [ax,ay,az]=rest.approach
          const angle=Math.atan2(ax-p.x,az-p.z)
          eye.position.set(ax+Math.sin(angle)*1.6,ay+1.6,az+Math.cos(angle)*1.6)
          if(homes?.limitCamera({...p,x:ax,y:ay,z:az},eye)) eye.position.set(ax,ay+1.45,az)
          eye.lookAt(p.x,p.y+rest.height+(p.lying ? .12 : .55),p.z)
        } else {
          const front = playerView===2
          const angle = p.yaw+(front ? Math.PI : 0)
          const tilt = front ? .13 : Math.max(-.24,Math.min(1.2,.2-p.pitch))
          const distance = front ? 2.65 : 3.3
          const offset = Math.cos(tilt)*distance
          const x = p.x+Math.sin(angle)*offset, z = p.z+Math.cos(angle)*offset
          const surface = terrain(x,z)
          eye.position.set(x,Math.max(surface+.25,world.water+.15,p.y+1+Math.sin(tilt)*distance),z)
          if (homes?.limitCamera(p,eye.position)) {
            human.root.getObjectByName('head').visible = false
            eye.position.set(p.x,p.y+eyeHeight,p.z)
            eye.rotation.set(p.pitch,p.yaw,0,'YXZ')
          } else eye.lookAt(p.x,p.y+1,p.z)
        }
        // Thin the night mist so distant lit roads and windows stay legible.
        mist.density *= 1-.6*lampLevel.value
        water.material.uniforms.hazeDensity.value = mist.density
      }
      water.material.uniforms.time.value = performance.now()/1000
      water.material.uniforms.overhead.value = overhead
      const camera = overhead ? map : eye
      activeCamera = camera
      if(dev.trafficSelected!=null&&!selectedTraffic){selectedTraffic=trafficLocator();scene.add(selectedTraffic.root)}
      if(selectedTraffic)selectedTraffic.update(dev.trafficSelected==null?null:(movingCars?.pose(dev.trafficSelected)??movingBuses?.pose(dev.trafficSelected)),overhead,camera.position)
      const region=p.vehicleId&&!overhead?flightShadowRegion(camera,p,terrain,sun.shadow.camera.right-sun.shadow.camera.left):{anchor:p,width:130}
      shadowStatus=lightSky(worldTime,p,!overhead&&options.shadows>0,region.anchor,region.width,options.shadows)
      if(distantLamps)distantLamps.visible=lampLevel.value>.002
      if(overhead)shadowStatus='map view'
      if(options.shadows===0&&sun.shadow.map) {
        sun.shadow.map.dispose()
        sun.shadow.map=null
      }
      if(sun.castShadow&&sun.shadow.mapSize.x!==options.shadows) {
        sun.shadow.map?.dispose()
        sun.shadow.map=null
        sun.shadow.mapSize.setScalar(options.shadows)
        sun.shadow.needsUpdate=true
      }
      // Set the real eye/chase/cockpit camera before interpolation so
      // conservative offscreen sampling responds immediately to turning.
      const culling=dev.npcCulling!==false&&!overhead?visibility:undefined
      if(profile)measuredAt=performance.now()
      culling?.begin(camera,dev.npcVisibilityCache===true)
      const fullRate=dev.npcInterpolationLod!==false&&culling?
        culling.interpolationFilter(dev.nav?navigation.selectedId:undefined):undefined
      const interpolation={}
      const distantRate=dev.npcDistantInterpolation===true&&!overhead?
        distantGaitFilter(camera,p,dev.nav?navigation.selectedId:undefined):undefined
      const npcPoses=sampleNpcs(fullRate,interpolation,distantRate,dev.sleepingNpcCache===true)
      if(profile){profile.interpolate=performance.now()-measuredAt;measuredAt=performance.now()}
      dormant.update(p,overhead,npcDetail)
      const batch=dev.npcBatching!==false
      const streamed=streamedActors.sync(npcPoses,batch,npcDetail)
      homes?.animateFurniture(streamed,worldTime)
      navigation.update(dev.nav,overhead,streamed,p)
      residentIndicators?.update(streamed)
      if(profile){profile.npcSync=performance.now()-measuredAt;measuredAt=performance.now()}
      homes?.selectSpatial(camera)
      // The separate cached depth pass uses original full casters. Keep
      // the displayed geometry stable even during a shadow refresh.
      const pixelHeight=renderer.domElement.height
      homes?.selectGeometry(camera,dev.buildingGeometryLod===true&&!overhead,dev.buildingInterior===true&&!overhead,pixelHeight,false)
      homes?.selectComponents(camera,dev.buildingComponents===true,dev.buildingMixed===true)
      terrainLod?.select(camera,useTerrainLod,pixelHeight)
      if(profile){profile.buildingCull=performance.now()-measuredAt;measuredAt=performance.now()}
      // Use the actual rendered eye/chase/cockpit camera, not the player's
      // feet, and classify current interpolated poses before updating rigs.
      npcCounts={visible:0,offscreen:0,occluded:0,absent:0,updated:0,reused:0,tagsVisible:0,tagTextures:0,
        interpolated:interpolation.sampled??0,interpolationReused:interpolation.reused??0,distantSampled:interpolation.distantSampled??0,distantReused:interpolation.distantReused??0,sleepTrackReused:interpolation.sleepReused??0,sleepPoseReused:0,hidden:0,contactShadows:0,lodFull:0,lodSimple:0,subpixel:0,lodSkipped:0}
      const poseTime=performance.now()/1000
      const animationEye=dev.npcAnimationLod!==false?camera.position:null
      const tagFilter=options.npcTags===false?()=>'drop':dev.npcNameCulling!==false&&!overhead?npcNameTagView(camera):undefined
      const contactShadows=options.contactShadows!==false
      npcLod.begin(camera,pixelHeight,dev.npcGeometryLod===true&&!overhead,dev.nav?navigation.selectedId:undefined,p,dev.sleepingNpcCache===true)
      npcs.updateTags(tagFilter,overhead,npcCounts,p,contactShadows)
      dormant.updateTags(tagFilter,overhead,npcCounts,p,contactShadows)
      for(const [id,character] of roaming) {
        const rider=states.find(v=>v.passenger===id)
        const state=character.update(streamed.get(id),overhead,poseTime,culling,animationEye,tagFilter,rider?vehicles.get(rider.id)?.seats.passenger:undefined,p,contactShadows,npcLod,dev.sleepingNpcCache===true)
        npcCounts[state]++
        if(character.sleepPoseReused)npcCounts.sleepPoseReused++
        character.countTags(npcCounts)
        if(character.contactShadowVisible)npcCounts.contactShadows++
        if(state==='visible') {
          if(character.geometryTier===1) {
            npcCounts.lodSimple++
            npcCounts.lodSkipped+=Math.max(0,character.bodyTriangles-npcLodTriangles)
          } else {
            npcCounts.lodFull++
            npcCounts[character.poseUpdated?'updated':'reused']++
          }
        } else if(state==='subpixel')npcCounts.lodSkipped+=character.bodyTriangles
        character.hidePassengerModel(hide)
      }
      // Diagnostic only: keep normal interpolation, rig/label updates and
      // stream membership. Suppress rendering/picking, not simulation.
      npcs.root.visible=!hide
      dormant.root.visible=!overhead&&!hide
      streamedActors.root.visible=!hide
      npcLod.end()
      npcCounts.sleepLodReused=npcLod.sleepReused()
      npcCounts.visibilityCache=culling?.stats()
      if(hide)npcLod.root.visible=false
      if(hide) {
        npcCounts.hidden=npcCounts.visible
        npcCounts.visible=0
        npcCounts.tagsVisible=0
        npcCounts.contactShadows=0
      }
      if(profile){profile.npcPose=performance.now()-measuredAt;measuredAt=performance.now()}
      opaqueSort.begin(renderer,scene,dev.opaqueSortCache===true)
      const timing = dev.gpu?.begin(performance.now())
      try {
        sunPass.refresh(renderer,scene,camera,sun,homes?.withShadowCasters)
        aa=filter.draw(renderer,scene,camera,options.aa)
      } finally {
        if (timing) dev.gpu.end()
        if(profile)profile.submit=performance.now()-measuredAt
      }
    },
    dispose() {
      disposed=true
      staticMatrices.dispose()
      opaqueSort.dispose()
      homes?.disposeMixed()
      filter.dispose()
      dormant.dispose()
      streamedActors.dispose()
      navigation.dispose()
      selectedTraffic?.dispose()
      const disposed=new Set()
      scene.traverse(obj=>disposeObject(obj,disposed))
      terrainLod?.visitGeometries(geometry=>disposeObject({geometry},disposed))
      homes?.visitLodGeometries(geometry=>disposeObject({geometry},disposed))
      lightFixtures.dispose()
      sunPass.dispose()
      sun.shadow.dispose()
    }
  }
}
