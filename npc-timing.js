import { tick } from './client/movement.js'

// Durations remain in canonical 120 Hz ticks across live rate changes.
// Only the NPC phase sets a larger elapsed step; manual player actions
// and standalone fixed-step action fixtures retain the physics timestep.
export const npcStepTicks=island=>island?.npcStepTicks??1
export const npcStepSeconds=island=>tick*npcStepTicks(island)
