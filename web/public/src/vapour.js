import {asset} from './asset.js'
import * as T from 'three'
import {positionView} from 'three/tsl'

// Tint, bank opacity, centre relative to the base, half-depth, altitude.
const skies = [
  [0xe9f4ff, .10, -170, 410, 1510],
  [0xfff8ef, .05, -75, 320, 1180],
  [0xf1f6ff, .076, -195, 475, 1160],
  [0xc3d2e1, .104, 145, 435, 940],
  [0xffbf8e, .075, -180, 460, 1280],
  [0xe9f3ff, .073, -225, 380, 745],
]
const wrap = (x, r) => x - Math.floor((x + r) / (2*r)) * 2*r
const ramp = T.MathUtils.smoothstep
// Keep only the distant cloud bank. Even the largest patch must fade
// before it can cross the camera as a separate wisp at high speed.
const count=157, radius=1700, height=700

export function vapour(scene,camera,terrainDepth) {
  const texture = new T.TextureLoader().load(asset('./sky/veil.png'))
  texture.colorSpace = T.SRGBColorSpace
  const geo = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(count * 12), 3).setUsage(T.DynamicDrawUsage)
  const colors = new T.BufferAttribute(new Float32Array(count * 16), 4).setUsage(T.DynamicDrawUsage)
  const uv = new T.BufferAttribute(new Float32Array(count * 8), 2)
  const faces = []
  const cards = []
  let seed = 596117
  function rand() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let k = 0; k < count; ++k) {
    const i = cards.length * 4
    const tile = k % 4
    const u = .5 * (tile % 2), v = .5 * (tile >> 1)
    uv.setXY(i, u,v).setXY(i+1, u+.5,v).setXY(i+2, u+.5,v+.5).setXY(i+3, u,v+.5)
    faces.push(i,i+1,i+2, i,i+2,i+3)
    const width = 64 + 231 * rand()
    cards.push({
      x: (2*rand()-1)*radius, y: (2*rand()-1)*height, z: (2*rand()-1)*radius,
      w: width, h: width*(.32+.47*rand()),
      alpha: .56 + .44*rand(), wind: 3 + rand()*12
    })
  }
  geo.setIndex(faces)
  geo.setAttribute('position', pos)
  geo.setAttribute('color', colors)
  geo.setAttribute('uv', uv)
  const mat = new T.MeshBasicNodeMaterial({
    map: texture, vertexColors:true, transparent:true, depthWrite:false, fog:false
  })
  // The background stores terrain and lake range in units of 100 km.
  // Feather each intersection, leaving the aircraft's own depth test intact.
  if (terrainDepth) mat.opacityNode = terrainDepth.mul(100000).sub(positionView.length()).smoothstep(0,19)
  const layer = new T.Mesh(geo,mat)
  layer.name = 'Drifting maritime haze'
  layer.frustumCulled = layer.visible = false
  layer.renderOrder = -2
  scene.add(layer)
  const normal = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3()
  const vertical = new T.Vector3(0,1,0), forward = new T.Vector3()
  const tint = new T.Color()
  return function update(visible, _dt, _motion, sky, altitude, state) {
    layer.visible = visible
    if (!visible) return
    const [rgb,strength,center,band,base] = skies[sky]
    // The loading pass precompiles the bank without a flight pose.
    altitude ??= base
    const nearBase = 1-ramp(Math.abs(altitude-base),90,265)
    if (!nearBase) { layer.visible=false; return }
    const eye = camera.position
    const east = (state?.east??0)+eye.x, south = (state?.south??0)+eye.z
    const time = state?.elapsed??0
    forward.set(0,0,-1).applyQuaternion(camera.quaternion)
    tint.setHex(rgb)
    for (let k=0; k<count; ++k) {
      const c=cards[k]
      const wind = time*c.wind
      const x = wrap(c.x-east+wind,radius)
      const y = wrap(c.y-altitude-eye.y+base,height)
      const z = wrap(c.z-south-wind*.47,radius)
      const i = 4*k
      normal.set(-x,-y,-z)
      const dist = normal.length()
      const facing = -forward.dot(normal)/Math.max(1,dist)
      const density = nearBase*strength*(1-ramp(Math.abs(y-center),band*.14,band))
      const alpha = density*c.alpha*ramp(dist,475,780)*(1-ramp(dist,1120,radius))
      if (alpha < .001 || facing < -.25) {
        for (let j=0; j<4; ++j) pos.setXYZ(i+j,0,0,0)
        continue
      }
      normal.normalize()
      right.crossVectors(vertical,normal).normalize()
      up.crossVectors(normal,right).multiplyScalar(c.h)
      right.multiplyScalar(c.w)
      for (let j=0; j<4; ++j) {
        const dx = j===1||j===2 ? 1 : -1
        const dy = j>=2 ? 1 : -1
        pos.setXYZ(i+j, eye.x+x+dx*right.x+dy*up.x, eye.y+y+dy*up.y, eye.z+z+dx*right.z+dy*up.z)
        colors.setXYZW(i+j,tint.r,tint.g,tint.b,alpha)
      }
    }
    pos.needsUpdate = colors.needsUpdate = true
  }
}
