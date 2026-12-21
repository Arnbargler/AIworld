import { assembleModules,compilePlan,doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { schoolPlan,classrooms,studentDesk } from './school.js'
import { signText } from './restaurant-kit.js'

export const highSchoolPlan={...schoolPlan,colors:{...schoolPlan.colors,siding:'red-brick',trim:'limestone',wood:'slate-metal',frame:'steel'},
  walls:schoolPlan.walls.map(w=>({...w,openings:w.openings?.flatMap(o=>o.kind==='window'?
    [-1,1].map(d=>({kind:'window',center:o.center+d*o.width*.26,width:o.width*.42,style:'double-hung'})):[o])}))}

export const highSchool=assembleModules([
  {name:'shell'},...classrooms,
  {name:'receptionCounter',id:'reception',x:4.3,z:4.35,options:{width:2.8,finish:'oak'}},
  {name:'computerTerminal',x:4.3,y:1.11,z:4.35,turn:2},
  {name:'bench',x:-5.4,z:5.65,turn:2}
],{...components,...furniture,shell:compilePlan(highSchoolPlan),studentDesk})
for(const x of [-4.65,4.65]) highSchool.add(furniture.chalkboard({baseY:1.325}),x,-6.32,0,x<0?'board-left':'board-right')
highSchool.box('slate-metal',18.5,.2,13.5,0,3.66,0)
highSchool.box('red-brick',18.3,.65,.3,0,3.91,6.5)
highSchool.box('limestone',18.5,.13,.48,0,4.3,6.5)
highSchool.box('limestone',4.8,.77,.35,0,3.72,6.74)
signText(highSchool,'HIGH SCHOOL',0,3.76,6.93,.068)
for(const x of [-2.35,2.35]) {
  highSchool.box('red-brick',.45,3.38,.35,x,1.7,6.62)
  highSchool.box('limestone',.65,.22,.55,x,3.37,6.64)
}
highSchool.box('concrete',4.8,.12,1.05,0,0,7.025)
export const highSchoolDoor=doorParts(highSchool.doors[0],highSchoolPlan.colors)
