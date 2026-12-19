import * as T from 'three'
import { patterns } from './finishes.js'
import { lampViewFade } from '../../night-lighting.js'

// Metre-scaled detail is evaluated once per fragment across an entire
// instanced batch. Filter the joints out when they get smaller than pixels.
export function buildingMaterial(lampLevel={value:0},glazed=false) {
  const material = new T.MeshStandardMaterial({flatShading:true,vertexColors:true})
  material.onBeforeCompile = shader=>{
    shader.uniforms.lampLevel = lampLevel
    shader.uniforms.windowGlow = {value:glazed ? .65 : 0}
    shader.vertexShader = 'attribute vec3 surface; varying vec3 vSurface;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vSurface = surface;')
    shader.fragmentShader = `
      varying vec3 vSurface;
      uniform float lampLevel;
      uniform float windowGlow;
      float joint(vec2 p, vec2 width) {
        vec2 delta = max(fwidth(p),vec2(0.0001));
        vec2 d = abs(fract(p+0.5)-0.5);
        vec2 line = (1.0-smoothstep(width-delta*0.5,width+delta*0.5,d))
          * (1.0-smoothstep(vec2(0.12),vec2(0.65),delta));
        return max(line.x,line.y);
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        int style = int(vSurface.z+0.5);
        vec2 p = vSurface.xy;
        if (style == ${patterns.brick}) {
          vec2 courses = p / vec2(0.38,0.15);
          courses.x += mod(floor(courses.y),2.0)*0.5;
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.55,0.46,0.36),
            joint(courses,vec2(0.018,0.045))*0.65);
        } else if (style == ${patterns.siding}) {
          diffuseColor.rgb *= 1.0-0.32*joint(vec2(0.5,p.y/0.21),vec2(0.025));
        } else if (style == ${patterns.wood}) {
          diffuseColor.rgb *= 1.0-0.18*joint(p/vec2(2.4,0.19),vec2(0.002,0.018));
        } else if (style == ${patterns.concrete}) {
          diffuseColor.rgb *= 1.0-0.24*joint(p/1.5,vec2(0.005));
        } else if (style == ${patterns.tile}) {
          diffuseColor.rgb *= 1.0-0.24*joint(p/0.44,vec2(0.014));
        }
      `)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        if (style == ${patterns.metal}) roughnessFactor = 0.48;
        if (style == ${patterns.glass}) roughnessFactor = 0.16;
      `)
      .replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if (lampLevel > 0.0 && (style == ${patterns.lamp} || windowGlow > 0.0)) {
          vec3 glow = vec3(1.0,0.56,0.23)*windowGlow;
          if (style == ${patterns.lamp}) glow += diffuseColor.rgb*2.0;
          totalEmissiveRadiance += glow * lampLevel * ${lampViewFade};
        }
      `)
  }
  return material
}
