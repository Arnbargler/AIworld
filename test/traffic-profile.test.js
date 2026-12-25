import test from 'node:test'
import assert from 'node:assert/strict'
import {TrafficProfile,trafficProfileStride,trafficProfileSamples,trafficPhaseKeys} from '../traffic-profile.js'
import {Traffic,trafficHz} from '../traffic.js'
import {generate} from '../world.js'
import {buildTrafficNetwork} from '../traffic-network.js'
import {prepareBusService} from '../client/bus-routes.js'
import {NearbyResidents} from '../npc-nearby.js'

test('detailed traffic profile separates overlapping measurements and retains a bounded recent history',()=>{
  const p=new TrafficProfile()
  for(let i=0;i<trafficProfileSamples+5;i++){
    const step=1+i*trafficProfileStride
    const s=p.begin(step,i*200)
    s.carClearance=4;s.carGrid=1;s.junctionRequests=2
    s.movingDrivers=5;s.movingCount=12;s.stoppedCount=4
    p.end(s,10)
    assert.equal(p.begin(step+1,i*200+50),null)
  }
  const r=p.latest
  assert.equal(r.samples,trafficProfileSamples)
  assert.equal(p.samples.length,trafficProfileSamples)
  assert.equal(p.samples[0].step,1+5*trafficProfileStride)
  assert.equal(r.hz,20)
  assert.equal(r.estimatedBusyPercent,20)
  assert.deepEqual(r.phases.carGrid,[1,1])
  assert.deepEqual(r.phases.carClearance,[3,3])
  assert.deepEqual(r.phases.other,[4,4])
  assert.equal(Object.values(r.phases).reduce((n,v)=>n+v[0],0),r.total[0])
  assert.deepEqual(r.drivers.movingDrivers,[5,5])
  assert.equal(r.counts.movingCount,12)
})

test('B-only detailed workload measures a real mixed fleet and does not alter driving',()=>{
  const w=generate('Meadow',{cities:1,citySize:4,spacing:4,smallHouses:20,busStops:5,population:0,trafficCars:50,lakes:0,trafficLightDensity:100})
  const graph=buildTrafficNetwork(w.villages,new Set(w.busStops.map(s=>s.village)))
  w.busService=prepareBusService(graph,w)
  const plain=new Traffic(graph,50,w.villages,w),detailed=new Traffic(graph,50,w.villages,w)
  const members=new Map([[1,{p:{x:0,y:130,z:0,vehicleId:1}}]])
  const [a,b]=[new NearbyResidents(),new NearbyResidents()]
  // The baseline uses the original fine-grid query; the profiled fleet
  // uses the new coarse broad phase. Compare every authoritative tick.
  a.queryVehicle=undefined
  // One real lifeform near a moving car's initial route. Each simulation
  // sees its own actor/grid so diagnostic references cannot affect the other.
  const target=plain.drivers.find(d=>!d.bus).ahead(7)
  a.refresh([{record:{species:'human'},p:{...target,grounded:true}}])
  b.refresh([{record:{species:'human'},p:{...target,grounded:true}}])
  for(const t of [plain,detailed]){
    t.stops.setRadius(0);t.setRule('safeTurnBypass',true);t.setRule('crossingPriority',true)
  }
  for(let i=0;i<120*45;i++){
    plain.advance(members,a)
    detailed.advance(members,b,undefined,undefined,true)
    if(i%6===5){
      assert.deepEqual(detailed.cars,plain.cars)
      assert.equal(detailed.signals.phases,plain.signals.phases)
      assert.deepEqual([...detailed.locks].map(([id,l])=>[id,l.d.id,l.extra?.d.id,l.more?.map(x=>x.d.id)]),
        [...plain.locks].map(([id,l])=>[id,l.d.id,l.extra?.d.id,l.more?.map(x=>x.d.id)]))
    }
  }
  assert.equal(plain.stats().workload,undefined)
  const r=detailed.stats().workload
  assert.ok(r.samples===trafficProfileSamples&&r.total[0]>0)
  assert.ok(r.counts.movingCount>0&&r.counts.stoppedCount>0)
  assert.ok(Math.abs(r.counts.movingCount+r.counts.stoppedCount-detailed.cars.length)<.002)
  assert.ok(r.counts.carCandidates>0&&r.counts.overlapProbes>0)
  for(const key of trafficPhaseKeys){
    const [avg,peak]=r.phases[key]
    assert.ok(Number.isFinite(avg)&&avg>=0&&peak>=avg,key)
  }
  const phaseSum=Object.values(r.phases).reduce((n,[avg])=>n+avg,0)
  assert.ok(Math.abs(phaseSum-r.total[0])<.02,'exclusive phases sum to full tick, within rounding')
  assert.ok(r.drivers.movingDrivers[0]+r.drivers.stoppedDrivers[0]<=r.total[0]+.002)
  assert.equal(detailed.steps,45*trafficHz)
  detailed.advance(members,b)
  assert.equal(detailed.stats().workload,undefined,'closing B drops the detailed window')
  for(let i=0;i<6;i++)detailed.advance(members,b,undefined,undefined,true)
  assert.equal(detailed.stats().workload.samples,1,'reopening B starts a fresh window')
})
