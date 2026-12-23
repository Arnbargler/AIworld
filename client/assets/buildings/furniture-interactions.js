import { interactionObject } from './interaction-kit.js'

const sit=['sit','standUp'], lie=['lieDown','sleep','getUp']
const use=['use','inspect'], power=['use','inspect','turnOn','turnOff']
const slot=(id,actions,pose,anchor,facing,approaches)=>({id,actions,pose,anchor,facing,approaches})
// Anchor is in the default model's metres. Approach edges resize with the
// model, but the clearance in metres is kept independent of its scale.
const edge=(x,z,dx,dz,clearance=.45)=>({x,z,dx,dz,clearance})
const plus=[0,0,1], minus=[0,0,-1]
const rest=(id,x,y,z,face,approaches)=>slot(id,sit,'seated',[x,y,z],face,approaches)
const stand=(anchor,approaches,actions=use)=>slot('use',actions,'standing',anchor,minus,approaches)
const bedSlot=(height,w,d,actions=lie)=>slot('bed',actions,'lying',[0,height,0],minus,
  [edge(0,d/2,0,1,.39),edge(-w/2,0,-1,0),edge(w/2,0,1,0),edge(-w/2,-d*.27,-1,0),edge(w/2,-d*.27,1,0)])
const doubleBedSlots=(height,w=1.65,d=2.1)=>[-1,1].map((n,i)=>
  slot('bed-'+(i+1),lie,'lying',[n*w*.24,height,0],minus,
    [edge(n*w*.24,d/2,0,1,.39),edge(n*w/2,0,n,0),edge(n*w/2,-d*.27,n,0)]))
const chairSlot=(w,h,d)=>rest('seat',0,h,0,minus,
  [edge(0,-d/2,0,-1),edge(-w/2,0,-1,0),edge(w/2,0,1,0)])
// Keep end-slot identities and add the centre slot only when there is
// at least 70 cm of bench length per person. Use the installed dimensions.
const benchOffsets=length=>length>=2.1?[-1/3,1/3,0]:length>=1.4?[-.25,.25]:[0]
const benchSlots=(w,h,d,face,scale)=>benchOffsets(w*scale).map((n,i)=>rest('seat-'+(i+1),n*w,h,0,face,
  [edge(n*w,face[2]*d/2,0,face[2]),edge(n*w,face[2]*d/2,0,face[2],.7)]))
const backlessSlots=scale=>benchOffsets(2.15*scale).map((n,i)=>rest('seat-'+(i+1),0,.535,n*2.15,[-1,0,0],
  [edge(-.4,n*2.15,-1,0),edge(-.4,n*2.15,-1,0,.7)]))
const workstation=(w,h,d)=>stand([0,h,0],[
  edge(0,d/2,0,1),edge(-w/2,0,-1,0),edge(w/2,0,1,0),edge(0,-d/2,0,-1)])
const counter=(w,d)=>stand([0,1.11,0],[
  ...[0,-w*.32,w*.32].flatMap(x=>[edge(x,d/2+.06,0,1),edge(x,-d/2-.06,0,-1)])])
const mounted=(h,w,d,actions=power)=>stand([0,h,0],[
  edge(0,d/2,0,1,.65),edge(0,-d/2,0,-1,.65),
  edge(-w/2,0,-1,0,.65),edge(w/2,0,1,0,.65),
  edge(-w/2,d/2,0,1,.9),edge(w/2,d/2,0,1,.9),
  edge(0,d/2,0,1,1.1),edge(0,-d/2,0,-1,1.1)],actions)

const definitions={
  desk:[workstation(1.17,.81,.52)],
  pedestalDesk:[workstation(1.77,.791,.85)],
  chair:[chairSlot(.42,.45,.42)],
  officeChair:[chairSlot(.48,.48,.48)],
  bed:[bedSlot(.7925,1.12,2.22)],
  examBed:[bedSlot(.7925,1.12,2.05,['lieDown','getUp'])],
  domesticBed1:[bedSlot(.675,1.05,2.1)],
  domesticBed2:[bedSlot(.525,1.05,2.1)],
  domesticBed3:[bedSlot(.655,1.05,2.1)],
  domesticBed4:[bedSlot(.675,1.05,2.1)],
  domesticDoubleBed1:doubleBedSlots(.675),
  domesticDoubleBed2:doubleBedSlots(.525),
  domesticDoubleBed3:doubleBedSlots(.675),
  medicalCart:[stand([0,1.33,.014],[edge(0,.33,0,1),edge(0,.33,0,1,.7)],power)],
  diningChair:[chairSlot(.55,.48,.56)],
  coffeeTable:[workstation(.70,.43,.50)],
  roundTable:[stand([0,.81,0],[-1,1].flatMap(x=>[-1,1].map(z=>edge(x*.675,z*.675,x,z,.52))))],
  diningBooth:[-1,1].flatMap(x=>[-1,1].map(z=>rest(
    'seat-'+(x<0?'left':'right')+'-'+(z<0?'rear':'front'),x*1.02,.51,z*.35,[-x,0,0],
    [edge(x*1.02,z*.725,0,z),edge(x*1.02,-z*.725,0,-z)]))),
  serviceCounter:[counter(3,.85)],
  receptionCounter:[counter(4.5,.85)],
  computerTerminal:[stand([0,.32,-.035],[
    edge(0,.1975,0,1,.65),edge(0,.1975,0,1,1.1),
    edge(-.27,.1975,-1,1,.7),edge(.27,.1975,1,1,.7)],power)],
  cashRegister:[mounted(.23,.42,.435)],
  rangeHood:[stand([0,.18,.515],[edge(0,.515,0,1),edge(-1.2,.515,0,1),edge(1.2,.515,0,1)],power)],
  cooktop:[stand([0,.035,0],[edge(0,.26,0,1),edge(0,-.26,0,-1,.65)],['cook','inspect','turnOn','turnOff'])],
  refrigerator:[stand([-.53,1.3,.526],[edge(-.53,.526,0,1),edge(0,.526,0,1)],['open','close','inspect'])],
  television:[stand([0,.955,.05],[edge(0,.14,0,1,.6),edge(-.4,.14,0,1,.6),edge(.4,.14,0,1,.6)],power)],
  kitchenBin:[stand([0,.54,0],[edge(0,.17,0,1),edge(0,-.17,0,-1),edge(-.17,0,-1,0),edge(.17,0,1,0)],use)],
  outdoorBin:[stand([0,.71,.23],[edge(0,.245,0,1),edge(-.265,0,-1,0),edge(.265,0,1,0)],use)],
  chalkboard:[stand([0,.58,.14],[edge(0,.14,0,1),edge(-1,.14,0,1),edge(1,.14,0,1)],use)],
  windowCounter:[stand([0,.13,0],[edge(0,.515,0,1),edge(0,-.515,0,-1)])]
}

export function furnitureInteraction(name,dimensions,options) {
  const sx=(options.width??dimensions.width)/dimensions.width
  const sy=(options.height??dimensions.height)/dimensions.height
  const sz=(options.depth??dimensions.depth)/dimensions.depth
  const baseY=options.baseY??0
  const definition=name==='bench'?benchSlots(2.45,.475,.6,plus,sx):
    name==='pew'?benchSlots(2.45,.475,.66,plus,sx):
    name==='waitingBench'?benchSlots(2.4,.46,.6,minus,sx):
    name==='backlessBench'?backlessSlots(sz):definitions[name]
  const slots=definition.map(({anchor:[x,y,z],approaches,...s})=>({
    ...s,actions:[...s.actions],facing:[...s.facing],
    anchor:[x*sx,y*sy+baseY,z*sz],
    ...(s.pose==='lying'?{exit:[approaches[0].x*sx+approaches[0].dx*approaches[0].clearance,0,
      approaches[0].z*sz+approaches[0].dz*approaches[0].clearance]}:{}),
    approaches:approaches.map(p=>[p.x*sx+p.dx*p.clearance,0,p.z*sz+p.dz*p.clearance])
  }))
  const actions=slots.flatMap(s=>s.actions)
  const initialState={}
  if(actions.includes('turnOn')) initialState.powered=false
  if(actions.includes('open')) initialState.open=false
  const object=interactionObject(name,name,slots,initialState)
  if(name==='refrigerator') object.fridgeScale=[sx,sy,sz]
  return object
}
