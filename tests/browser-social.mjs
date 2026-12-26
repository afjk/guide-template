// Real generated site: observe worker-ready and generated responses, not fallback text.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {serve} from '../scripts/serve.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const server=serve(0);await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port+'/'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'ja-JP'})
 page.setDefaultTimeout(60000)
 const errors=[],requests=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>requests.push(r.url()))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())})
 await page.addInitScript(()=>{
   window.socialEvents=[]
   window.Worker=class extends Worker{
     constructor(url,opts){
       super(url,opts)
       if(String(url).includes('tiny/worker.js'))this.addEventListener('message',({data})=>socialEvents.push(data.type))
     }
     postMessage(data,...rest){return super.postMessage(data,...rest)}
   }
 })
 await page.goto(base+'?lang=ja')
 await page.waitForFunction(()=>socialEvents.includes('ready'))
 assert(!await page.evaluate(()=>socialEvents.includes('answer')))
 // Map and curated data remain functional while model is resident.
 await page.click('#sound')
 await page.locator('#places button').first().click()
 const first=await page.evaluate(()=>SITE.points[0])
 await page.fill('#input','いい天気ですね。');await page.click('#send')
 await page.waitForFunction(()=>document.querySelector('#reply').textContent.includes('散策するには気持ちのいい日ですね'))
 assert.equal(await page.locator('#place').innerText(),'会話')
 assert.equal(await page.evaluate(()=>socialEvents.filter(x=>x==='answer').length),1)
 await page.fill('#input',first.cards[0].q);await page.click('#send')
 await page.waitForFunction(wanted=>document.querySelector('#reply').textContent===wanted,first.cards[0].a)
 await page.fill('#input','景色がきれいですね。');await page.click('#send')
 await page.waitForFunction(()=>document.querySelector('#reply').textContent.includes('思わず見とれてしまう'))
 assert.equal(await page.evaluate(()=>socialEvents.filter(x=>x==='ready').length),1)
 assert.equal(await page.evaluate(()=>socialEvents.filter(x=>x==='answer').length),2)
 assert(requests.some(url=>url.includes('packed.bin.part0')))
 assert(requests.some(url=>url.includes('packed.bin.part1')))
 assert(requests.some(url=>url.includes('packed.bin.part2')))
 assert(!requests.some(url=>!url.startsWith(base)&&!url.startsWith('blob:')))
 assert.deepEqual(errors,[])
 console.log('JA startup ready → social/fact/social, split models, no reload or external requests')
 const bilingual=await page.evaluate(()=>!!SITE.en)
 await page.close()
 if(bilingual){
   const en=await browser.newPage({locale:'en-US'})
   const received=[]
   en.on('request',r=>received.push(r.url()))
   await en.goto(base+'?lang=en')
   await en.waitForSelector('#places button')
   await en.waitForTimeout(1500)
   assert.equal(await en.evaluate(()=>guideLang),'en')
   assert(!received.some(url=>/social-model\/|tiny\/worker\.js/.test(url)))
   console.log('EN existing guide, no social model fetch')
   await en.close()
 }
}finally{await browser.close();server.close()}
