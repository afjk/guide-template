import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import garden from '../examples/garden.json' with {type:'json'}
import gates from '../examples/gates.json' with {type:'json'}
import castle from '../examples/castle.json' with {type:'json'}
const window={}
runInNewContext(await readFile(new URL('../src/conversation.js',import.meta.url),'utf8'),{window})
const make=window.makeConversation
for(const [site,en] of [[garden,false],[garden,true],[castle,false],[gates,false],[gates,true]]) {
  test(site.id+' · '+(en?'EN':'JA')+' · all stops, follow-ups and sources',()=>{
    const talk=make(site,en)
    const tr=obj=>en?obj.en:obj
    for(const [i,p] of site.points.entries()) {
      const at=talk.remember(talk.plan(String(i+1)))
      assert.equal(at.index,i)
      assert.equal(at.text,tr(p).intro)
      assert.equal(talk.plan(tr(p).name).index,i)
      assert.equal(talk.plan(en?'Tell me more.':'もっと詳しく').text,tr(p.cards[0]).a)
      for(const [j,c] of p.cards.entries()){
        const answer=talk.remember(talk.plan(tr(c).q))
        assert.equal(answer.index,i)
        assert.equal(answer.card,j)
        assert.equal(answer.text,tr(c).a)
        assert.equal(answer.source,c.source||p.source)
        assert.ok(!answer.questions.includes(tr(c).q))
        assert.equal(talk.plan(en?'More?':'もう少し').card,(j+1)%p.cards.length)
      }
    }
    talk.reset()
    assert.equal(talk.current,-1)
    assert.equal(talk.plan('999番').unknown,true)
  })
}
test('Intent matching respects kana, route controls and on-site questions',()=>{
  const t=make(garden,false)
  for(const q of ['ココは？','現在地は？','ここはどこですか','Where am I?'])assert.equal(t.plan(q).here,true)
  for(const q of ['ルート','散策コース','Routes'])assert.ok(t.plan(q).routes)
  assert.equal(t.plan(garden.routes[0].name).route.id,garden.routes[0].id)
  assert.equal(t.plan('次へ').step,1)
  assert.equal(t.plan('前へ').step,-1)
  assert.equal(t.plan('もう一度').repeat,true)
  assert.equal(t.plan('シンジュクモン').index,0)
})
test('Two candidate locations require clarification, a single one permits yes',()=>{
  const t=make(garden,false)
  const result=t.remember(t.plan('新宿門と母と子の森'))
  assert.equal(result.choices.length,2)
  assert.equal(t.plan('はい').index,undefined)
  assert.equal(t.plan('後者').index,1)
  t.remember({choices:[2]})
  assert.equal(t.plan('はい').index,2)
})
test('Rankings from another location, low scores and near ties do not select a card',()=>{
  const t=make({...garden,documents:[{loc:1,card:0},{loc:2,card:1}]},false)
  t.remember(t.point(0))
  const p=t.plan('ずっと先の天気を知りたい')
  assert.equal(p.loc,1)
  for(const hits of [[],[{id:0,score:.42}],[{id:1,score:.99}],[{id:0,score:.9},{id:1,score:.89}]]){
    assert.equal(t.resolve(p,hits).unknown,true)
  }
  assert.equal(t.resolve(p,[{id:0,score:.9}]).text,garden.points[0].cards[0].a)
})
