// Independent seeded streams keep unrelated generation settings from changing
// terrain, names or scenery merely by consuming a different number of draws.
export function randomStream(seed) {
  let state=2166136261
  for(const c of seed) state=Math.imul(state^c.codePointAt(0),16777619)
  return ()=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0
    return state/2**32
  }
}
