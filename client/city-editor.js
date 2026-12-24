// Local, north-up blueprint editor. It never modifies the active world.
// Only a validated Start simulation request goes to the generation worker.
import { emptyBlueprint,blueprintVersion,compileCity,cityModels,modelGroups,modelLabel,
  cityCapacity,roadPieces,roadSnapTarget,roadSnapNodes,snapBuilding,snapLamp,projectRoad,buildingPolygon,cityPoint,
  validateBuilding,validateLamp,curb,cityBusNetwork } from './city-blueprint.js'
import { busRouteLanes,routePoints,snapBusWaypoint,maxBusWaypoints } from './bus-routes.js'
import { roadStrip } from './assets/road-surface.js'
import { roadWidth } from './settings.js'
import { thumbnailPixels } from './assets/buildings/catalogue-thumbnail.js'

const colors={smallHouses:'#d0ab82',mediumHouses:'#c68f75',smallApartments:'#788eaa',restaurants:'#dbb96c',
  schools:'#92baca',homelessShelters:'#c5a5c8',hospitals:'#dee1d9',fireStations:'#cb786c',
  policeStations:'#7b9ec2',furnitureStores:'#c8ac9c',prisons:'#8e9197',churches:'#dab8a0',
  officeBuildings:'#83afb6',recreation:'#91bd88',busStops:'#559c91'}
const modelColors=new Map(modelGroups.flatMap(g=>g.models.map(m=>[m,colors[g.category]??'#b8aa95'])))
const roadTypes=[['straight','Straight road'],['curve','Curved road'],['turnaround','Turnaround']]
const isRoadTool=tool=>roadTypes.some(([kind])=>kind===tool)
const toolPane=tool=>isRoadTool(tool)?'roads':tool
// Presentation-only categories. Preserve all original generator groups and
// exact model keys; the convenience shop belongs with commerce in the editor.
const catalogueSections=[
  ['residential','Residential',['smallHouses','mediumHouses','smallApartments']],
  ['recreation','Recreational',['recreation']],
  ['services','Public services',['schools','homelessShelters','hospitals','fireStations','policeStations','prisons']],
  ['restaurants','Restaurants',['restaurants']],
  ['commerce','Shops & offices',['furnitureStores','officeBuildings']],
  ['religious','Religious',['churches']],
  ['transport','Transport',['busStops']],
  ['other','Other',[]]
].map(([id,label,categories])=>({id,label,categories,models:[]}))
for(const group of modelGroups)for(const model of group.models){
  const section=catalogueSections.find(s=>model==='convenienceStore'?s.id==='commerce':s.categories.includes(group.category))??catalogueSections.at(-1)
  section.models.push({model,groupLabel:group.label})
}
const hints={select:'Click a road, building or streetlight to select it.',
  straight:'Click the start and end of a road. The cyan marker shows the exact road connection.',
  curve:'Click start, bend control point, then end. Road connections snap; the bend control stays free.',
  turnaround:'Click an access point on a road, then the centre of a 12 m radius turnaround.',
  building:'Choose a building and click the map. Green indicates valid access and clearance.',
  lamp:'Click near a road to place a streetlight on its verge.',
  signal:'Click a highlighted intersection to add or remove traffic lights.',
  busRoute:'Click a bus stop or a lane to start a bus loop; use Finish loop to save.'}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const clone=structuredClone
export function cityEditor() {
  const $=id=>document.getElementById(id),dialog=$('city-editor'),canvas=$('city-canvas'),ctx=canvas.getContext('2d')
  const setup=$('city-setup'),workspace=$('city-workspace'),status=$('city-status')
  let source,preview,scene,terrainImage,blueprint=emptyBlueprint(),undo=[],redo=[],selected=null
  let busDraft=null
  let tool='select',roadKind='straight',model=modelGroups[0].models[0],points=[],operation=null,hover=null,lastPane
  let host=false,connection,revision=0,busy=false,jobBusy=false,request=null,sequence=0
  let zoom=1,cx=0,cz=0,w=1,h=1,pixelRatio=1,frame=0,drag=null,dirty=false
  const newId=()=> 'd'+Date.now().toString(36)+'-'+(++sequence).toString(36)
  const note=(message,error=false)=>{status.textContent=message;status.dataset.error=String(error)}
  const selectedObject=()=>selected&&blueprint[selected.key].find(o=>o.id===selected.id)
  function controls() {
    const ready=!!preview,has=!!selectedObject()
    $('city-save').disabled=!ready||busy
    $('city-start').disabled=!ready||busy||!host||jobBusy
    $('city-prepare').disabled=busy||!host||jobBusy
    $('city-load').disabled=busy||!host||jobBusy
    $('city-width').disabled=busy
    $('city-delete').disabled=!has||busy
    $('city-move').disabled=$('city-duplicate').disabled=!has||busy||['busRoutes','trafficSignals'].includes(selected?.key)
    $('city-rotate').disabled=['busRoutes','trafficSignals'].includes(selected?.key)||tool==='busRoute'||tool==='signal'
    $('city-bus-finish').disabled=busy||tool!=='busRoute'||!points.length||!busDraft
    $('city-undo').disabled=!undo.length||busy
    $('city-redo').disabled=!redo.length||busy
    $('city-new-area').disabled=busy
    const object=selectedObject(),pane=operation&&object?selected.key==='roads'?'roads':selected.key==='buildings'?'building':'lamp':toolPane(tool)
    $('city-catalogue-title').textContent={select:'Selection',roads:'Road catalogue',building:'Building catalogue',lamp:'Streetlight catalogue',busRoute:'Bus routes',signal:'Traffic lights'}[pane]
    for(const [id,kind] of [['city-select-options','select'],['city-road-options','roads'],['city-building-options','building'],['city-lamp-options','lamp'],['city-bus-options','busRoute'],['city-signal-options','signal']])$(id).hidden=pane!==kind
    $('city-rotation-row').hidden=!!operation||!['building','lamp'].includes(tool)
    if(pane!==lastPane){$('city-catalogue').scrollTop=0;lastPane=pane}
    for(const b of dialog.querySelectorAll('[data-city-tool]'))b.setAttribute('aria-pressed',String(b.dataset.cityTool===toolPane(tool)))
    for(const b of $('city-road-models').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.roadKind===(operation&&selected?.key==='roads'?object?.kind:tool)))
    for(const b of $('city-models').querySelectorAll('button')){
      const active=tool==='building'&&b.dataset.model===model||operation&&selected?.key==='buildings'&&b.dataset.model===object?.model
      b.classList.toggle('selected',!!active);b.setAttribute('aria-pressed',String(!!active))
    }
    for(const b of $('city-lamp-models').querySelectorAll('button'))b.setAttribute('aria-pressed',String(tool==='lamp'||!!(operation&&selected?.key==='lamps')))
    if(!thumbnailObserver&&pane==='building'&&dialog.open&&preview)for(const thumb of thumbnails.values())paintThumbnail(thumb)

    $('city-selection').textContent=object?selected.key==='buildings'?modelLabel(object.model)+' · '+Math.round(object.x)+', '+Math.round(object.z)+' m':
      selected.key==='trafficSignals'?'Traffic lights · '+Math.round(object.x)+', '+Math.round(object.z)+' m':selected.key==='busRoutes'?'Bus route '+(blueprint.busRoutes.indexOf(object)+1):selected.key==='lamps'?'Streetlight · '+Math.round(object.x)+', '+Math.round(object.z)+' m':'Road · '+object.kind:'Nothing selected'
    $('city-tool-tip').textContent=operation?(operation.duplicate?'Click to place a copy.':'Click the new location.') :
      points.length?tool==='busRoute'?'Add another waypoint or finish the loop.':tool==='curve'&&points.length===1?'Click the curve control point.':'Click the end point.':hints[tool]
    const stats=cityCapacity(blueprint)
    const pairs=[['Buildings',blueprint.buildings.length],['Roads',blueprint.roads.length],['Road length',Math.round((scene?.roads??[]).reduce((n,r)=>n+r.length,0))+' m'],['Streetlights',blueprint.lamps.length],
      ['Bus routes',blueprint.busRoutes?.length??0],['Signalized junctions',blueprint.trafficSignals?.length??0],['Bed places',stats.beds],['Jobs (all shifts)',stats.jobs],['Student places',stats.students],['Hospital beds',stats.hospitalBeds],['Shelter beds',stats.shelterBeds],['Requested residents',source?.config?.population??0]]
    const dl=$('city-totals')
    dl.replaceChildren(...pairs.flatMap(([label,value])=>{
      const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;return [dt,dd]
    }))
    if(pane==='busRoute'){
      const list=$('city-bus-routes')
      list.replaceChildren()
      for(const [i,r] of (scene?.busRoutes??[]).entries()){
        const button=document.createElement('button');button.type='button'
        button.textContent='Route '+(i+1)+' · '+r.stops.length+' stops · '+Math.round(r.length)+' m'
        button.setAttribute('aria-pressed',String(selected?.id===r.id))
        button.onclick=()=>{points=[];busDraft=null;selected={key:'busRoutes',id:r.id};controls();scheduleDraw()}
        list.append(button)
      }
    }
    $('city-editor-seed').textContent=source?source.seed+' · '+(preview?Math.round(preview.pad.hx*2)+' × '+Math.round(preview.pad.hz*2)+' m · '+preview.pad.y.toFixed(1)+' m elevation':'Manual city area'):''
  }
  const thumbnails=new Map()
  function paintThumbnail(canvas){
    if(canvas.dataset.drawn)return
    try{
      const c=canvas.getContext('2d'),image=c.createImageData(canvas.width,canvas.height)
      image.data.set(thumbnailPixels(canvas.dataset.model,canvas.width,canvas.height))
      c.putImageData(image,0,0);canvas.dataset.drawn='true'
    }catch(error){
      // The readable model label and selection remain usable if a preview fails.
      canvas.hidden=true;canvas.dataset.drawn='failed'
      console.warn('Catalogue thumbnail unavailable:',canvas.dataset.model,error)
    }
  }
  // Only visible cards are rasterized; cache the tiny 2D canvases across
  // searches and editor sessions. No work during normal simulation.
  const thumbnailObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting&&dialog.open&&!workspace.hidden){
      thumbnailObserver.unobserve(entry.target);paintThumbnail(entry.target)
    }
  }):null
  const openSections=new Set(['residential'])
  function tile(label,thumb,onClick) {
    const button=document.createElement('button');button.type='button';button.className='city-palette-card'
    button.title=label;button.setAttribute('aria-label',label)
    const name=document.createElement('span');name.textContent=label
    button.append(thumb,name);button.onclick=onClick
    return button
  }
  function renderCatalogue() {
    const query=$('city-search').value.toLowerCase().trim(),list=$('city-models')
    thumbnailObserver?.disconnect()
    list.replaceChildren()
    for(const section of catalogueSections){
      const models=section.models.filter(({model:m,groupLabel})=>[modelLabel(m),section.label,groupLabel].some(v=>v.toLowerCase().includes(query)))
      if(!models.length)continue
      const details=document.createElement('details'),summary=document.createElement('summary'),grid=document.createElement('div')
      details.dataset.category=section.id;details.open=!!query||openSections.has(section.id)
      summary.textContent=section.label;grid.className='city-card-grid'
      details.append(summary,grid);list.append(details)
      details.ontoggle=()=>{if(!query){if(details.open)openSections.add(section.id);else openSections.delete(section.id)}}
      let group
      for(const {model:m,groupLabel} of models){
        if(section.id==='residential'&&group!==groupLabel){
          const heading=document.createElement('h3');heading.textContent=groupLabel;grid.append(heading);group=groupLabel
        }
        let thumb=thumbnails.get(m)
        if(!thumb){
          thumb=document.createElement('canvas');thumb.width=176;thumb.height=112
          thumb.dataset.model=m;thumb.setAttribute('aria-hidden','true');thumbnails.set(m,thumb)
        }
        const button=tile(modelLabel(m),thumb,()=>{model=m;setTool('building');canvas.focus()})
        button.dataset.model=m;button.style.borderLeft='3px solid '+modelColors.get(m)
        grid.append(button)
        if(!thumb.dataset.drawn&&thumbnailObserver)thumbnailObserver.observe(thumb)
      }
    }
    controls()
  }
  function roadThumbnail(kind) {
    const thumb=document.createElement('canvas');thumb.width=176;thumb.height=112;thumb.setAttribute('aria-hidden','true')
    const c=thumb.getContext('2d')
    const coords={straight:[[-22,0],[22,0]],curve:[[-20,12],[17,12],[17,-14]],turnaround:[[-27,0],[9,0]]}[kind]
    const roads=roadPieces({id:'tile',kind,points:coords.map(([x,z])=>({x,z}))})
    const corners=roads.flatMap(r=>roadStrip(r,2*curb))
    const x0=Math.min(...corners.map(p=>p[0])),x1=Math.max(...corners.map(p=>p[0])),z0=Math.min(...corners.map(p=>p[1])),z1=Math.max(...corners.map(p=>p[1]))
    const size=Math.min(158/(x1-x0),94/(z1-z0))
    c.translate(88,56);c.scale(size,size);c.translate(-(x0+x1)/2,-(z0+z1)/2)
    for(const [width,fill] of [[curb*2,'#bcbcaf'],[roadWidth,'#4d5559']]){
      c.beginPath()
      for(const r of roads){roadStrip(r,width).forEach(([x,z],i)=>i?c.lineTo(x,z):c.moveTo(x,z));c.closePath()}
      c.fillStyle=fill;c.fill()
    }
    c.strokeStyle='#deb562';c.lineWidth=.18;c.setLineDash([2,3])
    for(const r of roads){
      const x=Math.cos(r.angle)*r.length/2,z=Math.sin(r.angle)*r.length/2
      c.beginPath();c.moveTo(r.x-x,r.z-z);c.lineTo(r.x+x,r.z+z);c.stroke()
    }
    return thumb
  }
  function renderToolCards(){
    for(const [kind,label] of roadTypes){
      const button=tile(label,roadThumbnail(kind),()=>{setTool(kind);canvas.focus()})
      button.dataset.roadKind=kind;$('city-road-models').append(button)
    }
    const thumb=document.createElement('canvas');thumb.width=176;thumb.height=112;thumb.setAttribute('aria-hidden','true')
    // Plan symbol matching the map's manually placed lamp rather than an
    // unrelated photograph or another WebGL preview.
    const c=thumb.getContext('2d');c.strokeStyle='#354748';c.lineWidth=6;c.beginPath();c.moveTo(65,74);c.lineTo(112,46);c.stroke()
    c.beginPath();c.arc(65,74,8,0,Math.PI*2);c.fillStyle='#f0d67e';c.fill();c.stroke()
    c.beginPath();c.arc(112,46,13,0,Math.PI*2);c.fillStyle='#fff2a7';c.fill()
    $('city-lamp-models').append(tile('Streetlight',thumb,()=>{setTool('lamp');canvas.focus()}))
  }
  function fit() {
    if(!preview)return
    cx=preview.pad.x;cz=preview.pad.z
    zoom=Math.max(.25,Math.min(w/(preview.pad.hx*2+60),h/(preview.pad.hz*2+60)))
    scheduleDraw()
  }
  function resize() {
    const rect=canvas.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    w=rect.width;h=rect.height;pixelRatio=Math.min(2,devicePixelRatio||1)
    canvas.width=Math.round(w*pixelRatio);canvas.height=Math.round(h*pixelRatio)
    scheduleDraw()
  }
  function terrainRaster(data) {
    const img=document.createElement('canvas');img.width=img.height=data.size
    const c=img.getContext('2d'),pixels=c.createImageData(data.size,data.size)
    data.colors.forEach((color,i)=>{
      const rgba=color===0?[42,87,114]:color===1?[52,116,137]:[82+color*3,119+color*2,75+color*3]
      pixels.data.set([...rgba,255],i*4)
    })
    c.putImageData(pixels,0,0)
    return img
  }
  function polygon(poly,fill,stroke,line=1/zoom) {
    ctx.beginPath()
    poly.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z))
    ctx.closePath()
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}
  }
  function line(a,b,color,thickness) {
    ctx.beginPath();ctx.moveTo(a.x,a.z);ctx.lineTo(b.x,b.z);ctx.lineWidth=thickness;ctx.strokeStyle=color;ctx.stroke()
  }
  function roadDraw(roads,accent,joins=[]) {
    // Fill the entire layer in one path to avoid hairline antialias seams
    // between adjacent road strips and corner wedges.
    for(const [width,color,key] of [[2*curb,'#bcbcaf','outer'],[roadWidth,'#4d5559','asphalt']]){
      ctx.beginPath()
      for(const poly of [...roads.map(r=>roadStrip(r,width)),...joins.map(j=>j[key])]){
        poly.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z));ctx.closePath()
      }
      ctx.fillStyle=accent??color;ctx.fill()
    }
  }
  function buildingDraw(site,paths,accent,outline) {
    for(const p of paths??[])polygon(roadStrip(p,p.width),p.surface==='asphalt'?'#707776':'#d2cbbc')
    const d=cityModels[site.model],facade=d.baseFront??d.front
    const lot=buildingPolygon(site)
    const rect=(left,right,back,front)=>[[left,back],[right,back],[right,front],[left,front]]
      .map(([u,v])=>{const p=cityPoint(site,u,v);return [p.x,p.z]})
    const poly=d.homeParking?rect(-d.halfWidth,d.halfWidth,-d.back,facade):lot
    if(d.homeParking) {
      polygon(lot,null,outline??'#526e50',.9/zoom)
      const {x,z,width,length}=d.homeParking
      polygon(rect(x-width/2,x+width/2,z-length/2,z+length/2),'#707776')
    }
    polygon(poly,accent??modelColors.get(site.model)??'#baa98e',outline??'#263c36',1.2/zoom)
    const a=cityPoint(site,-d.halfWidth,facade-.35),b=cityPoint(site,d.halfWidth,facade-.35)
    line(a,b,'#f4e7cf',1.4/zoom)
    const entry=cityPoint(site,d.entryX??0,d.doorZ??d.front)
    const end=cityPoint(site,d.entryX??0,(d.doorZ??d.front)+1.7)
    line(entry,end,'#f4fff0',1.7/zoom)
    if(d.halfWidth*2*zoom>=56){
      ctx.font=(11/zoom)+'px system-ui'
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#13262b'
      const name=modelLabel(site.model)
      ctx.save();ctx.beginPath();poly.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z));ctx.closePath();ctx.clip()
      ctx.fillText(name,site.x,site.z,Math.max(4,d.halfWidth*1.8));ctx.restore()
    }
  }
  function lampDraw(lamp,accent) {
    const length=2.6,dir={x:Math.cos(lamp.angle),z:-Math.sin(lamp.angle)}
    line(lamp,{x:lamp.x+dir.x*length,z:lamp.z+dir.z*length},accent??'#fff2a7',1.4/zoom)
    ctx.beginPath();ctx.arc(lamp.x,lamp.z,Math.max(.45,3/zoom),0,2*Math.PI)
    ctx.fillStyle=accent??'#ffdd71';ctx.fill();ctx.strokeStyle='#20302d';ctx.lineWidth=1/zoom;ctx.stroke()
  }
  function screenPoint(event) {
    const rect=canvas.getBoundingClientRect()
    return {x:cx+(event.clientX-rect.left-w/2)/zoom,z:cz+(event.clientY-rect.top-h/2)/zoom}
  }
  function gridPoint(p) {
    return $('city-grid').checked?{x:Math.round(p.x/2)*2,z:Math.round(p.z/2)*2}:p
  }
  const angle=()=>Number($('city-angle').value||0)*Math.PI/180
  function snappingRoads(){
    if(operation)return selected?.key==='roads'
    return isRoadTool(tool)&&!(tool==='curve'&&points.length===1)&&!(tool==='turnaround'&&points.length===1)
  }
  function connectionTarget(p){
    if(!p||!scene||!$('city-road-snap').checked||!snappingRoads())return null
    // Screen-space magnet, capped in world metres at a distant zoom. Snap
    // the raw pointer first so 2 m grid rounding can't move the connection.
    const radius=Math.max(.5,Math.min(16,18/zoom))
    return roadSnapTarget(p,scene.roads,radius,operation&&!operation.duplicate?selected?.id:undefined)
  }
  function roadPoint(p) {
    return connectionTarget(p)?.point??gridPoint(p)
  }
  const snapLabels={end:'Road end',junction:'Junction',centre:'Street centre'}
  function drawConnections(target) {
    if(!$('city-road-snap').checked||!snappingRoads())return
    for(const node of roadSnapNodes(scene.roads,operation&&!operation.duplicate?selected?.id:undefined)){
      ctx.beginPath();ctx.arc(node.point.x,node.point.z,3/zoom,0,2*Math.PI)
      ctx.fillStyle=node.kind==='junction'?'#b9fff2':'#d6e6d9';ctx.fill()
      ctx.lineWidth=1/zoom;ctx.strokeStyle='#263c42';ctx.stroke()
    }
    if(!target)return
    const p=target.point,r=8/zoom
    line(hover,p,'#8df9ff',1.4/zoom)
    ctx.beginPath();ctx.arc(p.x,p.z,r,0,2*Math.PI);ctx.lineWidth=3/zoom;ctx.strokeStyle='#16383f';ctx.stroke()
    ctx.lineWidth=1.7/zoom;ctx.strokeStyle='#8df9ff';ctx.stroke()
    line({x:p.x-r-3/zoom,z:p.z},{x:p.x+r+3/zoom,z:p.z},'#8df9ff',1.4/zoom)
    line({x:p.x,z:p.z-r-3/zoom},{x:p.x,z:p.z+r+3/zoom},'#8df9ff',1.4/zoom)
  }
  function busTarget(p){
    if(!preview||!scene||!p)return null
    const {net,stops,docks}=cityBusNetwork(scene,preview.pad)
    const stop=stops.find(b=>localInside(p,b))
    if(stop)return docks.find(d=>d.stop===stop.id)??null
    return snapBusWaypoint(net,p,Math.min(9,Math.max(3,18/zoom)))
  }
  function busLine(path,color){
    if(!path?.length)return
    ctx.beginPath();path.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z))
    ctx.strokeStyle=color;ctx.lineWidth=3/zoom;ctx.stroke()
    // A route's direction matters: the boarding door is on the curb side.
    let next=0
    for(let i=1;i<path.length;i++){
      const [ax,az]=path[i-1],[bx,bz]=path[i],length=Math.hypot(bx-ax,bz-az)
      if(length<.001)continue
      while(next<=length){
        const dx=(bx-ax)/length,dz=(bz-az)/length,x=ax+dx*next,z=az+dz*next,r=5/zoom
        ctx.beginPath();ctx.moveTo(x-dx*r-dz*r,z-dz*r+dx*r);ctx.lineTo(x+dx*r,z+dz*r)
        ctx.lineTo(x-dx*r+dz*r,z-dz*r-dx*r);ctx.stroke()
        next+=Math.max(12,30/zoom)
      }
      next-=length
    }
  }
  function draftBusRoute(){
    try{
      const {net}=cityBusNetwork(scene,preview.pad),lanes=busRouteLanes(net,{points})
      busDraft=routePoints(net,{lanes})
    }catch{busDraft=null}
  }
  function finishBusRoute(){
    if(!busDraft||!points.length||busy)return
    const next=clone(blueprint),id=newId()
    next.busRoutes??=[];next.busRoutes.push({id,points:points.map(({x,z})=>({x,z}))})
    if(apply(next,{key:'busRoutes',id})){points=[];busDraft=null;controls();scheduleDraw()}
  }
  function ghostAt(p) {
    if(!scene||!p)return null
    const object=selectedObject()
    if(operation&&object) {
      const q=gridPoint(p),copy={...object}
      if(selected.key==='roads') {
        const anchor=object.points[0],target=roadPoint(p),dx=target.x-anchor.x,dz=target.z-anchor.z
        copy.points=object.points.map(p=>({x:p.x+dx,z:p.z+dz}))
      } else if(selected.key==='buildings') {
        const candidate=$('city-autoface').checked?snapBuilding(object.model,q,scene.roads):{x:q.x,z:q.z,yaw:object.yaw}
        if(!candidate)return null
        Object.assign(copy,candidate)
      } else Object.assign(copy,snapLamp(q,scene.roads)??{x:q.x,z:q.z})
      return {key:selected.key,item:copy}
    }
    if(tool==='building') {
      const q=gridPoint(p),b=$('city-autoface').checked?snapBuilding(model,q,scene.roads):{model,x:q.x,z:q.z,yaw:0}
      if(!b)return null
      b.yaw+=angle()
      return {key:'buildings',item:{id:'preview',...b}}
    }
    if(tool==='lamp') {
      const q=gridPoint(p),lamp=snapLamp(q,scene.roads)??{x:q.x,z:q.z,angle:0}
      lamp.angle+=angle()
      return {key:'lamps',item:{id:'preview',...lamp}}
    }
    if(isRoadTool(tool)&&points.length===(tool==='curve'?2:1))return {
      key:'roads',item:{id:'preview',kind:tool,points:[...points,roadPoint(p)]}}
    return null
  }
  function ghostDraw(ghost) {
    if(!ghost)return
    let valid=true,paths
    const ignore=operation&&!operation.duplicate?selected?.id:null
    if(ghost.key==='buildings'){
      try{paths=validateBuilding(ghost.item,scene,preview.pad,ignore).paths}catch{valid=false}
      buildingDraw(ghost.item,paths,valid?'#a2e6ad':'#eaa19c',valid?'#e2ffe3':'#ff504c')
    }else if(ghost.key==='lamps') {
      try{validateLamp(ghost.item,{...scene,lamps:scene.lamps.filter(l=>l.id!==ignore)},preview.pad)}catch{valid=false}
      lampDraw(ghost.item,valid?'#91ffbc':'#ff736d')
    }else {
      try{
        const segments=roadPieces(ghost.item)
        const pad=preview.pad
        valid=segments.every(r=>roadStrip(r,2*curb).every(([x,z])=>Math.abs(x-pad.x)<pad.hx&&Math.abs(z-pad.z)<pad.hz))
        roadDraw(segments,valid?'#7dcbb1a8':'#fa746ba8')
      }catch {const ps=ghost.item.points;for(let i=1;i<ps.length;i++)line(ps[i-1],ps[i],'#fa746b',2/zoom)}
    }
  }
  function scheduleDraw() {
    if(frame)return
    frame=requestAnimationFrame(()=>{frame=0;draw()})
  }
  function draw() {
    if(!preview||!scene||!dialog.open)return
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0)
    ctx.fillStyle='#2e505f';ctx.fillRect(0,0,w,h)
    ctx.save();ctx.translate(w/2,h/2);ctx.scale(zoom,zoom);ctx.translate(-cx,-cz)
    ctx.imageSmoothingEnabled=false;ctx.drawImage(terrainImage,-500,-500,1000,1000)
    const {x,z,hx,hz}=preview.pad
    ctx.fillStyle='#89a76c';ctx.fillRect(x-hx,z-hz,hx*2,hz*2)
    const spacing=zoom>=4?2:10
    ctx.beginPath()
    for(let gx=Math.ceil((x-hx)/spacing)*spacing;gx<=x+hx;gx+=spacing){ctx.moveTo(gx,z-hz);ctx.lineTo(gx,z+hz)}
    for(let gz=Math.ceil((z-hz)/spacing)*spacing;gz<=z+hz;gz+=spacing){ctx.moveTo(x-hx,gz);ctx.lineTo(x+hx,gz)}
    ctx.lineWidth=.5/zoom;ctx.strokeStyle='#dce7bc45';ctx.stroke()
    ctx.strokeStyle='#daf5ae';ctx.lineWidth=1.5/zoom;ctx.setLineDash([7/zoom,5/zoom]);ctx.strokeRect(x-hx,z-hz,hx*2,hz*2);ctx.setLineDash([])
    // Draw access first, then pavement, then buildings. The actual running
    // city is rendered with the existing Three.js mesh batching system.
    for(const b of scene.buildings)for(const p of b.paths)polygon(roadStrip(p,p.width),p.surface==='asphalt'?'#707776':'#d2cbbc')
    roadDraw(scene.roads,undefined,scene.roadJoins)
    for(const r of scene.roads){
      const c=Math.cos(r.angle),s=Math.sin(r.angle),d=r.length/2
      ctx.setLineDash([2,3])
      line({x:r.x-c*d,z:r.z-s*d},{x:r.x+c*d,z:r.z+s*d},'#deb562',Math.max(.12,.65/zoom))
    }
    ctx.setLineDash([])
    const object=selectedObject()
    if(object&&selected.key==='roads')for(const r of scene.roads.filter(r=>r.street===object.id||r.street===object.id+'-access'))polygon(roadStrip(r,2*curb),null,'#d0ffff',2/zoom)
    for(const b of scene.buildings)buildingDraw(b.site,[],null,selected?.id===b.site.id?'#dbffff':null)
    for(const l of scene.lamps)lampDraw(l,selected?.id===l.id?'#d0ffff':null)
    if(tool==='signal')for(const n of scene.signalCandidates??[]){
      ctx.beginPath();ctx.arc(n.x,n.z,6/zoom,0,Math.PI*2);ctx.strokeStyle='#8de4ff';ctx.lineWidth=1.5/zoom;ctx.stroke()
    }
    for(const n of scene.trafficSignals??[]){
      const r=5/zoom
      ctx.fillStyle=selected?.id===n.id?'#ffff9c':'#242b30';ctx.fillRect(n.x-r,n.z-1.7*r,2*r,3.4*r)
      for(const [i,color] of ['#ff5252','#ffdc55','#62ff90'].entries()){
        ctx.beginPath();ctx.arc(n.x,n.z+(i-1)*r,r*.38,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()
      }
    }
    for(const route of scene.busRoutes??[])busLine(route.points,selected?.id===route.id?'#ffff8a':'#5efade')
    if(tool==='busRoute'){
      if(busDraft)busLine(busDraft,'#f8d974')
      const target=busTarget(hover)
      for(const p of [...points,...(target?[target]:[])]){
        ctx.beginPath();ctx.arc(p.x,p.z,4/zoom,0,Math.PI*2);ctx.fillStyle='#fff4a1';ctx.fill()
      }
    }
    if(points.length&&tool!=='busRoute'){
      const ps=[...points,...(hover?[roadPoint(hover)]:[])]
      for(let i=1;i<ps.length;i++)line(ps[i-1],ps[i],'#d7f4cb',1.4/zoom)
      for(const p of points){ctx.beginPath();ctx.arc(p.x,p.z,3.5/zoom,0,Math.PI*2);ctx.fillStyle='#f2ffdb';ctx.fill()}
    }
    ghostDraw(ghostAt(hover))
    const target=connectionTarget(hover)
    drawConnections(target)
    ctx.restore()
    const step=zoom>=5?10:zoom>=1.5?25:50
    ctx.strokeStyle='#f1f7ed';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(w-18-step*zoom,h-22);ctx.lineTo(w-18,h-22);ctx.stroke()
    ctx.font='12px system-ui';ctx.textAlign='right';ctx.fillStyle='#f1f7ed';ctx.fillText(step+' m',w-18,h-29)
    ctx.textAlign='center';ctx.fillText('N ↑',w-25,20)
    const cursor=target?.point??hover
    $('city-map-info').textContent=(target?snapLabels[target.kind]+' · snapped · ':'')+(cursor?'X '+cursor.x.toFixed(1)+' · Z '+cursor.z.toFixed(1)+' · ':'')+zoom.toFixed(2)+' px/m'
    $('city-map-info').dataset.snapped=String(!!target)
  }
  function cancelOperation() {
    points=[];busDraft=null;operation=null;hover=null;controls();scheduleDraw()
  }
  // First cancel an unfinished road/move without undoing a committed edit.
  // A further right-click, or a click during building/light placement,
  // exits the placement tool; another click in Select deselects the object.
  function cancelEditing(){
    if(points.length||operation){cancelOperation();note('Operation cancelled.');return true}
    if(tool!=='select'){setTool('select');note('Placement cancelled.');return true}
    if(selected){selected=null;controls();scheduleDraw();note('Selection cleared.');return true}
    return false
  }
  function setTool(value) {
    if(value==='roads')value=roadKind
    if(isRoadTool(value))roadKind=value
    tool=value;points=[];busDraft=null;operation=null;hover=null
    if(value!=='select')selected=null
    if(value==='building'||value==='lamp')$('city-angle').value=0
    note(hints[value]);controls();scheduleDraw()
  }
  function apply(next,selection=selected) {
    try {
      const compiled=compileCity(next,preview.pad)
      undo.push(blueprint);if(undo.length>120)undo.shift()
      redo=[];blueprint=next;scene=compiled;selected=selection;dirty=true
      if(selected&&!selectedObject())selected=null
      note('Layout updated.');controls();scheduleDraw();return true
    }catch(error){note(error.message,true);return false}
  }
  function history(from,to) {
    if(!from.length)return
    to.push(blueprint);blueprint=from.pop();scene=compileCity(blueprint,preview.pad)
    selected=null;points=[];busDraft=null;operation=null;dirty=true;note('Layout updated.');controls();scheduleDraw()
  }
  function localInside(p,site) {
    const c=Math.cos(site.yaw),s=Math.sin(site.yaw),dx=p.x-site.x,dz=p.z-site.z,d=cityModels[site.model]
    const x=dx*c-dz*s,z=dx*s+dz*c
    return Math.abs(x)<=d.halfWidth&&z<=d.front&&z>=-d.back
  }
  function selectAt(p) {
    const lamp=blueprint.lamps.find(l=>distance(l,p)<Math.max(1,7/zoom))
    const building=blueprint.buildings.find(b=>localInside(p,b))
    const road=projectRoad(p,scene.roads)
    const signal=(blueprint.trafficSignals??[]).find(n=>distance(n,p)<Math.max(1,9/zoom))
    if(signal)selected={key:'trafficSignals',id:signal.id}
    else if(lamp)selected={key:'lamps',id:lamp.id}
    else if(building)selected={key:'buildings',id:building.id}
    else if(road&&road.distance<=curb+1/zoom) {
      const id=road.road.street
      const object=blueprint.roads.find(r=>r.id===id||r.id+'-access'===id)
      selected=object?{key:'roads',id:object.id}:null
    }else selected=null
    controls();scheduleDraw()
  }
  function place(p) {
    if(!preview||busy)return
    if(tool==='select'&&!operation){selectAt(p);return}
    if(tool==='signal'){
      const n=(scene.signalCandidates??[]).filter(n=>distance(n,p)<=Math.min(12,Math.max(3,18/zoom))).sort((a,b)=>distance(a,p)-distance(b,p))[0]
      if(!n){note('Choose a marked T or four-way intersection.',true);return}
      const next=clone(blueprint);next.trafficSignals??=[]
      const existing=next.trafficSignals.find(s=>distance(s,n)<.01)
      if(existing){next.trafficSignals=next.trafficSignals.filter(s=>s!==existing);apply(next,null)}
      else{const id=newId();next.trafficSignals.push({id,x:n.x,z:n.z});apply(next,{key:'trafficSignals',id})}
      return
    }
    if(tool==='busRoute'){
      const target=busTarget(p)
      if(!target){note('Choose a bus-safe lane or a reachable bus stop.',true);return}
      if(points.length>=maxBusWaypoints){note('Too many route waypoints.',true);return}
      if(points.length&&distance(points.at(-1),target)<.05)return
      selected=null
      points.push({x:target.x,z:target.z})
      draftBusRoute();controls();scheduleDraw()
      note(busDraft?'Loop preview ready. Add waypoints or finish.':'Those waypoints do not connect into a bus-safe loop.',!busDraft)
      return
    }
    if(!operation&&isRoadTool(tool)&&points.length<(tool==='curve'?2:1)) {
      const q=roadPoint(p)
      if(points.length&&distance(points.at(-1),q)<2){note('Points are too close together.',true);return}
      points.push(q);controls();scheduleDraw();return
    }
    const ghost=ghostAt(p)
    if(!ghost){note('Draw a nearby road first, or adjust placement.',true);return}
    const {key,item}=ghost,next=clone(blueprint)
    const moving=operation&&!operation.duplicate,created={...item,id:moving?selected.id:newId()}
    if(moving)next[key]=next[key].map(o=>o.id===created.id?created:o)
    else next[key].push(created)
    if(apply(next,{key,id:created.id})){
      points=[];operation=null
      if(moving||tool==='select'){tool='select';hover=null}
      controls();scheduleDraw()
    }
  }
  function rotate() {
    const object=selectedObject()
    if(tool==='busRoute'||['busRoutes','trafficSignals'].includes(selected?.key))return
    if(tool!=='select'||!object) {
      $('city-angle').value=(Number($('city-angle').value||0)+90)%360;scheduleDraw();return
    }
    const next=clone(blueprint),item=next[selected.key].find(o=>o.id===selected.id)
    if(selected.key==='buildings')item.yaw=(item.yaw+Math.PI/2)%(2*Math.PI)
    else if(selected.key==='lamps')item.angle=(item.angle+Math.PI/2)%(2*Math.PI)
    else {
      const center=item.points.reduce((p,q)=>({x:p.x+q.x/item.points.length,z:p.z+q.z/item.points.length}),{x:0,z:0})
      item.points=item.points.map(p=>({x:center.x-(p.z-center.z),z:center.z+p.x-center.x}))
    }
    apply(next)
  }
  function remove() {
    if(!selectedObject())return
    const next=clone(blueprint);next[selected.key]=next[selected.key].filter(o=>o.id!==selected.id)
    apply(next,null)
  }
  function beginMove(duplicate) {
    if(!selectedObject()||['busRoutes','trafficSignals'].includes(selected.key))return
    tool='select';points=[];operation={duplicate};note(duplicate?'Click where to place the duplicate.':'Click the new location.');controls();scheduleDraw();canvas.focus()
  }
  function clearArea() {
    busDraft=null;preview=null;scene=null;terrainImage=null;blueprint=emptyBlueprint();undo=[];redo=[];selected=null;points=[];operation=null;tool='select';dirty=false
    setup.hidden=false;workspace.hidden=true;controls()
  }
  async function sendDesign(path,data,signal) {
    const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:connection,revision,...data}),signal})
    const result=await response.json()
    if(!response.ok)throw new Error(result.error??'City request failed.')
    return result
  }
  async function prepare(nextSource,width,loaded=emptyBlueprint()) {
    if(busy||!host)return
    busy=true;const controller=new AbortController();request=controller
    note('Colossus is preparing the terrain…');controls()
    try{
      const data=await sendDesign('/design-preview',{...nextSource,width},controller.signal)
      loaded={...loaded,busRoutes:loaded.busRoutes??[],trafficSignals:loaded.trafficSignals??[]}
      const compiled=compileCity(loaded,data.pad)
      if(request!==controller||!dialog.open)return
      source=nextSource;preview=data;scene=compiled;terrainImage=terrainRaster(data);blueprint=loaded;selected=null;points=[];operation=null;tool='select';undo=[];redo=[];dirty=false
      $('city-width').value=width;$('city-width-value').value=width+' m'
      setup.hidden=true;workspace.hidden=false
      resize();fit();note(loaded.roads.length||loaded.buildings.length?'Loaded design. Continue editing or start simulation.':'Development area ready. Draw your first road.')
    }catch(error){if(error.name!=='AbortError')note(error.message,true)}
    finally{if(request===controller){busy=false;request=null;controls();scheduleDraw()}}
  }
  async function start() {
    if(!preview||busy||!host)return
    if(revision&& !confirm('Replace the running island for everyone? Save your design first if you want a reusable blueprint.'))return
    busy=true;const controller=new AbortController();request=controller;controls()
    note('Submitting your blueprint to Colossus…')
    try{
      await sendDesign('/design-start',{...source,width:preview.width,blueprint},controller.signal)
      if(request!==controller)return
      // Retain the in-memory draft if the generation worker rejects it.
      dialog.close()
    }catch(error){if(error.name!=='AbortError')note(error.message,true)}
    finally{if(request===controller){busy=false;request=null;controls()}}
  }
  function save() {
    if(!preview)return
    const file={version:blueprintVersion,...source,width:preview.width,blueprint}
    const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}))
    const a=document.createElement('a');a.href=url;a.download='AIworld-'+source.seed.replace(/[^a-zA-Z0-9_-]/g,'_')+'-city.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000);dirty=false;note('Blueprint download created.')
  }
  async function load(file) {
    if(!file)return
    if(file.size>1024*1024){note('Design file exceeds 1 MiB.',true);return}
    try {
      const data=JSON.parse(await file.text())
      if(data.version!==blueprintVersion||typeof data.seed!=='string'||!data.config||!data.blueprint)throw new Error('Unsupported or invalid city blueprint file.')
      if(dirty&&!confirm('Replace this unsaved design with the selected file?'))return
      await prepare({seed:data.seed,config:data.config},data.width,data.blueprint)
    }catch(error){note(error.message,true)}
  }
  $('city-prepare').onclick=()=>prepare(source,Number($('city-width').value))
  $('city-width').oninput=()=>{$('city-width-value').value=$('city-width').value+' m'}
  $('city-close').onclick=()=>dialog.close()
  $('city-save').onclick=save
  $('city-start').onclick=start
  $('city-load').onclick=()=>$('city-file').click()
  $('city-file').onchange=event=>{const file=event.target.files[0];event.target.value='';return load(file)}
  $('city-new-area').onclick=()=>{if(!dirty||confirm('Discard this unsaved blueprint and prepare a new area?')){clearArea();note('Choose a development area width.')}}
  $('city-fit').onclick=fit
  $('city-bus-finish').onclick=finishBusRoute
  $('city-move').onclick=()=>beginMove(false)
  $('city-duplicate').onclick=()=>beginMove(true)
  $('city-delete').onclick=remove
  $('city-rotate').onclick=rotate
  $('city-undo').onclick=()=>history(undo,redo)
  $('city-redo').onclick=()=>history(redo,undo)
  $('city-search').oninput=renderCatalogue
  $('city-grid').onchange=$('city-road-snap').onchange=$('city-autoface').onchange=$('city-angle').oninput=scheduleDraw
  for(const b of dialog.querySelectorAll('[data-city-tool]'))b.onclick=()=>{setTool(b.dataset.cityTool);canvas.focus()}
  canvas.oncontextmenu=event=>event.preventDefault()
  canvas.onpointerdown=event=>{
    if(!preview||busy||drag)return
    canvas.focus()
    if(event.button===1||event.button===2||event.button===0&&event.shiftKey){
      drag={x:event.clientX,y:event.clientY,cx,cz,id:event.pointerId,button:event.button,moved:false}
      canvas.setPointerCapture(event.pointerId);event.preventDefault()
      if(event.button!==2)canvas.style.cursor='grabbing'
    }else if(event.button===0)place(screenPoint(event))
  }
  const panThreshold=5 // screen pixels; an ordinary right-click isn't a drag
  function pan(event){
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y
    if(!drag.moved&&drag.button===2&&Math.hypot(dx,dy)<panThreshold)return
    drag.moved=true;cx=drag.cx-dx/zoom;cz=drag.cz-dy/zoom;hover=null
    canvas.style.cursor='grabbing'
  }
  canvas.onpointermove=event=>{
    if(!preview)return
    if(drag){if(event.pointerId!==drag.id)return;pan(event)}
    else hover=screenPoint(event)
    scheduleDraw()
  }
  canvas.onpointerleave=()=>{if(!drag){hover=null;scheduleDraw()}}
  canvas.onpointerup=event=>{
    if(!drag||event.pointerId!==drag.id)return
    // Capture normally delivers a final move, but use release coordinates
    // too so a fast drag cannot be mistaken for a cancellation.
    pan(event)
    const cancel=drag.button===2&&!drag.moved
    drag=null;canvas.style.cursor='crosshair'
    if(cancel)cancelEditing()
    scheduleDraw()
  }
  canvas.onpointercancel=canvas.onlostpointercapture=event=>{
    if(drag&&event.pointerId===drag.id){drag=null;canvas.style.cursor='crosshair';scheduleDraw()}
  }
  canvas.addEventListener('wheel',event=>{
    if(!preview)return
    event.preventDefault()
    const p=screenPoint(event),next=Math.max(.15,Math.min(24,zoom*Math.exp(-event.deltaY*.0015)))
    cx=p.x-(p.x-cx)*zoom/next;cz=p.z-(p.z-cz)*zoom/next;zoom=next;hover=screenPoint(event);scheduleDraw()
  },{passive:false})
  dialog.addEventListener('keydown',event=>{
    if(event.code==='Escape'){if(preview&&!busy&&cancelEditing())event.preventDefault();return}
    if(['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName)||!preview)return
    if(event.ctrlKey&&event.code==='KeyZ'){event.preventDefault();history(event.shiftKey?redo:undo,event.shiftKey?undo:redo)}
    else if(event.ctrlKey&&event.code==='KeyY'){event.preventDefault();history(redo,undo)}
    else if(event.code==='Delete'){event.preventDefault();remove()}
    else if(event.code==='KeyR'){event.preventDefault();rotate()}
  })
  dialog.addEventListener('cancel',event=>{if(preview&&!busy&&cancelEditing())event.preventDefault()})
  dialog.addEventListener('close',()=>{request?.abort();request=null;busy=false;drag=null;canvas.style.cursor='crosshair';cancelOperation()})
  new ResizeObserver(resize).observe(canvas)
  renderToolCards();renderCatalogue()
  return {
    open(nextSource) {
      if(!host)return
      if(preview&&(JSON.stringify(source)===JSON.stringify(nextSource)||confirm('Resume your previous city design with its original terrain settings?'))) {
        dialog.showModal();resize();fit();note('Resumed your existing draft.');controls();return
      }
      if(dirty&&!confirm('Discard the unsaved current city design?'))return
      source=nextSource;clearArea();dialog.showModal();note('Choose a development area width, or load a saved design.');controls()
    },
    sync(state) {
      const changed=host&&!state.host||connection!==undefined&&(connection!==state.id||revision!==state.revision)
      const refresh=changed||host!==state.host||jobBusy!==(state.job?.state==='building')
      host=state.host;connection=state.id;revision=state.revision;jobBusy=state.job?.state==='building'
      if(changed&&dialog.open)dialog.close()
      if(dialog.open&&refresh)controls()
    },
    offline(){host=false;if(dialog.open)dialog.close()},
    enter(){if(dialog.open)dialog.close()}
  }
}
