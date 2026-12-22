// Three r180 exposes renderer.renderLists.get(scene, depth). Keep native
// render-list construction, frustum tests, depth/material comparator and
// transparent/transmissive sorting. Only reuse a previous opaque permutation
// after verifying every adjacent comparison (including stable tie order).
export function opaqueSortCache() {
  let hooked,original,permutation=[],scratch=[],stats={hits:0,sorts:0,items:0},comparator
  const reset=()=>{permutation=[];scratch=[];comparator=undefined}
  function detach() {
    if(hooked) {
      hooked.sort=original
      hooked=undefined;original=undefined
    }
    reset()
  }
  function sort(items,compare,nativeSort) {
    const n=items.length
    stats.items+=n
    let valid=permutation.length===n&&compare===comparator
    if(valid) {
      for(let i=0;i<n;i++)scratch[i]=items[permutation[i]]
      for(let i=1;i<n;i++) {
        const order=compare(scratch[i-1],scratch[i])
        if(order>0||(order===0&&permutation[i-1]>permutation[i])||Number.isNaN(order)){valid=false;break}
      }
    }
    if(valid) {
      for(let i=0;i<n;i++)items[i]=scratch[i]
      stats.hits++
    } else {
      const input=new Map()
      for(let i=0;i<n;i++)input.set(items[i],i)
      nativeSort.call(items,compare)
      permutation=items.map(item=>input.get(item))
      comparator=compare
      stats.sorts++
    }
    // Don't retain render items from an obsolete list/frame.
    scratch.length=0
    return items
  }
  return {
    begin(renderer,scene,enabled) {
      stats={hits:0,sorts:0,items:0}
      if(!enabled){if(hooked)detach();return}
      const list=renderer.renderLists?.get(scene,0)
      if(!list||list===hooked)return
      detach()
      hooked=list;original=list.sort
      list.sort=function(customOpaque,customTransparent) {
        if(customOpaque){reset();return original.call(this,customOpaque,customTransparent)}
        const items=this.opaque,nativeSort=items.sort
        // Intercept exactly one stock array sort. No custom sort comparator,
        // no other renderer arrays and no modification of Three source.
        items.sort=function(compare){return sort(this,compare,nativeSort)}
        try {return original.call(this,customOpaque,customTransparent)}
        finally {delete items.sort}
      }
    },
    stats:()=>stats,
    dispose:detach
  }
}
