import * as T from 'three'

// Flat shading computes lighting normals from derivatives, so baked models
// historically omitted vertex normals. Three's shadowmap_vertex nevertheless
// needs a nonzero normal for normalBias. Store normalized signed bytes; the
// visible flat-shaded geometry, colors and surface finishes stay identical.
export function shadowNormals(geometry) {
  if(geometry.attributes.normal)return geometry
  geometry.computeVertexNormals()
  const {normal}=geometry.attributes
  const data=new Int8Array(normal.count*3)
  for(let i=0;i<normal.count;i++) {
    const x=normal.getX(i),y=normal.getY(i),z=normal.getZ(i)
    if(!Number.isFinite(x+y+z)||x*x+y*y+z*z<.5) {
      data[i*3+1]=127
    } else {
      data[i*3]=Math.round(x*127);data[i*3+1]=Math.round(y*127);data[i*3+2]=Math.round(z*127)
    }
  }
  geometry.setAttribute('normal',new T.BufferAttribute(data,3,true))
  return geometry
}
