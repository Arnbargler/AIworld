import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { thumbnailPixels } from '../client/assets/buildings/catalogue-thumbnail.js'
import { cityModels } from '../client/city-blueprint.js'

test('all catalogue thumbnails use actual models and have distinct nonempty static facades',()=>{
  const width=176,height=112,seen=new Set()
  for(const name of Object.keys(cityModels)){
    const pixels=thumbnailPixels(name,width,height)
    assert.equal(pixels.length,width*height*4,name)
    let visible=0,colors=new Set()
    for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]){
      visible++;colors.add((pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2])
    }
    assert.ok(visible>width*height*.15&&visible<width*height*.9,name+' framed silhouette')
    assert.ok(colors.size>5,name+' surface colours')
    const hash=createHash('sha256').update(pixels).digest('hex')
    assert.ok(!seen.has(hash),name+' distinct from other assets')
    seen.add(hash)
  }
  assert.deepEqual(thumbnailPixels('church'),thumbnailPixels('church'))
})
