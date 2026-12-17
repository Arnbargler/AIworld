// Label, minimum, maximum, default and step. The server accepts only these values.
export const controls = {
  mountains: ['Peak height (m)', 0, 120, 80, 5],
  roughness: ['Roughness', 0, 100, 55, 5],
  island: ['Island radius (m)', 350, 435, 415, 5],
  coast: ['Coast variation', 0, 100, 75, 5],
  forest: ['Forest density', 0, 100, 60, 5],
  lakes: ['Lake basins', 1, 3, 3, 1],
  rivers: ['Waterways', 0, 4, 3, 1],
  spacing: ['Grid spacing (m)', 2, 4, 2, 2]
}

export function settings(values={}) {
  const result = {}
  for (const [key,[,min,max,initial,step]] of Object.entries(controls)) {
    const value = Number(values[key] ?? initial)
    if (!Number.isInteger(value) || value<min || value>max || (value-min)%step)
      throw new RangeError('Invalid '+key)
    result[key] = value
  }
  return result
}
