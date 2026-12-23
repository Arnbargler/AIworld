// Static, front-facing catalogue pictures from the actual authored models.
// CPU-only orthographic raster: no additional WebGL context, game renderer,
// GPU textures, lighting changes, or work while playing the simulation.
import { model } from '../models.js'
import { lowRiseDesigns } from './low-rise-designs.js'
import { bungalow,frontDoor } from './bungalow.js'
import { apartmentModel,apartmentDoors,unitDoor,rise } from './apartments.js'
import { prison,checkpointDoor,gateLeaf } from './prison.js'
import { rollupParts,sliderParts,barredDoorParts } from './kit.js'
import { part } from '../shapes.js'

function catalogueParts(type) {
  const entry=type==='bungalow'?{model:bungalow,door:frontDoor}:
    type==='apartments1'?{model:{...apartmentModel(),doors:apartmentDoors},door:unitDoor}:
    type==='prison'?{model:prison,door:checkpointDoor}:lowRiseDesigns[type]
  if(!entry)throw new RangeError('Unknown catalogue model '+type)
  const parts=[...entry.model.parts.filter(p=>!p.interior||entry.plan?.outdoor),...entry.model.panes]
  for(const d of entry.model.doors??[]){
    const kind=d.leaf??(d.slide?'gate':'door')
    const leaf=kind==='elevator'?[part('box','brushed-steel',d.width,d.height,.09,d.width/2,d.height/2,0)]:
      kind==='rollup'?rollupParts(d):kind==='slider'?[...sliderParts(d),part('box','glass',d.width-.14,d.height-.22,.02,d.width/2,d.height/2,0)]:
      kind==='barred'?barredDoorParts(d):kind==='gate'?gateLeaf:entry.door
    const yaw=(d.turn??0)*Math.PI/2,c=Math.cos(yaw),s=Math.sin(yaw),y=d.floorY??(d.level??0)*rise
    for(const p of leaf??[]){
      const [x,h,z]=p.position
      parts.push({...p,yaw:(p.yaw??0)+yaw,position:[d.x+x*c+z*s,y+h,d.z-x*s+z*c]})
    }
  }
  return parts
}
const srgb=v=>Math.round(255*(v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055))
const edge=(ax,ay,bx,by,x,y)=>(bx-ax)*(y-ay)-(by-ay)*(x-ax)

export function thumbnailPixels(type,width=176,height=112) {
  const geometry=model('catalogue-'+type,0,catalogueParts(type))
  try{
    const positions=geometry.attributes.position.array,colors=geometry.attributes.color.array
    // Front is +Z. Slightly raised, nearly head-on views expose the roof;
    // the outdoor park needs a higher view to show its paths and benches.
    const yaw=.14,pitch=type==='pocketPark'?.57:.12,c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch)
    const projected=new Float32Array(positions.length)
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for(let i=0;i<positions.length;i+=3){
      const x=positions[i],y=positions[i+1],z=positions[i+2],depth=s*x+c*z
      const px=c*x-s*z,py=u*y-v*depth
      projected[i]=px;projected[i+1]=py;projected[i+2]=v*y+u*depth
      x0=Math.min(x0,px);x1=Math.max(x1,px);y0=Math.min(y0,py);y1=Math.max(y1,py)
    }
    const scale=Math.min((width-12)/Math.max(.01,x1-x0),(height-12)/Math.max(.01,y1-y0))
    for(let i=0;i<projected.length;i+=3){
      projected[i]=width/2+(projected[i]-(x0+x1)/2)*scale
      projected[i+1]=height/2-(projected[i+1]-(y0+y1)/2)*scale
    }
    const rgba=new Uint8ClampedArray(width*height*4),depths=new Float32Array(width*height).fill(-Infinity)
    for(let i=0;i<positions.length;i+=9){
      const ax=projected[i],ay=projected[i+1],az=projected[i+2],bx=projected[i+3],by=projected[i+4],bz=projected[i+5],cx=projected[i+6],cy=projected[i+7],cz=projected[i+8]
      const area=edge(ax,ay,bx,by,cx,cy)
      if(area>=-.00001)continue // front-facing triangles in screen coordinates
      const left=Math.max(0,Math.floor(Math.min(ax,bx,cx))),right=Math.min(width-1,Math.ceil(Math.max(ax,bx,cx)))
      const top=Math.max(0,Math.floor(Math.min(ay,by,cy))),bottom=Math.min(height-1,Math.ceil(Math.max(ay,by,cy)))
      const x=positions[i+3]-positions[i],y=positions[i+4]-positions[i+1],z=positions[i+5]-positions[i+2]
      const X=positions[i+6]-positions[i],Y=positions[i+7]-positions[i+1],Z=positions[i+8]-positions[i+2]
      const nx=y*Z-z*Y,ny=z*X-x*Z,nz=x*Y-y*X
      const shade=.62+.38*Math.max(0,(-.35*nx+.5*ny+.79*nz)/Math.max(.000001,Math.hypot(nx,ny,nz)))
      const r=srgb(colors[i]*shade),g=srgb(colors[i+1]*shade),b=srgb(colors[i+2]*shade)
      for(let py=top;py<=bottom;py++)for(let px=left;px<=right;px++){
        const a=edge(bx,by,cx,cy,px+.5,py+.5)/area,beta=edge(cx,cy,ax,ay,px+.5,py+.5)/area,gamma=1-a-beta
        if(a<-.00001||beta<-.00001||gamma<-.00001)continue
        const depth=a*az+beta*bz+gamma*cz,index=py*width+px
        if(depth<=depths[index])continue
        depths[index]=depth;rgba[index*4]=r;rgba[index*4+1]=g;rgba[index*4+2]=b;rgba[index*4+3]=255
      }
    }
    return rgba
  }finally{geometry.dispose()}
}
