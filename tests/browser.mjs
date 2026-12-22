// Optional browser integration suite. Install Playwright and its Chromium first.
import {createRequire} from 'node:module'
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {serve} from '../scripts/serve.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const server=serve(0)
await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port+'/'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,
  args:process.env.SOFTWARE_MAP?['--disable-webgl']:process.env.SWIFTSHADER?['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]})
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'ja-JP'})
 const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.png'})}
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())})
 // Stub the off-site map on the network boundary. No requests reach Google.
 const embeds=[]
 let expectedMap=''
 await page.route('https://www.google.com/maps?**',async route=>{
   const req=route.request()
   embeds.push(req.url())
   if(req.headers().referer)errors.push('map request included a referrer')
   await route.fulfill({status:200,contentType:'text/html',body:'<html lang="en"><title>Map test</title></html>'})
 })
 page.on('request',req=>{if(!req.url().startsWith(base)&&!req.url().startsWith('blob:')&&req.url()!==expectedMap)errors.push('unexpected external request '+req.url())})
 await page.addInitScript(()=>{
   window.gpsCalls=0
   window.clears=0
   navigator.geolocation.watchPosition=cb=>{window.onFix=cb;return ++window.gpsCalls}
   navigator.geolocation.clearWatch=()=>{window.clears++}
 })
 const wait=ms=>page.waitForTimeout(ms)
 const text=sel=>page.locator(sel).innerText()
 const click=sel=>page.locator(sel).click({timeout:20000})
 const ask=async q=>{await page.fill('#input',q);await click('#send')}
 const open=async search=>{
   await page.goto(base+search)
   await page.waitForSelector('#places button',{state:'attached',timeout:15000})
   await page.waitForSelector('.gm-pin:not([hidden])',{timeout:20000})
   await wait(420)
 }
 await open('?lang=ja')
 const site=await page.evaluate(()=>SITE)
 assert.equal(await page.locator('#places button').count(),site.points.length)
 assert.equal(await page.locator('#simulation').isVisible(),false)
 assert.equal(await page.evaluate(()=>gpsCalls),0)
 await shot('start')
 await click('#sound')
 const contours=page.locator('.gm-layers #lines')
 const hasContours=await contours.isVisible()
 if(hasContours){
   assert.equal(await contours.innerText(),'等高線')
   await contours.click()
   assert.equal(await contours.getAttribute('aria-pressed'),'true')
   await shot('contours')
 }
 if(site.aerial?.tiles?.length){
   await click('button[data-layer="aerial"]')
   await page.waitForSelector('#map[data-layer="aerial"]')
   if(site.aerial.period)assert.ok((await text('#attribution')).includes(site.aerial.period))
   await wait(320)
   await shot('aerial')
   if(hasContours)assert.equal(await contours.getAttribute('aria-pressed'),'true')
   await click('button[data-layer="illustration"]')
   await page.waitForSelector('#map[data-layer="illustration"]')
 }
 if(hasContours)await contours.click()
 await click('#browse')
 assert.equal(await page.locator('#catalog .catalog-q').count(),site.points.flatMap(p=>p.cards).length)
 const query=site.points.at(-1).cards[0]
 await page.fill('#filter',query.q)
 await page.locator('#catalog .catalog-q').filter({hasText:query.q}).first().click()
 assert.equal(await text('#reply'),query.a)
 await click('#home')
 const withPhoto=site.points.findIndex(p=>p.photo)
 if(withPhoto>=0){
   await page.locator('#places button').nth(withPhoto).click()
   await click('#photo')
   await page.waitForSelector('#album[open]')
   await page.waitForFunction(()=>document.getElementById('full-photo').naturalWidth>0)
   assert.equal(await text('#photo-title'),site.points[withPhoto].photo.caption)
   await shot('photo')
   await page.keyboard.press('Escape')
   await click('#home')
 }
 for(const [i,r] of site.routes.entries()){
   await click('#routes')
   await page.locator('#route-list button').nth(i).click()
   await wait(550)
   assert.equal(await text('#reply'),r.intro)
   if(!i)await shot('route')
   for(const stop of r.stops){
     await click('#next')
     const p=site.points.find(p=>p.id===stop.point)
     assert.equal(await text('#place'),p.name)
     assert.ok((await text('#reply')).startsWith(p.intro))
     await page.locator('#suggest button').first().click()
     assert.equal(await text('#reply'),p.cards[0].a)
     await ask(p.cards[1].q)
     assert.equal(await text('#reply'),p.cards[1].a)
   }
   await wait(540)
   await shot('detail')
   await click('#prev')
   await click('#next')
   await click('#next')
   assert.equal(await page.isVisible('#welcome'),true)
 }
 await click('#info')
 assert.ok((await text('#credits')).includes(site.sources[0].title))
 await page.keyboard.press('Escape')
 assert.equal(await page.evaluate(()=>gpsCalls),0)
 await open('?lang=ja&gps=sim&route='+site.routes[0].id)
 await click('#sound')
 await click('#sim-start')
 await wait(550)
 await shot('sim')
 await ask('ここは？')
 await shot('here')
 assert.ok((await text('#reply')).length>3)
 await page.selectOption('#sim-accuracy','50')
 await ask('ここは？')
 assert.match(await text('#reply'),/特定できません/)
 await click('#expand')
 assert.equal(await page.isVisible('#conversation'),true)
 assert.equal(await page.isVisible('#center'),true)
 await shot('expanded')
 await click('#expand')
 await click('#end')
 assert.equal(await page.evaluate(()=>gpsCalls),0)
 if(site.en){
   await open('?lang=en&stop=1')
   await click('#sound')
   if(hasContours)assert.equal(await contours.innerText(),'Contours')
   assert.equal(await text('#place'),site.points[0].en.name)
   for(const c of site.points[0].cards){
     await ask(c.en.q)
     assert.equal(await text('#reply'),c.en.a)
   }
   await shot('english')
   await click('#language')
   await page.waitForSelector('#place:not(:empty)')
   assert.equal(await text('#place'),site.points[0].name)
 }
 for(const [width,height] of [[320,640],[844,390],[1280,800]]){
   await page.setViewportSize({width,height})
   await open('?lang=ja')
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   if(hasContours)assert.ok(await page.evaluate(()=>{
     const rect=sel=>document.querySelector(sel).getBoundingClientRect()
     const row=rect('.gm-layers')
     return row.left>=rect('.gm-compass').right&&row.right<=rect('.gm-zoom').left
   }),'map controls at '+width)
   await shot('layout-'+width)
 }
 assert.deepEqual(embeds,[])
 if(site.accessMap){
   const point=id=>site.points.find(p=>p.id===id)
   const target=id=>point(id).at.slice().reverse().join(',')
   const place=target(site.accessMap.center)
   await page.setViewportSize({width:390,height:844})
   for(const lang of site.en?['ja','en']:['ja']){
     await open('?lang='+lang)
     await click('#locate')
     assert.equal(await page.evaluate(()=>gpsCalls),1)
     const sendLocation=()=>page.evaluate(()=>onFix({coords:{longitude:SITE.bounds[0]+1,latitude:SITE.bounds[1]+1,accuracy:25},timestamp:Date.now()}))
     expectedMap='https://www.google.com/maps?q='+place+'&hl='+lang+'&z=16&output=embed'
     const before=embeds.length
     await sendLocation()
     await page.waitForSelector('#away[open]')
     await page.waitForFunction(()=>document.getElementById('away-map').hasAttribute('src'))
     await page.frameLocator('#away-map').locator('title').waitFor({state:'attached'})
     assert.equal(await page.evaluate(()=>clears),1)
     assert.equal(await page.isVisible('#gps'),false)
     assert.deepEqual(embeds.slice(before),[expectedMap])
     const href=await page.locator('#away-link a').getAttribute('href')
     assert.equal(new URL(href).searchParams.get('query'),place)
     const links=await page.locator('#away-entrances a').evaluateAll(nodes=>nodes.map(a=>a.href))
     assert.deepEqual(links,(site.accessMap.entrances||[]).map(id=>
       'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(target(id))+'&travelmode=walking'))
     await shot('access-'+lang)
     await click('#away button')
     await page.waitForFunction(()=>!document.getElementById('away-map').hasAttribute('src'))
     await sendLocation()
     assert.equal(await page.isVisible('#away'),false)
     if(lang==='ja'){
       await page.context().setOffline(true)
       await click('#locate')
       await sendLocation()
       await page.waitForSelector('#away-offline')
       assert.equal(await page.isVisible('#away-map'),false)
       assert.equal(await page.locator('#away-map').getAttribute('src'),null)
       await click('#away button')
       await page.context().setOffline(false)
     }
     expectedMap=''
   }
 }
 assert.deepEqual(errors,[])
 console.log('Browser OK:',site.id,site.routes.length,'routes, no unexpected requests or GPS prompts,',embeds.length,'mocked off-site maps')
}finally{
 await browser.close()
 server.close()
}
