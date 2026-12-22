// Float32-exact dirty detection for frequently rewritten instance buffers.
// Keep Three's ordinary whole-buffer upload semantics (including first
// upload/context restore); no custom partial ranges or GL state changes.
export function gpuBufferWrites() {
  let enabled=false,result={requests:0,marked:0,skipped:0,avoidedBytes:0}
  return {
    setEnabled(on) {
      if(on===enabled)return
      enabled=on;result={requests:0,marked:0,skipped:0,avoidedBytes:0}
    },
    get enabled(){return enabled},
    writer(attribute) {
      let dirty=false,written=false
      const {array,itemSize}=attribute
      const check=enabled
      return {
        write(index,values) {
          written=true
          const start=index*itemSize
          if(!check){array.set(values,start);dirty=true;return}
          for(let j=0;j<itemSize;j++) {
            const next=Math.fround(values[j])
            if(array[start+j]!==next){array[start+j]=next;dirty=true}
          }
        },
        flush() {
          if(!written)return false
          result.requests++
          if(dirty){attribute.needsUpdate=true;result.marked++}
          else {result.skipped++;result.avoidedBytes+=array.byteLength}
          return dirty
        }
      }
    },
    stats:()=>({...result})
  }
}
