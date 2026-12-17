import {part,branch} from '../shapes.js'

const bark = 0x654432
export default {
  size:[5,10], radius:.075,
  parts:[
    branch(bark,.15,0,-.1,.03,.72),
    branch(bark,.08,0,.31,-.25,.27),
    branch(bark,.08,0,.37,.29,.25),
    part('crown',0x537d34,.62,.48,.63,-.22,.61,0),
    part('crown',0x65923b,.61,.54,.61,.23,.65,.04),
    part('crown',0x789e41,.69,.54,.72,-.03,.78,-.06)
  ]
}
