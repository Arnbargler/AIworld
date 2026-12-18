import pine from './trees/pine.js'
import oak from './trees/oak.js'
import birch from './trees/birch.js'
import deadTree from './trees/dead-tree.js'
import boulder from './rocks/boulder.js'
import granite from './rocks/granite.js'
import sandstone from './rocks/sandstone.js'
import bush from './vegetation/bush.js'
import grass from './vegetation/grass.js'
import flowers from './vegetation/flowers.js'
import reeds from './vegetation/reeds.js'
import fence from './structures/fence.js'
import streetlight from './structures/streetlight.js'

import { housing } from './structures/housing.js'

export const catalogue = {
  ...housing,
  pine, oak, birch, 'dead-tree':deadTree, boulder, granite, sandstone,
  bush, grass, flowers, reeds, fence, streetlight
}
