// Optional after build: Playwright plus Chromium. No recordings or external APIs.
// The only device stub is getUserMedia: feed the local TTS into a MediaStream.
// The app's real capture, silence detection, recognizer and output run unchanged.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {serve} from '../scripts/serve.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM||process.env.CHROMIUM_PATH||undefined,
  args:['--autoplay-policy=no-user-gesture-required']
})
const server=serve(0)
try{
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/?feedback=1&stop=1'
  if(await exercise('ja',url))await exercise('en',url)
}finally{
  await browser.close()
  server.close()
}

async function exercise(lang,url){
  const page=await browser.newPage({viewport:{width:410,height:815}})
  page.setDefaultTimeout(75000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',req=>{
    if(/^https?:/.test(req.url())&&!req.url().startsWith(url.split('?')[0]))errors.push(req.url())
  })
  await page.addInitScript(()=>{
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args)
        this.addEventListener('message',({data})=>{
          if(data.type==='result')window.lastTranscript=data.text
        })
      }
    }
    navigator.mediaDevices.getUserMedia=async()=>{
      const ctx=new AudioContext()
      const output=ctx.createMediaStreamDestination()
      await ctx.resume()
      const en=window.guideLang==='en'
      const worker=new Worker(en?'vincent/worker.mjs':'tts/worker.js',{type:'module'})
      worker.onmessage=({data})=>{
        if(data.type!=='audio')return
        const node=ctx.createBufferSource()
        node.buffer=ctx.createBuffer(1,data.pcm.length,data.rate)
        node.buffer.getChannelData(0).set(data.pcm)
        node.connect(output)
        node.start()
      }
      window.speakQuestion=(id,text)=>worker.postMessage({
        type:'speak',id,voice:en?'vincent':'yamato',tone:'standard',text
      })
      return output.stream
    }
  })
  await page.goto(url+'&lang='+lang)
  const {id,bilingual,count}=await page.evaluate(()=>({id:SITE.id,bilingual:!!SITE.en,count:SITE.points.length}))
  const click=selector=>page.locator('#'+selector).click()
  const report=()=>page.evaluate(key=>JSON.parse(sessionStorage[key]),id+'.feedback.v1')
  await click('conversation')
  await click('agree')
  const questions=lang==='ja'?['ここはどこですか？','次はどこ？']:['Where am I?','Next stop.']
  let previous=''
  for(const [index,text] of questions.entries()){
    if(index&&count<2)break
    await page.locator('#finish-voice').waitFor({state:'visible'})
    await page.evaluate(([id,text])=>speakQuestion(id,text),[index+1,text])
    await page.waitForFunction(last=>window.lastTranscript&&window.lastTranscript!==last,previous)
    previous=await page.evaluate(()=>window.lastTranscript)
    await page.locator('#finish-voice').waitFor({state:'visible'})
    assert.equal(await page.locator('#conversation').getAttribute('aria-pressed'),'true')
    const {answer,expected}=await page.evaluate(i=>{
      const point=SITE.points[i]
      const localized=guideLang==='en'?point.en:point
      return {answer:document.querySelector('#reply').textContent,expected:localized.intro}
    },index)
    assert.equal(answer,expected)
    console.log(lang,'·',previous,'→ stop',index+1)
  }
  await click('conversation')
  await click('mark-silent')
  await click('recover-feedback')
  await page.waitForFunction(key=>{
    const rows=JSON.parse(sessionStorage[key]).recent.map(r=>r.event)
    return rows.includes('reset')&&rows.lastIndexOf('clock-advanced')>rows.lastIndexOf('reset')
  },id+'.feedback.v1')
  await click('replay')
  await click('open-report')
  const displayed=await page.locator('#report-json').inputValue()
  const data=await report()
  assert.equal(data.incidents.length,1)
  assert.ok(data.recent.some(r=>r.event==='mic-decode'))
  assert.ok(!displayed.includes(previous))
  assert.doesNotMatch(displayed,/latitude|longitude|recording|question/i)
  await click('close-report')
  // Simulate an unavailable output context. The generated PCM must still be playable.
  await page.reload()
  await page.evaluate(()=>{window.AudioContext=window.webkitAudioContext=undefined})
  await click('replay')
  await page.locator('#player').waitFor({state:'visible'})
  await click('close-player')
  assert.deepEqual(errors,[])
  console.log(lang,'· continuous chat, recovery, private log, manual player')
  await page.close()
  return bilingual
}
