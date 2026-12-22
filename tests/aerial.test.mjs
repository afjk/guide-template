import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {buildAerial} from '../scripts/aerial.mjs'

const site={bounds:[137.9672,36.23685,137.97175,36.23975]}
async function scratch(t){
  const dir=await mkdtemp(join(tmpdir(),'guide-aerial-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
// Only the JPEG frame header is exercised here. Actual photos are tested separately.
const jpeg=Buffer.from('ffd8ffc0000b080100010001011100ffda0008010100003f000102030405ff00ffd9','hex')
const extent=[[137,36],[138,36],[138,37],[137,37],[137,36]]
const period=Buffer.from(JSON.stringify({features:[
  {geometry:{type:'Polygon',coordinates:[extent,extent]},properties:{撮影年月:'1974年1月'}},
  {geometry:{type:'MultiPolygon',coordinates:[[extent]]},properties:{撮影年月:'2011年9月'}}
]}))
const fetchTile=async path=>path.endsWith('.jpg')?jpeg:period

test('GSI photo mosaic covers all four edges with north-up adjacent tiles and capture source',async t=>{
  const dir=await scratch(t),photo=await buildAerial(dir,site,dir,fetchTile)
  assert.equal(photo.type,'gsi')
  assert.equal(photo.zoom,18)
  assert.equal(photo.tiles.length,12)
  assert.equal(photo.period,'2011年9月')
  assert.equal(photo.periodEn,'2011-09')
  assert.match(photo.periodUrl,/seamlessphoto_spec\/11\/1808\/802\.geojson$/)
  assert.match(photo.credit,/国土地理院.*加工/)
  assert.match(photo.creditEn,/GSI/)
  const {tiles}=photo
  assert.equal(tiles[0].path,'seamlessphoto/18/231536/102724.jpg')
  assert.equal(tiles.at(-1).src,'aerial/18-231539-102726.jpg')
  assert.equal(tiles[0].bounds[2],tiles[1].bounds[0])
  assert.equal(tiles[0].bounds[1],tiles[4].bounds[3])
  const [w,s,e,n]=site.bounds
  assert.ok(tiles[0].bounds[0]<=w&&tiles[0].bounds[3]>=n)
  assert.ok(tiles.at(-1).bounds[2]>=e&&tiles.at(-1).bounds[1]<=s)
  for(const tile of tiles)assert.deepEqual(await readFile(join(dir,tile.src)),jpeg)
})

test('a missing or invalid tile reduces the whole layer one level, never a patchwork',async t=>{
  const dir=await scratch(t)
  const result=await buildAerial(dir,site,dir,async path=>{
    if(path.endsWith('.geojson'))throw Error('Unavailable')
    if(path.endsWith('/231537/102725.jpg'))return Buffer.from('<html>Missing</html>')
    return jpeg
  })
  assert.equal(result.zoom,17)
  assert.equal(result.tiles.length,4)
  assert.ok((await readdir(join(dir,'aerial'))).every(v=>v.startsWith('17-')))
  assert.match(result.credit,/撮影時期不明/)
  assert.equal(result.period,undefined)
})

test('aerial failure is explicit, disabling photography requires a reason',async t=>{
  const dir=await scratch(t)
  const wrongSize=Buffer.from(jpeg)
  wrongSize.writeUInt16BE(32,7)
  await assert.rejects(buildAerial(dir,site,dir,async()=>wrongSize),/No complete GSI aerial coverage/)
  assert.deepEqual(await readdir(dir),[])
  for(const aerial of [{type:'custom'},{type:'gsi',zoom:19},{type:'gsi',zoom:13},{type:'none'}]){
    await assert.rejects(buildAerial(dir,{...site,aerial},dir,fetchTile),/aerial/)
  }
  const aerial={type:'none',reason:'No licensed coverage at this site'}
  assert.deepEqual(await buildAerial(dir,{...site,aerial},dir,fetchTile),aerial)
})

test('a large area is bounded before fetching, required additional photo credits are retained',async t=>{
  const dir=await scratch(t)
  const photo=await buildAerial(dir,{bounds:[136.06,20.41,136.13,20.46]},dir,fetchTile)
  assert.ok(photo.tiles.length<=96&&photo.zoom<18)
  assert.match(photo.credit,/GRUS画像（© Axelspace）/)
  assert.equal(photo.period,undefined)
})

test('offline cache reload makes no network requests and refuses damaged imagery',async t=>{
  const dir=await scratch(t),cache=join(dir,'aerial')
  const saved={GUIDE_CACHE:process.env.GUIDE_CACHE,GUIDE_OFFLINE:process.env.GUIDE_OFFLINE}
  t.after(()=>{for(const [k,v] of Object.entries(saved)){
    if(v===undefined)delete process.env[k]
    else process.env[k]=v
  }})
  process.env.GUIDE_CACHE=dir
  process.env.GUIDE_OFFLINE='1'
  await mkdir(cache)
  const single={bounds:[137.9687,36.2381,137.9688,36.2382]}
  const file=join(cache,'seamlessphoto-18-231537-102725.jpg')
  await writeFile(file,jpeg)
  await writeFile(join(cache,'seamlessphoto_spec-11-1808-802.geojson'),period)
  const photo=await buildAerial(join(dir,'output'),single,dir)
  assert.equal(photo.tiles.length,1)
  assert.equal(photo.period,'2011年9月')
  await writeFile(file,Buffer.from('Invalid'))
  await assert.rejects(buildAerial(join(dir,'another'),single,dir),/GUIDE_OFFLINE/)
})

test('GSI at Matsumoto Castle provides local aerial imagery',{skip:process.env.GUIDE_TEST_GSI!=='1'},async t=>{
  const dir=await scratch(t)
  const photo=await buildAerial(dir,site,dir)
  assert.equal(photo.type,'gsi')
  assert.equal(photo.tiles.length,12)
  for(const tile of photo.tiles)assert.ok((await readFile(join(dir,tile.src))).length>512)
})

test('local photo keeps full declared extent, dimensions, source and seasonal date, but excludes source filepath',async t=>{
  const dir=await scratch(t),out=join(dir,'out')
  const conf={...site,aerial:{type:'local',file:'region.jpg',source:'survey',period:'2024年度',periodEn:'FY 2024'},
    sources:[{id:'survey',title:'県のオルソ画像',titleEn:'Regional orthophoto',url:'https://example.org/'}]}
  const image=Buffer.from(jpeg)
  image.writeUInt16BE(809,7)
  image.writeUInt16BE(1024,9)
  await writeFile(join(dir,'region.jpg'),image)
  const data=await buildAerial(out,conf,dir)
  assert.equal(data.type,'local')
  assert.equal(data.url,conf.sources[0].url)
  assert.equal(data.periodEn,'FY 2024')
  assert.equal(data.credit,'県のオルソ画像（加工）')
  assert.deepEqual(data.tiles,[{src:'aerial/ortho.jpg',bounds:site.bounds,width:1024,height:809}])
  assert.deepEqual(await readFile(join(out,data.tiles[0].src)),image)
  assert.equal(JSON.stringify(data).includes('region.jpg'),false)
  await assert.rejects(buildAerial(out,{...conf,sources:[]},dir),/source ID/)
  await assert.rejects(buildAerial(out,{...conf,aerial:{...conf.aerial,file:'../region.jpg'}},out),/outside site directory/)
  image.writeUInt16BE(8192,9)
  await writeFile(join(dir,'region.jpg'),image)
  await assert.rejects(buildAerial(out,conf,dir),/4096 px/)
})
