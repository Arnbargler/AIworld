import * as T from 'three'
import { grid, edge } from './ground.js'

// Match the ground diagonals so interpolated depth reaches zero at the beach.
// Stretch one extra ring of deep water beyond the camera's visible range.
export function waterSurface({heights,water,levels,rivers}) {
  const {spacing,cells} = grid(heights)
  const directions = new Float32Array((cells+3)**2*2)
  for (const {path,dx,dz,width} of rivers) {
    for (const {index} of path) {
      const row = Math.floor(index/(cells+1))
      const center = (row+1)*(cells+3)+index%(cells+1)+1
      const span = Math.ceil(width/spacing)+1
      for (let k=-span;k<=span;k++) {
        const i = center+k*(dx ? cells+3 : 1)
        directions[i*2] = dx
        directions[i*2+1] = dz
      }
    }
  }
  const vertices = (cells+3)**2
  const positions = new Float32Array(vertices*3)
  const depths = new Float32Array(vertices)
  const indices = new Uint32Array((cells+2)**2*6)
  let count = 0
  const coord = n => n<0 ? -6000 : n>cells ? 6000 : n*spacing-edge
  for (let j=-1; j<=cells+1; j++) {
    for (let i=-1; i<=cells+1; i++) {
      const outer = i<0 || j<0 || i>cells || j>cells
      const a = (j+1)*(cells+3)+i+1
      const index = j*(cells+1)+i
      const level = outer ? water : levels[index]
      positions[3*a] = coord(i)
      positions[3*a+1] = level
      positions[3*a+2] = coord(j)
      depths[a] = outer ? 7 : level-heights[index]
      if (i>=0 && j>=0 && Math.max(depths[a],depths[a-1],depths[a-cells-3],depths[a-cells-4])>=0) {
        const nw = a-cells-4
        indices[count++] = nw
        indices[count++] = a-1
        indices[count++] = nw+1
        indices[count++] = a
        indices[count++] = nw+1
        indices[count++] = a-1
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('flow',new T.BufferAttribute(directions,2))
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setAttribute('depthBelow',new T.BufferAttribute(depths,1))
  geometry.setIndex(new T.BufferAttribute(indices.subarray(0,count),1))
  const material = new T.ShaderMaterial({
    uniforms:{
      hazeDensity:{value:.0026},time:{value:0},overhead:{value:false},daylight:{value:1},
      sunDirection:{value:new T.Vector3(65,110,45).normalize()},
      sunVisibility:{value:1},
      skyTint:{value:new T.Color(0x9bd5f4)},hazeColor:{value:new T.Color(0xd8edee)}
    },
    vertexShader:`
      attribute float depthBelow;
      attribute vec2 flow;
      varying vec2 current;
      varying float depth;
      varying vec3 point;
      void main() {
        current = flow;
        depth = depthBelow;
        point = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader:`
      uniform float hazeDensity;
      uniform float time;
      uniform bool overhead;
      uniform float daylight;
      uniform vec3 sunDirection;
      uniform float sunVisibility;
      uniform vec3 skyTint;
      uniform vec3 hazeColor;
      varying vec2 current;
      varying float depth;
      varying vec3 point;
      void main() {
        vec2 p = point.xz-current*mod(time,500.)*1.7;
        vec3 view = normalize(cameraPosition-point);
        float distanceToEye = length(cameraPosition-point);
        // Bend the wave fronts and fade frequencies smaller than a pixel.
        vec2 q = p + 1.8*sin(p.yx*.34+time*.37) + 3.2*cos(p*.14-time*.24);
        float footprint = length(fwidth(p));
        float broad = 1.-smoothstep(.8,3.,footprint);
        float detail = 1.-smoothstep(.14,.85,footprint);
        float swell = sin(dot(q,vec2(.52,.73))+time*1.3)*broad;
        float crossWave = sin(dot(q,vec2(-1.4,.8))-time*1.7+swell)*detail;
        float fine = sin(dot(p,vec2(3.1,4.2))+time*2.4+crossWave)
          * (1.-smoothstep(.06,.35,footprint));
        vec3 normal = normalize(vec3(.05*swell-.067*crossWave,1.,
          .055*swell+.045*crossWave+.08*fine));
        vec3 shallow = vec3(.12,.69,.59);
        vec3 color = mix(shallow,vec3(.012,.29,.41),smoothstep(0.,1.35,depth));
        color = mix(color,vec3(.008,.085,.22),smoothstep(1.,6.,depth));
        color += .13*length(current)*smoothstep(.55,1.,sin(dot(point.xz,current)*1.9-time*3.2+swell));
        color *= 1.+.055*swell+.035*crossWave;
        if (!overhead) {
          float fresnel = pow(1.-clamp(dot(view,normal),0.,1.),4.);
          color = mix(color,skyTint,.53*fresnel);
          float shine = max(dot(reflect(-view,normal),sunDirection),0.);
          vec3 reflectedLight = mix(vec3(.24,.33,.52),vec3(1.,.91,.67),daylight);
          color += reflectedLight*pow(shine,155.)*sunVisibility;
        }
        float foam = 1.-smoothstep(.025,.125,depth+.055*swell+.04*crossWave);
        color = mix(color,vec3(.86,.98,.92),foam*.87);
        color *= .16+.84*daylight;
        if (!overhead) {
          float haze = 1.-exp(-pow(distanceToEye*hazeDensity,2.));
          color = mix(color,hazeColor,haze);
        }
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }
    `
  })
  return new T.Mesh(geometry,material)
}
