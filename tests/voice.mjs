// Optional integration test. Run after building a guide with Node 24.
// Actual models run in workers without network access or a microphone.
import assert from 'node:assert/strict'
import {on} from 'node:events'
import {readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isMainThread,parentPort,Worker,workerData} from 'node:worker_threads'

const root=resolve(process.argv[2]||join(import.meta.dirname,'../dist'))
const local=file=>pathToFileURL(join(root,file)).href

if(!isMainThread){
  globalThis.self=globalThis
  globalThis.postMessage=(data,transfer)=>parentPort.postMessage(data,transfer)
  globalThis.fetch=async url=>{
    const u=new URL(url)
    assert.equal(u.protocol,'file:','Model requested a network resource')
    const type=u.pathname.endsWith('.wasm')?'application/wasm':'application/octet-stream'
    return new Response(await readFile(u),{headers:{'Content-Type':type}})
  }
  await import(workerData.url)
  parentPort.on('message',data=>self.onmessage({data}))
}else{
  const script=await readFile(join(root,'site.js'),'utf8')
  const site=JSON.parse(JSON.parse(script.trim().slice('window.SITE=JSON.parse('.length,-1)))
  await search(site)
  await socialTalk()
  await roundTrip(site,false)
  if(site.en){
    const {tokenize}=await import(local('vincent/phonemes.mjs'))
    const lines=[site.en.intro,site.en.name]
    for(const point of site.points){
      lines.push(point.en.name,point.en.intro)
      for(const card of point.cards)lines.push(card.en.q,card.en.a)
    }
    for(const route of site.routes){
      lines.push(route.en.name,route.en.intro)
      for(const stop of route.stops)if(stop.en?.next)lines.push(stop.en.next)
    }
    for(const text of lines)assert.ok(tokenize(text).length)
    console.log('Kitten · '+lines.length+' English lines checked')
    await roundTrip(site,true)
  }
}

async function run(file,task){
  const worker=new Worker(new URL(import.meta.url),{workerData:{url:local(file)}})
  const messages=on(worker,'message',{signal:AbortSignal.timeout(120000)})
  const send=data=>worker.postMessage(data)
  const read=async type=>{
    for(;;){
      const {value:[m]}=await messages.next()
      if(m.type==='progress')continue
      assert.equal(m.type,type,file+': '+(m.error||m.type))
      return m
    }
  }
  try{return await task(send,read)}
  finally{await worker.terminate()}
}
async function search(site){
  await run('search/worker.js',async (send,read)=>{
    const docs=site.documents
    send({type:'init',docs,names:site.points.map(p=>p.name)})
    await read('ready')
    const doc=docs.find(d=>d.card>=0)||docs[0]
    send({type:'query',id:1,text:doc.title,loc:doc.loc})
    const {matches}=await read('match')
    assert.ok(matches.length)
    for(const m of matches){
      assert.equal(docs[m.id].loc,doc.loc)
      assert.ok(Number.isFinite(m.score))
    }
    console.log('Ruri · '+docs.length+' indexed documents')
  })
}

async function roundTrip(site,english){
  const text=english?'Where am I?':'ここはどこですか？'
  const tts=english?'vincent/worker.mjs':'tts/worker.js'
  const voices=english?['vincent','eleanor','iris']:['yamato','mio']
  const pcm=await run(tts,async (send,read)=>{
    await read('ready')
    let audio
    for(const [id,voice] of voices.entries()){
      send({type:'speak',id:id+1,text,voice,tone:'standard'})
      const result=await read('audio')
      assert.equal(result.last,true)
      assert.equal(result.rate,24000)
      assert.ok(result.pcm.every(Number.isFinite))
      assert.ok(result.pcm.some(v=>Math.abs(v)>.01))
      if(!audio)audio=result.pcm
    }
    // Resample 24 kHz float to 16 kHz signed PCM for the recognizer.
    const samples=new Int16Array(Math.floor(audio.length*2/3))
    for(let i=0;i<samples.length;i++){
      const j=Math.floor(i*1.5)
      const v=i%2?audio[j]+2*audio[j+1]:2*audio[j]+audio[j+1]
      samples[i]=Math.round(32767*Math.min(1,Math.max(-1,v/3)))
    }
    return samples
  })
  const asr=english?'en-asr/worker.mjs':'asr/worker.js'
  await run(asr,async (send,read)=>{
    await read('ready')
    if(!english){
      const names=site.points.map(p=>[p.name,p.kana.replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96))])
      send({type:'names',names})
    }
    send({type:'recognize',id:1,pcm})
    const result=await read('result')
    assert.match(result.text,english?/where/i:/ここ|ココ|どこ|ドコ/)
    console.log(voices.join(' / ')+' · '+text+' → '+result.text)
  })
}

async function socialTalk(){
  await run('tiny/worker.js',async(send,read)=>{
    send({type:'load'})
    const ready=await read('ready')
    assert.ok(ready.bytes>29000000)
    for(const [i,[question,expected]] of [
      ['いい天気ですね。','散策するには気持ちのいい日ですね。'],
      ['景色がきれいですね。','思わず見とれてしまうような景色ですね。']
    ].entries()){
      send({type:'ask',id:i+1,question})
      const answer=await read('answer')
      assert.equal(answer.id,i+1)
      assert.equal(answer.text,expected)
      console.log('Meguru · '+answer.text+' · '+answer.ms+' ms')
    }
  })
}
