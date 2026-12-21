// A small geometric alphabet keeps the lettering in the same building
// batch as the sign. Each character is five columns, top row first.
const letters = {
  '/':[1,2,2,4,8,8,16],
  0:[14,17,19,21,25,17,14],1:[4,12,4,4,4,4,14],2:[14,17,1,2,4,8,31],
  3:[30,1,1,14,1,1,30],4:[2,6,10,18,31,2,2],5:[31,16,16,30,1,1,30],
  6:[14,16,16,30,17,17,14],7:[31,1,2,4,8,8,8],8:[14,17,17,14,17,17,14],9:[14,17,17,15,1,1,14],
  M:[17,27,21,21,17,17,17],N:[17,25,21,19,17,17,17],Y:[17,17,10,4,4,4,4],
  A:[14,17,17,31,17,17,17],I:[31,4,4,4,4,4,31],T:[31,4,4,4,4,4,4],
  P:[30,17,17,30,16,16,16],B:[30,17,17,30,17,17,30],U:[17,17,17,17,17,17,14],
  R:[30,17,17,30,20,18,17],G:[14,17,16,23,17,17,15],
  F:[31,16,16,30,16,16,16],E:[31,16,16,30,16,16,31],W:[17,17,17,21,21,21,10],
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
