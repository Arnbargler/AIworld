export const gridSpacings = [1,2,4]

// Label, minimum, maximum, default and step. The server accepts only these values.
export const controls = {
  walkers: ['Walkers',0,100,0,1],
  houses: ['Houses',0,1000,0,1],
  cars: ['Parked cars',0,100,0,1],
  hills: ['Flat ↔ Hilly', 0, 100, 50, 5],
  mountains: ['Highest peak (m)', 0, 120, 100, 5],
  roughness: ['Roughness', 0, 100, 55, 5],
  island: ['Island radius (m)', 350, 435, 415, 5],
  coast: ['Coast variation', 0, 100, 75, 5],
  forest: ['All trees', 0, 100, 60, 5],
  pine: ['Pine', 0, 200, 100, 5],
  oak: ['Oak', 0, 200, 100, 5],
  birch: ['Birch', 0, 200, 100, 5],
  'dead-tree': ['Dead trees', 0, 200, 100, 5],
  rocks: ['Rocks', 0, 200, 100, 5],
  plants: ['Ground cover', 0, 200, 100, 5],
  lakes: ['Lakes', 0, 3, 3, 1],
  lakeSize: ['Max lake size', 1, 5, 1, 1],
  spacing: ['Grid spacing (m)', 1, 4, 2, 1]
}

export function settings(values={}) {
  if (!values || typeof values!=='object' || Array.isArray(values)) throw new RangeError('Invalid settings')
  const result = {}
  for (const [key,[,min,max,initial,step]] of Object.entries(controls)) {
    const raw = Object.hasOwn(values,key) ? values[key] : initial
    // FormData sends decimal strings. Reject other JSON types before coercion.
    if (typeof raw!=='number' && !(typeof raw==='string' && /^[0-9]+$/.test(raw)))
      throw new RangeError('Invalid '+key)
    const value = Number(raw)
    if (key==='spacing' && !gridSpacings.includes(value)) throw new RangeError('Invalid spacing')
    if (!Number.isInteger(value) || value<min || value>max || (value-min)%step)
      throw new RangeError('Invalid '+key)
    result[key] = value
  }
  return result
}
