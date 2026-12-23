// Inlined after the import map by public.py. Only the hosted duel menu gets
// the fast path. Shared flights, invitations and QA retain the module graph.
const cinderStart=(()=>{
  const query=new URLSearchParams(location.search)
  const home=!location.hash&&(!query.has('jet')||query.has('match'))&&
    [...query.keys()].every(k=>['match','jet','lang','gpu','pad'].includes(k)||k.startsWith('utm_'))
  const jet=query.get('jet')==='su57'?1:0
  const posters=matchMedia('(orientation: portrait)').matches?
    ["alpine/brief-tall-f22.webp","alpine/brief-tall-su57.webp"]:
    ["alpine/brief-f22.webp","alpine/brief-su57.webp"]
  function preload(href,as,priority){
    const link=document.createElement('link')
    link.rel=as?'preload':'modulepreload'
    link.href=href
    if(as)link.as=as
    if(as&&href!==posters[jet])link.crossOrigin='anonymous'
    if(priority)link.fetchPriority=priority
    document.head.append(link)
  }
  if(home){
    document.documentElement.setAttribute('data-packed','')
    preload(posters[jet],'image','high')
    for(const path of BRIEFING_MODULES)preload('./'+path,null,'high')
    preload('./src/launch.js',null,'high')
    for(const path of ["sky/2.webp","sky/volume-preview.png","sky/erosion-preview.png",
      "alpine/biome.webp","alpine/grain.webp"])preload(path,'image','high')
    if(typeof DecompressionStream!=='undefined'){
      preload("alpine/relief-packed.bin",'fetch','high')
    }else preload("alpine/relief.png",'image')
  }else{
    for(const path of FLIGHT_MODULES)preload('./'+path)
  }
  return async()=>{
    if(!home)return import('./src/main.js')
    const {briefing}=await import('./src/briefing.js')
    window.cinderBriefing=briefing(jet,posters)
    return import('./src/launch.js')
  }
})()
