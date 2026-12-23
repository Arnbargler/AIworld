import * as T from 'three'
import { dayLight, celestialDirection } from './day-cycle.js'
import { occlusionLists,packOccluder,shadowBias } from './light-occlusion.js'
import { finish } from './assets/buildings/finishes.js'

// Apply the same gradual fade to lit surfaces and to the fixtures themselves.
export const lampViewFade = 'mix(1.0, 0.5, smoothstep(20.0, 1000.0, length(vViewPosition)))'

// Distance is measured in true 3D from the active camera to each lamp.
export const streetLightNear=35,streetLightFar=80
const streetFadeGLSL=distance=>'smoothstep('+streetLightNear.toFixed(1)+', '+streetLightFar.toFixed(1)+', '+distance+')'
// Distant porch/business/flood light pools should not wash out the
// streetlight pinpoints. Leave fixtures, window glow and vertical walls alone.
export const outdoorGroundNear=25,outdoorGroundFar=100,outdoorGroundMin=.1
const outdoorKinds=new Set(['porch','flood','sign','signal'])
const pointBoostNear=25,pointBoostFar=60
// The core is already near display white. Doubling its luminous area
// (rather than clipping its RGB) gives a brighter distant point.
export const streetPointDiameterGain=Math.SQRT2
const profiles = {
  room:{power:48,range:5.4,angle:1.25},
  porch:{power:32,range:6,angle:1.15},
  street:{power:125,range:18,angle:1.05},
  flood:{power:340,range:23,angle:1.16},
  signal:{power:9,range:6.2,angle:1.06},
  sign:{power:9,range:3.8,angle:1.04}
}
const vertical = new T.Vector3(0,1,0)

// Lamp positions come from the same parts used to draw the fixtures.
export function emitters(parts) {
  const lamps = []
  for (const part of parts) {
    if (typeof part.color!=='string') continue
    const coating = finish(part.color)
    if (coating.pattern!=='lamp') continue
    const {kind='room',aim=[0,-1,0]} = part.lamp??{}
    const direction = new T.Vector3(...aim).normalize()
    const position = new T.Vector3(...part.position)
    const lip = Math.abs(direction.y)*part.scale[1]+Math.abs(direction.z)*part.scale[2]+Math.abs(direction.x)*part.scale[0]
    direction.applyAxisAngle(vertical,part.yaw??0)
    position.addScaledVector(direction,lip/2+.035)
    lamps.push({position,direction,kind,color:coating.color,...profiles[kind],
      ...(part.circuitUnit!==undefined?{circuitUnit:part.circuitUnit}:{})})
  }
  return lamps
}

export function placeEmitters(lamps,site,yaw=0,lift=0,scale=1) {
  const anchor = new T.Vector3(site.x,site.y+lift,site.z)
  return lamps.map(lamp=>({
    ...lamp,site,
    position:lamp.position.clone().multiplyScalar(scale).applyAxisAngle(vertical,yaw).add(anchor),
    direction:lamp.direction.clone().applyAxisAngle(vertical,yaw)
  }))
}

// Keep a list of potential contributors for each cell. At a cell boundary a
// fixture can enter or leave the list only where its falloff is already zero.
export const lightCellWidth = 6
export function lightGrid(fixtures) {
  const origin = new T.Vector3(), size = new T.Vector3()
  if (!fixtures.length) return {origin,size,cells:[]}

  const bounds = fixtures.map(({position,range})=>({
    min:position.clone().addScalar(-range).divideScalar(lightCellWidth).floor(),
    max:position.clone().addScalar(range).divideScalar(lightCellWidth).floor()
  }))
  origin.copy(bounds[0].min)
  const end = bounds[0].max.clone()
  for (const {min,max} of bounds) {
    origin.min(min)
    end.max(max)
  }
  size.copy(end).sub(origin).addScalar(1)
  const cells = new Array(size.x*size.y*size.z)
  for (const [i,{position,range}] of fixtures.entries()) {
    const {min,max} = bounds[i]
    for (let y=min.y;y<=max.y;y++) for (let z=min.z;z<=max.z;z++) for (let x=min.x;x<=max.x;x++) {
      const dx = Math.max(x*lightCellWidth-position.x,position.x-(x+1)*lightCellWidth,0)
      const dy = Math.max(y*lightCellWidth-position.y,position.y-(y+1)*lightCellWidth,0)
      const dz = Math.max(z*lightCellWidth-position.z,position.z-(z+1)*lightCellWidth,0)
      if (dx*dx+dy*dy+dz*dz>range*range) continue
      const cell = ((y-origin.y)*size.z+z-origin.z)*size.x+x-origin.x
      const list = cells[cell] ??= []
      list.push(i)
    }
  }
  return {origin,size,cells}
}

const rowWidth = 1024
function dataTable(count,channels,format) {
  const rows = Math.max(1,Math.ceil(count/rowWidth))
  const data = new Float32Array(rowWidth*rows*channels)
  const texture = new T.DataTexture(data,rowWidth,rows,format,T.FloatType)
  texture.needsUpdate = true
  return {data,texture}
}

const lightingShader = `
  varying vec3 vLampWorldPosition;
  uniform float worldLampLevel;
  uniform int worldLampQuality;
  uniform ivec3 lightGridOrigin, lightGridSize;
  uniform highp sampler2D lightCells, lightLists, lightFixtures, blockerLists, lightBlockers;

  ivec2 lightAddress(int index) {
    return ivec2(index % ${rowWidth}, index / ${rowWidth});
  }

  vec3 shadowRotate(vec3 v, vec4 q) {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }

  bool shadowBlocked(vec3 point, vec3 lightPosition, float distanceToLamp, ivec2 blockers) {
    float bias = ${shadowBias} / max(distanceToLamp, 0.001);
    for (int j = 0; j < blockers.y; j++) {
      int index = 3 * int(texelFetch(blockerLists, lightAddress(blockers.x + j), 0).r);
      vec3 center = texelFetch(lightBlockers, lightAddress(index), 0).xyz;
      vec3 halfSize = texelFetch(lightBlockers, lightAddress(index + 1), 0).xyz;
      vec4 rotation = texelFetch(lightBlockers, lightAddress(index + 2), 0);
      vec3 a = shadowRotate(point - center, rotation);
      vec3 d = shadowRotate(lightPosition - point, rotation);
      // Robust slabs, including rays parallel to a wall or floor.
      bvec3 parallel = lessThan(abs(d), vec3(0.000001));
      if (any(bvec3(parallel.x && abs(a.x) > halfSize.x,
                    parallel.y && abs(a.y) > halfSize.y,
                    parallel.z && abs(a.z) > halfSize.z))) continue;
      vec3 reciprocal = mix(vec3(-1.0), vec3(1.0), greaterThanEqual(d,vec3(0.0))) / max(abs(d),vec3(0.000001));
      vec3 t1 = (-halfSize - a) * reciprocal;
      vec3 t2 = ( halfSize - a) * reciprocal;
      vec3 lo = mix(min(t1,t2),vec3(-1.0e20),parallel);
      vec3 hi = mix(max(t1,t2),vec3( 1.0e20),parallel);
      float nearHit = max(bias,max(lo.x,max(lo.y,lo.z)));
      float farHit = min(1.0-bias,min(hi.x,min(hi.y,hi.z)));
      if (nearHit < farHit) return true;
    }
    return false;
  }

  vec3 worldLampIrradiance(vec3 point, vec3 viewNormal) {
    if (worldLampQuality == 0) return vec3(0.0);
    ivec3 cell = ivec3(floor(point / ${lightCellWidth.toFixed(1)})) - lightGridOrigin;
    if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, lightGridSize))) return vec3(0.0);
    int cellIndex = (cell.y * lightGridSize.z + cell.z) * lightGridSize.x + cell.x;
    ivec2 list = ivec2(texelFetch(lightCells, lightAddress(cellIndex), 0).rg);
    if (list.y == 0) return vec3(0.0);

    vec3 normal = inverseTransformDirection(viewNormal, viewMatrix);
    float groundFacing = smoothstep(0.25, 0.80, normal.y);
    vec3 sum = vec3(0.0);
    for (int i = 0; i < list.y; i++) {
      ivec4 entry = ivec4(texelFetch(lightLists, lightAddress(list.x + i), 0));
      int fixture = 3 * entry.x;
      vec4 positionRange = texelFetch(lightFixtures, lightAddress(fixture), 0);
      if (positionRange.w > 0.0 && worldLampLevel <= 0.002) continue;
      // Street lamps lose all projected light at viewing distance.
      // Other outdoor lamps only dim their ground-facing illumination.
      // Skip distant street lamps before cone and occlusion calculations.
      float surfaceStrength = 1.0;
      if (entry.w == 1) {
        vec3 fromCamera = positionRange.xyz - cameraPosition;
        float viewDistanceSquared = dot(fromCamera, fromCamera);
        if (viewDistanceSquared >= ${(streetLightFar**2).toFixed(1)}) continue;
        surfaceStrength = 1.0 - ${streetFadeGLSL('sqrt(viewDistanceSquared)')};
      } else if (entry.w == 2 && groundFacing > 0.0) {
        vec3 fromCamera = positionRange.xyz - cameraPosition;
        float viewDistance = length(fromCamera);
        float groundFade = smoothstep(${outdoorGroundNear.toFixed(1)}, ${outdoorGroundFar.toFixed(1)}, viewDistance);
        surfaceStrength = mix(1.0, ${outdoorGroundMin.toFixed(2)}, groundFacing * groundFade);
      }
      vec3 towardLight = positionRange.xyz - point;
      float distanceSquared = dot(towardLight, towardLight);
      float relativeSquared = distanceSquared / (positionRange.w * positionRange.w);
      if (relativeSquared >= 1.0) continue;

      vec3 direction = towardLight * inversesqrt(max(distanceSquared, 0.0001));
      float facing = dot(normal, direction);
      if (facing <= 0.0) continue;
      vec4 aim = texelFetch(lightFixtures, lightAddress(fixture + 1), 0);
      vec4 light = texelFetch(lightFixtures, lightAddress(fixture + 2), 0);
      float cone = smoothstep(light.w, aim.w, dot(-direction, aim.xyz));
      if (cone <= 0.0 || max(light.r,max(light.g,light.b)) <= 0.0) continue;
      if (worldLampQuality == 2 && entry.z > 0 && shadowBlocked(point + normal * ${shadowBias}, positionRange.xyz,
          sqrt(distanceSquared), entry.yz)) continue;
      float edge = 1.0 - relativeSquared * relativeSquared;
      float enabled = positionRange.w < 0.0 ? 1.0 : worldLampLevel;
      sum += light.rgb * enabled * surfaceStrength * (facing * cone * edge * edge / max(distanceSquared, 0.01));
    }
    return sum * ${lampViewFade};
  }
`

export function nightLighting(fixtures,level,boxes=[]) {
  if (!fixtures.length) return {apply(){},syncLights(){},syncFridges(){},syncDoors(){},setQuality(){},dispose(){}}

  const {origin,size,cells} = lightGrid(fixtures)
  const entries = cells.reduce((count,list)=>count+list.length,0)
  const cellTable = dataTable(cells.length,2,T.RGFormat)
  const listTable = dataTable(entries,4,T.RGBAFormat)
  const occlusion=occlusionLists(fixtures,{origin,size,cells},boxes,lightCellWidth)
  const blockerList = dataTable(occlusion.links.length,1,T.RedFormat)
  const blockerTable = dataTable(3*boxes.length,4,T.RGBAFormat)
  listTable.data.set(occlusion.entries)
  // Reuse the fourth channel of each existing cell entry, no new tables.
  for(let i=0;i<occlusion.entries.length;i+=4) {
    const kind=fixtures[occlusion.entries[i]].kind
    listTable.data[i+3]=kind==='street'?1:outdoorKinds.has(kind)?2:0
  }
  blockerList.data.set(occlusion.links)
  const doors=new Map()
  boxes.forEach((box,i)=>{
    packOccluder(blockerTable.data,i,box)
    if(box.doorId!==undefined) doors.set(box.doorId,{box,i})
  })
  const fixtureTable = dataTable(3*fixtures.length,4,T.RGBAFormat)
  let offset = 0
  cells.forEach((list,cell)=>{
    cellTable.data[2*cell] = offset
    cellTable.data[2*cell+1] = list.length
    offset += list.length
  })
  const color = new T.Color(), circuits=new Map(), fridgeSwitches=new Map()
  for (const [i,{position,direction,range,power,color:hex,angle,circuit,alwaysOn,fixtureSwitch}] of fixtures.entries()) {
    color.setHex(hex).multiplyScalar(power)
    fixtureTable.data.set([
      position.x,position.y,position.z,circuit||alwaysOn?-range:range,
      direction.x,direction.y,direction.z,Math.cos(angle*.45),
      color.r,color.g,color.b,Math.cos(angle)
    ],i*12)
    if(fixtureSwitch) {
      fridgeSwitches.set(fixtureSwitch,{offset:i*12+8,color:[color.r,color.g,color.b]})
      fixtureTable.data.fill(0,i*12+8,i*12+11)
    }
    if(circuit) {
      if(!circuits.has(circuit)) circuits.set(circuit,[])
      circuits.get(circuit).push({offset:i*12+8,color:[color.r,color.g,color.b]})
    }
  }
  const uniforms = {
    worldLampLevel:level,
    worldLampQuality:{value:2},
    lightGridOrigin:{value:origin},
    lightGridSize:{value:size},
    lightCells:{value:cellTable.texture},
    lightLists:{value:listTable.texture},
    lightFixtures:{value:fixtureTable.texture},
    blockerLists:{value:blockerList.texture},
    lightBlockers:{value:blockerTable.texture}
  }
  const attached = new WeakSet()
  function applyMaterial(material) {
    if (!material?.isMeshStandardMaterial || attached.has(material)) return
    attached.add(material)
    const previous = material.onBeforeCompile
    const key = material.customProgramCacheKey()
    material.customProgramCacheKey = ()=>key+'/world-lamps'
    material.onBeforeCompile = function(shader,renderer) {
      previous.call(this,shader,renderer)
      Object.assign(shader.uniforms,uniforms)
      shader.vertexShader = 'varying vec3 vLampWorldPosition;\n'+shader.vertexShader
        .replace('#include <project_vertex>',`
          #include <project_vertex>
          // mvPosition already includes instance and model transforms.
          vLampWorldPosition = cameraPosition + (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
        `)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n'+lightingShader)
        .replace('#include <opaque_fragment>',`
        outgoingLight += diffuseColor.rgb * RECIPROCAL_PI
          * worldLampIrradiance(vLampWorldPosition, normal);
        #include <opaque_fragment>
      `)
    }
  }
  let previouslyOff=new Set(),previouslyOpen=new Set(),previouslyFridges=new Set()
  return {
    setQuality(quality){uniforms.worldLampQuality.value=quality},
    syncDoors(ids) {
      const open=new Set(ids)
      let changed=false
      for(const id of new Set([...previouslyOpen,...open])) {
        const entry=doors.get(id)
        if(!entry || open.has(id)===previouslyOpen.has(id)) continue
        packOccluder(blockerTable.data,entry.i,open.has(id)?entry.box.opened:entry.box)
        changed=true
      }
      if(changed) blockerTable.texture.needsUpdate=true
      previouslyOpen=open
    },
    syncFridges(ids) {
      const next=new Set(ids)
      let changed=false
      for(const id of new Set([...previouslyFridges,...next])) {
        const fixture=fridgeSwitches.get(id)
        if(!fixture||previouslyFridges.has(id)===next.has(id))continue
        fixtureTable.data.set(next.has(id)?fixture.color:[0,0,0],fixture.offset)
        changed=true
      }
      if(changed)fixtureTable.texture.needsUpdate=true
      previouslyFridges=next
    },
    syncLights(off) {
      let changed=false
      for(const circuit of new Set([...previouslyOff,...off])) {
        if(previouslyOff.has(circuit)===off.has(circuit)) continue
        for(const fixture of circuits.get(circuit)??[]) {
          fixtureTable.data.set(off.has(circuit)?[0,0,0]:fixture.color,fixture.offset)
          changed=true
        }
      }
      if(changed) fixtureTable.texture.needsUpdate=true
      previouslyOff=new Set(off)
    },
    apply(root) {
      root.traverse(({material})=>{
        if (Array.isArray(material)) material.forEach(applyMaterial)
        else applyMaterial(material)
      })
    },
    dispose() {
      for (const {texture} of [cellTable,listTable,fixtureTable,blockerList,blockerTable]) texture.dispose()
    }
  }
}

// Distant lamp lenses become subpixel and their housings occlude the
// emitter from above. Put the point just above the actual fixture cap;
// keep real building/terrain depth occlusion, but no fog or distance
// attenuation for the luminous point. This is independent of the 35–80 m
// surface-light fade. One static draw uses the shared night clock.
export function streetLightPoints(fixtures,level) {
  const coords=[]
  for(const lamp of fixtures)if(lamp.kind==='street')
    coords.push(lamp.position.x,lamp.position.y+.55*(lamp.site?.size??1),lamp.position.z)
  if(!coords.length)return null
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(coords,3))
  const material=new T.PointsMaterial({color:0xffe4a0,size:6,sizeAttenuation:false,transparent:true,depthTest:true,depthWrite:false,toneMapped:false,fog:false})
  material.customProgramCacheKey=()=> 'bright-street-lamp-points-v2'
  material.onBeforeCompile=shader=>{
    shader.uniforms.streetLampLevel=level
    shader.vertexShader='varying float vStreetPointFade;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      // The real nearby lens already has visible area. The point is
      // fully present before surface illumination begins to fade.
      vStreetPointFade = smoothstep(10.0, 25.0, length(mvPosition.xyz));
    `).replace('gl_PointSize = size;',`
      gl_PointSize = size * mix(1.0, ${streetPointDiameterGain.toFixed(8)},
        smoothstep(${pointBoostNear.toFixed(1)}, ${pointBoostFar.toFixed(1)}, length(mvPosition.xyz)));
    `)
    shader.fragmentShader='varying float vStreetPointFade; uniform float streetLampLevel;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float radius = length(gl_PointCoord - vec2(0.5));
      // Near-white hot core with a warm yellow rim, no projected light.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.97, 0.82), 1.0 - smoothstep(0.16, 0.32, radius));
      diffuseColor.a *= streetLampLevel * vStreetPointFade * (1.0 - smoothstep(0.32, 0.50, radius));
      if (diffuseColor.a <= 0.002) discard;
    `)
  }
  const points=new T.Points(geometry,material)
  points.name='Distant streetlight points';points.visible=level.value>.002
  return points
}

// Keep the actual orthographic projection in sync with its configured
// bounds; do not depend on the renderer's first shadow-map allocation
// to refresh the projection.
export function configureSunShadows(sun) {
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-65,right:65,top:65,bottom:-65,far:300})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.11
  sun.shadow.autoUpdate=false
  sun.shadow.needsUpdate=true
}

export function daylightRig(scene,mist,sun,fill,water,lampLevel,sky) {
  const darkSky = new T.Color(0x09142e), blueSky = new T.Color(0x9bd5f4)
  const warmSky = new T.Color(0xe4aa8a)
  const darkMist = new T.Color(0x111e36), lightMist = new T.Color(0xd8edee)
  const darkFill = new T.Color(0x97b5ff), lightFill = new T.Color(0xe4f4ff)
  const darkGround = new T.Color(0x3d4d6c), lightGround = new T.Color(0xffdfba)
  const orange = new T.Color(0xffad70), daylightColor = new T.Color(0xffebca)
  const moon = new T.Color(0xabcaff)
  const direction = new T.Vector3(), sunlight = new T.Vector3(), anchor=new T.Vector3(), right=new T.Vector3(), up=new T.Vector3()
  let width=130,shadowSize=2048
  let last = -Infinity, shadowAngle = -1, shadowEligible = false
  return (seconds,p,shadows,shadowAnchor=p,coverage=130,mapSize=2048)=>{
    let rotated=false
    if (Math.abs(seconds-last)>=.075) {
      last = seconds
      const state = dayLight(seconds)
      const {daylight,twilight,night,progress,lamps,celestialVisibility} = state
      lampLevel.value = lamps
      scene.background.copy(darkSky).lerp(blueSky,daylight).lerp(warmSky,twilight*.66)
      mist.color.copy(darkMist).lerp(lightMist,daylight).lerp(warmSky,twilight*.35)
      fill.color.copy(darkFill).lerp(lightFill,daylight)
      fill.groundColor.copy(darkGround).lerp(lightGround,daylight)
      fill.intensity = .52+1.13*daylight
      sun.color.copy(moon).lerp(orange,Math.min(1,4*daylight)).lerp(daylightColor,daylight)
      sun.intensity = (.22+2.13*daylight)*celestialVisibility
      shadowEligible = daylight>.16 && celestialVisibility>.2
      direction.fromArray(celestialDirection(progress,night))
      sky.update(seconds,state,direction)
      water.material.uniforms.sunDirection.value.copy(direction)
      water.material.uniforms.sunVisibility.value = celestialVisibility
      water.material.uniforms.daylight.value = daylight
      water.material.uniforms.skyTint.value.copy(scene.background)
      water.material.uniforms.hazeColor.value.copy(mist.color)
      // Changing the shadow angle every frame would continuously redraw
      // static scenery. Update it in small steps as the sun moves.
      const angle = Math.floor(progress*142)+(night?200:0)
      if (angle!==shadowAngle) {
        shadowAngle = angle
        rotated=true
        sunlight.copy(direction)
        sunlight.y = Math.max(.12,sunlight.y)
        sunlight.normalize()
        sun.position.copy(sun.target.position).addScaledVector(sunlight,Math.max(140,width))
        sun.shadow.needsUpdate = true
      }
    }
    const active=shadows&&shadowEligible
    const enabled=active&&!sun.castShadow
    if(enabled)sun.shadow.needsUpdate=true
    sun.castShadow=active
    const changed=coverage!==width||mapSize!==shadowSize
    if(changed) {
      width=coverage;shadowSize=mapSize
      Object.assign(sun.shadow.camera,{left:-width/2,right:width/2,top:width/2,bottom:-width/2,far:Math.max(300,width*2+100)})
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.needsUpdate=true
    }
    const recenter=changed||enabled||sun.target.position.distanceTo(shadowAnchor)>width*15/130
    if(active&&(recenter||rotated)) {
      // Align the cached orthographic footprint to shadow texels in the
      // light plane; only move it after a meaningful displacement.
      if(recenter)anchor.set(shadowAnchor.x,shadowAnchor.y,shadowAnchor.z)
      else anchor.copy(sun.target.position)
      right.crossVectors(vertical,sunlight).normalize()
      up.crossVectors(sunlight,right).normalize()
      const texel=width/Math.max(1,mapSize)
      for(const axis of [right,up]) {
        const d=anchor.dot(axis)
        anchor.addScaledVector(axis,Math.round(d/texel)*texel-d)
      }
      sun.target.position.copy(anchor)
      sun.position.copy(anchor).addScaledVector(sunlight,Math.max(140,width))
      sun.shadow.needsUpdate=true
    }
    return active?'active':shadows?'night/twilight':'off'
  }
}
