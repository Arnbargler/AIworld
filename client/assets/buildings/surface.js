import * as T from 'three'
import { closedCurtainOpacity,curtainPalette } from './curtains.js'
import { patterns } from './finishes.js'
import { lampViewFade } from '../../night-lighting.js'

// Metre-scaled detail is evaluated once per fragment across an entire
// instanced batch. Filter the joints out when they get smaller than pixels.
export function buildingMaterial(lampLevel={value:0},glazed=false,switched=false,alwaysOn=false,unitCircuits=false,porchCircuits=false,curtains=false,curtainPass='both') {
  const material = new T.MeshStandardMaterial({flatShading:true,vertexColors:true})
  material.customProgramCacheKey=()=> 'building-surface/'+(unitCircuits?'unit-circuits':porchCircuits?'porch-circuits':switched?'switchable':alwaysOn?'always-on':'automatic')+(curtains?'/curtains/'+curtainPass:'')
  material.onBeforeCompile = shader=>{
    shader.uniforms.lampLevel = lampLevel
    shader.uniforms.windowGlow = {value:glazed ? .65 : 0}
    shader.vertexShader = 'attribute vec3 surface; varying vec3 vSurface;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vSurface = surface;')
    if (unitCircuits) shader.vertexShader = 'attribute float circuitMask; attribute float circuitUnit; varying float vCircuitPower;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vCircuitPower = circuitUnit < 0.5 ? 1.0 : mod(floor(circuitMask / exp2(circuitUnit - 1.0)), 2.0);')
    else if (porchCircuits) shader.vertexShader = 'attribute float circuitPower; attribute float porchPower; attribute float circuitUnit; varying float vCircuitPower;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vCircuitPower = circuitUnit > 0.5 ? porchPower : circuitPower;')
    else if (switched) shader.vertexShader = 'attribute float circuitPower; varying float vCircuitPower;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vCircuitPower = circuitPower;')
    if(curtains) {
      shader.uniforms.curtainPalette={value:curtainPalette.map(color=>new T.Color(color))}
      shader.vertexShader=`attribute vec4 curtainMask; attribute float curtainIndex; attribute vec2 curtainColors;
        uniform vec3 curtainPalette[16]; varying float vCurtain; varying vec3 vCurtainColor;\n`
        +shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
          float word=floor(curtainIndex/24.0);
          float mask=word<0.5?curtainMask.x:word<1.5?curtainMask.y:word<2.5?curtainMask.z:curtainMask.w;
          vCurtain=mod(floor(mask/exp2(mod(curtainIndex,24.0))),2.0);
          float group=${unitCircuits?'circuitUnit':'0.0'};
          float packedColors=group<6.0?curtainColors.x:curtainColors.y;
          int paletteIndex=int(mod(floor(packedColors/exp2(4.0*mod(group,6.0))),16.0));
          vCurtainColor=curtainPalette[paletteIndex];`)
    }
    shader.fragmentShader = `
      varying vec3 vSurface;
      ${curtains?'varying float vCurtain; varying vec3 vCurtainColor;':''}
      ${switched ? 'varying float vCircuitPower;' : ''}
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
        ${curtains&&curtainPass==='open'?'if (vCurtain > 0.5) discard;':curtains&&curtainPass==='closed'?'if (vCurtain < 0.5) discard;':''}
        ${curtains?`diffuseColor.a=mix(diffuseColor.a,${closedCurtainOpacity.toFixed(2)},vCurtain); diffuseColor.rgb=mix(diffuseColor.rgb,vCurtainColor,vCurtain);`:''}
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
        } else if (style == ${patterns.switch}) {
          diffuseColor.rgb = ${switched ? 'mix(vec3(0.34,0.065,0.045),vec3(0.10,0.40,0.20),vCircuitPower)' : 'diffuseColor.rgb'};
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
        float circuit = ${switched ? 'vCircuitPower' : '1.0'};
        vec3 glow = vec3(1.0,0.56,0.23)*windowGlow*lampLevel;
        ${curtains?'glow*=mix(1.0,0.05,vCurtain);':''}
        if (style == ${patterns.lamp}) glow += diffuseColor.rgb*2.0*${switched || alwaysOn ? '1.0' : 'lampLevel'};
        totalEmissiveRadiance += glow * circuit * ${lampViewFade};
      `)
  }
  return material
}
