// Web Audio streams the sentences produced in a local Worker. A blocked AudioContext
// can still play the same PCM using the built-in player after a second tap.
window.makeNarration=function({player,status,timing,continuous=()=>false,mediaPlayback=()=>false,trace=()=>{},english=false}) {
  const readyLabel=english?'Kitten TTS · On device':'端末内で音声合成'
  const failedLabel=english?'English speech unavailable':'音声合成を準備できませんでした'
  let engine=null,ready=false,context=null,active=null,sequence=0,initTimer
  const phraseTimeout=english?30000:15000
  const coldTimeout=english?120000:50000
  const label=text=>status.textContent=text
  // Keep the diagnostic boundary small: only clocks, counters and device states.
  function snapshot(){
    let session='none'
    try{session=navigator.audioSession?.type||session}catch{}
    const job=active
    return {
      id:job?.id||0,ready,ctx:context?.state||'none',session,
      clockMs:Math.round((context?.currentTime||0)*1000),
      untilMs:Math.round((job?.until||0)*1000),
      playerMs:job?.url?Math.round((player.currentTime||0)*1000):0,
      elapsedMs:job?Math.round(performance.now()-job.start):0,
      chunks:job?.chunks.length||0,nodes:job?.nodes.size||0,
      complete:!!job?.complete,manual:!!job?.manual,fallback:!!job?.fallback,
      continuous:!!job&&continuous()
    }
  }
  function record(event,fields){
    try{trace(event,{...snapshot(),...fields})}catch{}
  }
  function boot(voice){
    if(engine)return true
    record('tts-boot')
    label(english?'Loading English speech… 33 MB on first use':'音声合成を準備中…　初回は約11 MB')
    try{
      const worker=engine=english?new Worker('vincent/worker.mjs?v=2',{type:'module'}):
        new Worker('tts/worker.js?v=12',{type:'module'})
      initTimer=setTimeout(()=>failed(worker),english?90000:45000)
      worker.onerror=worker.onmessageerror=()=>failed(worker)
      worker.onmessage=({data})=>{
        if(engine!==worker)return
        if(data.type==='ready'){
          clearTimeout(initTimer);ready=true
          record('tts-ready')
          label(readyLabel)
          return
        }
        if(data.type==='error'&&data.id==null){failed(worker);return}
        const job=active
        if(!job||data.id!==job.id||job.fallback||job.complete)return
        if(data.type==='error'){record('tts-error');fallback(job);return}
        if(data.type==='audio')receive(job,data)
      }
      if(english)worker.postMessage({type:'prepare',voice})
      return true
    }catch{
      if(engine){clearTimeout(initTimer);engine.terminate();engine=null;ready=false}
      record('tts-failed')
      label(failedLabel)
      return false
    }
  }
  function failed(worker){
    if(!worker||engine!==worker)return
    clearTimeout(initTimer)
    worker.terminate()
    engine=null;ready=false
    record('tts-failed')
    label(failedLabel)
    if(active&&!active.complete)fallback(active)
  }
  function audioSession(type){
    try{if(navigator.audioSession)navigator.audioSession.type=type}catch{}
  }
  // Must be invoked directly from a tap, including the start of a microphone question.
  function prime(){
    try{
      if(!context||context.state==='closed'){
        const Audio=window.AudioContext||window.webkitAudioContext
        const ctx=context=new Audio()
        ctx.onstatechange=()=>{if(context===ctx)record('ctx-state')}
      }
      const ctx=context
      if(ctx.state!=='running')ctx.resume().catch(()=>{if(context===ctx)record('ctx-error')})
      const source=context.createBufferSource()
      source.buffer=context.createBuffer(1,1,context.sampleRate)
      source.connect(context.destination)
      source.onended=()=>source.disconnect()
      source.start()
    }catch{record('ctx-error')}
  }
  function closeContext(){
    const old=context
    context=null
    if(!old)return
    old.onstatechange=null
    try{if(old.state!=='closed')old.close().catch(()=>{})}catch{}
  }
  function reset(){
    record('reset')
    stop()
    closeContext()
  }
  function unwatch(job){
    clearInterval(job.watch)
    job.watch=null
  }
  function stopSources(job){
    unwatch(job)
    clearTimeout(job.cueTimer)
    for(const source of job.nodes){
      source.onended=null
      try{source.stop()}catch{}
      source.disconnect()
    }
    job.nodes.clear()
  }
  function stop(){
    const job=active
    if(!job)return
    record('stop')
    active=null
    clearTimeout(job.timer);clearTimeout(job.resumeTimer)
    if(!job.complete)engine?.postMessage({type:'cancel',id:job.id})
    stopSources(job)
    if(job.url){
      player.onplaying=player.onended=player.onerror=player.ontimeupdate=null
      player.pause();player.removeAttribute('src');player.load()
      URL.revokeObjectURL(job.url)
    }
    if(job.utterance){
      window.speechSynthesis?.cancel()
      label(ready?readyLabel:failedLabel)
    }
    audioSession(continuous()?(mediaPlayback()?'playback':'play-and-record'):'auto')
  }
  function fallback(job){
    if(active!==job||job.fallback)return
    job.fallback=true
    record('fallback')
    clearTimeout(job.timer);clearTimeout(job.resumeTimer)
    stopSources(job)
    if(job.started){
      job.error(english?'Playback interrupted. Tap Replay to try again.':'読み上げが中断されました。もう一度お試しください。')
      return
    }
    if(english){
      stop()
      job.unavailable()
      return
    }
    // Never pass text to a remote TTS provider. Only a local Japanese voice is eligible.
    const fail=()=>{
      if(active!==job)return
      record('fallback-error')
      job.error('音声を準備できませんでした。通信を確認し、もう一度お試しください。')
    }
    try{
      const synth=window.speechSynthesis
      const voice=synth.getVoices().find(v=>v.localService&&/^ja(-|$)/i.test(v.lang))
      if(!voice){fail();return}
      const u=job.utterance=new SpeechSynthesisUtterance(job.text)
      u.lang='ja-JP';u.voice=voice
      u.onstart=()=>{
        if(active!==job)return
        record('fallback-play')
        clearTimeout(job.timer)
        label('端末の標準音声で再生中')
        job.playing('端末の標準音声で読み上げています。')
        if(active===job)job.cue?.(job.text,0)
      }
      u.onend=()=>{if(active===job){record('fallback-ended');job.done()}}
      u.onerror=fail
      job.timer=setTimeout(fail,6000)
      synth.speak(u)
    }catch{fail()}
  }
  // Worker messages can run several sentences ahead. Timeouts just wake us
  // up: consult the audio clock again after interruptions or backgrounding.
  function syncCue(job){
    if(active!==job||!job.cue||job.fallback)return
    clearTimeout(job.cueTimer)
    if(job.manual&&(player.paused||player.seeking))return
    const now=job.manual?player.currentTime:context.currentTime
    let i=job.chunks.length-1
    while(i>=0&&!(job.chunks[i].at<=now))i--
    const next=job.chunks[i+1]
    if(next?.at!=null){
      const rate=job.manual?player.playbackRate||1:1
      job.cueTimer=setTimeout(()=>syncCue(job),Math.max(16,1000*(next.at-now)/rate))
    }
    if(i>=0&&job.cueIndex!==i){
      job.cueIndex=i
      job.cue(job.chunks[i].text,i)
    }
  }
  function wav(chunks){
    const length=chunks.reduce((sum,chunk)=>sum+chunk.pcm.length,0)
    const buffer=new ArrayBuffer(44+2*length), view=new DataView(buffer)
    const string=(at,s)=>{for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i))}
    const u32=(at,n)=>view.setUint32(at,n,true)
    const u16=(at,n)=>view.setUint16(at,n,true)
    string(0,'RIFF');u32(4,36+length*2);string(8,'WAVEfmt ')
    u32(16,16);u16(20,1);u16(22,1);u32(24,24000);u32(28,48000)
    u16(32,2);u16(34,16);string(36,'data');u32(40,length*2)
    let at=44
    for(const {pcm} of chunks)for(const value of pcm){
      view.setInt16(at,Math.round(value*32767),true)
      at+=2
    }
    return new Blob([buffer],{type:'audio/wav'})
  }
  function manual(job){
    if(active!==job||job.url||job.fallback)return
    job.manual=true
    clearTimeout(job.resumeTimer)
    stopSources(job)
    if(!job.complete)return
    let offset=0
    for(const chunk of job.chunks){
      chunk.at=offset+chunk.onset
      offset+=chunk.pcm.length/24000
    }
    job.url=URL.createObjectURL(wav(job.chunks))
    record('manual')
    player.onplaying=()=>{
      if(active!==job)return
      record('manual-play')
      player.ontimeupdate=()=>syncCue(job)
      job.playing('')
      syncCue(job)
    }
    player.onended=()=>{if(active===job){record('manual-ended');job.done()}}
    player.onerror=()=>{
      if(active!==job)return
      record('manual-error')
      job.error(english?'Could not play audio. Tap Replay to try again.':'再生できませんでした。もう一度お試しください。')
    }
    player.src=job.url
    label(readyLabel)
    job.controls()
  }
  // A queued source, and even a 'running' context, do not prove that audio
  // time advances. Poll only while a buffer is pending, never between jobs.
  function watch(job){
    if(job.watch!=null)return
    const ctx=context
    let clock=ctx.currentTime,progress=performance.now(),retried=false,advanced=false
    job.watch=setInterval(()=>{
      if(active!==job||ctx!==context||job.manual||job.fallback||!job.nodes.size)return
      const now=performance.now()
      if(ctx.currentTime>clock){
        if(!advanced||retried)record('clock-advanced')
        clock=ctx.currentTime;progress=now;retried=false;advanced=true
        if(job.next<job.chunks.length&&ctx.state==='running'){
          schedule(job)
          return
        }
        if(job.complete&&job.next===job.chunks.length&&clock>job.until+1.5){
          record('ended-missing')
          stopSources(job)
          job.done()
        }
        return
      }
      if(!retried&&now-progress>=1500){
        retried=true
        record('clock-stalled')
        try{ctx.resume().catch(()=>{})}catch{}
      }
      // A throttled tab can deliver the first tick after both deadlines.
      if(now-progress>=3000){
        record('clock-timeout')
        // Retire the frozen context before the next tap. The manual player
        // uses a separate audio path and waits for an explicit gesture.
        closeContext()
        manual(job)
      }
    },500)
  }
  function schedule(job){
    if(active!==job||job.fallback||job.manual)return
    if(!context||context.state==='closed'){manual(job);return}
    if(context.state!=='running'){
      // A late synthesis packet during an interruption must not start a second
      // retry timer. The clock watchdog will queue it when playback recovers.
      if(job.nodes.size)return
      if(!job.resumeTimer){
        job.resumeTimer=setTimeout(()=>manual(job),850)
        try{context.resume().then(()=>{
          if(active===job&&!job.manual&&context?.state==='running'){
            clearTimeout(job.resumeTimer);job.resumeTimer=null;schedule(job)
          }
        },()=>manual(job))}catch{manual(job)}
      }
      return
    }
    clearTimeout(job.resumeTimer);job.resumeTimer=null
    try{
      while(job.next<job.chunks.length){
        const chunk=job.chunks[job.next++],{pcm,onset}=chunk
        const buffer=context.createBuffer(1,pcm.length,24000)
        buffer.copyToChannel(pcm,0)
        const source=context.createBufferSource()
        source.buffer=buffer
        source.connect(context.destination)
        source.onended=()=>{
          if(active!==job||!job.nodes.delete(source))return
          source.disconnect()
          if(!job.nodes.size)unwatch(job)
          record('ended')
          if(!job.nodes.size&&job.next<job.chunks.length)schedule(job)
          else if(job.complete&&!job.nodes.size)job.done()
        }
        job.nodes.add(source)
        const at=Math.max(context.currentTime+0.008,job.until)
        source.start(at)
        chunk.at=at+onset
        job.until=at+buffer.duration
        watch(job)
        record('scheduled')
        if(!job.started){
          job.started=true
          const when=performance.now()+1000*(Math.max(0,at-context.currentTime)+onset)
          label(readyLabel)
          timing(Math.round(when-job.start),job.speechEnd==null?null:Math.round(when-job.speechEnd))
          job.playing('')
        }
      }
    }catch{record('ctx-error');return manual(job)}
    syncCue(job)
  }
  function receive(job,{pcm,rate,last,text}){
    if(rate!==24000||!(pcm instanceof Float32Array)||!pcm.length){
      record('pcm-invalid');fallback(job);return
    }
    clearTimeout(job.timer)
    // Inspect generated output only. Never send samples or the phrase to trace().
    let peak=0,first=-1
    for(let i=0;i<pcm.length;i++){
      const value=Math.abs(pcm[i])
      peak=Math.max(value,peak)
      if(first<0&&value>0.003)first=i
    }
    if(!Number.isFinite(peak)){record('pcm-invalid');fallback(job);return}
    record('pcm',{samples:pcm.length,peak})
    if(!peak){record('pcm-silent');fallback(job);return}
    const onset=Math.max(0,first)/rate
    job.chunks.push({pcm,onset,text})
    job.complete=last
    if(!last)job.timer=setTimeout(()=>{if(active===job&&!job.complete&&!job.fallback)failed(engine)},phraseTimeout)
    if(job.manual)manual(job)
    else schedule(job)
  }
  function play(options){
    stop()
    const job=active={...options,id:++sequence,start:performance.now(),chunks:[],nodes:new Set(),next:0,until:0}
    audioSession(continuous()&&!mediaPlayback()?'play-and-record':'playback')
    prime()
    record('play')
    if(!boot(job.voice)){fallback(job);return}
    const worker=engine
    job.timer=setTimeout(()=>{if(active===job&&!job.chunks.length&&!job.fallback)failed(worker)},ready?phraseTimeout:coldTimeout)
    const {id,text,voice,tone}=job
    try{worker.postMessage({type:'speak',id,text,voice,tone})}
    catch{failed(worker)}
  }
  if(!english)boot()
  return {play,stop,prime,reset,snapshot,prepare:boot}
}
