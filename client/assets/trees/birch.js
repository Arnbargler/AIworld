import {part,branch} from '../shapes.js'

export default {
  size:[5,9], radius:.043,
  parts:[
    branch(0xeee7cc,.065,-.01,-.08,.085,.86),
    branch(0x52473c,.025,.03,.36,-.14,.22),
    ...[.12,.24,.39].map(y=>part('pole',0x50483e,.067,.015,.067,y*.1,y,0,-.1)),
    part('crown',0x90ac38,.32,.4,.35,-.066,.59,0),
    part('crown',0xaeca4b,.38,.59,.39,.08,.74,0,-.16)
  ]
}
