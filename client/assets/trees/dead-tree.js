import {branch} from '../shapes.js'

const bark = 0x80654c
export default {
  size:[3,7], radius:.066,
  parts:[
    branch(bark,.12,0,-.1,.04,.65),
    branch(bark,.075,.04,.52,-.09,.43),
    branch(bark,.05,.02,.35,-.22,.21),
    branch(bark,.03,-.2,.56,-.03,.17),
    branch(bark,.045,.02,.6,.22,.22),
    branch(bark,.026,.16,.74,.02,.19)
  ]
}
