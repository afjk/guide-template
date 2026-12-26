// Connect the shared streaming narration and one-shot / continuous microphone
// controllers. Never persist conversation content, sound samples or positions.
window.makeVoice=function({ask,began,onState=()=>{},prepareSearch,cancelPending=()=>{}}){
  const en=window.guideLang==='en'
  const ui=(ja,english)=>en?english:ja
  const el=id=>document.getElementById(id)
  const names=en?[['vincent','Vincent'],['eleanor','Eleanor'],['iris','Iris']]:[['yamato','やまと'],['mio','みお']]
  const tones=en?[['standard','Normal'],['soft','Slower'],['clear','Faster']]:[['standard','標準'],['soft','やわらか'],['clear','くっきり']]
  const options=items=>items.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')
  const key=window.SITE.id+'.voice.'+(en?'en':'ja')
  const mic=el('mic')
  if(!el('mic-shape')){
    const shape=document.createElement('span')
    shape.id='mic-shape'
    shape.append(...mic.childNodes)
    mic.append(shape)
  }
  mic.setAttribute('aria-label',ui('音声で質問','Ask by voice'))
  el('conversation').textContent=ui('会話モード','Chat')
  el('voice-ui').innerHTML=`
    <div id="voice-status" hidden>
      <div><span role="status" id="voice-state"></span><div id="meter" hidden><div id="meter-fill"></div></div></div>
      <button type="button" id="cancel-voice">${ui('中止','Cancel')}</button>
      <button type="button" id="finish-voice" hidden>${ui('完了','Done')}</button>
    </div>
    <div id="note" role="status"></div>
    <div id="media-bar" hidden><audio id="player" controls playsinline preload="none"></audio>
      <button type="button" id="close-player">${ui('停止','Stop')}</button>
    </div>
    <div id="feedback" hidden>
      <small id="feedback-state"></small>
      <button type="button" id="mark-silent">${ui('無音を記録','Mark silence')}</button>
      <button type="button" id="recover-feedback">${ui('復旧・再生','Reset')}</button>
      <button type="button" id="open-report">${ui('ログ','Log')}</button>
    </div>`
  document.body.insertAdjacentHTML('beforeend',`
    <dialog class="voice-modal" id="privacy" aria-labelledby="voice-title">
      <h2 id="voice-title"></h2>
      <p id="voice-copy"></p>
      <p>${ui('ガイドはこの端末で声を認識します。録音を保存・送信しません。','This guide processes speech on this device. It never saves or uploads recordings.')}</p>
      <small id="mic-code" hidden></small>
      <a id="direct-guide" target="_blank" rel="noopener" hidden>${ui('ブラウザで直接開く','Open in browser')}</a>
      <button id="agree" class="primary"></button>
      <div class="voice-actions">
        <button id="dictate">${ui('文字入力に切り替え','Type instead')}</button>
        <button id="cancel">${ui('閉じる','Close')}</button>
      </div>
    </dialog>
    <dialog class="voice-modal" id="voice-panel" aria-labelledby="voice-heading">
      <h2 id="voice-heading">${ui('読み上げの設定','Voice settings')}</h2>
      <label>${ui('案内の声','Voice')}<select id="voice-name">${options(names)}</select></label>
      <label>${ui('声質','Speed')}<select id="voice-tone">${options(tones)}</select></label>
      <button id="test-audio" class="primary">${ui('試聴する','Preview voice')}</button>
      <button id="recover-audio">${ui('音声を復旧して再生','Reset and replay')}</button>
      <p id="engine-status" role="status"></p>
      <small id="tts-delay"></small>
      <button id="voices-done">${ui('閉じる','Done')}</button>
    </dialog>
    <dialog class="voice-modal" id="audio-report" aria-labelledby="audio-title">
      <h2 id="audio-title">${ui('音声の診断ログ','Audio diagnostics')}</h2>
      <p id="report-summary"></p>
      <textarea readonly id="report-json" aria-label="JSON" spellcheck="false"></textarea>
      <div class="voice-actions">
        <button id="report-copy">${ui('コピー','Copy')}</button>
        <button id="report-save">${ui('JSON保存','Save JSON')}</button>
        <button id="report-clear">${ui('消去','Delete')}</button>
      </div>
      <p id="report-status" role="status"></p>
      <button id="close-report">${ui('閉じる','Close')}</button>
    </dialog>`)

  const speaker=el('voice-name'),tone=el('voice-tone'),panel=el('voice-panel'),media=el('media-bar')
  try{
    const prefs=JSON.parse(localStorage.getItem(key)||'{}')
    if(names.some(item=>item[0]===prefs.name))speaker.value=prefs.name
    if(tones.some(item=>item[0]===prefs.tone))tone.value=prefs.tone
  }catch{}
  speaker.onchange=tone.onchange=()=>{
    try{localStorage.setItem(key,JSON.stringify({name:speaker.value,tone:tone.value}))}catch{}
  }
  let input,output,job=null,last='',speechEnd
  const note=text=>el('note').textContent=text||''
  const trace=window.makeAudioLog(()=>({...output.snapshot(),mic:input.active,hidden:document.hidden}))
  const notify=()=>onState({playing:!!job,active:input.active,continuous:input.continuous})
  const test=()=>en?window.SITE.en.intro:window.SITE.intro
  output=window.makeNarration({
    english:en,player:el('player'),status:el('engine-status'),trace,
    continuous:()=>!!input?.continuous,
    mediaPlayback:()=>!!input?.mediaPlayback,
    timing(ms,total){
      el('tts-delay').textContent=ui('再生まで ','First audio in ')+ms+' ms'+
        (total==null?'':ui(' · 発話終了から ',' · Since speech ended ')+total+' ms')
    }
  })
  function silence(){
    cancelPending()
    job=null
    output.stop()
    media.hidden=true
    note('')
    notify()
  }
  function prime(){output.prime()}
  function pause(){input.pause();silence()}
  function resume(){input.resume()}
  function stop(){silence();resume()}
  function end(){input.stop();silence()}
  function play(text,onEnd,preview=false){
    pause()
    if(!text){resume();onEnd?.();return}
    if(!preview)last=text
    const current=job={preview}
    const finish=message=>{
      if(current!==job)return
      stop()
      if(message)note(message)
      onEnd?.()
    }
    notify()
    output.play({
      voice:speaker.value,tone:tone.value,text,speechEnd,
      done:()=>finish(),error:finish,
      unavailable:()=>finish(ui('音声を準備できませんでした。','Speech unavailable. Check the connection and try again.')),
      playing:message=>{if(current===job)note(message)},
      controls:()=>{
        if(current!==job)return
        panel.close()
        media.hidden=false
        note(ui('再生ボタンを押してください。','Tap Play below to hear the guide.'))
      }
    })
    speechEnd=undefined
  }
  input=window.makeVoiceInput({
    ask(text,time,kana){speechEnd=time;ask(text,time,kana)},
    silence,note,prime,prepareSearch,trace,
    started:()=>began?began():resume()
  },en)
  // Do not watch meter animation, which updates once per audio block.
  new MutationObserver(notify).observe(el('conversation'),{attributes:true,attributeFilter:['aria-pressed']})
  el('voice-open').onclick=()=>{panel.showModal();output.prepare(speaker.value)}
  el('voices-done').onclick=()=>panel.close()
  panel.addEventListener('close',()=>{if(job?.preview&&media.hidden)stop()})
  el('test-audio').onclick=()=>play(test(),null,true)
  el('recover-audio').onclick=el('recover-feedback').onclick=()=>{
    trace?.('recover',output.snapshot())
    if(panel.open)panel.close()
    output.reset()
    play(last||test())
  }
  el('close-player').onclick=stop
  document.addEventListener('visibilitychange',()=>{if(document.hidden)end()})
  window.addEventListener('pagehide',end)
  if(en)output.prepare(speaker.value)
  return {
    play,stop,pause,resume,prime,end,
    get active(){return input.active},
    get continuous(){return input.continuous},
    get playing(){return !!job},
    get busy(){return !!job||panel.open||el('privacy').open||el('audio-report').open||(input.active&&!input.canAnnounce)},
    get canAnnounce(){return !job&&input.canAnnounce}
  }
}
