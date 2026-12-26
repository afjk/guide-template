'use strict'
;(()=>{
  const $=id=>document.getElementById(id)
  const site=window.SITE,url=new URL(location.href),query=url.searchParams
  const getPref=()=>{try{return localStorage.getItem(site.id+'.lang')}catch{}}
  const lang=[query.get('lang'),getPref(),navigator.language.split('-')[0]].find(v=>v==='ja'||v==='en')
  const en=!!site.en&&lang==='en',t=(ja,eng)=>en?eng:ja,tr=obj=>en?obj.en:obj
  document.documentElement.lang=window.guideLang=en?'en':'ja'
  if(en)document.querySelectorAll('[data-en]').forEach(el=>el.textContent=el.dataset.en)
  const label=(id,title)=>{const el=$(id);el.setAttribute('aria-label',title);el.title=title}
  const button=(title,handler)=>{
    const b=document.createElement('button')
    b.type='button';b.textContent=title;b.onclick=handler;return b
  }
  function link(parent,title,href){
    if(!href){const plain=document.createElement('span');plain.textContent=title;parent.append(plain);return}
    const a=document.createElement('a');a.textContent=title;a.href=href
    a.target='_blank';a.rel='noopener noreferrer';parent.append(a)
  }
  $('title').textContent=tr(site).name
  document.title=tr(site).name+t('｜立体ガイド',' · 3D guide')
  $('intro').textContent=tr(site).intro
  if(site.map?.landmarks?.some(x=>x.type==='matsumoto-keep')){
    document.querySelector('.identity .mark').setAttribute('hidden','')
    $('castle-mark').removeAttribute('hidden')
  }
  const questionCount=site.points.reduce((n,p)=>n+p.cards.length,0)
  $('count').textContent=site.points.length+t(' 地点',' stops')+'  ·  '+site.routes.length+t(' ルート',' routes')
  $('all-questions').textContent=t('質問を探す（'+questionCount+'件）','Browse '+questionCount+' questions')
  if(site.notice){
    const n=$('visit-note')
    n.hidden=false;n.textContent=tr(site).notice+' '
    link(n,t('公式のお知らせ','Official notice'),site.sources.find(s=>s.id===site.noticeSource)?.url)
  }
  $('language').hidden=!site.en
  $('language').textContent=t('English','日本語')
  label('info',t('使い方と出典','Help and credits'))
  label('voice-open',t('声を選ぶ','Voice settings'))
  label('send',t('送る','Send'))
  $('input').placeholder=t('質問してみる','Ask a question')
  label('input',$('input').placeholder)
  const grid=site.grid
  const credit=t(grid.credit,grid.creditEn)
  link($('credits'),credit,grid.url)
  link($('attribution'),site.terrain.type==='gsi'?t('地形 © 国土地理院（加工）','Adapted from GSI Tiles'):credit,grid.url)
  if(grid.tiles?.length){
    const details=document.createElement('details'),summary=document.createElement('summary')
    summary.textContent=t('使用した標高タイル','Elevation tiles')
    details.append(summary)
    for(const tile of grid.tiles)link(details,tile,'https://cyberjapandata.gsi.go.jp/xyz/'+tile)
    $('credits').append(details)
  }
  const aerial=site.aerial
  if(aerial?.tiles?.length){
    link($('credits'),t(aerial.credit,aerial.creditEn),aerial.url)
    if(aerial.periodUrl)link($('credits'),t('中心付近の撮影時期（地理院タイル）','Photo date at map centre (GSI)'),aerial.periodUrl)
    if(aerial.termsUrl)link($('credits'),t('国土地理院の利用条件','GSI terms'),aerial.termsUrl)
    const mapSource=document.createElement('a')
    const original=$('attribution').firstElementChild
    mapSource.target='_blank';mapSource.rel='noopener noreferrer'
    const photoSource=site.sources.find(s=>s.url===aerial.url)
    const elevation=document.createElement('span')
    if(aerial.type==='local'&&site.terrain.type==='gsi'){
      elevation.append(' · ');link(elevation,t('地形 © 国土地理院（加工）','Terrain © GSI'),grid.url)
      elevation.hidden=true
      $('attribution').append(elevation)
    }
    $('map').addEventListener('guide-layer',event=>{
      const showing=event.detail.layer==='aerial'
      elevation.hidden=!showing
      if(showing){
        const stamp=t(aerial.period||'時期不明',aerial.periodEn||'undated')
        const title=aerial.type==='gsi'?t('航空写真・地形 © 国土地理院','Aerial & terrain © GSI'):
          t(photoSource?.label||aerial.credit,photoSource?.labelEn||aerial.creditEn)
        mapSource.textContent=title+' ('+stamp+')'
        original.replaceWith(mapSource)
        mapSource.href=aerial.url
      }else{
        mapSource.replaceWith(original)
      }
    })
  }else if(aerial?.reason){
    const message=document.createElement('p')
    message.textContent=t('航空写真なし · ','No aerial layer · ')+aerial.reason
    $('credits').append(message)
  }
  for(const s of site.sources){
    if(/openstreetmap\.org\/copyright/.test(s.url)){
      $('attribution').append(' · ');link($('attribution'),'© OpenStreetMap contributors',s.url)
    }
    link($('credits'),en&&s.titleEn||s.title,s.url)
    const p=document.createElement('p')
    p.textContent=en&&s.noteEn||s.note
    $('credits').append(p)
  }
  const runtime=['asr','tts','search','social-model',...(site.en?['en-asr','vincent']:[])]
  for(const name of runtime){
    link($('credits'),name+' · '+t('音声・検索モデルの出典','Model credits'),name+'/'+(name==='vincent'||name==='en-asr'?'NOTICE':'SOURCES')+'.txt')
    link($('credits'),name+' · License',name+'/LICENSE.txt')
  }
  link($('credits'),'ONNX Runtime · License','search/ORT-LICENSE.txt')
  $('info').onclick=()=>$('sources').showModal()

  const map=window.makeMap($('map'),i=>select(i))
  const talk=window.makeConversation(site,en)
  const social=window.makeSocialConversation({enabled:!en&&query.get('social')!=='0',status:text=>{$('note').textContent=text}})
  const lookup=new Map(site.points.map((p,i)=>[p.id,i]))
  let route=null,step=-1,last='',auto=true,asideTimer,voice,field
  const search=en?{prepare(){},cancel(){}}:window.makeSearch({
    docs:site.documents,names:site.points.map(p=>p.name),
    waiting:msg=>{
      $('search-state').hidden=!msg;$('search-state').textContent=msg
    },
    report:message=>{$('sources').dataset.search=message}
  })
  function updatePlayback(){
    $('replay').textContent=voice?.playing?t('停止','Stop'):t('再生','Play')
    $('sound').setAttribute('aria-pressed',String(auto))
    label('sound',auto?t('自動読み上げ オン','Narration on'):t('自動読み上げ オフ','Narration off'))
  }
  function speak(text,allow=true){
    last=text
    if(allow&&auto)voice.play(text)
    else{voice.pause();voice.resume()}
  }
  function interruptAside(){
    clearTimeout(asideTimer)
    $('aside-note').hidden=true
  }
  function advance(delta){
    if(!route){
      const n=(Math.max(0,talk.current+delta)+site.points.length)%site.points.length
      return select(n)
    }
    const next=step+delta
    if(next<0)return begin(route)
    if(next>=route.stops.length)return finishRoute()
    select(lookup.get(route.stops[next].point))
  }
  function controls(){
    $('course').hidden=!route
    if(!route)return
    $('prev').disabled=step<0
    $('prev').textContent=t('‹ 前へ','‹ Back')
    $('next').textContent=step===route.stops.length-1?t('完了','Finish'):step<0?t('出発 ›','Start ›'):t('次へ ›','Next ›')
    $('progress').textContent=tr(route).name+' · '+(step+1)+' / '+route.stops.length
    $('progress').title=tr(route).name
  }
  function addChoices(el,idx){
    el.replaceChildren(...idx.map(i=>button((i+1)+' '+tr(site.points[i]).name,()=>select(i))))
  }
  function display(result,question='',allow=true,socialAside=false){
    social.cancel()
    search.cancel()
    interruptAside()
    const i=result.index
    if(i!=null){
      field.mark(i)
      if(i!==talk.current||result.card===-1)map.focus(i)
      if(route){
        const pos=route.stops.findIndex(s=>s.point===site.points[i].id)
        if(pos>=0)step=pos
      }
      controls()
    }
    if(!socialAside)talk.remember(result)
    const stop=route?.stops[step]
    const directions=i!=null&&result.card===-1&&stop?.next&&stop.point===site.points[i].id?tr(stop)?.next:''
    const text=result.text+(directions?' '+directions:'')
    $('welcome').hidden=true;$('detail').hidden=false
    const at=site.points[i??talk.current]
    $('place').textContent=result.heading||(at?tr(at).name:tr(site).name)
    const photo=i!=null&&result.card===-1&&at?.photo
    $('photo').hidden=!photo
    if(photo){
      const caption=t(photo.caption,photo.captionEn)
      $('photo-thumb').src=photo.file
      $('photo-thumb').alt=caption
      $('photo').lastElementChild.textContent=t('写真を見る','View photo')
      $('photo').onclick=()=>{
        $('photo-title').textContent=caption
        $('full-photo').src=photo.file
        $('full-photo').alt=caption
        const author=site.sources.find(s=>s.id===photo.source)
        const el=$('photo-credit')
        el.replaceChildren()
        link(el,en&&author.titleEn||author.title,author.url)
        el.append(' · '+(en&&author.noteEn||author.note))
        $('album').showModal()
      }
    }
    $('topics').hidden=!at
    if(at){
      $('topics').textContent=t('この地点の質問 '+at.cards.length+' 件','All '+at.cards.length+' questions')
      $('topics').onclick=()=>browse(at.id)
    }
    $('question').textContent=question;$('question').hidden=!question
    $('reply').textContent=text
    const source=site.sources.find(s=>s.id===result.source)
    $('reference').hidden=!source
    if(source){
      $('reference').textContent=t('資料を見る ↗','Source ↗')
      $('reference').href=source.url
    }
    if(!socialAside){
      addChoices($('suggest'),result.choices||[])
      for(const q of result.questions||[])$('suggest').append(button(q,()=>ask(q)))
    }
    $('story').scrollTop=0;$('suggest').scrollLeft=0
    speak(text,allow)
  }
  function select(i,allow=true){display(talk.point(i),'',allow)}
  function ask(text,_time,kana,skipSocial=false){
    text=text.trim()
    if(!text){voice.resume();return}
    search.cancel()
    voice.pause()
    const answer=talk.plan(text,kana)
    // Exact curated cards and all explicit controls retain priority.
    if(!skipSocial&&(answer.query||answer.unknown)&&social.canHandle(text)){
      if(auto)voice.prime()
      social.ask(text).then(result=>{
        if(result.cancelled)return
        if(!result.text)return ask(text,_time,kana,true)
        display({text:result.text,heading:'会話'},text,true,true)
      })
      return
    }
    if(answer.here){
      const local=field.here()
      if(local?.index!=null)return display(talk.point(local.index),text)
      if(local)return display({...local,heading:t('現在地','Your location')},text)
      if(talk.current>=0)return display(talk.point(talk.current),text)
      return display(talk.unknown(),text)
    }
    if(answer.repeat)return speak(last||tr(site).intro)
    if(answer.route)return begin(answer.route)
    if(answer.routes){voice.resume();return $('route-picker').showModal()}
    if(answer.step)return advance(answer.step)
    if(answer.query)return search.run(answer.query,answer.loc,matches=>display(talk.resolve(answer,matches),text))
    display(answer,text)
  }
  voice=window.makeVoice({ask,onState:updatePlayback,prepareSearch:search.prepare,cancelPending:social.cancel,
    began(){auto=true;updatePlayback();if(!last)voice.play(tr(site).intro);else voice.resume()}
  })
  updatePlayback()
  $('sound').onclick=()=>{
    auto=!auto
    if(!auto)voice.stop()
    else if(last)voice.play(last)
    updatePlayback()
  }
  $('replay').onclick=()=>{if(voice.playing)voice.stop();else if(last)voice.play(last)}
  $('composer').onsubmit=e=>{
    e.preventDefault()
    const q=$('input').value;$('input').value='';$('send').disabled=true;$('input').blur()
    if(auto)voice.prime()
    ask(q)
  }
  $('input').oninput=()=>{$('send').disabled=!$('input').value.trim();if(!$('send').disabled)search.prepare()}
  $('language').onclick=()=>{
    voice.end()
    const to=t('en','ja')
    try{localStorage.setItem(site.id+'.lang',to)}catch{}
    query.set('lang',to)
    if($('map').dataset.layer==='aerial')query.set('layer','aerial')
    else query.delete('layer')
    if(route)query.set('route',route.id);else query.delete('route')
    if(talk.current>=0)query.set('stop',site.points[talk.current].id);else query.delete('stop')
    location.assign(url)
  }
  // This dialog only knows public, fixed destinations. Never pass it GPS data.
  const away=$('away'),frame=$('away-map')
  const access=site.accessMap
  const destination=at=>at[1]+','+at[0]
  const center=destination(site.points[lookup.get(access?.center)]?.at||geo.toGeo([grid.width/2,grid.height/2]))
  $('away-title').textContent=tr(site).name+t('へのアクセス',' · Getting here')
  frame.title=tr(site).name+t('の周辺地図（Google マップ）',' on Google Maps')
  link($('away-link'),t('Google マップで開く','Open in Google Maps'),
    'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(center))
  if(access?.entrances?.length){
    $('away-walk').hidden=false
    for(const id of access.entrances){
      const p=site.points[lookup.get(id)]
      link($('away-entrances'),tr(p).name,
        'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination(p.at))+'&travelmode=walking')
    }
    if(site.notice){
      $('away-notice').textContent=tr(site).notice
      $('away-notice').hidden=false
    }
  }
  function accessMap(){
    if(!away.open)return
    $('away-offline').hidden=navigator.onLine!==false
    frame.hidden=!$('away-offline').hidden
    if(frame.hidden)frame.removeAttribute('src')
    else frame.src='https://www.google.com/maps?q='+center+'&hl='+t('ja','en')+'&z=16&output=embed'
  }
  window.addEventListener('online',accessMap)
  window.addEventListener('offline',accessMap)
  away.addEventListener('close',()=>{
    if(away.open)return
    frame.removeAttribute('src')
    frame.hidden=true
  })
  field=window.makeField({map,prime:voice.prime,
    away(){away.showModal();accessMap()},
    busy:()=>voice.busy||search.busy||social.busy||document.activeElement===$('input')||!!$('input').value||!!document.querySelector('dialog[open]'),
    arrive(i){
      const obj=tr(site.points[i])
      interruptAside()
      const short=obj.name+t('の近くです。',' is nearby. ')+(obj.intro.match(/^.*?[。！？.!?](?:\s|$|(?=[^\x00-\x7f]))/u)?.[0]||obj.intro)
      $('aside-note').hidden=false;$('aside-note').textContent=short
      if(!voice.continuous)map.focus(i)
      if(auto)voice.play(short,()=>{asideTimer=setTimeout(interruptAside,800)})
      else asideTimer=setTimeout(interruptAside,6500)
    },
    state(snapshot){
      const {active,paused,message,choices,heading,canCenter}=snapshot
      $('gps').hidden=!active
      $('gps-status').textContent=message
      $('pause').textContent=paused?t('再開','Resume'):t('一時停止','Pause')
      $('center').disabled=!canCenter
      $('heading').disabled=paused
      $('heading').setAttribute('aria-pressed',String(heading))
      $('locate').setAttribute('aria-pressed',String(active))
      addChoices($('nearby'),choices)
      if(!active||paused){
        if(!$('aside-note').hidden)voice.stop()
        interruptAside()
      }
    }
  })
  $('locate').onclick=()=>{if(field.active)field.center();else field.start(false)}
  $('pause').onclick=()=>field.paused?field.resume():field.pause()
  $('end').onclick=field.stop
  $('heading').onclick=field.heading
  $('center').onclick=field.center
  function expand(yes){
    document.body.classList.toggle('expanded',yes)
    label('expand',yes?t('戻る','Back'):t('全画面','Full map'))
    $('expand').lastElementChild.textContent=yes?t('戻る','Back'):t('全画面','Full map')
    $('expand').setAttribute('aria-pressed',String(yes))
  }
  expand(false)
  $('expand').onclick=()=>expand(!document.body.classList.contains('expanded'))
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]'))expand(false)})
  function begin(r,allow=true){
    route=r;step=-1
    field.setRoute(r);map.route(r);talk.reset();controls()
    display({text:tr(r).intro,heading:tr(r).name,source:r.source},'',allow)
  }
  function home(){
    interruptAside()
    last='';talk.reset();search.cancel();voice.stop()
    $('detail').hidden=true;$('welcome').hidden=false;$('suggest').replaceChildren()
    $('story').scrollTop=0
    if(route)map.route(route);else map.overview()
  }
  function finishRoute(){
    route=null;step=-1;map.route(null);field.setRoute(null);controls();home()
  }
  $('home').onclick=home
  $('prev').onclick=()=>advance(-1)
  $('next').onclick=()=>advance(1)
  $('progress').onclick=$('routes').onclick=()=>$('route-picker').showModal()
  $('clear-route').onclick=()=>{$('route-picker').close();finishRoute()}
  for(const r of site.routes){
    const row=button(tr(r).name,()=>{$('route-picker').close();begin(r)})
    const path=r.path.map(geo.toLocal)
    const distance=path.slice(1).reduce((sum,[x,y],i)=>sum+Math.hypot(x-path[i][0],y-path[i][1]),0)
    const notes=document.createElement('small')
    notes.textContent=r.stops.length+t(' 地点・約 ',' stops · ≈ ')+Math.round(distance)+' m'
    if(tr(r).access)notes.prepend(tr(r).access+' · ')
    const stops=document.createElement('span')
    stops.textContent=r.stops.map(s=>tr(site.points[lookup.get(s.point)]).name).join(' · ')
    row.append(notes,stops);$('route-list').append(row)
  }
  const groups=site.sections||[{points:site.points.map(p=>p.id)}]
  const fold=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/[\s\p{P}]/gu,'')
  function indexCards(only){
    const dest=$('catalog'),term=fold($('filter').value)
    dest.replaceChildren()
    for(const group of groups){
      const area=document.createElement('section')
      for(const key of group.points){
        const i=lookup.get(key),p=site.points[i]
        if(only&&key!==only&&!term)continue
        const name=tr(p).name
        const all=!term||[name,p.kana,p.name,...(tr(p).aliases||[])].some(s=>fold(s).includes(term))
        const cards=p.cards.map((c,j)=>({j,c:tr(c)})).filter(({c})=>all||[c.q,c.a,...(c.aliases||[])].some(s=>fold(s).includes(term)))
        if(!cards.length)continue
        const details=document.createElement('details'),summary=document.createElement('summary')
        summary.textContent=(i+1)+'　'+name
        const count=document.createElement('small')
        count.textContent=cards.length+t('問',' Qs')
        summary.append(count)
        details.open=!!term||key===only
        details.append(summary,button(t('地点の解説を聞く','Hear the introduction'),()=>{closeIndex();select(i)}))
        for(const {c,j} of cards){
          const item=button(c.q,()=>{closeIndex();display(talk.point(i,j),c.q)})
          item.className='catalog-q';details.append(item)
        }
        area.append(details)
      }
      if(area.childElementCount){
        if(group.name){
          const heading=document.createElement('h3')
          heading.textContent=tr(group).name
          area.prepend(heading)
        }
        dest.append(area)
      }
    }
    if(!dest.childElementCount)dest.textContent=t('該当する質問がありません。別の言葉で探してみてください。','No questions found. Try another word.')
    dest.scrollTop=0
  }
  function closeIndex(){$('explorer').close();expand(false)}
  function browse(only){
    const input=$('filter')
    input.value=''
    input.placeholder=t('地名やキーワードで検索','Search places and questions')
    label('filter',input.placeholder)
    input.oninput=()=>indexCards()
    indexCards(only)
    $('explorer').showModal()
  }
  $('browse').onclick=$('all-questions').onclick=$('count').onclick=()=>browse()
  $('start').textContent='▶  '+t('散策を始める','Start walk')+' · '+tr(site.routes[0]).name
  $('start').onclick=()=>begin(site.routes[0])
  site.points.forEach((p,i)=>{
    const b=button(tr(p).name,()=>select(i))
    const section=site.sections?.find(s=>s.points[0]===p.id)
    if(section){
      const sub=document.createElement('h4')
      sub.textContent=tr(section).name
      $('places').append(sub)
    }
    const n=document.createElement('b');n.textContent=i+1;b.prepend(n);$('places').append(b)
  })
  // Shared links must never start location tracking, recording or audio.
  const r=site.routes.find(r=>r.id===query.get('route'))
  if(r)begin(r,false)
  const stop=query.get('stop')
  const i=lookup.get(stop)??(Number(stop)-1)
  if(Number.isInteger(i)&&site.points[i])select(i,false)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)social.close();else social.prepare()})
  window.addEventListener('pagehide',social.close)
  window.addEventListener('pageshow',social.prepare)
  social.prepare()
})()
