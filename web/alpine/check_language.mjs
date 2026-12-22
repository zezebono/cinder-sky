import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {preferredLanguage,setLanguage,t} from '../public/src/i18n.js'
import {koGame} from '../public/src/ko-game.js'
import {koStudio} from '../public/src/ko-studio.js'
import {koMatch} from '../public/src/ko-match.js'
import {voiceLocale} from '../public/src/radio.js'
import {radioEn} from '../public/src/radio-en.js'
import {radioKo} from '../public/src/radio-ko.js'
import {cues} from '../public/src/radio-cues.js'

test('language selection respects the link, saved choice, then browser locale',()=>{
  assert.equal(preferredLanguage(null,null,'ko-KR'),'ko')
  assert.equal(preferredLanguage(null,null,'fr'),'en')
  assert.equal(preferredLanguage('invalid','en','ko'),'en')
  assert.equal(preferredLanguage('ko','en','en-US'),'ko')
  assert.equal(voiceLocale('auto','ko'),'ko')
  assert.equal(voiceLocale('en','ko'),'en')
  assert.equal(voiceLocale('off','ko'),null)
})

test('all localized messages keep the same placeholders and switch back to English',()=>{
  const tokens=text=>text.match(/\{\w+\}/g)?.sort()??[]
  const catalog={...koGame,...koStudio,...koMatch}
  try{
    setLanguage('ko')
    for(const [en,ko] of Object.entries(catalog)){
      assert.deepEqual(tokens(en),tokens(ko),en)
      assert.equal(t(en),ko)
    }
    assert.equal(t('Ally {name} left',{name:'BLUE 2'}),koGame['Ally {name} left'].replace('{name}','BLUE 2'))
    setLanguage('en')
    assert.equal(t('Ally {name} left',{name:'BLUE 2'}),'Ally BLUE 2 left')
    assert.equal(t('TGT LOCK'),'TGT LOCK')
  }finally{setLanguage('en')}
})

test('the two AI radio banks have matching transcripts and separated cues',()=>{
  for(const [lang,lines] of Object.entries({en:radioEn,ko:radioKo})){
    const data=readFileSync(new URL('../public/audio/radio-'+lang+'.m4a',import.meta.url))
    assert.equal(data.toString('ascii',4,8),'ftyp')
    assert.deepEqual(Object.keys(cues[lang]),Object.keys(radioEn))
    assert.deepEqual(Object.keys(lines),Object.keys(radioEn))
    let end=0
    for(const [id,[start,duration]] of Object.entries(cues[lang])){
      assert.equal(/\p{Script=Hangul}/u.test(lines[id]),lang==='ko',id)
      assert.ok(lines[id].length>0&&start>=end&&duration>.35,id)
      end=start+duration
    }
  }
})
