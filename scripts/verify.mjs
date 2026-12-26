// Final review is stricter than a development build. A small smoke test can
// still be built and viewed without being mistaken for a finished site.
import {readFile,stat} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {readAsset} from './assets.mjs'
import {createHash} from 'node:crypto'
import manifest from './voice-assets.json' with {type:'json'}
import {readSite} from './validate.mjs'

export function review(site){
  const findings=[]
  const require=(ok,message)=>{if(!ok)findings.push(message)}
  const seen=new Set(site.routes.flatMap(r=>r.stops.map(s=>s.point)))
  const entries=site.points.flatMap(p=>p.cards)
  require(site.points.length>2,'入口ともう1地点だけの試走版です。公式図の主要な見どころを調べてください。')
  require(!!site.sections?.length,'公式図や資料の出典を付け、全地点をエリア別の目次にまとめてください。')
  require(!!site.en,'英語の案内・質問・道順が揃っていません。')
  require(site.terrain.type!=='flat','実標高の地形を確認できていません。')
  require(site.aerial?.type!=='none','航空写真がありません。'+(site.aerial?.reason||''))
  require(seen.size>2,'2地点だけの導線です。複数の見どころを巡る道を確認してください。')
  require(site.routes.some(r=>r.stops.some(s=>s.radius!==null)),'自動案内できる見学位置がありません。')
  require(new Set(site.sources.map(s=>s.url)).size>=2,'案内図に加えて管理者・自治体等の資料を照合してください。')
  for(const p of site.points){
    require(p.cards.length>=3,p.name+'の質問が少なすぎます。目の前の特徴・理由・背景を掘り下げてください。')
    for(const lang of site.en?['ja','en']:['ja']){
      const cards=p.cards.map(c=>lang==='en'?c.en:c)
      require(new Set(cards.map(c=>c.a.trim())).size===cards.length,p.name+'の回答が重複しています。')
    }
  }
  return {findings,points:site.points.length,routes:site.routes.length,questions:entries.length,
    manual:site.points.filter(p=>!seen.has(p.id)).map(p=>p.name)}
}

export async function verify(file,out=resolve(import.meta.dirname,'../dist')){
  const config=await readSite(file)
  const result=review(config)
  if(result.findings.length)throw Error(result.findings.join('\n'))
  const js=await readFile(join(out,'site.js'),'utf8')
  const m=js.trim().match(/^window\.SITE=JSON\.parse\((.*)\)$/s)
  if(!m)throw Error('Invalid dist/site.js')
  const built=JSON.parse(JSON.parse(m[1]))
  for(const k of Object.keys(config)){
    if(!['grid','aerial','terrain'].includes(k)&&!same(built[k],config[k]))throw Error('Rebuild after changing '+k)
  }
  if(!built.aerial?.tiles?.length||built.aerial.type!==(config.aerial?.type||'gsi')||
      config.terrain.type!==built.terrain.type||built.documents.length!==result.points+result.questions)
    throw Error('Incomplete or stale guide output. Rebuild first.')
  const assets=['index.html','app.js','map.js','landmark.js','field.js','voice.js','microphone.js','narration.js','audio-log.js','conversation.js','social.js','tiny/worker.js','tiny/social-route.js','tiny/tokenizer.js',
    'search/vectors.bin','search/worker.js','asr/worker.js','tts/worker.js','en-asr/worker.mjs','vincent/worker.mjs',
    ...built.aerial.tiles.map(t=>t.src),...config.points.flatMap(p=>p.photo?[p.photo.file]:[])]
  for(const path of assets){
    const info=await stat(join(out,path))
    if(!info.isFile()||!info.size)throw Error('Missing runtime: '+path)
  }
  for(const [file,expected] of Object.entries(manifest).filter(([file])=>file.startsWith('social-model/'))){
    if(createHash('sha256').update(await readAsset(out,file)).digest('hex')!==expected)throw Error('Invalid social model asset: '+file)
  }
  const bytes=async path=>readFile(join(dirname(resolve(file)),path))
  if(config.aerial?.type==='local'&&!(await bytes(config.aerial.file)).equals(await readFile(join(out,built.aerial.tiles[0].src))))
    throw Error('Outdated orthophoto')
  if((await stat(join(out,'elevation.bin'))).size!==built.grid.cols*built.grid.rows*4)throw Error('Incomplete terrain')
  return {...result,aerial:built.aerial.credit}
}
if(import.meta.main){
  const result=await verify(process.argv[2]||'site.json')
  console.log(result.points+'地点、'+result.routes+'ルート、'+result.questions+'問（日英） · '+result.aerial)
  if(result.manual.length)console.log('経路外の手動地点',result.manual.join('、'))
  console.log('出力の検査完了。公式マップとの網羅性、通行制限、音声と実機の確認は別に行ってください。')
}
