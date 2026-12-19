import { assembly } from './kit.js'

function solid(target,color,w,h,d,x,z) {
  target.box(color,w,h,d,x,h/2,z)
  target.walls.push({x,z,hx:w/2,hz:d/2})
}

export function serviceCounter(width,depth=.85,finish='red-siding') {
  const target = assembly()
  solid(target,finish,width,1.03,depth,0,0)
  target.box('slate-metal',width+.1,.08,depth+.12,0,1.07,0)
  target.box('zinc',width,.12,.03,0,.2,depth/2)
  return target
}

export function diningBooth() {
  const target = assembly()
  for (const x of [-1.02,1.02]) {
    solid(target,'red-siding',.52,.51,1.45,x,0)
    target.box('red-siding',.17,.56,1.45,x+Math.sign(x)*.19,.77,0)
  }
  solid(target,'steel',.14,.75,.14,0,0)
  target.box('ivory',.84,.07,1.33,0,.79,0)
  target.walls.push({x:0,z:0,hx:.42,hz:.665})
  return target
}

// A small geometric alphabet keeps the lettering in the same building
// batch as the sign. Each character is five columns, top row first.
const letters = {
  M:[17,27,21,21,17,17,17],N:[17,25,21,19,17,17,17],Y:[17,17,10,4,4,4,4],
  A:[14,17,17,31,17,17,17],I:[31,4,4,4,4,4,31],T:[31,4,4,4,4,4,4],
  P:[30,17,17,30,16,16,16],B:[30,17,17,30,17,17,30],U:[17,17,17,17,17,17,14],
  R:[30,17,17,30,20,18,17],G:[14,17,16,23,17,17,15],
  E:[31,16,16,30,16,16,31],W:[17,17,17,21,21,21,10],
  O:[14,17,17,17,17,17,14],L:[16,16,16,16,16,16,31],
  D:[30,17,17,17,17,17,30],S:[15,16,16,14,1,1,30],
  C:[14,17,16,16,16,17,14],H:[17,17,17,31,17,17,17]
}

export function signText(target,label,x,y,z,scale,facing=1,color='ivory') {
  const width = label.length*6-1
  for (const [index,ch] of [...label].entries()) {
    if (ch===' ') continue
    for (const [row,bits] of letters[ch].entries()) {
      for (let col=0;col<5;) {
        const start = col
        while (col<5 && (bits & (16>>col))) col++
        if (start===col) { col++; continue }
        const u = (index*6+(start+col)/2-width/2)*scale
        target.box(color,(col-start)*scale,.99*scale,.035,x+facing*u,y+(3-row)*scale,z)
      }
    }
  }
}
