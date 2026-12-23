// One-shot by default. On iOS, release capture between turns so narration uses media playback.
window.makeEnglishVoiceInput=options=>window.makeVoiceInput(options,true)
window.makeVoiceInput=function({ask,silence,note,prime,prepareSearch,started,trace=()=>{}},en=false){
  const el=id=>document.getElementById(id)
  const mic=el('mic'), conversation=el('conversation'), prompt=el('privacy'), status=el('voice-status')
  const input=el('input'), chooseKeyboard=el('dictate')
  const safari=/iPad|iPhone|iPod/.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
  // Keep the existing capture path on other browsers and as a reversible comparison mode.
  const mediaRoute=safari&&!!navigator.audioSession&&
    !/(?:^|[?&])audio=legacy(?:&|$)/.test(window.location?.search||'')
  const settings=en?(safari?
    'In Safari, open the page menu, choose Website Settings, then set Microphone to Ask or Allow. Try again.':
    'Check microphone access in your browser’s site settings and your device’s privacy settings, then try again.'):
    safari?'Safariでページメニュー →「ウェブサイトの設定」→「マイク」を開き、「確認」か「許可」を選んでから、もう一度お試しください。':
    'アドレスバーのサイト設定と端末のプライバシー設定で、このサイトのマイク利用を確認してください。'
  const keyboardHelp=en?'Type a question, or use your keyboard’s microphone and tap Send.':'質問欄にカーソルが出たら、キーボードのマイクを押して話し、送信してください。'
  const details=en?{
    permission:['Microphone access denied',settings],
    blocked:['Microphone access blocked',window.top!==window.self?'Open the guide directly in your browser.':keyboardHelp],
    unsupported:['Microphone unavailable','Open the guide over HTTPS in your browser. '+keyboardHelp],
    missing:['No microphone found','Connect a microphone and check the input device.'],
    busy:['Microphone unavailable','End any calls or recordings and try again.'],
    stream:['No microphone signal','Check the microphone connection and mute switch. '+keyboardHelp],
    model:['Speech recognition unavailable','Check your connection and try loading the English model again. '+keyboardHelp],
    recognize:['Could not recognize speech','Try a shorter question. '+keyboardHelp],
    waiting:['Waiting for microphone access',settings]
  }:{
    permission:['マイクを利用できません',settings],
    blocked:['このページではマイクが制限されています',window.top!==window.self?'ブラウザで直接開いてください。':'この画面ではマイクの許可をリクエストできません。キーボードの音声入力をお試しください。'],
    unsupported:['マイクを呼び出せません','安全な接続でガイドを直接開くか、キーボードの音声入力をお試しください。'],
    missing:['マイクが見つかりません','マイクの接続と、端末の入力先を確認してください。'],
    busy:['マイクを開始できません','通話や録音を終了し、マイクの接続を確認してからもう一度お試しください。'],
    stream:['マイクから音が届きません','マイクの接続や消音設定をご確認ください。キーボードの音声入力も使えます。'],
    model:['音声認識を準備できません','認識用データの読み込みに失敗しました。通信環境を確認して再試行するか、キーボードの音声入力をお試しください。'],
    recognize:['音声認識を完了できません','質問を短く区切って再試行するか、キーボードの音声入力をお試しください。'],
    waiting:['マイクの許可を確認できません',settings]
  }
  const words=en?{
    chat:'Chat',end:'End chat',ended:'Chat ended.',ask:'Ask by voice',finish:'Finish speaking',cancel:'Cancel voice input',
    agree:'Use microphone',retry:'Try again',title:'Hands-free chat',start:'Start chat',restart:'Retry chat',
    single:'Tap Use microphone, then allow access. Speak when you see “Listening”. Your question is submitted when you stop speaking.',
    continuous:'Allow microphone access. Speak when you see “Listening”. The microphone is not used while the guide speaks. Say “Goodbye” or tap End chat to stop. Chat ends after 30 seconds of silence.',
    permission:'Requesting microphone…',preparing:'Starting microphone…',listening:'Listening…',
    loading:'Loading English speech recognition…',decoding:'Recognizing…',
    repeat:'Please try again.',miss:'I didn’t catch that. Please try again.',empty:'No speech detected. Tap the microphone to try again.',
    endedMiss:'Chat ended because I couldn’t hear you.',idle:'Chat ended after 30 seconds of silence.'
  }:{
    chat:'会話モード',end:'会話終了',ended:'会話を終了しました。',ask:'音声で質問',finish:'話し終えて送信',cancel:'音声入力を中止',
    agree:'マイクを使う',retry:'再試行',title:'会話モード',start:'会話を始める',restart:'会話を再試行',
    single:'「マイクを使う」を押し、許可画面が出たら「許可」を選んでください。話し終えると質問を送信します。',
    continuous:'案内が終わるたびに自動で次の声を待ちます。読み上げ中は聞き取りません。「会話終了」を押すか「おしまい」と話すと終了します。30秒間声がないと自動で終了します。',
    permission:'マイクの許可を確認中…',preparing:'マイクを準備しています…',listening:'聞いています',
    loading:'音声認識を準備中です。初回は約18 MBを読み込みます。',decoding:'質問を読み取っています…',
    repeat:'もう一度お話しください。',miss:'うまく聞き取れませんでした。もう一度お話しください。',empty:'声が聞こえませんでした。マイクを押して、もう一度お話しください。',
    endedMiss:'声を聞き取れなかったので、会話を終了しました。',idle:'30秒間声がなかったので、会話を終了しました。'
  }
  let session=null,seq=0,agreed=false,engine=null,requestConversation=false
  function ui(label='',recording=false){
    const ongoing=!!session?.continuous
    conversation.textContent=ongoing?words.end:words.chat
    conversation.setAttribute('aria-pressed',String(ongoing))
    mic.disabled=ongoing&&!recording
    status.hidden=!label
    el('voice-state').textContent=label
    mic.classList.toggle('active',!!label)
    mic.setAttribute('aria-label',recording?words.finish:label?words.cancel:words.ask)
    mic.title=mic.getAttribute('aria-label')
    el('meter').hidden=!recording
    el('finish-voice').hidden=!recording
    el('mic-shape').setAttribute('data-icon',label?'stop':'mic')
    el('mic-shape').innerHTML=label?stopIcon:micIcon
  }
  const micIcon=el('mic-shape').innerHTML
  const stopIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v14H5z"/></svg>'
  function explain(kind,code='',continuous=false){
    requestConversation=continuous
    const info=details[kind]
    el('voice-title').textContent=info?info[0]:continuous?words.title:words.ask
    el('voice-copy').textContent=info?info[1]:continuous?words.continuous:words.single
    el('mic-code').textContent=code
    el('mic-code').hidden=!code
    el('agree').textContent=continuous?(info?words.restart:words.start):(info?words.retry:words.agree)
    if(continuous&&info&&!en)el('voice-copy').textContent+=' '+words.continuous
    el('agree').hidden=['blocked','unsupported'].includes(kind)
    el('direct-guide').hidden=window.top===window.self
    if(en&&!el('direct-guide').hidden)el('direct-guide').href=location.href
    if(!prompt.open)prompt.showModal()
  }
  function stopTracks(stream){
    for(const track of stream?.getTracks()||[])track.stop()
  }
  function route(type){
    try{
      if(navigator.audioSession){
        navigator.audioSession.type=type
        trace('mic-route',{continuous:!!session?.continuous,session:navigator.audioSession.type})
      }
    }catch{}
  }
  function releaseCapture(s){
    // Invalidate pending permission, worklet setup and queued messages from this stream.
    s.captureId++
    clearTimeout(s.timer)
    for(const node of [s.source,s.processor,s.silent])if(node)node.disconnect()
    if(s.processor?.port)s.processor.port.close()
    else if(s.processor)s.processor.onaudioprocess=null
    stopTracks(s.stream)
    s.stream=null
    s.source=s.processor=s.silent=null
  }
  function stopCapture(s){
    releaseCapture(s)
    if(s.context&&s.context.state!=='closed')s.context.close().catch(()=>{})
    s.context=null
  }
  function releaseForPlayback(s){
    if(!s.stream&&!s.processor&&s.phase!=='reopening')return
    releaseCapture(s)
    route('playback')
    trace('mic-released',{continuous:true,session:navigator.audioSession.type})
  }
  function current(s,id){return s===session&&id===s.captureId}
  function cancelRecognition(s){
    if(en&&s.phase==='transcribing'){
      try{engine?.postMessage({type:'cancel',id:s.id})}catch{}
    }
  }
  function stop(){
    if(!session)return
    const s=session
    session=null
    cancelRecognition(s)
    trace('mic-end',{continuous:s.continuous})
    stopCapture(s)
    if(s.continuous)route('auto')
    s.frames=[]
    ui()
  }
  function end(message){
    stop()
    silence()
    if(message)note(message)
  }
  function fail(s,kind,code){
    if(s!==session)return
    trace('mic-error')
    if(s.continuous)end()
    else stop()
    explain(kind,code,s.continuous)
  }
  function enable(s,value){
    const track=s.stream?.getAudioTracks()[0]
    if(track)track.enabled=value
  }
  function pause(){
    const s=session
    if(!s?.continuous){stop();return}
    // A map pin may be chosen before permission or the worklet is ready.
    if(!s.processor&&!(s.media&&s.initialized)){s.deferred='wait';return}
    clearTimeout(s.timer)
    cancelRecognition(s)
    if(s.phase!=='waiting')trace('mic-pause',{continuous:true})
    // A disabled live track still reserves the recording route on iOS.
    if(s.media)releaseForPlayback(s)
    else enable(s,false)
    s.phase='waiting'
    s.frames=[]
    ui()
    // Do not leave a microphone session open if a reply never completes.
    s.timer=setTimeout(()=>{if(s===session)end(words.ended)},120000)
  }
  function resume(){
    const s=session
    if(!s?.continuous)return
    if(!s.processor&&!(s.media&&s.initialized)){s.deferred='resume';return}
    if(s.phase!=='waiting')return
    clearTimeout(s.timer)
    s.phase='guard'
    // Let speaker reverberation and queued audio blocks drain before opening the mic.
    s.timer=setTimeout(()=>{
      if(s!==session||s.phase!=='guard')return
      if(document.hidden){end();return}
      if(s.media){openMicrophone(s,true);return}
      if(s.context.state!=='running')s.context.resume().catch(()=>fail(s,'stream','ResumeError'))
      enable(s,true)
      listen(s)
    },450)
  }
  function listen(s){
    trace('mic-listen',{continuous:s.continuous})
    Object.assign(s,{id:++seq,phase:'recording',frames:[],total:0,voiced:0,quiet:0,floor:0.001,heard:false,lastBlock:null})
    el('meter-fill').style.transform='scaleX(0)'
    ui(words.listening,true)
    s.timer=setTimeout(()=>{
      if(s!==session||s.phase!=='recording')return
      if(!s.total)fail(s,'stream','NoAudioFrames')
      else if(s.continuous)end(words.idle)
      else finish(s)
    },s.continuous?30000:12500)
  }
  function missed(s){
    if(!s.continuous){stop();return}
    if(++s.misses>=3){end(words.endedMiss);return}
    pause()
    note(words.repeat)
    resume()
  }
  function isEnd(text,kana){
    if(en){
      const phrase=(text||'').toLowerCase().replace(/[.,!?]/g,'').replace(/[-‐‑]/g,' ').replace(/\s+/g,' ').trim()
      return /^(?:please )?(?:(?:end|stop|quit)(?: (?:the )?(?:chat|conversation|guide))?|(?:and|n) chat|good ?bye)(?: please)?$/.test(phrase)
    }
    const clean=t=>(t||'').normalize('NFKC').replace(/[\s、。,.!?「」]/g,'')
    return /^(?:会話(?:モード)?(?:を|は)?)?(?:終了|しゅうりょう|おしまい|お終い|終わり|終り|やめて|止めて|ストップ|もういい)(?:して|です|にして|してください|よ)?$/.test(clean(text))||
      /^(?:カイワ(?:モード)?[ヲオワ]?)?(?:シュウリョウ|シュ[ーウ]リョー|オシマイ|オワリ|ヤメテ|トメテ|ストップ|モウイイ)(?:シテ|デス|ニシテ|シテクダサイ|ヨ)?$/.test(clean(kana))
  }
  function resetEngine(w){
    if(engine!==w)return
    w.terminate()
    engine=null
  }
  function startEngine(s){
    if(engine)return true
    try{
      const w=engine=en?new Worker('en-asr/worker.mjs?v=1',{type:'module'}):
        new Worker('asr/worker.js?v=8',{type:'module'})
      if(!en)w.postMessage({type:'names',names:guide.pronunciations})
      w.ready=false
      w.onerror=w.onmessageerror=()=>{
        if(engine!==w)return
        resetEngine(w)
        if(session)fail(session,'model','WorkerError')
      }
      w.onmessage=({data})=>{
        if(engine!==w)return
        if(data.type==='ready'){
          w.ready=true
          if(session?.phase==='transcribing')ui(words.decoding)
          return
        }
        if(data.type==='error'&&data.id==null){
          resetEngine(w)
          if(session)fail(session,'model','ModelLoadError')
          return
        }
        if(session?.phase!=='transcribing'||session.id!==data.id)return
        if(data.type==='error'){resetEngine(w);fail(session,'recognize','RecognitionError');return}
        if(data.type!=='result')return
        if(en)session.phase='recognized'
        const text=data.text?.trim(),speechEnd=session.lastVoiced
        if(session.continuous&&isEnd(text,data.kana)){end(words.ended);return}
        if(!text||!/[ぁ-んァ-ヶ一-龯0-9a-z]/i.test(text)){
          if(session.continuous)missed(session)
          else{stop();note(words.miss)}
          return
        }
        session.misses=0
        pause()
        ask(text,speechEnd,data.kana)
      }
      return true
    }catch{fail(s,'model','WorkerUnavailable');return false}
  }
  // Resample a short utterance to the recognizer's 16 kHz, irrespective of the hardware rate.
  function toPCM(frames,total,rate){
    const raw=new Float32Array(total)
    let at=0
    for(const part of frames){raw.set(part,at);at+=part.length}
    const step=rate/16000
    const pcm=new Int16Array(Math.floor(total/step))
    // Integrate over the input sample interval, including partial samples at 44.1 kHz.
    for(let i=0;i<pcm.length;i++){
      const a=i*step,b=(i+1)*step
      let v=0
      for(let j=Math.floor(a);j<b&&j<total;j++)v+=raw[j]*(Math.min(b,j+1)-Math.max(a,j))
      pcm[i]=Math.round(Math.max(-1,Math.min(1,v/step))*32767)
    }
    return pcm
  }
  function finish(s){
    if(session!==s||s.phase!=='recording')return
    s.phase='transcribing'
    trace('mic-decode',{continuous:s.continuous})
    clearTimeout(s.timer)
    if(s.media)releaseForPlayback(s)
    else if(s.continuous)enable(s,false)
    else stopCapture(s)
    if(s.voiced<0.09||!s.frames.length){
      if(s.continuous){missed(s);return}
      stop()
      note(words.empty)
      return
    }
    // Keep a short tail after speech, not the entire endpoint detection window.
    const raw=toPCM(s.frames,s.total,s.rate)
    const tail=Math.round(Math.max(0,s.quiet-0.24)*16000)
    const pcm=raw.subarray(0,raw.length-tail)
    s.frames=[]
    ui(engine.ready?words.decoding:words.loading)
    s.timer=setTimeout(()=>{
      if(session!==s)return
      const ready=engine.ready
      resetEngine(engine)
      fail(s,ready?'recognize':'model','Timeout')
    },en&&!engine.ready?90000:45000)
    try{engine.postMessage({type:'recognize',id:s.id,pcm},[pcm.buffer])}
    catch{fail(s,'recognize','PostMessageError')}
  }
  function live(s){
    const track=s.stream?.getAudioTracks()[0]
    return s.context?.state==='running'&&track?.enabled&&!track.muted&&track.readyState!=='ended'
  }
  function accept(s,part){
    if(session!==s||s.phase!=='recording')return
    // Interrupted or muted inputs can still deliver empty or zero-filled buffers.
    if(!part?.length||!live(s)){s.quiet=0;s.lastBlock=null;return}
    const arrived=performance.now()
    if(s.lastBlock==null||arrived-s.lastBlock>=400)s.quiet=0
    const seconds=part.length/s.rate
    let energy=0
    for(const x of part)energy+=x*x
    const rms=Math.sqrt(energy/part.length)
    if(!Number.isFinite(rms)){s.quiet=0;s.lastBlock=null;return}
    s.lastBlock=arrived
    const now=(s.total+=part.length)/s.rate
    s.frames.push(part)
    el('meter-fill').style.transform='scaleX('+Math.min(1,rms*14)+')'
    if(rms>Math.max(0.005,s.floor*2.7)){
      s.lastVoiced=performance.now()
      s.voiced+=seconds
      s.quiet=0
    }else{
      s.floor=0.95*s.floor+0.05*rms
      s.quiet+=seconds
    }
    if(now>0.6&&s.quiet>0.4&&s.voiced<0.09)s.voiced=0
    if((s.continuous||en)&&!s.heard){
      if(s.voiced<0.12){
        // Keep just enough pre-roll to preserve the start of a word after a long pause.
        while(s.total>s.rate*0.55&&s.frames.length>1)s.total-=s.frames.shift().length
        if(s.quiet>0.4)s.voiced=0
        return
      }
      s.heard=true
      if(s.continuous){
        clearTimeout(s.timer)
        s.timer=setTimeout(()=>finish(s),12500)
      }
    }
    if((s.voiced>=0.12&&s.quiet>=0.75)||now>=12||(now>7&&s.voiced<0.09))finish(s)
  }
  async function connect(s,stream,id,reopening){
    if(!current(s,id)){stopTracks(stream);return}
    clearTimeout(s.timer)
    s.stream=stream
    trace('mic-ready',{continuous:s.continuous})
    if(s.continuous)enable(s,false)
    const track=stream.getAudioTracks()[0]
    if(!track){fail(s,'missing','NoAudioTrack');return}
    track.onended=()=>{if(current(s,id)&&s.stream===stream)fail(s,'stream','TrackEnded')}
    agreed=true
    s.initialized=true
    const ctx=s.context
    if(!ctx){fail(s,'stream','AudioContextUnavailable');return}
    ui(words.preparing)
    s.timer=setTimeout(()=>fail(s,'stream','AudioStartTimeout'),8000)
    if(!startEngine(s))return
    // A pin selected before the initial permission was granted already has a reply.
    if(s.media&&!reopening&&s.deferred==='wait'){
      prepareSearch?.()
      pause()
      return
    }
    try{
      if(ctx.state!=='running')await ctx.resume()
      if(!current(s,id))return
      s.rate=ctx.sampleRate
      s.source=ctx.createMediaStreamSource(stream)
      if(ctx.audioWorklet&&window.AudioWorkletNode){
        try{
          s.workletReady??=ctx.audioWorklet.addModule('asr/capture.js?v=6')
          await s.workletReady
          if(!current(s,id))return
          s.processor=new AudioWorkletNode(ctx,'question-capture',{channelCount:1,channelCountMode:'explicit'})
          s.processor.port.onmessage=event=>{if(current(s,id))accept(s,event.data)}
          s.processor.onprocessorerror=()=>{if(current(s,id))fail(s,'stream','CaptureError')}
        }catch{if(!current(s,id))return}
      }
      if(!s.processor){
        s.processor=ctx.createScriptProcessor(2048,1,1)
        s.processor.onaudioprocess=e=>{if(current(s,id))accept(s,e.inputBuffer.getChannelData(0).slice())}
      }
      s.silent=ctx.createGain()
      s.silent.gain.value=0
      s.source.connect(s.processor)
      s.processor.connect(s.silent)
      s.silent.connect(ctx.destination)
      clearTimeout(s.timer)
      prepareSearch?.()
      if(reopening){enable(s,true);listen(s)}
      else if(s.continuous){
        pause()
        if(s.deferred==='wait')return
        if(!s.deferred&&started)started()
        else resume()
      }else listen(s)
    }catch{if(current(s,id))fail(s,'stream','CaptureUnavailable')}
  }
  function openMicrophone(s,reopening){
    const id=++s.captureId
    if(reopening)s.phase='reopening'
    if(s.media)route('play-and-record')
    trace('mic-request',{continuous:s.continuous})
    const denied=e=>{
      if(!current(s,id))return
      const kind=({NotAllowedError:'permission',SecurityError:'permission',NotFoundError:'missing',
        NotReadableError:'busy',AbortError:'busy',OverconstrainedError:'missing'})[e.name]||'busy'
      fail(s,kind,e.name||'MicrophoneError')
    }
    ui(words.permission)
    try{
      const access=navigator.mediaDevices.getUserMedia({audio:true,video:false})
      access.then(stream=>connect(s,stream,id,reopening),denied)
      s.timer=setTimeout(()=>{if(current(s,id))fail(s,'waiting','PermissionTimeout')},reopening?12000:30000)
      return true
    }catch(e){denied(e);return false}
  }
  function start(continuous=false){
    stop()
    silence()
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){explain('unsupported','MediaDevicesUnavailable',continuous);return}
    const policy=document.permissionsPolicy||document.featurePolicy
    if(policy?.allowsFeature?.('microphone')===false){explain('blocked','PermissionsPolicy',continuous);return}
    const s=session={continuous,media:continuous&&mediaRoute,phase:'permission',frames:[],misses:0,captureId:0}
    // Permission and the initial context are created directly in the tap handler.
    if(!openMicrophone(s,false))return
    try{
      s.context=new (window.AudioContext||window.webkitAudioContext)()
      s.context.resume().catch(()=>{})
      prime?.()
    }catch{}
  }
  mic.onclick=()=>{
    if(session){if(session.phase==='recording')finish(session);else stop();return}
    silence()
    if(!agreed)explain()
    else start()
  }
  conversation.onclick=()=>{
    if(session?.continuous){end(words.ended);return}
    stop()
    silence()
    explain('', '', true)
  }
  el('agree').onclick=()=>{prompt.close();start(requestConversation)}
  el('cancel').onclick=()=>prompt.close()
  el('cancel-voice').onclick=()=>session?.continuous?end(words.ended):stop()
  el('finish-voice').onclick=()=>{if(session)finish(session)}
  chooseKeyboard.onclick=()=>{
    prompt.close()
    stop()
    input.focus()
    note(keyboardHelp)
  }
  input.addEventListener('focus',()=>{if(session)stop();silence()})
  input.addEventListener('input',()=>{if(el('note').textContent===keyboardHelp)note('')})
  window.addEventListener('pagehide',stop)
  document.addEventListener?.('visibilitychange',()=>{if(document.hidden)stop()})
  return {
    stop,pause,resume,get mediaPlayback(){return mediaRoute},get active(){return !!session},get continuous(){return !!session?.continuous},
    // Use real quiet samples, not elapsed time since permission or a VAD timeout.
    // Even the very first voiced block resets quiet before an utterance is confirmed.
    get canAnnounce(){
      return !!session?.continuous&&session.phase==='recording'&&!session.heard&&!document.hidden&&
        session.quiet>=1.6&&session.lastBlock!=null&&performance.now()-session.lastBlock<400&&!!live(session)
    }
  }
}
