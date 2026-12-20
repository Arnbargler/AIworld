// Reusable workout modules. One exclusive, server-reserved activation per
// machine; all contact/approach data transforms with the installed geometry.
import { assembly } from './kit.js'
import { interactionObject } from './interaction-kit.js'
import { part } from '../shapes.js'

const teal=0x398c88, rubber=0x252d32, pad=0x8c4045
function equipment(kind,pose,anchor,approaches,solids,build) {
  const m=assembly()
  build(m)
  for(const [x,z,hx,hz] of solids) m.walls.push({x,z,hx,hz})
  m.interactions.push(interactionObject(kind,kind,[{
    id:'workout',actions:['exercise','standUp'],pose,exercise:kind,
    anchor,facing:[0,0,-1],approaches
  }]))
  for(const p of m.parts) p.interior=true
  return m
}
const sideApproaches=(x,z=0)=>[[-x,0,z],[x,0,z]]
export const exerciseEquipment=Object.freeze({
  treadmill:()=>equipment('treadmill','standing',[0,.2,.12],[[0,0,1.34]],[[0,0,.48,.94]],m=>{
    m.box('steel',.96,.14,1.88,0,.13,0)
    m.box(rubber,.76,.05,1.57,0,.20,.04)
    for(const x of [-.43,.43]) {
      m.box(teal,.085,.84,.095,x,.58,-.65)
      m.box('steel',.085,.09,.8,x,1.04,-.35)
    }
    m.box('steel',.88,.14,.32,0,1.18,-.7)
    m.box(0x537b80,.29,.025,.16,0,1.26,-.69)
  }),
  exerciseBike:()=>equipment('exerciseBike','seated',[0,.82,.15],sideApproaches(.86,.15),[[0,0,.35,.65]],m=>{
    m.box('steel',.7,.10,.12,0,.08,-.54);m.box('steel',.7,.10,.12,0,.08,.54)
    m.box(teal,.12,.13,1.13,0,.18,0)
    m.parts.push(part('pole',teal,.31,.4,.47,0,.38,-.12))
    m.box('steel',.095,.49,.095,0,.55,.15)
    m.box(rubber,.29,.10,.38,0,.77,.15)
    m.box('steel',.09,.85,.10,0,.63,-.46)
    m.box(rubber,.55,.085,.11,0,1.09,-.46)
    m.box(0x537b80,.22,.06,.17,0,1.12,-.54)
    for(const x of [-.21,.21]) m.box(rubber,.16,.06,.21,x,.23,-.05)
  }),
  weightBench:()=>equipment('weightBench','seated',[0,.49,.27],sideApproaches(.68,.27),[[0,0,.30,.69]],m=>{
    m.box('steel',.13,.42,.13,0,.28,.43);m.box('steel',.13,.42,.13,0,.28,-.43)
    for(const z of [-.43,.43]) m.box('steel',.6,.08,.13,0,.08,z)
    m.box(pad,.55,.1,1.38,0,.44,0)
  }),
  squatRack:()=>equipment('squatRack','standing',[0,0,.04],[[0,0,1.1],[-.98,0,.1],[.98,0,.1]],[
    [-.68,-.28,.075,.62],[.68,-.28,.075,.62],[0,-.86,.75,.075]
  ],m=>{
    for(const x of [-.68,.68]) {
      m.box('steel',.15,.11,1.24,x,.09,-.28)
      m.box(teal,.105,2.16,.105,x,1.16,-.72)
      m.box('steel',.12,.095,.63,x,1.15,-.4)
    }
    m.box(teal,1.47,.11,.11,0,2.18,-.72)
    m.box('zinc',1.64,.065,.065,0,1.21,-.43)
    for(const x of [-.78,.78]) m.parts.push({...part('pole',rubber,.32,.12,.32,x,1.21,-.43),tilt:Math.PI/2})
  }),
  exerciseMat:()=>equipment('exerciseMat','standing',[0,.025,0],sideApproaches(.72),[[0,0,.35,.88]],m=>{
    m.box(teal,.7,.025,1.76,0,.075,0)
  })
})
export function dumbbellRack() {
  const m=assembly()
  m.box('steel',.55,.87,1.65,0,.485,0)
  for(const h of [.51,.91]) {
    m.box('zinc',.63,.06,1.75,0,h,0)
    for(const z of [-.62,-.21,.21,.62]) {
      m.box('zinc',.26,.065,.065,0,h+.09,z)
      for(const x of [-.15,.15]) m.box(rubber,.10,.20,.22,x,h+.12,z)
    }
  }
  m.walls.push({x:0,z:0,hx:.33,hz:.88})
  for(const p of m.parts) p.interior=true
  return m
}
