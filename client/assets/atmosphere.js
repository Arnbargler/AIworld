import * as T from 'three'
import { flightCeiling } from '../settings.js'

function skyDome(skyTint,horizonTint) {
  const material = new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, toneMapped:false,
    uniforms:{
      skyTint:{value:skyTint}, horizonTint:{value:horizonTint}, zenithTint:{value:new T.Color()},
      direction:{value:new T.Vector3(1,0,0)}, visibility:{value:0}, warm:{value:0}, night:{value:false}
    },
    vertexShader:`
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 projected = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = projected.xyww;
      }
    `,
    fragmentShader:`
      uniform vec3 skyTint, horizonTint, zenithTint, direction;
      uniform float visibility, warm;
      uniform bool night;
      varying vec3 ray;
      void main() {
        vec3 view = normalize(ray);
        float elevation = max(0.0, view.y);
        vec3 sky = mix(horizonTint, skyTint, smoothstep(0.0, 0.42, elevation));
        sky = mix(sky, zenithTint, smoothstep(0.15, 1.0, elevation));
        float cosine = dot(view, direction);
        float diskEdge = night ? 0.99982 : 0.99966;
        float aa = max(0.000006, fwidth(cosine));
        float disk = smoothstep(diskEdge - aa, diskEdge + aa, cosine) * visibility;
        float glow = pow(max(0.0, cosine), night ? 115.0 : 35.0) * visibility;
        vec3 face;
        if (night) {
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), direction));
          vec2 uv = vec2(dot(view, right), dot(view, cross(direction, right))) / 0.019;
          float rim = sqrt(max(0.0, 1.0 - dot(uv, uv)));
          float basins = (1.0 - smoothstep(0.13, 0.36, length(uv - vec2(-0.28, 0.24))))
                       + (1.0 - smoothstep(0.09, 0.30, length(uv - vec2(0.25, -0.20))));
          face = vec3(0.68, 0.80, 0.96) * (0.76 + rim * 0.25 - basins * 0.28);
          sky += vec3(0.075, 0.11, 0.18) * glow;
        } else {
          face = mix(vec3(1.0, 0.91, 0.63), vec3(1.0, 0.48, 0.19), warm);
          sky += mix(vec3(0.30, 0.23, 0.11), vec3(0.43, 0.16, 0.05), warm) * glow;
        }
        gl_FragColor = vec4(mix(sky, face, disk), 1.0);
        #include <colorspace_fragment>
      }
    `
  })
  const mesh = new T.Mesh(new T.BoxGeometry(2,2,2),material)
  mesh.name = 'Sky dome'
  mesh.frustumCulled = false
  // Draw at far depth after the opaque scene so covered pixels fail depth testing.
  mesh.renderOrder = 100
  return mesh
}

function cloudGeometry() {
  const lobe = new T.DodecahedronGeometry(1)
  const points = lobe.getAttribute('position'), normals = lobe.getAttribute('normal')
  const positions = [], colors = []
  // Shallow lobes share one mesh, with a pale top and shaded underside.
  for (const [x,y,z,w,h,d] of [
    [-.75,-.03,-.02,.53,.23,.40],[-.34,.07,.07,.58,.34,.52],
    [.18,.16,-.04,.61,.38,.56],[.74,-.03,.05,.55,.24,.43],
    [.02,-.12,.20,.69,.18,.43]
  ]) {
    for (let i=0;i<points.count;i++) {
      positions.push(x+points.getX(i)*w,y+points.getY(i)*h,z+points.getZ(i)*d)
      const shade = .79+.16*normals.getY(i)+.05*normals.getZ(i)
      colors.push(shade,shade,shade)
    }
  }
  lobe.dispose()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return geometry
}

function cloudLayer(seed) {
  let state = 137
  for (const char of seed) state = (Math.imul(state,31)+char.codePointAt(0))>>>0
  function between(low,high) {
    state = (Math.imul(state,1664525)+1013904223)>>>0
    return low+(high-low)*state/2**32
  }
  const columns = 7, pitch = 720, span = columns*pitch
  const anchors = Array.from({length:columns**2},(_,i)=>({
    x:pitch*(i%columns)+between(-235,235), z:pitch*Math.floor(i/columns)+between(-235,235),
    y:flightCeiling+between(130,215), angle:between(0,Math.PI*2),
    scale:new T.Vector3(between(60,143),between(24,58),between(78,162))
  }))
  const material = new T.MeshBasicMaterial({vertexColors:true})
  const mesh = new T.InstancedMesh(cloudGeometry(),material,anchors.length)
  mesh.name = 'Drifting clouds'
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const pose = new T.Object3D()
  const wrap = value=>((value%span+span)%span)-span/2
  return {mesh,move(seconds) {
    for (const [i,{x,y,z,angle,scale}] of anchors.entries()) {
      pose.position.set(wrap(x+seconds*.28),y,wrap(z+seconds*.12))
      pose.rotation.y = angle
      pose.scale.copy(scale)
      pose.updateMatrix()
      mesh.setMatrixAt(i,pose.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
  }}
}

export function atmosphere(seed,skyTint,horizonTint) {
  const root = new T.Group()
  const dome = skyDome(skyTint,horizonTint)
  const clouds = cloudLayer(seed)
  const zenithDay = new T.Color(0x4188c7), zenithNight = new T.Color(0x060e25)
  const cloudDay = new T.Color(0xf4f6f5), cloudNight = new T.Color(0x445477), cloudDusk = new T.Color(0xd99478)
  root.name = 'Atmosphere'
  root.add(dome,clouds.mesh)
  return {root,setClouds(enabled){clouds.mesh.visible=enabled},update(seconds,{daylight,twilight,night,celestialVisibility},direction) {
    const uniforms = dome.material.uniforms
    uniforms.zenithTint.value.copy(zenithNight).lerp(zenithDay,daylight)
    uniforms.direction.value.copy(direction)
    uniforms.visibility.value = celestialVisibility
    uniforms.warm.value = twilight
    uniforms.night.value = night
    if(clouds.mesh.visible) {
      clouds.mesh.material.color.copy(cloudNight).lerp(cloudDay,daylight).lerp(cloudDusk,twilight*.43)
      clouds.move(seconds)
    }
  }}
}
