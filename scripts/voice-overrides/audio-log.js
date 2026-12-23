// Explicit opt-in. No network, no microphone samples and no free-form strings.
// The small incident windows survive eviction from the rolling trace.
window.makeAudioLog=function(snapshot){
  if(new URLSearchParams(location.search).get('feedback')!=='1')return
  const en=window.guideLang==='en'
  const el=id=>document.getElementById(id)
  const key='gyoen.feedback.v1',limit=240,maxMarks=4
  const dialog=el('audio-report'),box=el('report-json'),status=el('report-status')
  const events=new Set(('open visible hidden pagehide silent recover sound mic-route mic-released mic-request mic-ready mic-listen mic-decode mic-pause mic-end mic-error '+
    'tts-boot tts-ready tts-failed tts-error pcm pcm-invalid pcm-silent ctx-state ctx-error play scheduled clock-advanced clock-stalled clock-timeout ended-missing ended manual manual-play manual-error manual-ended fallback fallback-play fallback-error fallback-ended stop reset').split(' '))
  const fields=new Set('chunks nodes clockMs untilMs playerMs samples peak elapsedMs ready continuous manual fallback complete hidden mic auto'.split(' '))
  const states=new Set('none running suspended closed interrupted'.split(' '))
  const sessions=new Set('none auto playback play-and-record transient transient-solo ambient'.split(' '))
  function record(event,data,time=new Date().toISOString()){
    if(!events.has(event)||typeof time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(time))return
    const row={time,event}
    for(const [k,v] of Object.entries(data)){
      if(fields.has(k)&&(Number.isFinite(v)||typeof v==='boolean')||
         k==='ctx'&&states.has(v)||k==='session'&&sessions.has(v))row[k]=v
    }
    return row
  }
  const restore=list=>list.filter(r=>r&&typeof r.time==='string').map(r=>record(r.event,r,r.time)).filter(Boolean)
  let recent=[],incidents=[],persistent=true
  let raw
  try{raw=sessionStorage.getItem(key)}catch{persistent=false}
  try{
    const saved=JSON.parse(raw||'null')
    if(saved?.version===1&&Array.isArray(saved.recent)&&Array.isArray(saved.incidents)){
      recent=restore(saved.recent.slice(-limit))
      incidents=saved.incidents.filter(Array.isArray).slice(-maxMarks).map(rows=>restore(rows.slice(-60)))
    }
  }catch{}
  const json=spaces=>JSON.stringify({version:1,incidents,recent},null,spaces)
  function update(){
    const label=en?(persistent?'Feedback':'Temporary'):(persistent?'フィードバック':'一時記録')
    el('feedback-state').textContent=label+(incidents.length?' · '+incidents.length+(en?'':'件'):'')
  }
  function trace(event,data={}){
    const row=record(event,data)
    if(!row)return
    recent.push(row)
    if(recent.length>limit)recent.shift()
    for(const rows of incidents)if(rows.length<60)rows.push(row)
    if(event==='silent'){
      if(incidents.length===maxMarks)incidents.shift()
      const rows=recent.slice(-40)
      incidents.push(rows)
    }
    if(persistent){
      try{sessionStorage.setItem(key,json())}
      catch{persistent=false;try{sessionStorage.removeItem(key)}catch{};update()}
    }
  }
  function refresh(){
    el('report-summary').textContent=en?
      'Silent playback reports (last four) · '+incidents.length+'. '+
      (persistent?'Save before closing this tab.':'Temporary log. Save before reloading or closing this tab.'):
      '無音の記録 '+incidents.length+'件（最新4件）。'+
      (persistent?'このタブを閉じる前に保存してください。':'一時記録中です。再読み込みやタブを閉じる前に保存してください。')
    box.value=json(2)
    status.textContent=''
  }
  el('mark-silent').onclick=()=>{
    trace('silent',snapshot())
    update()
    el('mark-silent').textContent=en?'Logged':'記録しました'
    clearTimeout(feedbackTimer)
    feedbackTimer=setTimeout(()=>{el('mark-silent').textContent=en?'Mark silence':'無音を記録'},1600)
  }
  let feedbackTimer
  el('open-report').onclick=()=>{refresh();dialog.showModal()}
  el('close-report').onclick=()=>dialog.close()
  el('report-copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(box.value);status.textContent=en?'Copied.':'コピーしました。'}
    catch{box.focus();box.select();status.textContent=en?'Copy the selected log manually.':'選択したログを手動でコピーしてください。'}
  }
  el('report-save').onclick=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([box.value],{type:'application/json'}))
    a.download='gyoen-audio-'+Date.now()+'.json'
    document.body.append(a)
    a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  }
  el('report-clear').onclick=()=>{
    if(!confirm(en?'Delete the audio log and silent playback reports for this guide in this tab?':'このタブで、このガイドの音声ログと無音の記録を消去しますか？'))return
    recent=[];incidents=[]
    try{sessionStorage.removeItem(key)}catch{persistent=false}
    clearTimeout(feedbackTimer)
    el('mark-silent').textContent=en?'Mark silence':'無音を記録'
    update();refresh()
    status.textContent=en?'Deleted.':'消去しました。'
  }
  el('feedback').hidden=false
  trace('open',{hidden:document.hidden})
  update()
  return trace
}
