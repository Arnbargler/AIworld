import {part} from '../shapes.js'

export default {
  size:[1,1], radius:.17,
  parts:[
    part('pole',0x39494a,.34,1,.34,0,.29,0),
    part('pole',0x465255,.15,4.6,.15,0,2.24,0),
    part('box',0x39494a,1.1,.12,.15,.5,4.47,0),
    part('box',0x344147,.8,.15,.45,1,4.4,0),
    {...part('box','street-light',.69,.09,.37,1,4.29,0),lamp:{kind:'street',aim:[.23,-1,0]}}
  ]
}
