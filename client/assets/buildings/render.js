import { addLivingFixtures,syncLivingFixtures } from './living-fixtures.js'
import { smallHouseKeys } from './small-house-specs.js'
import { mediumHouseKeys } from './medium-house-specs.js'
import { apartmentVariantTypes } from './apartment-specs.js'
import { lowRiseDesigns } from './low-rise-designs.js'
import { lowRiseSites } from './low-rise-sites.js'
import { part } from '../shapes.js'
import { rollupParts,sliderParts, barredDoorParts } from './kit.js'
import { hasCurtains,initialCurtainMask,initialCurtainColors,curtainSiteId,curtainWords,curtainColorWords } from './curtains.js'
import { buildingMaterial } from './surface.js'
import { buildingGeometryLod } from './geometry-lod.js'
import { buildingComponentBatches } from './component-batching.js'
import { mixedBuildingBatches } from './mixed-batching.js'
import { gpuBufferWrites } from '../../gpu-buffer-writes.js'
import { buildingInteriorVisibility } from './interior-visibility.js'
import { interiorPlan,shellParts } from './interior-plan.js'
import { spatialBuildingBatches } from './spatial.js'
import { homeBeds,homeBedModule } from './residential-beds.js'
import { buildingSwitch, buildingCircuit, porchCircuit } from './light-switch.js'
import { prison, prisonLift, gateLeaf, checkpointDoor } from './prison.js'
import * as T from 'three'
import { model } from '../models.js'
import { bungalow, bungalowPlan, entry, frontDoor } from './bungalow.js'
import { apartmentModel, slab, apartmentDoors, apartmentUnitsFor, apartmentCircuit, apartmentUnitIndex, unitDoor, core, rise, halfWidth, halfDepth } from './apartments.js'
import { localPoint, siteAt, siteBlocked, doorId, doorElevation, inside, storey,siteInteractions,amenityModule,furnitureId,setFurnitureChoice } from '../../buildings.js'
import { occluder,doorOccluder } from '../../light-occlusion.js'
import { emitters, placeEmitters } from '../../night-lighting.js'

// Shared instanced batches per design; curtains reuse the glazing geometry.
// A door's instance index
// stays local to the batch while its network ID is unique across designs.
function addDesign(root,sites,name,design,hinges,leaves,lighting,lift=0) {
  const type=sites[0].type??'bungalow'
  const sw=buildingSwitch(type), aptUnits=apartmentUnitsFor(type), apartments=!!aptUnits, alwaysOn=apartments||['hospital','policeStation','fireStation','gym','church','homelessShelter'].includes(type)
  const porch=!!porchCircuit(sites[0])
  function batch(label,parts,count=sites.length,switched=false,unitCircuits=false,porchCircuits=false,curtains=false) {
    const geometry = model(label,0,parts)
    const material = geometry.attributes.surface ? buildingMaterial(lighting.level,label==='windows'&&!lowRiseDesigns[type]?.plan.outdoor,switched,alwaysOn,unitCircuits,porchCircuits,curtains,curtains?'open':'both')
      : new T.MeshStandardMaterial({flatShading:true,vertexColors:true})
    const mesh = new T.InstancedMesh(geometry,material,count)
    mesh.name = label
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  const parts=shellParts(design,type).map(p=>porch&&p.lamp?.kind==='porch'?{...p,circuitUnit:1}:p)
  const shell = batch(name,parts,sites.length,!!sw||apartments,apartments,porch)
  const plan=lighting.plans?.[type]
  lighting.sources.push({source:shell,parts,sites:sites.slice().sort((a,b)=>a.id-b.id),plan:plan?.partCount===parts.length?plan:interiorPlan(parts,type)})
  const glass = design.panes.length ? batch('windows',design.panes,sites.length,!!sw||apartments,apartments,false,hasCurtains(type)) : null
  if(glass&&hasCurtains(type)) {
    const indices=new Float32Array(glass.geometry.attributes.position.count)
    glass.geometry.userData.partRanges.forEach(([start,count],index)=>indices.fill(index,start,start+count))
    glass.geometry.setAttribute('curtainIndex',new T.BufferAttribute(indices,1))
    const mask=new T.InstancedBufferAttribute(new Float32Array(sites.length*curtainWords),curtainWords)
    glass.geometry.setAttribute('curtainMask',mask)
    const colors=new T.InstancedBufferAttribute(new Float32Array(sites.length*curtainColorWords),curtainColorWords)
    glass.geometry.setAttribute('curtainColors',colors)
    for(const site of sites) {
      mask.array.set(initialCurtainMask(lighting.seed,site,design.panes),site.id*curtainWords)
      colors.array.set(initialCurtainColors(lighting.seed,site),site.id*curtainColorWords)
      lighting.curtains.set(curtainSiteId(site),{mask,index:site.id})
    }
  }
  if (apartments) {
    // Ten unit bits fit exactly in a Float32 attribute; keep the shell and
    // glazing in shared instanced batches.
    const power=new T.InstancedBufferAttribute(new Float32Array(sites.length).fill(2**aptUnits.length-1),1)
    shell.geometry.setAttribute('circuitMask',power)
    glass.geometry.setAttribute('circuitMask',power)
    lighting.circuits.push({sites,power,unitMask:true,aptUnits})
  } else if (sw) {
    const power=new T.InstancedBufferAttribute(new Float32Array(sites.length).fill(1),1)
    shell.geometry.setAttribute('circuitPower',power)
    glass.geometry.setAttribute('circuitPower',power)
    lighting.circuits.push({sites,power})
    if(porch) {
      const porchPower=new T.InstancedBufferAttribute(new Float32Array(sites.length).fill(1),1)
      shell.geometry.setAttribute('porchPower',porchPower)
      lighting.circuits.push({sites,power:porchPower,porch:true})
    }
  }
  if(glass) {
    glass.castShadow = false
    Object.assign(glass.material,{transparent:true,opacity:type==='church'?.78:type==='officeBuilding1'?.42:.28,depthWrite:false})
    if(hasCurtains(type)) {
      // Both passes share the original position/instance/state buffers.
      // Only closed panes write depth, and only open ones use ordinary glass.
      // This preserves 95% curtain opacity while correctly hiding a label
      // behind a curtain, without covering a label in front of one.
      const material=buildingMaterial(lighting.level,true,!!sw||apartments,alwaysOn,apartments,false,true,'closed')
      Object.assign(material,{transparent:true,opacity:.28,depthWrite:true})
      const closed=new T.InstancedMesh(glass.geometry,material,glass.count)
      closed.name='closed-curtains'
      closed.instanceMatrix=glass.instanceMatrix
      closed.receiveShadow=glass.receiveShadow
      closed.castShadow=false
      closed.renderOrder=-1
      root.add(closed)
    }
  }
  const matrix = new T.Matrix4()
  const kindOf = d=>d.leaf??(d.slide ? 'gate' : 'door')
  const groups = Map.groupBy(hinges,d=>[kindOf(d),d.width,d.height].join('/'))
  const fixtures = []
  for (const list of groups.values()) {
    const first = list[0], kind = kindOf(first), count = sites.length*list.length
    const name = {gate:'sliding-gate',slider:'patio-door',door:'front-door',barred:'barred-door',elevator:'elevator-door',rollup:'garage-door'}[kind]
    const mesh = batch(name,kind==='elevator' ? [part('box','brushed-steel',first.width,first.height,.09,first.width/2,first.height/2,0)] : kind==='rollup' ? rollupParts(first) : kind==='slider' ? sliderParts(first) : kind==='barred' ? barredDoorParts(first) : leaves[kind],count)
    // Only opaque, separately animated leaves; patio glass is a distinct
    // transparent circuit-controlled pass and must never enter these pools.
    if(kind!=='rollup')mesh.userData.componentBatch=name
    const poses = list.map(d=>{
      const closed = new T.Matrix4().makeRotationY((d.turn??0)*Math.PI/2).setPosition(d.x,doorElevation(d),d.z)
      const motion = d.rollup ? new T.Matrix4().makeScale(1,d.rollup/d.height,1).setPosition(0,d.height-d.rollup,0) : d.slide ? new T.Matrix4().makeTranslation(d.slide,0,0)
        : new T.Matrix4().makeRotationY(Math.PI/2)
      return {index:hinges.indexOf(d),closed,opened:closed.clone().multiply(motion)}
    })
    fixtures.push({mesh,poses})
    if (kind==='slider') {
      const {width:w,height:h} = first
      const pane = batch('patio-glass',[part('box','glass',w-.14,h-.22,.02,w/2,h/2,0)],count)
      pane.material.dispose()
      // Apartment glazing has per-vertex unit selectors; the moving patio
      // pane has one unit per instance instead, so use the ordinary variant.
      pane.material = buildingMaterial(lighting.level,true,!!sw||apartments,alwaysOn)
      Object.assign(pane.material,{transparent:true,opacity:.28,depthWrite:false})
      if (sw || apartments) {
        const power=new T.InstancedBufferAttribute(new Float32Array(count).fill(1),1)
        pane.geometry.setAttribute('circuitPower',power)
        lighting.circuits.push({sites,power,perSite:list.length,
          ...(apartments?{units:list.map(d=>apartmentUnitIndex(d.level,d.x))}:{})})
      }
      pane.castShadow = false
      pane.instanceMatrix = mesh.instanceMatrix
      // Both meshes use the same transforms and must refresh their bounds.
      fixtures.at(-1).pane = pane
    }
  }
  addLivingFixtures(root,sites,design,lift,lighting.living,lighting.fixtures)
  const bulbs = emitters(design.parts)
  for (const site of sites) {
    const {id,x,y,z,turn,yaw=turn*Math.PI/2} = site
    shell.setMatrixAt(id,matrix.makeRotationY(yaw).setPosition(x,y+lift,z))
    glass?.setMatrixAt(id,matrix)
    const start=lighting.occluders.length
    for(const p of design.parts) if(p.blocksLight)
      lighting.occluders.push(occluder(p,site,yaw,lift))
    hinges.forEach((d,i)=>{
      if(kindOf(d)==='door'||d.elevator||d.rollup)
        lighting.occluders.push(doorOccluder(d,site,yaw,lift,doorId(site,i),doorElevation(d)))
    })
    lighting.siteBoxes.set(site,lighting.occluders.slice(start))
    lighting.fixtures.push(...placeEmitters(bulbs,site,yaw,lift).map(lamp=>({...lamp,
      circuit:apartments?apartmentCircuit(site,lamp.circuitUnit):porch&&lamp.kind==='porch'?porchCircuit(site):buildingCircuit(site),alwaysOn})))
  }
  return open=>{
    for (const {mesh,poses,pane} of fixtures) {
      const writer=lighting.bufferWrites.writer(mesh.instanceMatrix)
      for (const site of sites) poses.forEach(({index,closed,opened},i)=>{
        shell.getMatrixAt(site.id,matrix)
        matrix.multiply(open.has(doorId(site,index)) ? opened : closed)
        writer.write(site.id*poses.length+i,matrix.elements)
      })
      if(writer.flush()) {
        mesh.boundingSphere=null
        mesh.boundingBox=null
        if(pane){pane.boundingSphere=null;pane.boundingBox=null}
      }
    }
  }
}

// Generated furnishings are separate instanced batches, so bed choices
// need not duplicate the shared building shells or change door indices.
function addResidentialBeds(root,world,lampLevel,sources) {
  const sites=[world.houses,world.houses2,world.houses3,world.houses4,...smallHouseKeys.map(key=>world[key]),world.mediumHouses1,...mediumHouseKeys.map(key=>world[key]),world.bungalows,world.apartments,world.apartments2,...apartmentVariantTypes.map(type=>world[type])]
    .flatMap(list=>list??[])
  const batches=Map.groupBy(sites.flatMap(site=>homeBeds(site).map(bed=>({site,bed}))),
    ({bed})=>bed.model+'/'+bed.finish)
  const matrix=new T.Matrix4()
  for(const [key,items] of batches) {
    const geometry=model('home-bed',0,homeBedModule(items[0].bed).parts)
    const mesh=new T.InstancedMesh(geometry,buildingMaterial(lampLevel),items.length)
    mesh.name='home-bed/'+key
    mesh.castShadow=mesh.receiveShadow=true
    for(const [i,{site,bed}] of items.entries()) {
      const yaw=site.yaw??(site.turn??0)*Math.PI/2
      const c=Math.cos(yaw),s=Math.sin(yaw)
      mesh.setMatrixAt(i,matrix.makeRotationY(yaw+(bed.turn??0)*Math.PI/2).setPosition(
        site.x+c*bed.x+s*bed.z,site.y+bed.y,site.z+c*bed.z-s*bed.x))
    }
    root.add(mesh)
    sources.push({source:mesh,sites:items.map(item=>item.site)})
  }
}

function addHomeAmenities(root,world,lampLevel,lighting) {
  const sites=[world.bungalows,world.apartments,...Object.values(lowRiseSites).map(({key})=>world[key])].flatMap(s=>s??[]).filter(site=>site.amenities?.length)
  const items=sites.flatMap(site=>(site.amenities??[]).map(amenity=>({site,amenity})))
  const moving=new Map(),entries=new Map(),records=new Map()
  const placement=(site,a,slot=a)=>{
    const yaw=site.yaw??(site.turn??0)*Math.PI/2,c=Math.cos(yaw),s=Math.sin(yaw)
    return new T.Matrix4().makeRotationY(yaw+slot.turn*Math.PI/2).setPosition(site.x+c*slot.x+s*slot.z,site.y+slot.y,site.z+c*slot.z-s*slot.x)
  }
  const write=(entry,value)=>{
    const {mesh,i}=entry
    mesh.setMatrixAt(i,value);mesh.instanceMatrix.addUpdateRange(i*16,16);mesh.instanceMatrix.needsUpdate=true
  }
  for(const [kind,group] of Map.groupBy(items,e=>e.amenity.kind)) {
    const mesh=new T.InstancedMesh(model('home-'+kind,0,amenityModule(kind).parts),buildingMaterial(lampLevel),group.length)
    mesh.name='home-'+kind;mesh.castShadow=mesh.receiveShadow=true
    mesh.userData.movableFurniture=group.some(e=>e.amenity.slots?.length>1)
    if(mesh.userData.movableFurniture)mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    for(const [i,{site,amenity:a}] of group.entries()) {
      mesh.setMatrixAt(i,placement(site,a))
      if(a.slots?.length>1)entries.set(furnitureId(site,a),{site,a,mesh,i})
    }
    if(mesh.userData.movableFurniture){mesh.computeBoundingSphere();mesh.boundingSphere.radius+=12}
    root.add(mesh);if(!mesh.userData.movableFurniture)lighting.sources.push({source:mesh,sites:group.map(e=>e.site)})
  }
  const televisions=[...sites.filter(s=>s.amenities?.some(a=>a.kind==='television')),...world.furnitureStores??[]]
    .flatMap(site=>siteInteractions(site).filter(o=>o.model==='television').map(o=>({site,o})))
  // One state-driven emissive screen batch; no extra per-TV point lights.
  const screen=new T.InstancedMesh(model('television screen',0,[
    part('box',0x527eb1,.865,.485,.017,0,0,0),
    part('box',0x95bedc,.84,.115,.019,0,.17,0),
    part('box',0x35567c,.84,.075,.019,0,-.195,0)
  ]),new T.MeshBasicMaterial({vertexColors:true}),televisions.length)
  screen.name='television screens';screen.userData.movableFurniture=true;if(televisions.length)root.add(screen)
  for(const [i,{o}] of televisions.entries()) {
    const {anchor:[x,y,z],facing:[fx,,fz]}=o.slots[0]
    const yaw=Math.atan2(-fx,-fz),base=new T.Matrix4().makeRotationY(yaw).setPosition(x-fx*.018,y,z-fz*.018)
    let powered=false
    const entry=entries.get(o.id)
    const refresh=()=>{
      const current=entry?placement(entry.site,entry.a).multiply(new T.Matrix4().makeTranslation(0,.955,.068)):base
      screen.setMatrixAt(i,powered&&!entry?.a.carrier?current:current.clone().scale(new T.Vector3(0,0,0)))
      screen.instanceMatrix.addUpdateRange(i*16,16);screen.instanceMatrix.needsUpdate=true;screen.boundingSphere=null
    }
    if(entry)entry.refreshScreen=refresh
    lighting.living.televisions.set(o.id,on=>{powered=on;refresh()})
    refresh()
  }
  return {
    sync(changes) {
      for(const record of changes) {
        const entry=entries.get(record.id)
        if(!entry||JSON.stringify(records.get(record.id))===JSON.stringify(record))continue
        records.set(record.id,record)
        const {site,a,mesh}=entry
        setFurnitureChoice(site,a,record.choice)
        a.carrier=record.phase==='carry'||record.phase==='putDown'?record.actor:null
        if(record.phase==='placed') {moving.delete(record.id);write(entry,placement(site,a))}
        else moving.set(record.id,{...entry,record})
        entry.refreshScreen?.()
      }
    },
    animate(poses,now) {
      if(!moving.size)return
      for(const {record,site,a,mesh,i} of moving.values()) {
        const p=poses.get(record.actor),phase=record.phase
        const source=placement(site,a),target=placement(site,a,a.slots[1-record.choice])
        if(!p) {write({mesh,i},phase==='pickup'?source:source.scale(new T.Vector3(0,0,0)));continue}
        const angle=p.yaw,front=a.kind==='television'?.62:.55
        const lift=a.kind==='television'?.37:a.kind==='chair'?.62:.73
        const held=new T.Matrix4().makeRotationY(angle+Math.PI).setPosition(p.x-Math.sin(angle)*front,p.y+lift,p.z-Math.cos(angle)*front)
        const t=T.MathUtils.smoothstep(now-record.started,.35,1.2)
        const interpolate=(from,to,t)=>{
          const x=new T.Vector3(),y=new T.Vector3(),q=new T.Quaternion(),r=new T.Quaternion(),scale=new T.Vector3()
          from.decompose(x,q,scale);to.decompose(y,r,scale)
          return new T.Matrix4().compose(x.lerp(y,t),q.slerp(r,t),scale)
        }
        write({mesh,i},phase==='pickup'?interpolate(source,held,t):phase==='putDown'?interpolate(held,target,t):held)
      }
    }
  }

}
export function buildingScene(world,lampLevel,bufferWrites=gpuBufferWrites()) {
  const root = new T.Group(), open = new Set(), updates = []
  const living={fridges:new Map(),signs:new Map(),televisions:new Map()}
  let fridgeOpen=new Set(),closedSigns=new Set(),tvOn=new Set()
  const lighting = {living,bufferWrites,level:lampLevel,seed:world.seed,curtains:new Map(),fixtures:[],circuits:[],occluders:[],siteBoxes:new Map(),sources:[],plans:world.interiorPlans}
  if (world.bungalows.length)
    updates.push(addDesign(root,world.bungalows,'bungalow',bungalow,[entry],{door:frontDoor},lighting))
  if (world.apartments.length)
    updates.push(addDesign(root,world.apartments,'apartments1',apartmentModel(),apartmentDoors,{door:unitDoor},lighting,slab))
  if (world.prisons.length)
    updates.push(addDesign(root,world.prisons,'prison',prison,prison.doors,{door:checkpointDoor,gate:gateLeaf},lighting,prisonLift))
  for (const [type,{key,label}] of Object.entries(lowRiseSites)) {
    const sites = world[key]
    if (!sites?.length) continue
    const {model,door} = lowRiseDesigns[type]
    updates.push(addDesign(root,sites,label,model,model.doors,{door},lighting))
  }
  addResidentialBeds(root,world,lampLevel,lighting.sources)
  const furniture=addHomeAmenities(root,world,lampLevel,lighting)
  for (const update of updates) update(open)
  const originalCasters=new Set(root.children.filter(mesh=>mesh.castShadow))
  const spatial=spatialBuildingBatches(root)
  const interior=buildingInteriorVisibility(root,lighting.sources,lighting.siteBoxes,spatial)
  const lod=buildingGeometryLod(root,lighting.sources,spatial)
  const components=buildingComponentBatches(root,spatial),mixed=mixedBuildingBatches(root,spatial)
  return {
    root,fixtures:lighting.fixtures,occluders:lighting.occluders,
    syncFurniture:furniture.sync,animateFurniture:furniture.animate,
    withShadowCasters(draw) {
      const visibility=root.children.map(mesh=>[mesh,mesh.visible])
      for(const [mesh] of visibility)mesh.visible=originalCasters.has(mesh)
      try {return draw()}
      finally {for(const [mesh,visible] of visibility)mesh.visible=visible}
    },
    setSpatial:spatial.setEnabled,selectSpatial:spatial.select,stats:spatial.stats,selectInterior:interior.select,interiorStats:interior.stats,
    geometryLodStats:lod.stats,visitLodGeometries:lod.visitGeometries,
    selectComponents(camera,enabled,mixedEnabled=false) {
      const excluded=mixed.select(camera,mixedEnabled)
      components.select(camera,enabled,excluded)
    },componentStats:components.stats,mixedStats:mixed.stats,disposeMixed:mixed.dispose,
    selectGeometry(camera,lodEnabled,interiorEnabled,height,shadowRefresh) {
      // The two alternative shell representations must never suppress one another.
      if(lodEnabled){interior.select(camera,false);lod.select(camera,true,height,shadowRefresh)}
      else {lod.select(camera,false,height);interior.select(camera,interiorEnabled,shadowRefresh)}
    },
    syncLiving(fridges=[],signs=[],televisions=[]) {
      fridgeOpen=syncLivingFixtures(living,fridgeOpen,fridges,'fridges')
      closedSigns=syncLivingFixtures(living,closedSigns,signs,'signs')
      tvOn=syncLivingFixtures(living,tvOn,televisions,'televisions')
      spatial.sync()
    },
    syncCurtains(changes) {
      const changed=new Set()
      for(const [id,words] of changes) {
        const entry=lighting.curtains.get(id)
        if(!entry) continue
        const {mask,index}=entry
        mask.array.set(words,index*curtainWords)
        changed.add(mask)
      }
      for(const mask of changed) mask.needsUpdate=true
      if(changed.size) spatial.sync()
    },
    syncLights(off) {
      for (const {sites,power,perSite=1,unitMask,units,aptUnits,porch} of lighting.circuits) {
        let changed=false
        for (const site of sites) {
          for (let i=0;i<perSite;i++) {
            const value=unitMask?aptUnits.reduce((mask,u)=>mask+(off.has(apartmentCircuit(site,u.index))?0:2**(u.index-1)),0)
              :off.has(porch?porchCircuit(site):units?apartmentCircuit(site,units[i]):buildingCircuit(site))?0:1
            const index=site.id*perSite+i
            if (power.getX(index)!==value) {power.setX(index,value);changed=true}
          }
        }
        if(changed) power.needsUpdate=true
      }
      spatial.sync()
    },
    sync(ids) {
      if (ids.length===open.size && ids.every(id=>open.has(id))) return false
      open.clear()
      for (const id of ids) open.add(id)
      interior.syncDoors(ids)
      for (const update of updates) update(open)
      spatial.sync()
      return true
    },
    // Keep the chase camera on the player's side of walls and ceilings.
    limitCamera(p,eye) {
      const site = siteAt(world,p.x,p.z)
      if (!site) return false
      const dx = eye.x-p.x, dy = eye.y-p.y-1, dz = eye.z-p.z
      const n = Math.ceil(Math.hypot(dx,dy,dz)/.1)
      const multi = site.type==='apartments1'
      const yard = site.type==='prison'
      const design = lowRiseDesigns[site.type]
      const feet = p.y-site.y, base = multi ? storey(feet)*rise : design?.storeys?.floorY(feet)??0
      const plan = design?.plan ?? bungalowPlan
      const ceiling = multi ? rise-.3 : plan.height-.2
      for (let i=1;i<=n;i++) {
        const {x,z} = localPoint(site,p.x+dx*i/n,p.z+dz*i/n)
        const y = p.y+1+dy*i/n-site.y-base
        const indoors = multi ? Math.abs(x)<halfWidth && Math.abs(z)<halfDepth : (design?.storeys?.contains?.(x,z,feet)??inside(x,z,plan))
        const stairwell = multi ? Math.abs(x)<core && z<0 : design?.storeys?.isStair(x,z)
        const clipped = yard ? prison.cameraBlocked(x,z,y-prisonLift,feet-prisonLift)
          : indoors && !plan.outdoor && (stairwell || y>ceiling || y<.2)
        if (clipped || siteBlocked(site,x,z,feet,open,.2)) {
          if (i<10) return true
          const t = (i-1)/n
          eye.set(p.x+dx*t,p.y+1+dy*t,p.z+dz*t)
          break
        }
      }
      return false
    }
  }
}
