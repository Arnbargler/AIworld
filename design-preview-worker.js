import { parentPort,workerData } from 'node:worker_threads'
import { previewDesignTerrain } from './world.js'
const {seed,config,width}=workerData
parentPort.postMessage(previewDesignTerrain(seed,config,width))
