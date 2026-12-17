import {part} from '../shapes.js'

export default {
  size:[1,1], radius:.09, halfLength:1.5,
  parts:[
    ...[-1.5,1.5].map(x=>part('box',0x865735,.16,1.7,.16,x,.42,0)),
    ...[.45,.95].map(y=>part('box',0xb78651,3,.16,.1,0,y,0))
  ]
}
