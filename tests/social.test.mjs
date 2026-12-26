import test from 'node:test'
import assert from 'node:assert/strict'
import {isSocial,validSocial} from '../src/tiny/social-route.js'
const cases=[['いい天気ですね。',true],['明日の天気は？',false],['風が気持ちいいですね',true],['ここはどこ？',false],['景色がきれいですね。',true],['誰が築いたの？',false],['いい天気ですね。ところで丸馬出は何のため？',false],['4番を教えて',false],['今の天気は？',false]]
test('Social routing preserves controls, facts and common visitor observations',()=>{
 for(const [q,expected] of cases)assert.equal(isSocial(q),expected,q)
 assert(validSocial('散策するには気持ちのいい日ですね。'))
 assert(!validSocial('明日は晴れます。'))
})
test('Warm-up is silent, queues the first turn, retains worker, handles cancel and disabled mode',async()=>{
 const workers=[],statuses=[]
 globalThis.window={}
 globalThis.document={hidden:false}
 globalThis.Worker=class{
  constructor(){this.sent=[];workers.push(this)}
  postMessage(data){this.sent.push(data)}
  terminate(){this.terminated=true}
  emit(data){this.onmessage({data})}
 }
 try{
  await import('../src/social.js')
  const disabled=window.makeSocialConversation({enabled:false})
  disabled.prepare();assert.equal(workers.length,0)
  const social=window.makeSocialConversation({enabled:true,status:x=>statuses.push(x)})
  social.prepare();social.prepare()
  const w=workers[0]
  assert.equal(workers.length,1);assert.deepEqual(w.sent,[{type:'load'}])
  assert.equal(statuses.length,0);assert.equal(social.busy,false)
  const queued=social.ask('いい天気ですね。');assert.equal(w.sent.length,1)
  social.cancel();assert.deepEqual(await queued,{cancelled:true});assert(!w.terminated)
  // Let the route module load before delivering a result.
  for(let i=0;i<50&&!social.canHandle('いい天気ですね。');i++)await new Promise(r=>setTimeout(r,10))
  const first=social.ask('いい天気ですね。')
  w.emit({type:'ready'});assert.equal(social.ready,true)
  w.emit({type:'answer',id:w.sent.at(-1).id,text:'散策するには気持ちのいい日ですね。',ms:120})
  assert.equal((await first).text,'散策するには気持ちのいい日ですね。')
  const second=social.ask('景色がきれいですね。')
  w.emit({type:'answer',id:w.sent.at(-1).id,text:'思わず見とれてしまうような景色ですね。',ms:120})
  assert.ok((await second).text);assert.equal(workers.length,1)
  const inFlight=social.ask('いい天気ですね。');social.cancel()
  assert.deepEqual(await inFlight,{cancelled:true});assert(w.terminated);assert.equal(workers.length,2)
  social.close();assert(workers[1].terminated)
 }finally{delete globalThis.Worker;delete globalThis.window;delete globalThis.document}
})
