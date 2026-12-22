import { DoubleSide, Matrix4, MeshPhysicalMaterial, ShaderMaterial, Vector3, Vector4 } from 'three'

// Kernels use one straight-line subset of GLSL. Only constructor spelling,
// local declarations and texture access differ. No shader compiler ships in
// the browser. The browser suite renders the same sources on both backends.
export function fragmentKernel(name, body, inputs, volume, native, fuel=false) {
  const values = ['localPos', 'detail', ...Object.keys(inputs)]
  if (!native) {
    const params = values.map(v => 'vec4 ' + v)
    // Both Three.js backends declare sampler precision in their prelude.
    // The TSL GLSL parser expects a type followed by a single name.
    if (volume) params.push('sampler' + volume + ' fieldMap')
    if(fuel)params.push('sampler3D fuelMap')
    return 'vec4 ' + name + '(' + params + '){\n' +
      body.replaceAll('fuelAt(', 'textureLod(fuelMap,').replaceAll('fieldAt(', 'textureLod(fieldMap,').replaceAll('atan2(', 'atan(') + '\n}'
  }
  const params = values.map(v => v + ':vec4f')
  if (volume) params.push('fieldMap:texture_' + volume.toLowerCase() + '<f32>', 'fieldSampler:sampler')
  if(fuel)params.push('fuelMap:texture_3d<f32>','fuelSampler:sampler')
  const types = { float: 'f32', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f' }
  const code = body
    .replaceAll('for(int ', 'for(var ').replaceAll('float(i)', 'f32(i)')
    .replace(/\b(float|vec[234])\s+(\w+)\s*=/g, (_, t, v) => 'var ' + v + ':' + types[t] + ' =')
    .replace(/\b(vec[234])\(/g, (_, t) => types[t] + '(')
    .replaceAll('fuelAt(', 'textureSampleLevel(fuelMap,fuelSampler,')
    .replaceAll('fieldAt(', 'textureSampleLevel(fieldMap,fieldSampler,')
    .replaceAll('dFdx(', 'dpdx(').replaceAll('dFdy(', 'dpdy(')
    .replaceAll('inversesqrt(', 'inverseSqrt(')
  return 'fn ' + name + '(' + params + ') -> vec4f {\n' + code + '\n}'
}

// A compact luminous source can be evaluated directly on its receiver.
// Intersect the reflected view in that mesh's local coordinates, where
// the dimensions of the burner or wick are known. No scene colour copy.
export async function reflectiveSurface(kit,renderer,props,name,kernel,values){
  const fyViewer=new Vector4()
  const uniforms={fyViewer,...values}
  const keys=Object.keys(uniforms)
  const native=!!renderer?.backend?.isWebGPUBackend
  const code=fragmentKernel(name,kernel,uniforms,null,native)
  let material
  if(renderer?.isWebGPURenderer){
    const [{MeshPhysicalNodeMaterial},tsl]=await Promise.all([import('three/webgpu'),import('three/tsl')])
    material=kit.own(new MeshPhysicalNodeMaterial(props))
    const {positionLocal,normalLocal,materialEmissive,vec4,uniform,wgslFn,glslFn}=tsl
    const sample=(native?wgslFn:glslFn)(code)(vec4(positionLocal,1),vec4(normalLocal,0),
      ...Object.values(uniforms).map(value=>uniform(value)))
    material.emissiveNode=materialEmissive.add(sample.rgb)
  }else{
    material=kit.own(new MeshPhysicalMaterial(props))
    material.customProgramCacheKey=()=>name
    material.onBeforeCompile=shader=>{
      for(const [k,value] of Object.entries(uniforms))shader.uniforms[k]={value}
      const link='varying vec3 fyPoint; varying vec3 fyNormal;\n'
      shader.vertexShader=link+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n fyPoint=position; fyNormal=normal;')
      shader.fragmentShader=link+'uniform vec4 '+keys.join(',')+';\n'+code+'\n'+
        shader.fragmentShader.replace('#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          totalEmissiveRadiance+=${name}(vec4(fyPoint,1.),vec4(fyNormal,0.),${keys.join(',')}).rgb;
        `)
    }
  }
  const viewer=new Vector3(),inverse=new Matrix4()
  function view(_,scene,camera){
    inverse.copy(this.matrixWorld).invert()
    if(camera.isOrthographicCamera){
      camera.getWorldDirection(viewer).negate()
      viewer.transformDirection(inverse)
      fyViewer.set(viewer.x,viewer.y,viewer.z,0)
    }else{
      viewer.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse)
      fyViewer.set(viewer.x,viewer.y,viewer.z,1)
    }
  }
  return {material,view}
}

// On a classic WebGL canvas, Three applies the display transform before
// blending transparent layers. Bright, thin slices would all be clamped
// to white before contributing their small alpha. Estimate a full chord
// of similar slices, map its energy once, then split the coverage back
// into equal layers. The HDR pass always receives the original radiance.
const displayOutput=`
  float coverage=.0;
  if(fyLayers>.0){
    coverage=1.-pow(max(.0,1.-gl_FragColor.a),fyLayers);
    gl_FragColor.rgb*=coverage;
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  if(fyLayers>.0){
    vec3 rgb=gl_FragColor.rgb;
    float peak=max(rgb.r,max(rgb.g,rgb.b));
    float cover=clamp(max(coverage,peak),.0000001,.992);
    float boost=fyLayers>1.0 ? 1.+.179*smoothstep(.21,.93,peak):1.;
    gl_FragColor=vec4(clamp(rgb/cover,.0,1.)*boost,1.-pow(1.-cover,1./fyLayers));
  }
`

export async function makeMaterial({ renderer, name, uniforms, field, fuel, sceneDepth, nozzle=false, display=false, body, glVertex, nodeVertex, options = {} }) {
  const keys = Object.keys(uniforms)
  const inputsForKernel={...uniforms}
  if(nozzle)inputsForKernel.fyNozzle=null
  if(sceneDepth)inputsForKernel.fyDepth=null
  const dimension = field && (field.isData3DTexture ? '3D' : '2D')
  const base = { name, transparent: true, depthWrite: false, side: DoubleSide, fog: false, ...options }
  let material
  if (renderer?.isWebGPURenderer) {
    const [{NodeMaterial}, tsl] = await Promise.all([import('three/webgpu'), import('three/tsl')])
    const native = !!renderer.backend?.isWebGPUBackend
    const code = fragmentKernel(name, body, inputsForKernel, dimension, native, !!fuel)
    const inputs = Object.fromEntries(keys.map(k => [k, tsl.uniform(uniforms[k], 'vec4')]))
    material = new NodeMaterial()
    const { point, detail, position, clip, viewDepth } = nodeVertex(tsl, inputs)
    const args = [tsl.varying(point), tsl.varying(detail), ...Object.values(inputs)]
    if(nozzle)args.push(tsl.varying(tsl.attribute('fyLean','vec4')))
    if(sceneDepth){
      const sample=tsl.textureLoad(sceneDepth,tsl.screenCoordinate.xy,0).r
      args.push(tsl.vec4(sample,viewDepth?tsl.varying(viewDepth):tsl.positionView.z.negate(),0,0))
    }
    if (field) {
      const map = dimension === '3D' ? tsl.texture3D(field) : tsl.texture(field)
      // WebGL has combined samplers. Build the actual texture reference
      // there, as requesting a sampler would create a separate WGSL binding.
      if(native)args.push(map,tsl.sampler(map))
      else args.push(map.convert(dimension==='3D'?'texture3D':'texture'))
    }
    if(fuel){
      const f=tsl.texture3D(fuel)
      if(native)args.push(f,tsl.sampler(f))
      else args.push(f.convert('texture3D'))
    }
    if (position) material.positionNode = position
    if (clip) material.vertexNode = clip
    material.fragmentNode = (native ? tsl.wgslFn : tsl.glslFn)(code)(...args)
    Object.assign(material, base)
  } else {
    const header = keys.map(k => 'uniform vec4 ' + k + ';').join('\n') + '\nvarying vec4 vLocal, vDetail;\n'+(nozzle?'varying vec4 vNozzle;\n':'')
    const code = fragmentKernel(name, body, inputsForKernel, dimension, false, !!fuel)
    const args = ['vLocal', 'vDetail', ...keys]
    const refs = Object.fromEntries(keys.map(k => [k, { value: uniforms[k] }]))
    if(display)refs.fyLayers={value:0}
    if(nozzle)args.push('vNozzle')
    if(sceneDepth){
      refs.fyOccluders={value:sceneDepth}
      args.push('vec4(texelFetch(fyOccluders,ivec2(gl_FragCoord.xy),0).r,vEyeZ,0.,0.)')
    }
    if (field) { refs.fyField = { value: field }; args.push('fyField') }
    if(fuel){refs.fyFuel={value:fuel};args.push('fyFuel')}
    material = new ShaderMaterial({
      ...base, uniforms: refs,
      vertexShader: header + (sceneDepth ? 'varying float vEyeZ;\n' : '') + glVertex,
      fragmentShader: header + (display?'uniform float fyLayers;\n':'') + (sceneDepth ? 'varying float vEyeZ; uniform highp sampler2D fyOccluders;\n' : '') + (field ? 'uniform highp sampler' + dimension + ' fyField;\n' : '') +
        (fuel ? 'uniform highp sampler3D fyFuel;\n' : '') + code +
        '\nvoid main(){\n gl_FragColor = ' + name + '(' + args + ');\n' +
        (display?displayOutput:'#include <tonemapping_fragment>\n#include <colorspace_fragment>\n')+'}'
    })
  }
  material.forceSinglePass = true
  return material
}
