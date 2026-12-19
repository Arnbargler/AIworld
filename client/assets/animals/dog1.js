import { joint, oval, piece, profile } from '../rig-parts.js'
import { lengthProfile, quadruped, segment } from './rig.js'

const coat = 0x24272c, ear = 0x1b1d23, nose = 0x111216
const chin = 0x313137, pupil = 0x100e0d, iris = 0x6f472c

export function dog1() {
  const fore = {mount:[.114,-.003,-.286],upper:[-.168,.034],lower:[-.175,-.024],pawHeight:.034,pawZ:-.008}
  const hind = {mount:[.105,-.010,.308],upper:[-.153,-.096],lower:[-.142,.105],pawHeight:.034,pawZ:-.016}
  const rig = quadruped({
    height:.435, neckAt:[0,.040,-.311], headAt:[0,.114,-.126], fore,hind,
    tailAt:[0,.075,.389],tailLengths:[.138,.122,.102],
    tailPitch:[-.22,-.15,.04],shadowSize:[.23,.59]
  })
  const {body,neck,head,legs,tail} = rig
  // A deep forechest, broad ribs, and a tighter waist before the hindquarters.
  piece(body,coat,lengthProfile([
    [-.410,.087,.118,-.012],[-.335,.145,.170,-.014],[-.201,.159,.153,-.004],
    [-.026,.149,.134,.003],[.155,.119,.098,.022],[.305,.135,.126,-.007],
    [.410,.105,.103,.005],[.450,.059,.063,.017]
  ],12))
  segment(neck,head,coat,[[-1.07,.073,.073],[-.68,.091,.092],[-.18,.104,.107],[.12,.103,.111]],10)

  piece(head,coat,lengthProfile([
    [-.122,.068,.054,.028],[-.074,.092,.073,.024],
    [.017,.097,.085,.021],[.077,.079,.071,.011],[.108,.052,.048,.003]
  ],12))
  piece(head,coat,lengthProfile([
    [-.205,.045,.031,-.020],[-.164,.060,.040,-.017],[-.098,.068,.055,-.005],[-.048,.079,.056,.004]
  ],10))
  piece(head,chin,lengthProfile([
    [-.192,.036,.012,-.049],[-.130,.055,.019,-.050],[-.060,.061,.029,-.035]
  ],10))
  oval(head,nose,0,-.010,-.201,.045,.028,.019,10,3)

  for (const s of [-1,1]) {
    const flap = joint(head,s*.085,.058,.020)
    flap.name = s<0 ? 'leftEar' : 'rightEar'
    flap.rotation.z = s*.26
    piece(flap,ear,profile([
      [-.122,.017,.023,.026],[-.099,.027,.035,.020],[-.044,.031,.043,.007],[.020,.024,.036]
    ],8))
    const eye = joint(head,s*.079,.040,-.084)
    eye.rotation.y = -s*.73
    oval(eye,iris,0,0,0,.012,.009,.007,8,3)
    oval(eye,pupil,0,0,-.005,.006,.007,.004,6,2)
    oval(eye,0xb1a394,-.003,.003,-.008,.002,.002,.001,4,2)
  }

  for (const {front,upper,bend,ankle,paw} of legs) {
    const broad = front ? .071 : .092
    segment(upper,bend,coat,[[-1.04,.039,.047],[-.80,.044,.054],[-.31,broad,.077],[.12,broad*.89,.064]])
    segment(bend,ankle,coat,[[-1.06,.025,.029],[-.64,.030,.032],[-.22,.040,.043],[.11,.038,.044]],7)
    segment(ankle,paw,coat,[[-.99,.025,.031],[-.55,.028,.032],[.10,.028,.032]],7)
    piece(paw,coat,profile([[-.034,.038,.052,-.021],[-.019,.044,.058,-.023],[.018,.029,.037,-.006]],8))
  }
  const radii = [.045,.034,.021,.007]
  for (const [i,{pivot,length}] of tail.entries()) {
    const start = radii[i], end = radii[i+1]
    piece(pivot,coat,lengthProfile([[-.013,start,start*.92],[length*.58,(start+end)/2,(start+end)*.46],
      [length+.011,end,end*.91]],8))
  }

  return rig
}
