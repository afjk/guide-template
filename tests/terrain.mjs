import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {crc32,deflateSync} from 'node:zlib'
import {buildTerrain} from '../scripts/terrain.mjs'

const park={
  bounds:[139.708,35.684,139.7098,35.6855],
  grid:{width:160,height:170},
  sources:[{id:'survey',title:'Survey',url:'https://example.org/'}]
}

async function testDir(t) {
  const dir=await mkdtemp(join(tmpdir(),'guide-grid-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
async function heights(dir) {
  const buf=await readFile(join(dir,'elevation.bin'))
  return Array.from({length:buf.length/4},(_,i)=>buf.readFloatLE(i*4))
}

test('local SW-first grid and range, little-endian import and explicit flat',async t=>{
  const dir=await testDir(t)
  const file='scan.json'
  const terrain={type:'grid',source:'survey',file}
  await writeFile(join(dir,file),'[[0,-1,0.25],[3,5,11]]')
  const grid=await buildTerrain(dir,{...park,terrain},dir)
  assert.deepEqual([grid.cols,grid.rows,grid.min,grid.max],[3,2,-1,11])
  assert.deepEqual(await heights(dir),[0,-1,.25,3,5,11])
  const bin={...terrain,file:'elevation.bin',cols:3,rows:2}
  assert.deepEqual(await buildTerrain(dir,{...park,terrain:bin},dir),grid)
  const plane=await buildTerrain(dir,{...park,terrain:{type:'flat'}},dir)
  assert.equal(plane.resolution,null)
  assert.deepEqual(await heights(dir),[0,0,0,0])
})

test('no silent plane on invalid grid or missing terrain',async t=>{
  const dir=await testDir(t)
  const terrain={type:'grid',source:'survey',file:'scan.json'}
  const build=()=>buildTerrain(dir,{...park,terrain},dir)
  for(const json of ['[[1],[2,3]]','[[1,2],[3,null]]','[[1,2],[3,-99999]]']) {
    await writeFile(join(dir,terrain.file),json)
    await assert.rejects(build,/Invalid grid/)
  }
  const outside=await testDir(t)
  await writeFile(join(outside,'other.json'),'[[1,2],[3,4]]')
  await symlink(join(outside,'other.json'),join(dir,'link.json'))
  terrain.file='link.json'
  await assert.rejects(build,/outside site directory/)
  await assert.rejects(()=>buildTerrain(dir,{...park,terrain:{type:'gsi'}},dir,async()=>undefined),/No GSI/)
})

// Generate tiny compressed GSI-compatible RGB tiles without a PNG dependency.
function tile(cm) {
  function chunk(kind,data) {
    const bytes=Buffer.alloc(12+data.length)
    bytes.writeUInt32BE(data.length)
    bytes.write(kind,4)
    data.copy(bytes,8)
    bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4)
    return bytes
  }
  const pixels=Buffer.alloc(769*256)
  for (let y=0;y<256;y++) for (let x=0;x<256;x++)
    pixels.writeIntBE(cm(x,y),y*769+1+x*3,3)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.from('00000100000001000802000000','hex')),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))])
}

test('GSI signed heights and no-data fallback preserve orientation across XYZ tiles',async t=>{
  const dir=await testDir(t)
  const missing=tile(()=>-8388608)
  const high=tile((x,y)=>1000+x-y)
  const low=tile(()=>-250)
  const getTile=async path=> {
    if (path==='dem5a_png/15/29100/12902.png') return high
    if (path==='dem5a_png/15/29100/12903.png') return missing
    if (path==='dem_png/14/14550/6451.png') return low
  }
  const meta=await buildTerrain(dir,{...park,terrain:{type:'gsi'}},dir,getTile)
  const values=await heights(dir)
  assert.equal(meta.resolution,10)
  assert.equal(meta.estimated,0)
  assert.match(meta.credit,/DEM5A.*DEM10B/)
  assert.equal(values.length,meta.cols*meta.rows)
  assert.equal(values[0],-2.5)
  assert.ok(values.at(-meta.cols)>0)
  assert.ok(values.at(-1)>values.at(-meta.cols))
  assert.ok(values.at(-1)>values.at(-1-meta.cols))
})

test('legacy TXT requires explicit opt-in, bad coverage fails',async t=>{
  const dir=await testDir(t)
  const site={...park,terrain:{type:'gsi',resolution:10,format:'txt'}}
  const csv=v=>Buffer.from(Array(256).fill(Array(256).fill(v).join(',')).join('\n'))
  const get=value=>buildTerrain(dir,site,dir,async path=>{
    assert.equal(path,'dem/14/14550/6451.txt')
    return csv(value)
  })
  assert.equal((await get('1.25')).min,1.25)
  await assert.rejects(()=>get('e'),/No GSI/)
  await assert.rejects(()=>get('invalid'),/Invalid GSI TXT/)
})

test('real GSI coverage and plausible elevations near Shinjuku Gyoen',{skip:!process.env.GUIDE_TEST_GSI},async t=>{
  const dir=await testDir(t)
  const meta=await buildTerrain(dir,{...park,terrain:{type:'gsi'}},dir)
  assert.ok(meta.min>15 && meta.max<70 && meta.max>meta.min+1)
  assert.ok(meta.tiles.length>=1)
})
