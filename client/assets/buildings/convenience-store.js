import { assembleModules,compilePlan,sliderParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { stockShelf,drinkCooler } from './retail-kit.js'
import { signText } from './restaurant-kit.js'
import { restaurantSpecs } from './restaurant-specs.js'

const {X,Z,H}=restaurantSpecs.convenienceStore
const cream=0xf5e6c8,teal=0x278f91,coral=0xd96049,dark=0x28454c
const window=(center,width)=>({kind:'window',center,width,style:'deco-lobby'})
const plan={width:2*X,depth:2*Z,height:H,colors:{
  siding:cream,trim:teal,frame:dark,wood:dark,base:'dark-concrete',floor:'sandstone',plaster:'ivory'
},walls:[
  {axis:'x',at:Z,start:-X,end:X,exterior:true,openings:[window(-4,4.4),{kind:'sliding',center:0,width:1.9},window(4,4.4)]},
  {axis:'x',at:-Z,start:-X,end:X,exterior:true},
  ...[-X,X].map(at=>({axis:'z',at,start:-Z,end:Z,exterior:true,openings:[window(2.1,2.8)]}))
]}
const model=assembleModules([
  {name:'shell'},
  ...[-4,-1,2].map((x,i)=>({name:'stockShelf',id:'shelf-'+(i+1),x,z:-.6,turn:1})),
  ...[-5.75,-3.85,-1.95,-.05,1.85,3.75,5.65].map((x,i)=>({name:'drinkCooler',id:'cooler-'+(i+1),x,z:-3.88})),
  {name:'serviceCounter',id:'checkout',x:4.85,z:2.45,options:{width:2.6,finish:teal}},
  {name:'cashRegister',id:'register',x:4.85,z:2.45,options:{baseY:1.11}},
  ...[-4.6,0,4.6].flatMap(x=>[-2.45,2.3].map(z=>({name:'ceilingLight',x,z,options:{height:H-.07,width:1.65,light:'cool-light'}})))
],{shell:compilePlan(plan),...components,...furniture,stockShelf,drinkCooler})

// Streamline Moderne: stepped cream crown and three continuous wraparound
// bands, with chamfered corner segments to keep the rounded fascia low-poly.
model.solid(dark,14.35,.18,9.35,0,H+.23,0)
for(const [w,h,y] of [[6.0,.62,H+.32],[4.6,.43,H+.78],[3.35,.24,H+1.1]])
  model.box(cream,w,h,.52,0,y,Z+.08)
model.box(teal,3.5,.09,.58,0,H+1.24,Z+.08)
model.box(dark,3.55,.60,.12,0,H+.35,Z+.38)
signText(model,'24/7',0,H+.35,Z+.46,.078,1,'ivory')
const fascia=[[-7.32,-4.4],[-7.32,4.36],[-7.06,4.88],[-6.58,5.21],[6.58,5.21],[7.06,4.88],[7.32,4.36],[7.32,-4.4]]
for(const [color,y,h] of [[teal,2.96,.24],[cream,3.12,.09],[coral,3.22,.12],[teal,3.39,.22]]) {
  // Fill the canopy over the entrance, but keep the faceted fascia separate.
  model.box(color,13.12,h,.61,0,y,4.785)
  for(const s of [-1,1])model.box(color,.23,h,8.76,s*7.085,y,-.02)
  for(let i=1;i<fascia.length;i++){
    const [x,z]=fascia[i-1],[u,v]=fascia[i]
    model.box(color,Math.hypot(u-x,v-z)+.04,h,.24,(x+u)/2,y,(z+v)/2)
    model.parts.at(-1).yaw=Math.atan2(z-v,u-x)
  }
}
for(const s of [-1,1]){
  model.box(cream,.35,2.7,.32,s*1.45,1.41,Z+.13)
  model.box(coral,.09,2.52,.055,s*1.45,1.41,Z+.31)
  model.box(dark,.32,.14,.65,s*1.65,2.81,Z+.45)
  model.box('warm-light',.26,.065,.52,s*1.65,2.72,Z+.45)
  model.parts.at(-1).lamp={kind:'porch',aim:[0,-1,.35]}
  model.walls.push({x:s*1.45,z:Z+.13,hx:.175,hz:.16})
}

// Four marked car bays split by a straight pedestrian approach. Surface
// heights keep the paint above the pavement; both remain safe for landing.
for(const s of [-1,1]){
  model.landing(0x51585b,5.1,.06,5.4,s*3.65,0,8.7)
  for(const x of [1.15,3.65,6.15])model.paint('ivory',.085,.009,5.1,s*x,.04,8.65)
  model.paint('ivory',5.1,.009,.085,s*3.65,.04,6.1)
}
model.landing(0xbfbdb3,14.1,.07,1.5,0,0,5.25)
model.landing(0xbfbdb3,2.2,.07,5.4,0,0,8.7)

// Independent twin-faced roadside sign. Its offset pole stands outside
// the four bays and the entry walk, with physical and aircraft bounds.
const px=-6.85,pz=10.45,sx=-5.45,sy=7.55
model.box('dark-concrete',.75,.35,.75,px,.175,pz)
model.box(teal,.24,7.2,.24,px,3.95,pz)
model.box(dark,3.6,1.38,.38,sx,sy,pz)
for(const s of [-1,1]){
  model.box(teal,3.45,1.23,.055,sx,sy,pz+s*.215)
  model.box(coral,3.45,.14,.06,sx,sy-.52,pz+s*.25)
  signText(model,'24/7',sx,sy+.055,pz+s*.27,.12,s,'ivory')
  model.box(dark,.37,.14,.28,sx,sy-.88,pz+s*.69)
  model.box('warm-light',.3,.045,.22,sx,sy-.8,pz+s*.69)
  model.parts.at(-1).lamp={kind:'sign',aim:[0,1,-s*.31]}
}
model.walls.push({x:px,z:pz,hx:.375,hz:.375})
export const convenienceStore={model,plan,door:sliderParts(model.doors[0],dark)}
