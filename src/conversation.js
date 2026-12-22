// The selected stop is the conversation context. An automatic arrival only
// speaks a short aside and never advances this state machine.
window.makeConversation = function (site, en) {
  const t=(ja,eng)=>en?eng:ja
  const tr=v=>en?v.en:v
  const norm=s=>String(s??'').normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
    .replace(/[\s\p{P}]/gu,'')
  const keys=o=>[tr(o).name||tr(o).q,...(tr(o).aliases||[]), ...(!en&&o.kana?[o.kana]:[])].map(norm).filter(Boolean)
  const points=site.points
  const suggestions=(i,except=-1)=>points[i]?.cards.filter((_,j)=>j!==except).map(c=>tr(c).q)||[]
  let current=-1, previous=-1, options=[]
  const ambiguous=matches=>{
    const names=matches.slice(0,3).map(i=>tr(points[i]).name)
    return {choices:matches,text:t(names.join('、')+'のどれですか？','Which stop do you mean? '+names.join(', ')+'?')}
  }
  function point(i,j=-1){
    const p=points[i]
    if(!p) return unknown()
    const card=p.cards[j]
    return {index:i,card:card?j:-1,text:card?tr(card).a:tr(p).intro,
      questions:suggestions(i,j),source:card?.source||p.source}
  }
  function remember(reply){
    options=reply.choices||[]
    if(reply.index!==undefined){
      current=reply.index
      previous=reply.card??-1
    }
    return reply
  }
  function unknown(){
    return {unknown:true,text:current<0?t('どの場所について聞きたいですか？ 地図の番号か名前で教えてください。','Which stop would you like to explore? Choose a number or a name.'):
      t('その点は資料で確認できません。下の質問から、気になるものを選べます。','I can’t verify that from my sources. Try a question below.'),
      questions:suggestions(current)}
  }
  function plan(text,kana=''){
    const q=norm(text),sound=norm(kana)
    if(!q&&!sound)return unknown()
    if(/^(?:(?:いま|今)?(?:ここ|此処|現在地|この場所)(?:は|わ|って)?(?:どこ|どんなところ|なに|何|どのへん|どんな場所)?(?:ですか|なの|でしょうか|か)?|whereami(?:now)?|whats?here|whatis(?:thisplace|here)|whatsthisplace|wherearewe)$/.test(q)||
       ['ここは','ここわ','ここはどこ','ここわどこ','いまどこ','ここわどこですか','ここはどこですか'].includes(sound))return {here:true}
    if(/^(もう一度|もういちど|もう一回|もういっかい|繰り返して|repeat|saythatagain|again|replay)$/.test(q))return {repeat:true}
    if(/^(次|次へ|つぎ|つぎへ|次の場所|次はどこ|次に行く|next|nextstop|wherenext|wheretonext)$/.test(q))return {step:1}
    if(/^(前へ|戻って|まえへ|ひとつ前|previous|previousstop|goback)$/.test(q))return {step:-1}
    if(options.length){
      if(/^(はい|そこ|そこです|yes)$/.test(q))return options.length===1?point(options[0]):ambiguous(options)
      if(/^(first|前者|ひとつめ|一つ目)$/.test(q))return point(options[0])
      if(options[1]!=null&&/^(後者|ふたつめ|二つ目|second)$/.test(q))return point(options[1])
    }
    if(/^(るーと|散策るーと|散策こーす|こーす|道順|routes?|walkingroute|walks?)$/.test(q))return {routes:true}
    const route=site.routes.find(r=>keys(r).includes(q))
    if(route)return {route}
    // Exact curated questions win over incidental point names within them.
    const direct=[]
    for(const [i,p] of points.entries()){
      const j=p.cards.findIndex(c=>keys(c).some(k=>k===q||k===sound))
      if(j!==-1)direct.push([i,j])
    }
    if(direct.length){
      const match=direct.find(([i])=>i===current)||(direct.length===1&&direct[0])
      return match?point(...match):ambiguous(direct.map(([i])=>i))
    }
    const numbered=q.match(/^(?:stop|number|no|第)?([0-9]{1,3})(?:番(?:目)?(?:について|を|の)?|$)/)
    let i=current,explicit=false
    if(numbered){
      i=Number(numbered[1])-1
      if(!points[i])return unknown()
      explicit=true
    }else{
      const hits=[]
      points.forEach((p,i)=>{
        for(const k of keys(p)){
          if(k===q||k===sound||k.length>=2&&(q.includes(k)||sound.includes(k))) hits.push({i,k})
        }
      })
      const top=[...new Set(hits.filter(a=>!hits.some(b=>b.k!==a.k&&b.k.includes(a.k))).map(a=>a.i))]
      if(top.length>1)return ambiguous(top)
      if(top.length){i=top[0];explicit=true}
    }
    if(i<0)return unknown()
    const p=points[i]
    const aliases=keys(p).sort((a,b)=>b.length-a.length)
    const rest=explicit?aliases.reduce((s,k)=>s.replace(k,''),numbered?q.slice(numbered[0].length):q):q
    if(explicit&&(!rest||/^(?:は|の|を|について|って|に)?(?:どこ|教えて|みたい|見たい|行きたい|紹介して|どんなところ|何|なに|tellmeabout|what(?:is|s)|showme|takemeto|whereis)(?:ください|ですか|なの|the)?$/.test(rest)))
      return point(i)
    if(/^(もっと|詳しく|くわしく|もっと詳しく|詳しく教えて|もう少し|なぜ|どうして|more|tellmemore|why|whatelse)$/.test(rest)){
      const why=/^(なぜ|どうして|why)$/.test(rest)
      const relevant=p.cards.findIndex(c=>/なぜ|どうして|why/i.test(tr(c).q))
      return point(i,why&&relevant>=0&&relevant!==previous?relevant:((i===current?previous:-1)+1)%p.cards.length)
    }
    const hits=p.cards.map((c,j)=>({j,match:Math.max(0,...keys(c).filter(k=>k.length>=2&&
      (rest.includes(k)||sound.includes(k)||rest.length>=3&&k.includes(rest))).map(k=>k.length))})).sort((a,b)=>b.match-a.match)
    if(hits[0]?.match>0&&hits[0].match!==hits[1]?.match)return point(i,hits[0].j)
    if(explicit&&en&&/^(?:tellmeaboutthe|takemeto(?:the)?|whatcanyoutellmeabout(?:the)?)$/.test(rest))return point(i)
    if(en)return unknown()
    return {query:text,loc:i+1}
  }
  function resolve(plan,matches){
    const [m,runner]=matches
    const doc=site.documents[m?.id]
    if(!doc||doc.loc!==plan.loc||!(m.score>=.70)||runner&&m.score-runner.score<.035)return unknown()
    return point(doc.loc-1,doc.card)
  }
  return {point,plan,remember,resolve,unknown,reset(){current=-1;previous=-1;options=[]},get current(){return current}}
}
