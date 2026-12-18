import { part } from '../shapes.js'

const box = (...args)=>part('box',...args)
const glass = 0x385566
const house = [
  box(0xe1cbab,9,5,7,0,1,0),box(0x654433,1.4,2.5,.2,0,1.25,3.5)
]
const car = [box(0xc14433,1.9,.74,4,0,.58,0),box(glass,1.68,.68,2.32,0,1.21,.2)]
for (const s of [-1,1]) {
  house.push(box(0x9e4835,5.6,.32,8,s*2.45,4.42,0,-s*.37))
  for (const t of [-1,1]) {
    house.push(box(glass,1.8,1.4,.2,s*2.7,1.9,t*3.5))
    car.push(box(0x202933,.32,.66,.68,s*.91,.33,t*1.24))
  }
}

export const housing = {
  house:{size:[1,1],radius:0,parts:house},
  car:{size:[1,1],radius:0,parts:car}
}
