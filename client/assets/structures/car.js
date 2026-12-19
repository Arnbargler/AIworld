import { part } from '../shapes.js'

const box = (...args)=>part('box',...args)
const glass = 0x385566
const car = [box(0xc14433,1.9,.74,4,0,.58,0),box(glass,1.68,.68,2.32,0,1.21,.2)]
for (const s of [-1,1]) {
  for (const t of [-1,1]) car.push(box(0x202933,.32,.66,.68,s*.91,.33,t*1.24))
}

export default {size:[1,1],radius:0,parts:car}
