// Reuse the tested browser workers without hosting a second copy of their model
// weights in git. Only the build fetches from the pinned sources. Visitors load
// everything, including modules in Workers, from the resulting site.
import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import manifest from './voice-assets.json' with { type: 'json' }

// The three small browser controllers are maintained here, not fetched from
// an older published guide. Their bytes are checked by the same manifest.
const overrides=new Set(['microphone.js','narration.js','audio-log.js'])
const revision='4298f4372dcffa1175dfd7a8d474d65472786d53'
const origin='https://afjk.github.io/gyoen-guide/'
const pinned='https://raw.githubusercontent.com/afjk/gyoen-guide/'+revision+'/dist/'
const socialPinned='https://raw.githubusercontent.com/afjk/shinpu-guide/b5be2105e9879adb05c15e31e3ebde3c5d50d841/dist/'
const socialOrigin='https://afjk.github.io/shinpu-guide/'
const cmu='https://huggingface.co/KittenML/kitten-tts-2-nano/resolve/0843ae614780b04e4260c91b601e374c4b81250d/g2p/cmu_misaki_us.json'
const cmuHash='ae564e1a76df3501058a5ec99d135d016759c9475042fb6c3811374daee1ef04'
const run=promisify(execFile)
const hash=data=>createHash('sha256').update(data).digest('hex')
const cache=process.env.GUIDE_CACHE||join(homedir(),'.cache','guide-template','voice-v1')

async function checked(path,expected){
  const data=await readFile(path)
  if(hash(data)!==expected)throw Error('SHA-256 mismatch: '+path)
  return data
}
async function download(urls,expected){
  const path=join(cache,expected)
  try{return await checked(path,expected)}catch{}
  await mkdir(cache,{recursive:true})
  const temp=path+'.'+randomUUID()
  const errors=[]
  for(const url of urls){
    try{
      await run('curl',['-fsSL','--proto','=https','--retry','2','--max-time','120','-o',temp,url])
      const data=await checked(temp,expected)
      await rename(temp,path)
      return data
    }catch(err){errors.push(err.message);await rm(temp,{force:true})}
  }
  throw Error('Cannot obtain a verified voice dependency. Provide a matching GUIDE_ASSETS directory.\n'+errors.join('\n'))
}
async function acquire(file){
  const expected=manifest[file]
  if(overrides.has(file))return checked(join(import.meta.dirname,'voice-overrides',file),expected)
  if(process.env.GUIDE_ASSETS)return checked(join(process.env.GUIDE_ASSETS,file),expected)
  if(file.startsWith('social-model/'))return download([socialPinned+file,socialOrigin+file],expected)
  return download([origin+file,pinned+file],expected)
}

// Studio-friendly local files. The semantic index builder must use readAsset()
// too, so it sees exactly the same, unmodified ORT bytes as visitors do.
const parts={
  'search/ort.wasm':2,
  'social-model/v1/packed.bin':3,
  'asr/chibi-asr-int4.bin':2,
  'vincent/model.onnx':2,
  'en-asr/decoder_model_merged_quantized.onnx':3
}
export async function readAsset(out,file){
  const path=join(out,file)
  return parts[file]?Buffer.concat(await Promise.all(Array.from({length:parts[file]},(_,i)=>readFile(path+'.part'+i)))):readFile(path)
}
async function stage(out,file,data){
  const path=join(out,file)
  await mkdir(dirname(path),{recursive:true})
  const count=parts[file]
  if(!count)return writeFile(path,data)
  for(let i=0;i<count;i++){
    await writeFile(path+'.part'+i,data.subarray(Math.floor(i*data.length/count),Math.floor((i+1)*data.length/count)))
  }
}
function readerSource(english){
  const files=Object.fromEntries(Object.entries(parts).filter(([key])=>english||!englishFile(key)).map(([key,n])=>[key.split('/').pop(),n]))
  return `// Join model files in their original order before handing them to the runtime.
const parts=${JSON.stringify(files)}
export async function localFetch(path,options){
  const url=new URL(path,import.meta.url)
  const count=parts[url.pathname.split('/').pop()]
  if(!count)return fetch(url,options)
  const pieces=await Promise.all(Array.from({length:count},async (_,i)=>{
    const part=new URL(url)
    part.pathname+='.part'+i
    const r=await fetch(part,options)
    if(!r.ok)throw Error('Missing local model segment')
    return r.arrayBuffer()
  }))
  return new Response(new Blob(pieces))
}
`
}
const englishFile=file=>/^(vincent|en-asr)\//.test(file)
const katakana=s=>s.normalize('NFKC').replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96))
function readings(site){
  const terms=new Map()
  for(const p of [site,...site.points])if(p.kana)terms.set(p.name.normalize('NFKC'),katakana(p.kana))
  for(const [word,kana] of Object.entries(site.readings||{})){
    if(!word.trim()||typeof kana!=='string'||!kana.trim())throw Error('Invalid readings entry')
    terms.set(word.normalize('NFKC'),katakana(kana))
  }
  return [...terms].sort(([a],[b])=>b.length-a.length)
}

// The published frontend includes the source garden's special names. Keep the
// common vocabulary only. Select CMU words for this guide, not the entire book.
async function englishWords(site){
  const additions=Object.create(null)
  let raw
  if(process.env.GUIDE_CMU)raw=await checked(process.env.GUIDE_CMU,cmuHash)
  else if(!process.env.GUIDE_ASSETS)raw=await download([cmu],cmuHash)
  if(raw){
    const cmuWords=JSON.parse(raw)
    const input=JSON.stringify(site).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replaceAll('’',"'")
    for(const word of input.match(/[a-z]+(?:'[a-z]+)?/g)||[]){
      if(Object.hasOwn(cmuWords,word))additions[word]=cmuWords[word]
    }
  }
  for(const [word,phones] of Object.entries(site.en.phonemes||{})){
    if(!/^[a-z]+(?:'[a-z]+)?$/.test(word)||typeof phones!=='string'||!phones.trim())throw Error('Invalid English pronunciation: '+word)
    additions[word]=phones
  }
  return additions
}
// Approximation for romanised location names absent from CMU. Supply an
// explicit Kitten phone sequence in en.phonemes when pronunciation matters.
function romanised(word){
  const phones={shi:'ʃi',chi:'ʧi',tsu:'tsu',fu:'fu',sh:'ʃ',ch:'ʧ',th:'θ',ph:'f',ng:'ŋ',ck:'k',
    ou:'O',oo:'u',ee:'i',ai:'I',ei:'A',a:'ɑ',e:'ɛ',i:'i',o:'O',u:'u',r:'ɹ',g:'ɡ',j:'ʤ',x:'ks',y:'j',c:'k',q:'k'}
  return word.replaceAll("'","").replace(/shi|chi|tsu|fu|sh|ch|th|ph|ng|ck|ou|oo|ee|ai|ei|[a-z]/g,s=>phones[s]||s)
}
function customise(file,bytes,site,extras){
  if(file.startsWith('social-model/'))return bytes
  if(!/\.(?:m?js|txt)$/.test(file)||file==='tts/words.txt')return bytes
  let src=bytes.toString('utf8')
  function change(needle,replacement){
    if(typeof needle==='string'?!src.includes(needle):!needle.test(src))throw Error('Unexpected voice asset format: '+file+' / '+needle)
    src=src.replace(needle,()=>replacement)
  }
  if(/\/(NOTICE|SOURCES)\.txt$/.test(file)){
    src=src.replace(/^.*?\n/,'3D walking guide · '+file.split('/')[0]+'\n')
    if(Object.keys(parts).some(p=>dirname(p)===dirname(file)))src+='\nLarge files are served in consecutive parts. Reassembled model bytes are unchanged.\n'
  }
  if(['asr/worker.js','search/worker.js','vincent/worker.mjs','en-asr/moonshine.mjs'].includes(file)){
    change(/\bfetch\(/,'localFetch(')
    src="import {localFetch} from '../parts.js'\n"+src
  }
  if(file==='tts/core.js'){
    change(/^const terms = .*$/m,'const terms = '+JSON.stringify(readings(site)))
    change('Object.entries(terms)','terms')
    change('result.replaceAll(word,kana)','result.replaceAll(word,()=>kana)')
  }
  if(file==='tts/worker.js')change(/\(e\.g\. [^)]+\) /,'')
  if(file==='asr/worker.js'){
    change(/  const terms=\[[\s\S]*?  return text\.trim\(\)/,'  return text.trim()')
    change('if(names.length<2||stem.length<4','if(!names.length||stem.length<2')
    change('matches[1].dist<=','matches[1]?.dist<=')
  }
  if(file==='microphone.js'){
    change('guide.pronunciations',JSON.stringify(site.points.map(p=>[p.name,katakana(p.kana)])))
    change("if(en&&!el('direct-guide').hidden)","if(!el('direct-guide').hidden)")
  }
  if(file==='audio-log.js'){
    change("'gyoen.feedback.v1'",JSON.stringify(site.id+'.feedback.v1'))
    change("'gyoen-audio-'",JSON.stringify(site.id+'-audio-'))
  }
  if(file==='search/core.js')change(/'[^']+'(?=\nexport const documentText)/,JSON.stringify(site.name))
  if(file==='search/worker.js')change("'gyoen-ruri-v1'",JSON.stringify(site.id+'-ruri-v1'))
  if(file==='vincent/phonemes.mjs'){
    change('tools/check-vincent-words.mjs','tests/voice.mjs')
    change(/  showa:[\s\S]*?  \/\/ CMU subset/,'  // CMU subset')
    change("throw new Error('Missing guide pronunciation')",'return romanised(word)')
    change(/\/\/ Avoid guessing[^\n]+/,'// Known names use the site overrides below.')
    change(/const small = /,romanised.toString()+'\nObject.assign(words, '+JSON.stringify(extras)+')\nconst small = ')
    change('if (whole.length > 6) throw new Error(\'Unsupported guide number\')',"if (whole.length > 6) return [...whole].map(v=>small[+v]).join(' ')")
    change("if (/[^a-z' .!?,:;—…]/.test(normalized)) throw new Error('Unsupported guide text')","if (!/[a-z]/.test(normalized)) throw new Error('No English text to read')")
    change("const phones = sentence.replace(","const phones = sentence.replace(/[^a-z' .!?,:;—…]/g, ' ').replace(")
  }
  return src
}
export async function prepareAssets(out,site){
  await mkdir(out,{recursive:true})
  const extras=site.en?await englishWords(site):null
  const queue=Object.keys(manifest).filter(file=>site.en||!englishFile(file))
  const staged=await Promise.allSettled(Array.from({length:6},async ()=>{
    while(queue.length){
      const file=queue.shift()
      try{await stage(out,file,customise(file,await acquire(file),site,extras))}
      catch(error){queue.length=0;throw error}
    }
  }))
  for(const entry of staged)if(entry.status==='rejected')throw entry.reason
  await stage(out,'parts.js',readerSource(!!site.en))
  if(site.en){
    // ASR aliases are matched by the conversation layer after normalisation.
    await stage(out,'en-asr/terms.mjs',"export const guideTerms = text => text.trim()\n")
  }
}
