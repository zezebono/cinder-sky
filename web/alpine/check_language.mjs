import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {preferredLanguage,setLanguage,t} from '../public/src/i18n.js'
import {koGame} from '../public/src/ko-game.js'
import {koStudio} from '../public/src/ko-studio.js'
import {koMatch} from '../public/src/ko-match.js'
import {koRooms} from '../public/src/ko-rooms.js'
import {koControls} from '../public/src/ko-controls.js'
import {koTilt} from '../public/src/ko-tilt.js'
import {createRadio,voiceLocale} from '../public/src/radio.js'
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

test('radio previews restore touch or keyboard sound instructions in the current language',async()=>{
  const fields={}
  let touch=true
  globalThis.document={getElementById:id=>fields[id]??={}}
  globalThis.matchMedia=()=>({matches:touch})
  globalThis.AudioContext=class{async resume(){} async suspend(){}}
  try{
    const radio=createRadio()
    for(const [mobile,en,ko] of [[true,/top-right menu, then the speaker/,/오른쪽 위 메뉴.*스피커/],
      [false,/Press M/,/M으로/]]){
      touch=mobile
      for(const [locale,expected] of [['en',en],['ko',ko]]){
        setLanguage(locale)
        radio.refresh()
        const hint=fields.radioNote.textContent
        assert.match(hint,expected)
        // Stop before the context resumes, without downloading a bank.
        const pending=fields.voiceTest.onclick()
        assert.equal(fields.radioNote.textContent,t('Receiving…'))
        radio.stopPreview()
        await pending
        assert.equal(fields.radioNote.textContent,hint)
      }
    }
  }finally{
    setLanguage('en')
    delete globalThis.document
    delete globalThis.matchMedia
    delete globalThis.AudioContext
  }
})

test('all localized messages keep the same placeholders and switch back to English',()=>{
  const tokens=text=>text.match(/\{\w+\}/g)?.sort()??[]
  const catalog={...koGame,...koStudio,...koMatch,...koRooms,...koControls,...koTilt}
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
