// Only register subtrees whose Object3D transforms are immutable. Their
// instance matrices, geometry, shaders, visibility and light states may
// change normally. No player, animated rig, camera, sky or light is frozen.
export function staticMatrixCache() {
  const roots=new Set(),frozen=new Map()
  let enabled=false
  function freeze(root) {
    // A newly attached variant must inherit the already cached parent matrix.
    root.updateWorldMatrix(true,true)
    root.traverse(node=>{
      if(frozen.has(node))return
      frozen.set(node,{local:node.matrixAutoUpdate,world:node.matrixWorldAutoUpdate})
      node.matrixAutoUpdate=false
      node.matrixWorldAutoUpdate=false
      node.matrixWorldNeedsUpdate=false
      node.addEventListener('childadded',added)
      node.addEventListener('childremoved',removed)
    })
  }
  function thaw(root) {
    root.traverse(node=>{
      const flags=frozen.get(node)
      if(!flags)return
      node.removeEventListener('childadded',added)
      node.removeEventListener('childremoved',removed)
      node.matrixAutoUpdate=flags.local
      node.matrixWorldAutoUpdate=flags.world
      node.matrixWorldNeedsUpdate=true
      frozen.delete(node)
    })
  }
  const added=event=>freeze(event.child)
  const removed=event=>thaw(event.child)
  return {
    register(root) {
      if(!root||roots.has(root))return root
      roots.add(root)
      if(enabled)freeze(root)
      return root
    },
    unregister(root) {
      if(roots.delete(root)&&enabled)thaw(root)
    },
    setEnabled(on) {
      if(on===enabled)return
      enabled=on
      for(const root of roots)on?freeze(root):thaw(root)
    },
    stats:()=>({objects:frozen.size,roots:enabled?roots.size:0}),
    dispose() {this.setEnabled(false);roots.clear()}
  }
}
