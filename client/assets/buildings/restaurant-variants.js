import { part } from '../shapes.js'
import { assembleModules,compilePlan,doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'
import { restaurantSpecs,diningRestaurantTypes,restaurantTables } from './restaurant-specs.js'

function compileRestaurant(type) {
  const {name,X,Z,H,counterZ,style,family,siding,trim,accent,seat}=restaurantSpecs[type]
  const colors={siding,trim,frame:'steel',wood:trim,base:'dark-concrete',
    floor:family?'oak':'sandstone',plaster:'ivory'}
  const window=(center,width)=>({kind:'window',center,width,style:style==='deco'?'deco-bay':style==='diner'?'ribbon':'standard'})
  const plan={width:2*X,depth:2*Z,height:H,colors,
    ...(style==='lodge'?{roof:{rise:1.6,overhang:.4,color:'slate-metal'}}:{}),
    walls:[
      {axis:'x',at:Z,start:-X,end:X,exterior:true,openings:[window(-X*.57,X*.58),{kind:'door',center:0,width:1.8},window(X*.57,X*.58)]},
      {axis:'x',at:-Z,start:-X,end:X,exterior:true},
      ...[-X,X].map(at=>({axis:'z',at,start:-Z,end:Z,exterior:true,openings:[window(Z*.47,Z*.62)]}))
    ]}
  const tables=restaurantTables(type),kitchenZ=-Z+.75
  const fittings=[
    {name:'shell'},
    {name:'awning',z:Z,options:{width:style==='diner'?2*X-.15:style==='cantina'?5.3:4.5,depth:1.15,clearance:3.0,finish:trim,lining:'ivory'}},
    {name:'serviceCounter',id:'service-counter',x:-.9,z:counterZ,options:{width:2*X-3.6,finish:trim}},
    {name:'serviceCounter',id:'kitchen-counter',x:-.75,z:kitchenZ,options:{width:2*X-4,depth:.7,finish:'zinc'}},
    {name:'refrigerator',id:'fridge',x:X-1.15,z:-Z+.73},
    ...[-2,...(family?[2]:[])].map((x,i)=>({name:'cooktop',id:'cooktop-'+(i+1),x,z:kitchenZ,options:{baseY:1.1225}})),
    {name:'rangeHood',id:'hood',x:family?0:-2,z:kitchenZ-.13,options:{baseY:2.67,width:family?5.1:2.6}},
    ...(!family?[{name:'cashRegister',id:'register',x:0,z:counterZ,options:{baseY:1.11}}]:[]),
    ...tables.flatMap(({x,z},i)=>family?[
      {name:'roundTable',id:'table-'+(i+1),x,z,options:{finish:style==='deco'?'oak':'cedar',frame:trim,detail:accent}},
      ...[[0,1.1,0],[1.1,0,1],[0,-1.1,2],[-1.1,0,3]].map(([dx,dz,turn],j)=>
        ({name:'diningChair',id:'table-'+(i+1)+'-chair-'+(j+1),x:x+dx,z:z+dz,turn,options:{finish:seat,frame:trim,detail:accent}}))
    ]:[{name:'diningBooth',id:'booth-'+(i+1),x,z,options:{finish:seat,top:'ivory'}}]),
    ...[-X*.53,X*.53].flatMap(x=>[Z*.49,-Z*.55].map(z=>({name:'ceilingLight',x,z,options:{height:H-.08,width:1.4}})))
  ]
  const model=assembleModules(fittings,{...components,...furniture,shell:compilePlan(plan)})
  model.landing('concrete',2.8,.055,1.3,0,.028,Z+.65)
  if(style!=='lodge') model.solid('slate-metal',2*X+.42,.2,2*Z+.42,0,H+.24,0)
  if(style==='cantina'){
    model.box(trim,2*X+.4,.54,.28,0,H+.23,Z+.13)
    for(let i=-3;i<=3;i++)model.box(accent,1.1,.12,.31,i*1.65,H+.48,Z+.15)
    for(const x of [-X+.36,X-.36]) model.box(trim,.35,3.12,.32,x,1.58,Z+.18)
  } else if(style==='diner'){
    model.box(trim,2*X+.44,.52,.26,0,H+.25,Z+.14)
    for(const y of [H+.04,H+.49])model.box(accent,2*X+.46,.075,.3,0,y,Z+.15)
    for(const x of [-X+.22,X-.22])model.box(accent,.29,3.03,.33,x,1.63,Z+.16)
  } else if(style==='deco'){
    model.box(trim,2*X+.42,.48,.3,0,H+.25,Z+.15)
    for(const x of [-X+.5,-2,2,X-.5]){
      model.box(trim,.34,H+.65,.32,x,(H+.65)/2,Z+.16)
      model.box(accent,.055,H+.38,.035,x,(H+.38)/2,Z+.34)
    }
    model.box(trim,4.4,.75,.52,0,H+.62,Z+.05)
    model.box(accent,3.3,.16,.48,0,H+1.08,Z+.05)
  } else {
    for(const x of [-X+.25,X-.25]){
      model.box(trim,.34,3.85,.34,x,1.95,Z+.14)
      model.box(accent,.56,.18,.45,x,3.65,Z+.16)
    }
    for(const x of [-1.5,1.5]){
      model.box(trim,.22,.55,.22,x,2.95,Z+.31)
      model.parts.push(part('round','warm-light',.28,.35,.28,x,2.71,Z+.35))
    }
  }
  const signY=style==='deco'?H+.62:style==='lodge'?H-.46:H+.23
  model.box(trim,Math.min(2*X-1,name.length*.55+1),.62,.23,0,signY,Z+.33)
  signText(model,name.toUpperCase(),0,signY,Z+.46,.072,1,'ivory')
  return {model,plan,door:doorParts(model.doors[0],colors)}
}
export const restaurantDesigns=Object.fromEntries(diningRestaurantTypes.map(type=>[type,compileRestaurant(type)]))
