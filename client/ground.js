export const edge = 500
export function grid(heights) {
  const stride = Math.sqrt(heights.length)
  return { stride, cells:stride-1, spacing:2*edge/(stride-1) }
}

// Split each quad along the northeast to southwest diagonal.
export function ground(heights, x, z) {
  const {stride,cells,spacing} = grid(heights)
  const u = (x + edge) / spacing, v = (z + edge) / spacing
  const i = Math.min(cells - 1, Math.floor(u))
  const j = Math.min(cells - 1, Math.floor(v))
  const a = j * stride + i, b = a + stride
  const dx = u - i, dz = v - j
  return dx + dz <= 1
    ? heights[a] * (1 - dx - dz) + heights[a+1] * dx + heights[b] * dz
    : heights[b+1] * (dx + dz - 1) + heights[a+1] * (1 - dz) + heights[b] * (1 - dx)
}

export function terrainBuffers(heights) {
  const {stride,cells,spacing} = grid(heights)
  const positions = new Float32Array(heights.length*3)
  const indices = new Uint32Array(cells*cells*6)
  let k = 0
  heights.forEach((y, a) => {
    const i = a % stride, j = Math.floor(a / stride)
    positions[3*a] = i*spacing-edge
    positions[3*a+1] = y
    positions[3*a+2] = j*spacing-edge
    const b = a + stride
    if (i===cells || j===cells) return
    indices[k++] = a
    indices[k++] = b
    indices[k++] = a+1
    indices[k++] = b+1
    indices[k++] = a+1
    indices[k++] = b
  })
  return { positions, indices }
}
