import * as T from 'three'

// The default canvas is single-sample. MSAA is opt-in via a multisampled
// target, FXAA uses a single-sample target; Off needs neither a target nor a
// fullscreen pass. WebGL context antialias cannot be changed after creation.
export function antiAliasSettings(mode,maxSamples) {
  if(mode==='FXAA')return {mode,samples:0,label:'FXAA'}
  const samples=Math.min(mode==='MSAA'?4:mode==='MSAA2'?2:0,maxSamples||0)
  return samples>=2?{mode:'MSAA',samples,label:'MSAA '+samples+'×'}:{mode:'Off',samples:0,label:'Off'}
}

const copyShader={
  uniforms:{tDiffuse:{value:null},resolution:{value:new T.Vector2(1,1)}},
  vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader:'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){gl_FragColor=texture2D(tDiffuse,vUv);\n#include <colorspace_fragment>\n}'
}

export function antiAliasPass(fxaaShader) {
  let current,target,material,quad,camera
  function dispose() {
    target?.dispose();material?.dispose();quad?.geometry.dispose()
    current=target=material=quad=camera=null
  }
  function draw(renderer,scene,view,mode) {
    const config=antiAliasSettings(mode,renderer.capabilities.maxSamples)
    if(current?.mode!==config.mode||current?.samples!==config.samples) {
      dispose()
      current=config
      if(config.mode!=='Off') {
        target=new T.WebGLRenderTarget(1,1,{samples:config.samples,resolveDepthBuffer:false})
        const shader=config.mode==='FXAA'?{
          ...fxaaShader,
          fragmentShader:fxaaShader.fragmentShader.replace('void main()', 'void filterImage()')+
            '\nvoid main(){filterImage();\n#include <colorspace_fragment>\n}'
        }:copyShader
        material=new T.ShaderMaterial({...shader,uniforms:T.UniformsUtils.clone(shader.uniforms),depthWrite:false,depthTest:false,toneMapped:false})
        material.uniforms.tDiffuse.value=target.texture
        quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
        quad.frustumCulled=false
        camera=new T.OrthographicCamera(-1,1,1,-1,0,2)
        camera.position.z=1
      }
    }
    if(!target)renderer.render(scene,view)
    else {
      const {width,height}=renderer.domElement
      target.setSize(width,height)
      material.uniforms.resolution.value.set(1/width,1/height)
      renderer.setRenderTarget(target)
      try {renderer.render(scene,view)}
      finally {renderer.setRenderTarget(null)}
      renderer.render(quad,camera)
    }
    return config.label
  }
  return {draw,dispose}
}
