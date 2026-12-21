import { assembleModules,compilePlan,doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { signText } from './restaurant-kit.js'

const window=(center,width=1.5)=>({kind:'window',center,width,style:'double-hung'})
const passage=center=>({kind:'passage',center,width:1.7})
export const homelessShelterPlan={
  width:20,depth:17,height:3.4,
  colors:{siding:0xdccab0,trim:0xf3e1c5,base:'dark-concrete',frame:'steel',wood:0x28564e,floor:'sandstone',plaster:'ivory'},
  walls:[
    {axis:'x',at:8.5,start:-10,end:10,exterior:true,openings:[window(-7),window(-4),{kind:'door',center:0,width:1.8},window(4),window(7)]},
    {axis:'x',at:-8.5,start:-10,end:10,exterior:true,openings:[window(-6.5),window(6.5)]},
    ...[-10,10].map(at=>({axis:'z',at,start:-8.5,end:8.5,exterior:true,openings:[-6.5,-3.2,.1,4.9].map(z=>window(z))})),
    {axis:'x',at:2.3,start:-10,end:10,openings:[passage(-6),passage(0),passage(6)]},
    ...[-2.2,2.2].map(at=>({axis:'z',at,start:-8.5,end:2.3})),
    {axis:'x',at:-3.5,start:-2.2,end:2.2,openings:[passage(0)]}
  ]
}
const beds=[-1,1].flatMap(s=>Array.from({length:6},(_,i)=>[
  {name:'domesticBed3',id:'dorm-'+s+'-outer-'+i,x:s*8.55,z:-7+i*1.65,turn:s<0?1:3},
  {name:'domesticBed3',id:'dorm-'+s+'-inner-'+i,x:s*3.45,z:-7+i*1.65,turn:s<0?3:1}
]).flat())
export const homelessShelter=assembleModules([
  {name:'shell'},...beds,
  ...[-1,1].flatMap(s=>[
    {name:'bench',x:s*7.9,z:6.9,turn:s<0?1:3},
    {name:'roundTable',x:s*5,z:5.6},
    {name:'diningChair',x:s*5,z:4.55,turn:2},
    {name:'diningChair',x:s*5,z:6.65},
    ...[-6,-1,5.5].map(z=>({name:'ceilingLight',x:s*6,z,options:{height:3.28,width:1.6}}))
  ]),
  ...[-6,0,5].map(z=>({name:'ceilingLight',z,options:{height:3.28,width:1.3}}))
],{...components,...furniture,shell:compilePlan(homelessShelterPlan)})
// Simple sanitary fixtures: solid floor footprints and private shower bays.
function fixture(color,w,h,d,x,y,z) {
  homelessShelter.box(color,w,h,d,x,y,z)
  homelessShelter.parts.at(-1).interior=true
}
function solid(x,z,w,d) {homelessShelter.walls.push({x,z,hx:w/2,hz:d/2})}
for(const s of [-1,1]) {
  const x=s*1.48
  fixture('porcelain',1.1,.12,1.2,x,.12,-7.65)
  fixture('zinc',.07,1.9,.07,x,1.1,-8.18)
  fixture('brushed-steel',.24,.05,.24,x,2,-7.93)
  fixture(0xa4c2c0,.08,1.85,1.2,s*.91,1.1,-7.65)
  solid(x,-7.65,1.1,1.2)
  fixture('porcelain',.48,.45,.69,x,.28,-5.45)
  fixture('porcelain',.48,.77,.24,x,.45,-5.77)
  solid(x,-5.45,.55,.78)
  fixture('porcelain',.67,.18,.48,x,.88,-.9)
  fixture('zinc',.06,.24,.06,x,1.05,-1.07)
  solid(x,-.9,.67,.48)
}
// Art Deco vertical reeds, stepped central crown and a warm stone cornice.
homelessShelter.box('slate-metal',20.44,.17,17.44,0,3.62,0)
homelessShelter.box(0xe9d9bf,20.5,.38,.42,0,3.65,8.5)
for(const x of [-9.7,-5.5,-2.65,2.65,5.5,9.7]) {
  homelessShelter.box(0xc6ae8e,.32,3.68,.28,x,1.86,8.64)
  homelessShelter.box(0xf3e1c5,.13,3.8,.13,x,1.91,8.83)
}
for(const [w,h,y] of [[7,.4,3.88],[5.8,.37,4.25],[4.5,.32,4.595]])
  homelessShelter.box(0xe9d9bf,w,h,.48,0,y,8.48)
homelessShelter.box(0x28564e,4.8,.58,.2,0,3.36,8.75)
signText(homelessShelter,'SHELTER',0,3.38,8.87,.08)
for(const x of [-1.8,1.8]) {
  homelessShelter.box(0x886739,.24,.62,.15,x,2.1,8.68)
  homelessShelter.box('warm-light',.14,.49,.14,x,2.1,8.79)
}
homelessShelter.box('concrete',5,.12,.85,0,0,8.925)
export const homelessShelterDoor=doorParts(homelessShelter.doors[0],homelessShelterPlan.colors)
