import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {review} from '../scripts/verify.mjs'
import {readSite,validate} from '../scripts/validate.mjs'

const garden=await readSite(new URL('../examples/garden.json',import.meta.url))
const castle=await readSite(new URL('../examples/castle.json',import.meta.url))
const gates=await readSite(new URL('../examples/gates.json',import.meta.url))

test('init takes a name, creates a research draft, and never overwrites existing work',async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'guide-init-'))
  t.after(()=>rm(cwd,{recursive:true,force:true}))
  const run=(script,...args)=>spawnSync(process.execPath,
    [join(import.meta.dirname,'../scripts',script+'.mjs'),...args],{cwd,encoding:'utf8'})
  const read=file=>readFile(join(cwd,file),'utf8').then(JSON.parse)
  for(const name of ['  ','地'.repeat(101)])assert.match(run('init',name).stderr,/例: node scripts\/init\.mjs/)
  assert.equal(run('init',' 松本城 ').status,0)
  const draft=await read('site.json')
  assert.equal(draft.name,'松本城')
  assert.match(draft.id,/^[a-z][a-z0-9_-]{0,49}$/)
  for(const key of ['bounds','sources','points','routes'])assert.deepEqual(draft[key],[])
  assert.equal(draft.terrain.type,'gsi')
  assert.equal(draft.aerial.type,'gsi')
  assert.match(run('validate').stderr,/site\.intro/)
  assert.match(run('init','別の場所').stderr,/EEXIST/)
  assert.deepEqual(await read('site.json'),draft)
  assert.equal(run('init','松本城','copy.json').status,0)
  assert.deepEqual(await read('copy.json'),draft)
})

test('examples preserve real route geometry, distinct viewpoints and map attribution',()=>{
  for(const [site,metres] of [[garden,[1289]],[castle,[260,465]]]){
    const {toLocal,width,height}=globalThis.localGrid(site.bounds)
    assert.deepEqual(site.grid,{width,height})
    assert.equal(site.terrain.type,'gsi')
    assert.ok(site.sources.some(s=>s.url==='https://www.openstreetmap.org/copyright'))
    for(const key of ['buildings','paths','trees','water'])assert.ok(site.map[key].length)
    const distance=([x,y],[a,b])=>Math.hypot(x-a,y-b)
    const pins=new Map(site.points.map(p=>[p.id,toLocal(p.at)]))
    const lengths=site.routes.map(route=>{
      const path=route.path.map(toLocal)
      // Stops are on the footway, pins can be inside a building or pond.
      for(const s of route.stops)assert.ok(distance(pins.get(s.point),path[s.vertex])<20,s.point)
      return Math.round(path.slice(1).reduce((sum,p,i)=>sum+distance(path[i],p),0))
    })
    assert.deepEqual(lengths,metres)
  }
})

test('garden is a bilingual loop with a return leg after the last narration',()=>{
  assert.equal(garden.en.name,'Shinjuku Gyoen')
  const [route]=garden.routes
  assert.deepEqual(route.stops.map(s=>s.point),['gate','woods','pond','tea','garden'])
  assert.deepEqual(route.path.at(-1),route.path[0])
  const last=route.stops.at(-1)
  assert.ok(last.vertex<route.path.length-1)
  assert.match(last.next,/新宿門/)
  assert.match(last.en.next,/Shinjuku Gate/)
  assert.equal(garden.points.flatMap(p=>p.cards).length,14)
})

test('castle demonstrates Japanese-only routes, a manual stop and shared destinations',()=>{
  assert.equal(castle.en,undefined)
  assert.equal(castle.points.length,9)
  const [stone,town]=castle.routes
  assert.equal(town.stops.find(s=>s.point==='bridge').radius,null)
  for(const route of [stone,town]){
    assert.deepEqual(route.stops.slice(-3).map(s=>s.point),['iron','honmaru','keep'])
    assert.equal(route.stops.at(-1).vertex,route.path.length-1)
  }
})

function gardenInput(){
  const site=structuredClone(garden)
  delete site.grid // readSite adds this downstream of validation.
  return site
}
test('point-to-point routes can omit map artwork, trigger radius and the final instruction',()=>{
  const site=gardenInput()
  delete site.map
  const route=site.routes[0],end=route.stops.at(-1)
  route.path.length=end.vertex+1
  delete end.radius
  delete end.next
  delete end.en
  site.terrain={type:'flat'}
  assert.deepEqual(validate(site),garden.grid)
})

// Mutate an otherwise valid config to check that the error identifies the bad field.
function invalid(change,pattern){
  const site=gardenInput()
  change(site,site.points[0],site.routes[0])
  assert.throws(()=>validate(site),pattern,String(change))
}

test('reject stray unpublished fields and partial English in a Japanese-only guide',()=>{
  invalid(s=>s.privateMemo='internal',/site\.privateMemo/)
  invalid((s,p)=>p.cards[0].en.draft='internal',/cards\.en\.draft/)
  invalid((s,p,r)=>r.stops[1].notes='internal',/stops\.notes/)
  invalid(s=>delete s.en,/set site\.en/)
})

test('source URLs, identifiers, citations and terrain provenance',()=>{
  for(const url of ['javascript:alert(1)','data:text/html,hi','/map','https://a:b@example.org','https://'])
    invalid(s=>s.sources[0].url=url,/map\.url/)
  invalid(s=>s.id='../site',/lowercase id/)
  for(const key of ['sources','points','routes'])invalid(s=>s[key].push(s[key][0]),/duplicate id/)
  invalid(s=>s.sources[0].note=' ',/map\.note/)
  invalid(s=>s.sources[0].titleEn=123,/map\.titleEn/)
  invalid(s=>s.sources[0].noteEn=null,/map\.noteEn/)
  invalid((s,p)=>p.source='missing',/gate .*unknown source/)
  invalid((s,p)=>p.cards[1].source='missing',/gate\.cards .*unknown source/)
  invalid((s,p,r)=>r.source='missing',/short .*unknown source/)
  invalid(s=>s.terrain.type='auto',/terrain\.type/)
  invalid(s=>s.terrain={type:'grid',file:'scan.json'},/terrain\.source/)
  invalid(s=>s.terrain={type:'grid',source:'map'},/terrain\.file/)
})

test('WGS84 order, local bounds and map geometry',()=>{
  for(const bounds of [[140,35,139,36],[139,35,140,36],[139,35,139.000001,35.001],[0,90,1,91]])
    invalid(s=>s.bounds=bounds,/bounds/)
  invalid((s,p)=>p.at.reverse(),/gate\.at/)
  invalid((s,p,r)=>r.path[3]=[NaN,35],/short\.path\[3\]/)
  invalid(s=>s.map.trees.push([0,0]),/map\.trees/)
  invalid(s=>s.map.paths[0].length=1,/map\.paths/)
  for(const key of ['water','buildings'])invalid(s=>s.map[key][0].length=2,/map\./)
  invalid(s=>s.map.border.length=2,/map\.border/)
})

test('stops refer to distinct points in walking order with sensible trigger radii',()=>{
  invalid((s,p,r)=>r.path.fill(r.path[0]),/empty path/)
  invalid((s,p,r)=>r.stops.length=1,/short\.stops/)
  invalid((s,p,r)=>r.stops[0].point='missing',/unknown stop/)
  invalid((s,p,r)=>r.stops[1].point=p.id,/duplicate stop/)
  for(const vertex of [-1,0,1.5,2**20])
    invalid((s,p,r)=>r.stops[1].vertex=vertex,/short\.woods/)
  for(const radius of ['10',0,-1,61])
    invalid((s,p,r)=>r.stops[0].radius=radius,/radius/)
  invalid((s,p,r)=>delete r.stops[0].next,/short\.gate\.next/)
  invalid((s,p,r)=>{
    delete r.stops.at(-1).next
    delete r.stops.at(-1).en
  },/short\.garden\.next/)
})

test('bilingual guides require complete translations, readings and valid question cards',()=>{
  invalid(s=>s.en.intro='',/site\.en\.intro/)
  invalid(s=>s.en.phonemes.gyoen=1,/en\.phonemes/)
  invalid(s=>s.readings['園路']='',/readings/)
  invalid((s,p)=>delete p.kana,/gate\.kana/)
  invalid((s,p)=>delete p.en,/gate\.en/)
  invalid((s,p,r)=>delete r.en.name,/short\.en\.name/)
  invalid((s,p,r)=>delete r.stops.at(-1).en.next,/short\.garden\.en\.next/)
  invalid((s,p)=>p.cards.length=1,/gate\.cards/)
  invalid((s,p)=>p.cards[0].en.aliases=[' '],/gate\.cards\.en\.aliases/)
  invalid((s,p)=>p.cards[0].en.a='x'.repeat(401),/gate\.cards\.en\.a/)
  invalid((s,p)=>p.cards[0].q='？',/empty or duplicate question/)
  invalid((s,p)=>p.cards[0].q=' ビスタって何!',/duplicate question/)
  invalid((s,p)=>p.cards[0].en.q=p.cards[1].en.q.toUpperCase(),/duplicate question/)
})

test('full Matsumoto Castle covers the official highlights on three different walks',async()=>{
  assert.deepEqual(review(gates),{points:16,routes:3,questions:82,manual:[],findings:[]})
  assert.equal(gates.name,'松本城')
  assert.equal(gates.sections.length,4)
  assert.equal(gates.aerial.type,'local')
  assert.equal(gates.aerial.period,'2024年度')
  assert.deepEqual(gates.routes.map(r=>r.id),['moats','garden','short'])
  assert.deepEqual(gates.accessMap,{center:'tenshu',entrances:['park','taiko']})
  assert.equal(gates.routes[1].access,'有料区間あり')
  assert.ok(gates.routes[0].stops.filter(s=>['ninomaru','okane'].includes(s.point)).every(s=>s.radius===null))
  assert.equal(gates.map.landmarks.length,6)
  const ids=gates.points.map(p=>p.id)
  for(const k of ['taiko','kuro','inner','west','uzumi','honmaru','ninomaru','tenshu','inui','tatsumi','tsukimi'])
    assert.ok(ids.includes(k),k)
  assert.doesNotMatch(JSON.stringify(gates),/甲府城|新宿御苑|新府城/)
  assert.equal(gates.points.filter(p=>p.photo).length,8)
  for(const p of gates.points)if(p.photo){
    const bytes=await readFile(new URL('../examples/'+p.photo.file,import.meta.url))
    assert.equal(bytes.subarray(8,12).toString(),'WEBP')
  }
})
test('final checks flag the old two-stop trial, missing imagery or incomplete questions',()=>{
  const s=structuredClone(gates)
  s.aerial={type:'none',reason:'資料不足'}
  s.points=s.points.slice(0,2)
  s.points[0].cards.splice(2)
  delete s.sections
  const issues=review(s).findings.join(' ')
  for(const msg of ['試走版','目次','航空写真','質問'])assert.ok(issues.includes(msg),msg)
})
test('imagery, point photos, sections and landmark footprints are validated',()=>{
  for(const [change,pattern] of [
    [s=>s.aerial.file='../x.jpg',/aerial.file/],
    [s=>s.aerial.source='absent',/aerial.source/],
    [s=>s.accessMap.center='does-not-exist',/accessMap.center/],
    [s=>s.accessMap.entrances=['park','park'],/accessMap.entrances/],
    [s=>s.accessMap.entrances=['absent'],/accessMap.entrances/],
    [s=>s.accessMap.origin='private',/unexpected field/],
    [s=>s.aerial={type:'none'},/aerial.reason/],
    [s=>s.aerial={type:'gsi',zoom:35},/aerial.zoom/],
    [s=>s.sections[1].points.push('kuro'),/repeated point/],
    [s=>s.sections.pop(),/missing a point/],
    [s=>s.points.find(p=>p.photo).photo.file='../other.jpg',/photo/],
    [s=>s.map.landmarks[0].building=1000,/footprint/]
  ]){
    const s=structuredClone(gates);delete s.grid
    change(s)
    assert.throws(()=>validate(s),pattern)
  }
})
