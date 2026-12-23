// Simulated iOS audio session, actual narration/capture controllers, no hardware.
// The audio session category is testable here; physical speaker routing is not.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'

import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=process.env.GUIDE_TEST_DIST||fileURLToPath(new URL('../scripts/voice-overrides/',import.meta.url))
const scripts=['microphone.js','narration.js'].map(file=>readFileSync(resolve(root,file),'utf8'))
const voicePath=process.env.GUIDE_TEST_DIST?resolve(root,'voice.js'):new URL('../src/voice.js',import.meta.url)
assert.match(readFileSync(voicePath,'utf8'),/mediaPlayback:\s*\(\)=>!!input\?\.mediaPlayback/,'voice controller must pass the media route to narration')
async function exercise(en,legacy=false){
  let now=0,seq=0,port,asr,tts,source,context,contexts=0,modules=0,greets=0
  const elements={},timers=new Map(),tracks=[],pending=[],routes=[],asked=[],jobs=[],posts=[],trace=[],handlers={}
  const audioSession={get type(){return this.value||'auto'},set type(value){
    if(value==='playback')assert(tracks.every(t=>t.stopped),'release actual tracks before playback')
    routes.push(value);this.value=value
  }}
  const el=id=>elements[id]??={style:{},classList:{toggle(){}},setAttribute(k,v){this[k]=v},
    getAttribute(k){return this[k]},showModal(){this.open=true},close(){this.open=false},addEventListener(k,f){this['on'+k]=f}}
  const click=id=>el(id).onclick()
  const add=(k,f)=>handlers[k]=f
  function advance(ms){
    const end=now+ms
    while(true){
      const [id,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0]||[]
      if(!t||t.at>end)break
      timers.delete(id);now=t.at;t.fn()
    }
    now=end
  }
  class Node{connect(){} disconnect(){this.disconnected=true}}
  class AudioContext{
    constructor(){contexts++;context=this}
    state='running';sampleRate=48000;currentTime=1
    audioWorklet={addModule:async()=>{modules++}}
    async resume(){this.state='running'}
    async close(){this.state='closed'}
    createMediaStreamSource(s){assert(!s.getTracks()[0].stopped);return new Node()}
    createGain(){return Object.assign(new Node(),{gain:{}})}
    createBuffer(ch,n,rate){return {duration:n/rate,copyToChannel(){}}}
    createBufferSource(){
      return Object.assign(new Node(),{start(at){if(at!=null)source=this},stop(){this.stopped=true}})
    }
  }
  class AudioWorkletNode extends Node{
    constructor(){super();port=this.port={close(){this.closed=true}}}
  }
  class Worker{
    constructor(file){if(/^(en-)?asr\//.test(file))asr=this;else tts=this}
    postMessage(data){if(this===asr&&data.type==='recognize')jobs.push(data);else if(this===tts)posts.push(data)}
    emit(data){this.onmessage({data})}
    terminate(){}
  }
  const env=vm.createContext({isSecureContext:true,location:{search:legacy?'?audio=legacy':''},AudioContext,AudioWorkletNode,Worker,Float32Array,
    guide:{pronunciations:[]},navigator:{userAgent:'iPhone',audioSession,mediaDevices:{getUserMedia(opts){
      assert(opts.audio&&!opts.video)
      if(!legacy)assert.equal(audioSession.type,'play-and-record')
      return new Promise((resolve,reject)=>pending.push({grant(){
        const t={enabled:true,stopped:false,stop(){this.stopped=true}}
        tracks.push(t)
        resolve({getTracks:()=>[t],getAudioTracks:()=>[t]})
        return t
      },reject}))
    }}},document:{getElementById:el,addEventListener:add},addEventListener:add,
    performance:{now:()=>now},setTimeout(fn,ms){timers.set(++seq,{fn,at:now+ms});return seq},
    clearTimeout:id=>timers.delete(id),setInterval(){return ++seq},clearInterval(){}})
  env.window=env.top=env.self=env
  scripts.forEach(s=>vm.runInContext(s,env))
  let mic
  const narrator=env.makeNarration({english:en,player:{},status:{},
    timing(){},trace:(event,fields)=>trace.push({event,...fields}),
    continuous:()=>mic.continuous,mediaPlayback:()=>mic.mediaPlayback})
  function speak(){
    mic.pause()
    narrator.play({text:'Guide',voice:en?'vincent':'yamato',tone:'standard',
      playing(){},done(){narrator.stop();mic.resume()},error:assert.fail,controls:assert.fail})
  }
  mic=(en?env.makeEnglishVoiceInput:env.makeVoiceInput)({
    ask(t){asked.push(t);speak()},silence:()=>narrator.stop(),note(){},prime:()=>narrator.prime(),
    started(){greets++;speak()},trace:(event,fields)=>trace.push({event,...fields})
  })
  assert.equal(mic.mediaPlayback,!legacy)
  const grant=async()=>{const t=pending.shift().grant();await tick();return t}
  const begin=()=>{click('conversation');click('agree')}
  function finishNarration(){
    const id=posts.findLast(p=>p.type==='speak').id
    tts.emit({type:'audio',id,last:true,text:'Guide',pcm:new Float32Array(24000).fill(.1),rate:24000})
    assert.equal(audioSession.type,legacy?'play-and-record':'playback')
    assert(tracks.every(t=>legacy?!t.enabled&&!t.stopped:t.stopped))
    source.onended()
    assert.equal(audioSession.type,legacy?'play-and-record':'playback','guard must not switch to recording early')
  }
  function feed(n,value=0,p=port){
    for(let i=0;i<n;i++)p.onmessage({data:new Float32Array(1024).fill(value)})
  }
  const say=()=>{feed(20,.08);feed(40)}
  const answer=text=>asr.emit({type:'result',id:jobs.at(-1).id,text})
  async function reopen(){
    advance(449)
    assert.equal(pending.length,0)
    advance(1)
    assert.equal(pending.length,1)
    const t=await grant()
    assert(t.enabled&&!t.stopped)
    assert.equal(el('voice-state').textContent,en?'Listening…':'聞いています')
    return t
  }

  begin()
  const first=await grant(),oldPort=port
  assert(legacy?!first.stopped&&!first.enabled:first.stopped&&oldPort.closed)
  assert.equal(greets,1)
  asr.emit({type:'ready'});tts.emit({type:'ready'})
  finishNarration()
  if(legacy){
    advance(450)
    assert.equal(pending.length,0,'legacy reuses the original stream')
    assert(first.enabled&&!first.stopped)
    say();answer(en?'Where am I?':'ここは？');finishNarration();advance(450)
    assert.equal(asked.length,1)
    assert(first.enabled&&!first.stopped)
    mic.stop()
    assert(first.stopped&&oldPort.closed&&!mic.active)
    assert.equal(audioSession.type,'auto')
    console.log((en?'English':'Japanese')+' legacy: existing stream reused and released on exit')
    return
  }
  const next=await reopen()
  const savedAsr=asr, savedContexts=contexts
  feed(20,.08,oldPort);feed(40,0,oldPort)
  assert.equal(jobs.length,0,'queued packets from an old capture are ignored')
  say()
  assert(next.stopped&&port.closed,'release before ASR begins')
  assert.equal(audioSession.type,'playback')
  answer(en?'Who built it?':'誰が建てたの？')
  assert.equal(asked.length,1)
  finishNarration()
  const third=await reopen()
  assert.equal(contexts,savedContexts,'reuse the user-unlocked audio contexts')
  assert.equal(modules,1,'reuse the worklet module')
  assert.equal(asr,savedAsr,'reuse the local ASR model')
  say();answer(en?'Tell me more':'もっと詳しく')
  assert(third.stopped&&asked.length===2)
  finishNarration();await reopen()
  say();answer(en?'Goodbye':'おしまい')
  assert(!mic.continuous&&tracks.every(t=>t.stopped))
  assert.equal(audioSession.type,'auto')

  // Pin/playback interrupts a pending automatic mic reopen.
  begin();await grant();finishNarration();advance(450)
  const old=pending.shift()
  speak()
  assert.equal(audioSession.type,'playback')
  const late=old.grant();await tick()
  assert(late.stopped&&mic.continuous)
  finishNarration();await reopen()
  // Cancellation during the next automatic reopen must not resurrect capture.
  say();answer(en?'What is this?':'ここは？');finishNarration();advance(450)
  mic.stop()
  const cancelled=await grant()
  assert(cancelled.stopped&&!mic.active)
  assert.equal(audioSession.type,'auto')

  // Browsers that reject a second request must fail safely with an explicit retry.
  begin();await grant();finishNarration();advance(450)
  pending.shift().reject({name:'NotAllowedError'});await tick()
  assert(!mic.active&&el('privacy').open)
  assert.equal(el('agree').textContent,en?'Retry chat':'会話を再試行')
  assert.equal(audioSession.type,'auto')
  click('cancel')
  assert.equal(pending.length,0)
  assert.equal(timers.size,0)
  assert(trace.some(e=>e.event==='mic-released'&&e.session==='playback'))
  assert(routes.includes('play-and-record')&&routes.includes('playback'))
  console.log((en?'English':'Japanese')+' iOS route: release before speech, 2 automatic turns, stale grants/PCM, permission recovery and exit OK')
}
await exercise(false)
await exercise(true)

await exercise(false,true)
await exercise(true,true)
