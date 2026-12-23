import { part } from '../shapes.js'
import { assembleModules,compilePlan,doorParts } from './kit.js'
import { components } from './components.js'
import { furniture } from './furniture.js'
import { churchParking as parking } from './church-specs.js'

const X=7.5,Z=9,H=4.6,stone='limestone',trim=0xeee1c8,roof=0x934d43,bronze=0xb18548
const window=(center,width=1.05)=>({kind:'window',center,width,style:'church-window'})
export const churchPlan={
  width:X*2,depth:Z*2,height:H,
  colors:{siding:stone,trim,base:'dark-concrete',frame:'steel',wood:'cedar',floor:'sandstone',plaster:'ivory'},
  walls:[
    {axis:'x',at:Z,start:-X,end:X,exterior:true,openings:[window(-4.8),{kind:'door',center:0,width:1.9},window(4.8)]},
    {axis:'x',at:-Z,start:-X,end:X,exterior:true,openings:[window(-3.8),window(0,1.5),window(3.8)]},
    ...[-X,X].map(at=>({axis:'z',at,start:-Z,end:Z,exterior:true,openings:[-6.2,-2.1,2.1,6.2].map(z=>window(z))})),
    {axis:'x',at:-6.65,start:-X,end:-4.8,openings:[{kind:'passage',center:-6.05,width:1.2}]},
    {axis:'z',at:-4.8,start:-Z,end:-6.65}
  ]
}
export const church=assembleModules([
  {name:'shell'},
  ...[-3.5,-1.45,.6,2.65,4.7].flatMap((z,row)=>[-3,3].map((x,i)=>({name:'pew',id:'pew-'+(row+1)+'-'+(i+1),x,z,turn:2,options:{width:2.45}}))),
  ...[-4.9,4.9].flatMap(x=>[-5.5,0,5.5].map(z=>({name:'ceilingLight',x,z,options:{height:H-.07,width:1.2}}))),
  {name:'pedestalDesk',id:'altar',x:0,z:-7.1,options:{width:2.5,depth:.85,finish:'ivory',frame:'oak'}}
],{shell:compilePlan(churchPlan),...components,...furniture})

// Stone pilasters and faceted arch surrounds; colored panes are actual
// glazing in the shared window batch, not extra floating curtains.
const windowPanes=church.panes.splice(0)
for(const p of windowPanes) {
  const [x,y,z]=p.position,[w,h,d]=p.scale,alongX=w>d
  const length=alongX?w:d, bottom=y-h/2
  for(let i=0;i<3;i++) for(let j=0;j<3;j++){
    const offset=(i-1)*length/3, height=bottom+(j+.5)*h/3
    const color=[0x476aa6,0xd9a34a,0x8a4963,0x658a78,0xdec16e][(i+j+(i===1?1:0))%5]
    church.panes.push(part('box',color,alongX?length/3-.015:.02,h/3-.015,alongX?.02:length/3-.015,
      x+(alongX?offset:0),height,z+(alongX?0:offset)))
  }
  const side=Math.sign(alongX?z:x), r=length/2+.11
  for(let i=0;i<9;i++){
    const a=(i+.5)*Math.PI/9, t=r*Math.cos(a), yy=y+h/2+r*Math.sin(a)
    const block=part('box',trim,2*r*Math.sin(Math.PI/18)+.025,.18,.32,
      x+(alongX?t:side*.06),yy,z+(alongX?side*.06:t),a-Math.PI/2)
    if(!alongX)block.yaw=Math.PI/2
    church.parts.push(block)
  }
}
// Main longitudinal roof, separately from the floor/ceiling slab.
const rise=2.8,run=X+.3,pitch=Math.atan2(rise,X)
for(const s of [-1,1]){
  church.parts.push(part('gable',stone,X*2,rise,.23,0,H,s*Z))
  church.box(roof,run/Math.cos(pitch),.21,Z*2+.6,s*run/2,H+rise-run*Math.tan(pitch)/2+.11,0,-s*pitch)
  for(const z of [-6.6,-2.3,2.3,6.6])church.box(trim,.36,3.8,.45,s*(X+.08),1.9,z)
}
church.box(roof,.2,.18,Z*2+.6,0,H+rise+.2,0)
// The bell tower rises from the nave roof, leaving the entrance and nave
// entirely walkable. Four piers frame one visible bronze bell.
const tz=7.65,tw=4.1
church.solid(stone,tw,4.0,3.9,0,H+2,tz)
for(const x of [-1.75,1.75])for(const z of [tz-1.65,tz+1.65])
  church.box(stone,.56,3.0,.56,x,10.1,z)
for(const y of [8.75,11.6])church.box(trim,4.35,.23,4.15,0,y,tz)
church.box('cedar',3.2,.2,.24,0,11.28,tz)
church.parts.push(part('round',bronze,.48,.22,.48,0,11.12,tz),
  part('pole',bronze,1.45,1.18,1.45,0,10.42,tz),
  part('round',bronze,1.68,.17,1.68,0,9.79,tz),
  part('round',0x5b4433,.18,.34,.18,0,9.6,tz))
for(const s of [-1,1])for(let i=0;i<9;i++){
  const a=(i+.5)*Math.PI/9,t=1.4*Math.cos(a),y=10.16+1.4*Math.sin(a)
  church.parts.push(part('box',trim,.51,.18,.32,t,y,tz+s*1.74,a-Math.PI/2),
    {...part('box',trim,.51,.18,.32,s*1.86,y,tz-t,a-Math.PI/2),yaw:Math.PI/2})
}
church.parts.push(part('pyramid',roof,4.55,2.15,4.4,0,12.8,tz))
church.box(bronze,.16,1.55,.16,0,14.73,tz)
church.box(bronze,.9,.16,.16,0,14.98,tz)
// Bring the tower down to the front portal visually without blocking the
// front entrance; the lower pilasters share its facade.
for(const s of [-1,1]){
  church.box(stone,.55,H,.48,s*1.83,H/2,Z+.16)
  church.walls.push({x:s*1.83,z:Z+.16,hx:.275,hz:.24})
  church.box(trim,.64,.13,.58,s*1.83,3.85,Z+.16)
  church.box('steel',.19,.42,.12,s*1.42,2.2,Z+.16)
  church.box('warm-light',.14,.32,.075,s*1.42,2.2,Z+.24)
  church.parts.at(-1).lamp={kind:'porch',aim:[0,-1,.45]}
}
church.box(stone,3.6,.94,.38,0,H-.47,Z+.13)
church.box(trim,.16,.56,.075,0,4.15,Z+.36)
church.box(trim,.44,.16,.075,0,4.22,Z+.36)
// Arched stone portal, wall-mounted cross over the altar.
for(const s of [-1,1])church.box(trim,.23,2.55,.23,s*1.06,1.29,Z+.13)
for(let i=0;i<11;i++){
  const a=(i+.5)*Math.PI/11
  church.parts.push(part('box',trim,.34,.22,.30,1.1*Math.cos(a),2.58+1.1*Math.sin(a),Z+.13,a-Math.PI/2))
}
church.box('cedar',.17,1.45,.12,0,3.32,-8.84)
church.box('cedar',.86,.13,.12,0,3.57,-8.84)
for(const p of church.parts.slice(-2))p.interior=true
// Three bays on either side of the uninterrupted pedestrian approach.
for(const s of [-1,1]){
  church.landing('asphalt',parking.width,.06,parking.depth,s*parking.offset,0,parking.centerZ)
  for(let i=0;i<=parking.perSide;i++)church.paint('ivory',.075,.009,parking.depth-.2,
    s*(parking.walkWidth/2+i*parking.bayWidth),.04,parking.centerZ)
  church.paint('ivory',parking.width,.009,.075,s*parking.offset,.04,parking.start+.12)
}
church.landing('paving',14.1,.06,parking.start-parking.walkStart,0,0,(parking.start+parking.walkStart)/2)
church.landing('paving',parking.walkWidth,.06,parking.depth,0,0,parking.centerZ)
export const churchDoor=doorParts(church.doors[0],churchPlan.colors)
