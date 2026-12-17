import {part} from '../shapes.js'

export default {
  size:[.4,.88], radius:0,
  parts:Array.from({length:9},(_,i)=>part('blade',i%2?0x6d912e:0x98af40,
    .16,1-.12*(i%3),.14,.13*(i-4),.23,.36*Math.sin(i*4),.13*(4-i)))
}
