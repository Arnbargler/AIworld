import {part} from '../shapes.js'

export default {
  size:[.52,.94], radius:0,
  parts:[0xffc335,0xfffcda,0xeb8148,0xffca42,0xfffcee].flatMap((color,i)=>{
    const x = .18*(i-2), z = .28*Math.cos(i*4), h = .44+.16*(i%3)
    return [
      part('blade',0x578632,.09,2*h,.08,x,0,z),
      part('bud',color,.21,.17,.21,x,h,z)
    ]
  })
}
