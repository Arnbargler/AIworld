import {part} from '../shapes.js'

export default {
  size:[.93,1.65], radius:0,
  parts:Array.from({length:7},(_,i)=>{
    const x = .12*(i-3), z = .21*Math.sin(i*4)
    if (i%2) return [part('blade',0x899438,.11,1.24,.11,x,.36,z,.13*(3-i))]
    const h = .67+.17*(i%3)
    return [
      part('pole',0x829040,.034,h+.25,.034,x,(h-.25)/2,z),
      part('pole',0x85502c,.075,.2,.075,x,h,z)
    ]
  }).flat()
}
