export const edge = 500, spacing = 4, cells = 2 * edge / spacing
const stride = cells + 1

// Split each quad along the northeast to southwest diagonal.
export function ground(heights, x, z) {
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
  const positions = [], indices = []
  heights.forEach((y, a) => {
    const i = a % stride, j = Math.floor(a / stride)
    positions.push(i * spacing - edge, y, j * spacing - edge)
    const b = a + stride
    if (i < cells && j < cells) indices.push(a,b,a+1, b+1,a+1,b)
  })
  return { positions, indices }
}
