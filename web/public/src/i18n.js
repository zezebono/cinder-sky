// English is the source language. Only trusted local catalogs supply translations.
import {koGame} from './ko-game.js'
import {koMatch} from './ko-match.js'
import {koRooms} from './ko-rooms.js'
import {koControls} from './ko-controls.js'
import {koTilt} from './ko-tilt.js'
import {koStudio} from './ko-studio.js'

const ko={...koStudio,...koMatch,...koGame,...koRooms,...koControls,...koTilt}
const preference='cinder-sky.language'
const valid=value=>value==='en'||value==='ko'
export function preferredLanguage(override,saved,browser){
  if(valid(override))return override
  if(valid(saved))return saved
  return /^ko(-|$)/i.test(browser)?'ko':'en'
}
export function stored(key){
  try{return localStorage.getItem(key)}catch{return null}
}
export function save(key,value){
  try{localStorage.setItem(key,value)}catch{/* Private browsing can disallow storage. */}
}
const browser=typeof window!=='undefined'&&typeof document!=='undefined'
export let language=browser?preferredLanguage(new URLSearchParams(location.search).get('lang'),
  stored(preference),navigator.language):'en'
if(browser&&document.documentElement)document.documentElement.lang=language

export function setLanguage(next){
  if(!valid(next))return
  language=next
  if(!browser)return
  document.documentElement.lang=next
  save(preference,next)
  // Preserve replay parameters and private invitation fragments.
  const url=new URL(location.href)
  if(url.searchParams.has('lang')){
    url.searchParams.set('lang',next)
    try{history.replaceState(history.state,'',url)}catch{}
  }
}

export function t(text,values){
  const translated=language==='ko'&&Object.hasOwn(ko,text)?ko[text]:text
  if(!values)return translated
  return translated.replace(/\{(\w+)\}/g,(match,key)=>Object.hasOwn(values,key)?String(values[key]):match)
}

// Bind the original text nodes once. Changing locale must not recreate controls,
// drop menu focus or replace listeners on mixed text, icons and keycaps.
export function bindText(root){
  const bindings=[]
  const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  while(walk.nextNode()){
    const node=walk.currentNode,source=node.data,key=source.trim()
    if(!key||!Object.hasOwn(ko,key))continue
    bindings.push(()=>{node.data=source.replace(key,()=>t(key))})
  }
  for(const node of root.querySelectorAll('[title],[aria-label]')){
    for(const name of ['aria-label','title']){
      const key=node.getAttribute(name)
      if(key&&Object.hasOwn(ko,key))bindings.push(()=>node.setAttribute(name,t(key)))
    }
  }
  return ()=>{for(const apply of bindings)apply()}
}
