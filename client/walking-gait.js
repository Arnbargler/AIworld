// One shared distance clock for the articulated human walk and its distant
// interpolation preview. Animals retain the original quadruped stride.
const tau=2*Math.PI
const clamp01=n=>Math.max(0,Math.min(1,n))
export const walkAmount=speed=>clamp01(speed/1.5)
export function walkBlend(speed,forward) {
  // Ordinary forward walking only; blend into the original fast, backward
  // and sideways poses rather than introducing a discontinuous gait switch.
  return speed>0?clamp01((4.5-speed)/1.5)*clamp01((forward/speed-.5)/.4):0
}
export function advanceGaitPhase(phase,distance,speed,forward,legacy=false) {
  const original=2.25+.16*speed
  const blend=legacy?0:walkBlend(speed,forward)
  const length=original+(Math.max(.27,1.30*walkAmount(speed))-original)*blend
  return (phase+distance*tau/length)%tau
}

// 60% stance, 40% swing; hip, knee flexion, and absolute shoe pitch in
// radians. Authored for an approximately 0.82 m leg and 0.78 m stance
// travel. Equal-phase samples keep the ankle moving steadily rearward
// through stance; the swing folds the knee, lifts and extends the foot.
// Both legs share this static curve, offset half a cycle.
const steps=[
  [.5530,.12,.14],
  [.4938,.18,.06],
  [.3988,.16,0],
  [.2874,.10,0],
  [.1875,.06,0],
  [.0981,.04,0],
  [.0188,.04,0],
  [-.0559,.05,0],
  [-.1171,.09,0],
  [-.1704,.15,-.03],
  [-.2259,.21,-.10],
  [-.2716,.30,-.20],
  [-.3108,.42,-.30],
  [-.0890,.90,-.21],
  [.1139,1.12,-.08],
  [.3054,1.12,.01],
  [.4437,.95,.08],
  [.5227,.70,.13],
  [.5531,.43,.16],
  [.5661,.23,.16],
  [.5530,.12,.14]
]
// Write sampled angles into existing joints; no per-pose allocations.
export function walkLeg(phase,s,amount,hip,knee,foot,blend) {
  const cycle=phase/tau+(s<0?.5:0)
  const t=(cycle-Math.floor(cycle))*20
  const i=Math.floor(t),f=t-i,a=steps[i],b=steps[i+1]
  const h=(a[0]+(b[0]-a[0])*f)*amount
  const k=-(a[1]+(b[1]-a[1])*f)*amount
  const pitch=(a[2]+(b[2]-a[2])*f)*amount
  hip.rotation.x+=(h-hip.rotation.x)*blend
  hip.rotation.z*=1-blend
  knee.rotation.x+=(k-knee.rotation.x)*blend
  foot.rotation.x+=(pitch-h-k-foot.rotation.x)*blend
}

// Approximate sole contact with a tiny forward-kinematic projection of the
// authored pose. The pelvis follows the lower foot on level ground; this
// is not a constraint solver, terrain probe, or change to the actor root.
export function walkSupport(hip,knee,foot,pitch,sole) {
  return -knee.position.y*Math.cos(hip.rotation.x)
    -foot.position.y*Math.cos(hip.rotation.x+knee.rotation.x)
    +sole*Math.cos(pitch)+(pitch>=0?.08:-.17)*Math.sin(pitch)
}
