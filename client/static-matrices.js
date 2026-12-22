// Only register subtrees whose Object3D transforms are immutable. Their
// instance matrices, geometry, shaders, visibility and light states may
// change normally. No player, animated rig, camera, sky or light is frozen.
export function staticMatrixCache() {
  const roots=new Map(),frozen=new Map()
  let enabled=false,traversal=false,skippedRoots=0,skippedNodes=0
  function freeze(root,entry) {
    // A newly attached variant must inherit the already cached parent matrix.
    root.updateWorldMatrix(true,true)
    root.traverse(node=>{
      if(frozen.has(node))return
      frozen.set(node,{local:node.matrixAutoUpdate,world:node.matrixWorldAutoUpdate,entry})
      entry.nodes++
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
      flags.entry.nodes--
      frozen.delete(node)
    })
  }
  const added=event=>freeze(event.child,frozen.get(event.target).entry)
  const removed=event=>thaw(event.child)
  function prune(root,entry,on) {
    if(on&&!entry.pruned) {
      entry.pruned=true
      entry.method=root.updateMatrixWorld
      entry.own=Object.hasOwn(root,'updateMatrixWorld')
      // The root and descendants are already frozen. Skip only the matrix
      // recursion, not Three's camera/shadow submission or explicit queries
      // via updateWorldMatrix, and never prune any unregistered scene node.
      root.updateMatrixWorld=function(force) {
        if(this.parent!==entry.parent || this.parent?.matrixWorld.equals(entry.parentMatrix)===false) {
          // A changed ancestor is outside our static-root contract. Restore
          // ordinary matrix updates rather than rendering stale transforms.
          prune(root,entry,false);thaw(root)
          return entry.method.call(this,force)
        }
        skippedRoots++;skippedNodes+=Math.max(0,entry.nodes-1)
      }
    } else if(!on&&entry.pruned) {
      if(entry.own)root.updateMatrixWorld=entry.method
      else delete root.updateMatrixWorld
      entry.pruned=false
    }
  }
  function setOptions(cache,skip) {
    const next=cache||skip,changed=next!==enabled
    if(changed&&!next)for(const [root,entry] of roots){prune(root,entry,false);thaw(root)}
    if(changed&&next)for(const [root,entry] of roots)freeze(root,entry)
    enabled=next;traversal=skip
    for(const [root,entry] of roots) {
      if(!enabled||!frozen.has(root))continue
      if(skip&&!entry.pruned){entry.parent=root.parent;entry.parentMatrix=root.parent?.matrixWorld.clone()}
      prune(root,entry,skip)
    }
  }
  return {
    register(root) {
      if(!root||roots.has(root))return root
      const entry={nodes:0,pruned:false,parent:root.parent,parentMatrix:root.parent?.matrixWorld.clone()}
      roots.set(root,entry)
      if(enabled){freeze(root,entry);prune(root,entry,traversal)}
      return root
    },
    unregister(root) {
      const entry=roots.get(root)
      if(!entry)return
      prune(root,entry,false);thaw(root);roots.delete(root)
    },
    setEnabled(on) {setOptions(on,false)},
    begin(cache,skip) {
      skippedRoots=0;skippedNodes=0
      setOptions(cache,skip)
    },
    stats:()=>({objects:frozen.size,roots:enabled?[...roots.values()].filter(entry=>entry.nodes>0).length:0}),
    traversalStats:()=>({roots:skippedRoots,nodes:skippedNodes}),
    dispose() {setOptions(false,false);roots.clear()}
  }
}
