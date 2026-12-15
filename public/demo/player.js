'use strict'
const $=id=>document.getElementById(id)
const qa=(sel,root=document)=>Array.from(root.querySelectorAll(sel))
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const M={...material,voice:material.brief[4].body}
const params=new URLSearchParams(location.search)
const video=params.get('video')==='1'||params.get('capture')==='1'
const capture=params.get('capture')==='1'
const reduced=()=>!video && matchMedia('(prefers-reduced-motion: reduce)').matches
const phone=()=>matchMedia('(max-width:780px)').matches
const names={'writing':'Write together','story-builder':'Build a story'}
const titles={'story-builder':'From a book to an opening','writing':'Inside the briefing room'}
const tapes=Object.fromEntries(Object.keys(names).map(id=>[id,timeline(id,M)]))
const disclaimer='Adapted from two Last Star writing sessions. Excerpts are condensed. Some interactions and replies are scripted. Playback speed is simulated. In Private Fiction you write freely with your chosen model.'
const appLink='<a class="cta" href="../" aria-label="Try Private Fiction (opens in a new tab)" target="_blank" rel="noopener noreferrer">Try Private Fiction ↗</a>'
let tape,time=0,index=-1,running=false,stopAt=0,raf=0,clock=0,manual=null,forcedSide=null,modeOverride='',current=null,auto=false,originTime=0
function button(action,text,cls='',pressed){
 return '<button data-act="'+action+'" class="'+cls+'"'+(pressed===undefined?'':' aria-pressed="'+pressed+'"')+'>'+esc(text)+'</button>'
}
function txt(key,c){
 let text=M[key]
 if(typeof text!=='string')throw Error('Missing copy '+key)
 const parts=[], heads=c.headers||[]
 function add(phrase,n){
  const start=text.indexOf(phrase),end=start+phrase.length
  if(start<0)throw Error('Missing phrase '+phrase)
  if(!parts.some(p=>start<p.end&&end>p.start))parts.push({start,end,n})
 }
 for(const [k,q] of c.marks||[])if(k===key){
   const match=heads.findIndex(h=>h.key===key&&h.quote===q)
   const related=heads.findIndex(h=>h.marks.some(([k,phrase])=>k===key&&phrase===q))
   add(q,1+(match>=0?match:related>=0?related:heads.length-1))
 }
 if(c.final)heads.forEach((h,i)=>{if(h.key===key)add(h.quote,i+1)})
 let out='',pos=0
 for(const {start,end,n} of parts.sort((a,b)=>a.start-b.start)){
   out+=esc(text.slice(pos,start))+'<mark data-n="'+n+'" class="tone'+n+'">'+esc(text.slice(start,end))+'</mark>'
   pos=end
 }
 out+=esc(text.slice(pos))
 return '<p data-copy="'+key+'">'+out+'</p>'
}
function tile(action,title,desc){
 return '<button class="tile" data-act="'+action+'">'+esc(title)+'<span>'+esc(desc)+'</span></button>'
}
function idea(c){
 const status=c.state.idea
 const label={proposal:'Suggested idea',later:'Later',now:'Now · Active in Writing'}[status]
 return '<div class="card soft"><div class="label">'+label+'</div>'+txt('idea',c)+'<div class="row">'+(status==='proposal'?button('activate','Use now','primary')+button('later','Save for later','outline'):status==='later'?button('activate','Use now','primary'):button('ideas','View ideas','outline'))+'</div></div>'
}
function historyHTML(c,ch){
 return c.state[ch].map(([role,key])=>{
  const value=txt(key,c)
  if(role==='instruction'&&c.state.view==='instruct'){
   return '<div class="direction"><aside><b>Your instruction</b> <mark data-n="1" class="tone1">'+esc(M.inst)+'</mark></aside><details><summary>Instruction</summary>'+value+'</details></div>'
  }
  if(role==='summary'||role==='instruction')return '<details'+((role==='summary'&&(c.marks||[]).some(m=>m[0]==='summary'))?' open':'')+'><summary>'+(role==='summary'?'Accepted Brainstorm summary':'Instruction')+'</summary>'+value+'</details>'
  if(role==='partner'||role==='user')return '<div class="message '+(role==='user'?'yours':'partner')+'"><div class="byline">'+(role==='user'?'You':'✦ Coauthor')+'</div>'+value+'</div>'
  if(role==='line')return '<div class="own"><div class="byline">You · Write</div>'+value+'</div>'
  return '<div class="turn">'+value+'</div>'
 }).join('')
}
function editor(c,ch){
 const story=ch==='story',instr=(modeOverride||c.state.view)==='instruct'
 const active=c.where===ch&&(c.motion==='type'||c.draft)
 const header=story?'<div class="tabs">'+button('write','Write','',!instr)+button('instruct','Instruction','',instr)+button('revise','Revise')+'</div>':'<strong class="accent">Discuss with Coauthor</strong>'
 const submit=story?(active?(instr?'Instruct':'Write'):'Continue'):'Discuss'
 const placeholder=story?(instr?'Tell Coauthor what to do next…':'Write your part of the story…'):'Talk about the story…'
 return '<div class="editor"><div class="tools">'+header+'</div><div role="textbox" aria-label="'+placeholder+'" aria-readonly="true" class="draft" data-placeholder="'+placeholder+'" data-draft="'+ch+'"></div><div class="row"><small>'+(story?'Lorenzo · '+(c.state.started?'First person':'Third person'):'Scripted demo')+'</small>'+button(story?'submit':'discuss',submit,'primary')+'</div></div>'
}
function pane(kind,title,tool,body,compose=''){
 return '<section class="pane '+kind+'" data-kind="'+kind+'"><div class="head"><h2>'+title+'</h2>'+tool+'</div><div class="reading" tabindex="0" aria-label="'+title+'">'+body+'</div>'+compose+'</section>'
}
function reference(s){
 return '<details><summary>Double Star · Source material</summary><p>'+esc(M.source)+'</p></details>'
}
function setup(c,page){
 const s=c.state
 const back=button('setup','Back','link')
 const head='<div class="eyebrow">Story Builder</div><h3>Build your story</h3>'
 const brief=M.brief.map((part,j)=>j===4?(page==='voice'?'<div class="card soft"><b>'+part.title+'</b>'+txt('voice',c)+'</div>':tile('voice',part.title,'View section')):'<details><summary>'+esc(part.title)+'</summary><p>'+esc(part.body)+'</p></details>').join('')
 const prep=head+tile('background','Background & reference',s.accepted?'Brief accepted · 6 sections':'Optional · Add existing material')+
 tile('foundation','Foundation & opening',s.generated?'Review the draft':'Characters, voice and first scene')+tile('summary','Discussion summary',s.summary?'Accepted':'Carry key decisions into Writing')+
 '<div class="row">'+button('suggest','Suggest foundation & opening','primary')+(s.generated?button('reviewStory','Review & create story','outline'):'')+'</div>'
 switch(page){
 case 'setup':case 'ready':return prep+(s.accepted?'<div class="card soft"><b>✓ Brief accepted</b><p>Double Star · 3,307 words</p>'+button('brief','View insights','outline')+'</div>':'')
 case 'import':return '<h3>Add background</h3><div class="eyebrow">Paste text · Double Star</div><div class="card source">'+txt('source',c)+'</div>'+button('review','Review material','primary')
 case 'route':return '<h3>What would you like to do with it?</h3><p>Double Star · 3,307 words</p><div class="card soft"><strong>✓ Continue the story</strong><p>Pick up after the original events with the established cast.</p></div>'+reference(s)+button('study','Study first','primary')
 case 'analysis':return '<h3>Studying background</h3><p>Double Star · 4 parts</p><progress max="1" value="0"></progress>'+M.brief.map((b,i)=>'<div class="card" data-scan="'+i+'">'+esc(b.title)+'</div>').join('')
 case 'brief':case 'voice':return '<div class="eyebrow">Double Star</div><h3>Background insights (Brief)</h3>'+brief+'<div class="row">'+(s.accepted?button('setup','Back to project','primary'):button('acceptBrief','Accept Brief','primary'))+'</div>'+reference(s)
 case 'foundation':return '<h3>Foundation</h3><div class="card">'+txt('foundation',c)+'</div>'+button('opening','Review opening','primary')
 case 'opening':return '<h3>Opening</h3><div class="opening">'+txt('opening',c)+'</div>'+button('summary','Review summary','primary')
 case 'summary':return '<h3>Discussion summary</h3><div class="card">'+txt('summary',c)+'</div>'+button('acceptSummary','Accept summary','primary')
 case 'review':return '<h3>Review & create story</h3><div class="card"><b>Last Star</b><p>✓ Shared first person · Lorenzo<br>✓ Foundation and opening<br>✓ Background insights<br>✓ Accepted discussion summary</p></div><div class="card soft"><mark data-n="1" class="tone1">Shared first-person POV</mark> · <mark data-n="2" class="tone2">a former colleague who recognizes him</mark></div>'+button('start','Start writing','primary')
 case 'ideas':return '<h3>Ideas</h3>'+(s.idea?idea(c):'')+(s.project?'<p>Keep possibilities here as you develop the story.</p>':'<div class="card"><div class="label">Later</div>'+txt('otherIdea',c)+'</div>')
 case 'memory':return '<h3>Memory</h3>'+(!s.project||s.generated?'<div class="card"><b>Foundation</b>'+txt(s.started||s.project?'foundation':'storyFoundation',c)+'</div>':'<p>The foundation will appear here after the discussion.</p>')+(s.accepted||!s.project?reference(s):'')
 default:return head+back
 }
}
function panels(c){
 const s=c.state,page=manual||s.page,writing=page==='story',builder=s.project
 const discussion=writing?s.chat:builder?s.chat:[]
 const chatText=discussion.length?historyHTML(c,'chat'):builder?'<div class="empty"><h3>What story would you like to tell?</h3><p>Start with a conversation or bring in material you already have.</p></div>':'<div class="empty"><h3>Brainstorm</h3><p>Explore possibilities in a separate discussion. Your writing conversation stays in Writing.</p></div>'
 const prior=writing&&!s.started?'<details><summary>Accepted Brainstorm summary</summary>'+txt('priorPlan',c)+'</details>':''
 const chat=pane('chat','Coauthor',writing?button('ideas','Ideas','link'):button('memory','Memory','link'),prior+chatText+(writing&&s.idea?idea(c):''),editor(c,'chat'))
 if(writing)return [pane('story','Story',button('history','Story so far','link'),historyHTML(c,'story'),editor(c,'story')),chat]
 const tabs=(builder?button('setup','Setup','',!['ideas','memory'].includes(page)):'')+button('ideas','Ideas','',page==='ideas')+button('memory','Memory','',page==='memory')
 return [chat,pane('material',builder?'Builder':'Brainstorm','<div class="tabs">'+tabs+'</div>',setup(c,page))]
}
function shift(read,target,where='middle'){
 const a=read.getBoundingClientRect(),b=target.getBoundingClientRect()
 const spot=where==='start'?14:where==='end'?a.height-b.height-15:Math.max(10,(a.height-b.height)/2)
 return Math.min(Math.max(0,read.scrollHeight-read.clientHeight),Math.max(0,read.scrollTop+b.top-a.top-spot))
}
function ease(p){return p*p*(3-2*p)}
function sideFor(c){
 if(forcedSide!==null)return forcedSide
 const panels=qa('.pane')
 let target=c.button&&document.querySelector('[data-act="'+c.button+'"]')
 if(!target&&c.marks?.length){
  const pair=c.marks.find(m=>document.querySelector('[data-kind="story"] [data-copy="'+m[0]+'"] mark'))||c.marks[0]
  target=document.querySelector('[data-copy="'+pair[0]+'"] mark')
 }
 if(target&&target.closest('.pane'))return panels.indexOf(target.closest('.pane'))
 if(c.where)return Math.max(0,panels.findIndex(p=>p.dataset.kind===c.where))
 if(c.state.page==='story')return c.state.idea&&c.state.idea!=='now'?1:0
 return 1
}
function mount(c){
 const s=c.state
 $('title').textContent=s.project?'Last Star · Story Builder':'Last Star'
 const story=(manual||s.page)==='story'
 $('work').innerHTML=s.project?'':button('writing','Writing','',story)+button('brain','Brainstorm','',!story)
 $('desk').className=story?'':'plan'
 $('desk').classList.toggle('slip-review',c.marks?.some(([,q])=>q==='Southern Canyons')??false)
 $('desk').classList.toggle('closing',c.motion==='end')
 $('desk').innerHTML=panels(c).join('')
 if(!manual){
  const targets={'Build your story':'.material h3','✓ Continue the story':'.material strong','Background insights (Brief)':'.material h3','✓ Accepted discussion summary':'.material .card p','Later':'[data-kind] .label','Now · Active in Writing':'[data-kind] .label'}
  c.headers.forEach(({key,quote},i)=>{
    if(!key&&targets[quote]){
     const el=qa(targets[quote]).find(candidate=>candidate.textContent.includes(quote))
     if(el)el.innerHTML=el.innerHTML.replace(quote,'<mark class="tone'+(i+1)+'" data-n="'+(i+1)+'">'+esc(quote)+'</mark>')
    }
  })
 }
 $('desk').dataset.side=String(sideFor(c))
 $('mobile').innerHTML=qa('.pane').map((p,i)=>{
  const name=p.querySelector('h2').textContent
  const evidence=c.final&&!manual&&p.querySelector('mark[data-n]')
  return '<button data-act="side'+i+'" aria-pressed="'+(+$('desk').dataset.side===i)+'">'+esc(name)
    +(evidence?'<span class="evidence-dot" aria-label="has highlighted evidence"></span>':'')+'</button>'
 }).join('')
}
function matchMark(el,key,quote){
 return el.closest('[data-copy]')?.dataset.copy===key&&el.textContent===quote
}
function position(c,t){
 const norm=Math.max(0,Math.min(1,t/c.duration))
 const fraction=reduced()?1:Math.min(1,norm/.91)
 const movement=reduced()||!video&&c.chapter===0&&time===0?1:ease(Math.min(1,t/Math.min(400,c.duration*.48)))
 const target=c.button?document.querySelector('[data-act="'+c.button+'"]'):null
 const stream=c.motion==='stream'||c.motion==='paste'
 if(stream){
  const p=document.querySelector('[data-copy="'+c.key+'"]')
  if(p)p.textContent=M[c.key].slice(0,Math.ceil(M[c.key].length*fraction))
 }
 if(c.motion==='type'||c.draft){
  const f=document.querySelector('[data-draft="'+c.where+'"]')
  if(f){
   const value=M[c.draft||c.key]
   f.classList.toggle('typing',!c.draft)
   f.textContent=c.draft?value:value.slice(0,Math.ceil(value.length*fraction));f.scrollTop=f.scrollHeight
  }
 }
 if(video&&c.motion==='focus'){
  for(const r of qa('.reading'))for(const p of qa('[data-copy]',r)){
    p.style.opacity=p.querySelector('mark')?'1':String(1-.42*movement)
  }
 }
 if(c.motion==='scan'){
  const prog=document.querySelector('progress')
  if(prog)prog.value=fraction
  qa('[data-scan]').forEach((el,i)=>el.classList.toggle('soft',i<6*fraction))
 }
 for(const r of qa('.reading')){
  if(!r.clientHeight)continue
  const kind=r.closest('.pane').dataset.kind
  const visible=qa('mark[data-n]',r).filter(m=>!m.closest('details:not([open])')&&!m.closest('.direction aside'))
  const focus=visible.filter(m=>(c.focusMarks||c.marks)?.some(([key,q])=>matchMark(m,key,q)))
  const marks=focus.length?focus:visible
  const limit=Math.max(0,r.scrollHeight-r.clientHeight)
  const def=kind==='material'?0:limit
  let dest=def
  if(marks.length){
   const first=marks[0].getBoundingClientRect(),last=marks.at(-1).getBoundingClientRect()
   const pinned=r.querySelector('.direction aside')?.offsetHeight||0
   const available=r.clientHeight-pinned
   // Keep the current result on screen when earlier evidence spans several turns.
   if(last.bottom-first.top>available-12)dest=shift(r,marks.at(-1))
   else dest=r.scrollTop+first.top-r.getBoundingClientRect().top-pinned-(available-last.bottom+first.top)/2
   dest=Math.max(0,Math.min(limit,dest))
   visible.forEach(m=>m.style.setProperty('--wash',String(.4+.6*movement)))
  }else if(target&&r.contains(target))dest=shift(r,target)
  else if(c.motion==='scan'&&kind==='material')dest=limit*fraction
  else if(stream&&c.where===kind)dest=c.motion==='paste'?0:limit
  else if(c.state.page==='voice'&&kind==='material'&&!manual)dest=shift(r,r.querySelector('[data-copy="voice"]')||r)
  if(!manual){
    const fixed=stream||c.motion==='scan'||c.motion==='end'
    r.scrollTop=fixed?dest:def+(dest-def)*movement
  }
 }
 const pointer=$('pointer')
 pointer.style.display='none'
 if(target&&target.getBoundingClientRect().width&&!manual){
  const b=target.getBoundingClientRect()
  target.classList.add('aim')
  const pane=target.closest('.reading')?.getBoundingClientRect()
  if(!reduced()&&b.top>=(pane?.top||0)&&b.bottom<=(pane?.bottom||$('guide').getBoundingClientRect().top)+1){
   pointer.style.display='block'
   pointer.style.left=(b.left+b.width*.60+Math.min(60,innerWidth-b.right)*(1-movement))+'px'
   pointer.style.top=(b.top+b.height*.56-32*(1-movement))+'px'
   pointer.style.transform='scale('+(norm>.62&&norm<.9?.75:1)+')'
   target.style.transform=norm>.62&&norm<.9?'scale(.96)':'none'
  }
 }
}
function controls(c){
 const chapter=tape.chapters[c.chapter], last=time>=tape.total
 const stopped=!running&&Math.abs(time-chapter.end)<1
 const next=tape.chapters[c.chapter+1]
 $('origin').title=disclaimer
 if($('chapters').value!==String(c.chapter))$('chapters').value=String(c.chapter)
 $('meter').style.width=(100*time/tape.total)+'%'
 $('guide').className=c.motion==='end'?'endcap':''
 $('badge').textContent=video?'Private Fiction · '+names[tape.id]:names[tape.id]
 $('origin').textContent=(c.fast?'⏩ Fast-forward · ':'')+(video?'Scripted replay · ':'Scripted · ')+c.source
 const recap=!manual&&c.final&&(time>=chapter.end||c.motion==='end'||(c.end-time<1550&&c.motion!=='stream'))
 const mode=manual?'manual':recap?'recap':'live'
 const stamp=tape.id+'-'+index+'-'+mode
 if($('caption').dataset.stamp!==stamp){
  $('caption').dataset.stamp=stamp
  $('caption').className=manual?'':recap?'recap':'live'
  const heads=recap||!video?c.headers:[c.headers.at(-1)]
  $('caption').innerHTML=manual?'Exploring the sample. Resume to return to the guided session.':heads.map(h=>{
    const n=c.headers.indexOf(h)+1
    const tag=video?'span':'button'
    return '<'+tag+' class="cue tone'+n+'" data-act="proof'+n+'" title="Show highlighted evidence"><b>'+n+'</b>'+esc(h.title)+'</'+tag+'>'
  }).join('')
  $('credit').hidden=!c.credit||!!manual
  $('credit').innerHTML=c.credit?'<strong>Original sessions used google-gemma-4-31b-it.</strong> '
    +'See what a relatively small open-weight model can bring to a story. <span>Comparable generation '+esc(c.credit)
    +' USD (estimate). This scripted replay is free.</span>':''
  $('caption').scrollTop=0
 }
 if(!manual&&c.final&&c.headers.length>1&&$('caption').scrollHeight>$('caption').clientHeight&&running)$('caption').scrollTop=$('caption').scrollHeight
 $('advance').className=!running&&!last?'ready':''
 $('advance').title='Enter or Space to advance · Left arrow or Backspace to go back'
 $('play').textContent=running?'Ⅱ Pause':last?'↻ Replay':'▶ Auto-play'
 $('advance').textContent=manual?'Return to demo':last?'Other demo':running?'Finish step':(stopped||time===0)&&next?next.action:'Resume step'
 $('chapters').title=chapter.guide
 $('convert').hidden=!last||!!manual
}
function seek(value,force=false){
 time=Math.max(0,Math.min(value,tape.total))
 const k=tape.cues.findIndex(q=>time<=q.end)
 const c=tape.cues[k]
 if(force||k!==index){
  if(k!==index)forcedSide=null
  index=k;current=c;mount(c)
 }
 controls(c)
 position(c,time-c.start)
}
function pause(){
 cancelAnimationFrame(raf);running=false
 if(current)controls(current)
}
function frame(now){
 if(!running)return
 const v=Math.min(stopAt,originTime+(now-clock))
 if(v>=stopAt)running=false
 seek(v)
 if(running)raf=requestAnimationFrame(frame)
}
function resume(toEnd){
 pause();manual=null;forcedSide=null;modeOverride=''
 if(time>=tape.total)seek(0,true)
 else seek(time,true)
 const chapter=tape.chapters[current.chapter]
 auto=toEnd
 stopAt=auto?tape.total:time===0?tape.chapters[1].end:time>=chapter.end?(tape.chapters[chapter.index+1]||chapter).end:chapter.end
 if(!toEnd&&time===0)seek(tape.chapters[0].end+.01)
 if(reduced()&&!toEnd){seek(stopAt,true);return}
 if(time===chapter.end&&time<stopAt)seek(time+.01)
 clock=performance.now();originTime=time;running=true
 controls(current)
 raf=requestAnimationFrame(frame)
}
function jump(k){
 pause();manual=null;modeOverride='';forcedSide=null
 k=Math.max(0,Math.min(k,tape.chapters.length-1))
 seek(k?tape.chapters[k].end:0,true)
}
function chooseSide(n){
 pause()
 forcedSide=n
 $('desk').dataset.side=String(n)
 qa('#mobile button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===n)))
 position(current,time-current.start)
}
function modal(title,body,buttons,sub='Interactive demo'){
 pause()
 const dialog=$('dialog')
 $('dialogContent').innerHTML='<div class="badge">'+esc(sub)+'</div><h1 id="modalTitle">'+esc(title)+'</h1>'+body+'<div class="row">'+buttons+'</div>'
 if(!dialog.open)dialog.showModal()
 $('dialogContent').scrollTop=0
}
function intro(){
 modal(titles[tape.id],'<p>'+esc(tape.chapters[0].guide)+'</p><small>'+esc(disclaimer)+'</small>',button('begin',time?'Return to session':tape.chapters[1].action+' →','cta')+(time?button('restart','Restart','close'):'')+button('home','Both demos','close'),names[tape.id]+' · Last Star')
}
function home(){
 modal('What would you like to try?',Object.keys(names).map(id=>'<button class="pick" data-act="'+id+'">'+names[id]+' ↗<small>'+(id==='writing'?'Challenge Coauthor, direct a scene and bring a saved idea to life.':'Bring in background, discover a character’s two voices and write the first line together.')+'</small></button>').join('')+'<small>'+esc(disclaimer)+'</small>',button('close','Return to workspace','close'),'Private Fiction · Two demos')
}
function note(){
 modal(tape.chapters[current.chapter].name,'<p>'+esc(tape.chapters[current.chapter].guide)+'</p><small>'+esc(disclaimer)+'</small>',button('close','Back to workspace','cta'),'Chapter '+(current.chapter+1))
}
function explain(text){
 modal('Explore this sample','<p>'+esc(text)+'</p><small>This standalone replay uses prepared text. In the app you can write and edit freely.</small>',button('close','Back','cta')+appLink)
}
function load(id,showIntro){
 pause()
 tape=tapes[id];index=-1;manual=null;modeOverride='';forcedSide=null
 $('chapters').innerHTML=tape.chapters.map((ch,i)=>'<option value="'+i+'">'+String(i+1).padStart(2,'0')+' · '+esc(ch.name)+'</option>').join('')
 seek(0,true)
 if(showIntro)intro()
}
function explore(page){
 pause();manual=page;forcedSide=page==='story'?0:1
 mount(current);controls(current)
 if(page==='story')for(const r of qa('.reading'))r.scrollTop=r.scrollHeight
}
function dispatch(a){
 if(video)return
 if($('dialog').open)$('dialog').close()
 if(a==='close')return
 if(a.startsWith('proof')){
  pause()
  const n=Number(a.slice(5)),h=current.headers[n-1]
  const pairs=[[h.key,h.quote],...h.marks.filter(([k,q])=>!current.headers.some(g=>g.key===k&&g.quote===q))]
  modal(h.title,pairs.map(([key,q])=>{
    const t=key?M[key]:q,x=t.indexOf(q),y=x+q.length
    const pane=qa('.pane').find(p=>qa('[data-copy]',p).some(el=>el.dataset.copy===key))
    const label=pane?'<small>'+esc(pane.querySelector('h2').textContent)+'</small>':''
    return label+'<p>'+(x>58?'…':'')+esc(t.slice(Math.max(0,x-58),x))+'<mark class="tone'+n+'" data-n="'+n+'">'+esc(q)+'</mark>'+esc(t.slice(y,y+55))+(y+55<t.length?'…':'')+'</p>'
  }).join(''),button('close','Back to demo','cta'),'Highlight '+n+' · '+tape.chapters[current.chapter].name)
  return
 }
 if(a==='theme'){
  const active=document.documentElement.classList.toggle('dark')
  $('theme').setAttribute('aria-pressed',String(active));return
 }
 if(a==='home')return home()
 if(a==='restart')return jump(0)
 if(Object.hasOwn(tapes,a)){
  history.replaceState(null,'','#'+a)
  return load(a,true)
 }
 if(a==='intro'||a==='history')return intro()
 if(a==='note')return note()
 if(a==='begin'){if(!time)resume(false);$('advance').focus?.({preventScroll:true});return}
 if(a==='auto')return running?pause():resume(true)
 if(a==='back')return jump(current.chapter-1)
 if(a==='next')return jump(current.chapter+1)
 if(a==='advance'){
  if(manual){manual=null;modeOverride='';forcedSide=null;return seek(time,true)}
  if(time===tape.total)return dispatch(tape.id==='writing'?'story-builder':'writing')
  if(running)return jump(current.chapter)
  return resume(false)
 }
 if(a.startsWith('side'))return chooseSide(+a.at(-1))
 if(a==='revise')return explain('Revise edits or retries a passage in the full app. This replay focuses on Write, Instruction and Discuss.')
 pause()
 const upcoming=tape.cues.find(c=>c.end>time&&c.button===a)
 const canAdvance=upcoming&&upcoming.chapter<=current.chapter+1
 if(canAdvance&&!manual&&!['writing','brain','write'].includes(a)){
  if(upcoming.chapter>current.chapter&&time<tape.chapters[current.chapter].end)jump(current.chapter)
  resume(false);return
 }
 if(a==='writing')return explore('story')
 if(a==='brain')return explore('ideas')
 if(['setup','ideas','memory'].includes(a))return explore(a)
 if(a==='background'&&current.state.accepted)return explore('brief')
 if(['brief','voice'].includes(a)&&current.state.brief)return explore(a)
 if(['foundation','opening','summary','reviewStory'].includes(a)&&current.state.generated)return explore(a==='reviewStory'?'review':a)
 if(a==='write'||a==='instruct'){
  modeOverride=a
  manual='story';forcedSide=0;mount(current);controls(current)
  for(const r of qa('.reading'))r.scrollTop=r.scrollHeight
  return
 }
 if(a==='activate'&&current.state.idea==='later'){
  const beat=tape.cues.find(c=>c.button==='activate')
  manual=null;seek(beat.end+1,true);return
 }
 if(a==='activate'&&current.state.idea==='proposal')return explain('The guided example saves the suggestion first. Choose Save for later, then Use now in Brainstorm to see when it enters Writing.')
 if(upcoming&&!manual&&['background','suggest','study','acceptBrief','acceptSummary','start'].includes(a)){
  jump(upcoming.chapter-1);resume(false);return
 }
 explain('This control is outside the current step. Use the chapter menu to revisit a specific part of the session, or continue with the purple guide.')
}
$('chapters').onchange=e=>{jump(Number(e.target.value));$('advance').focus({preventScroll:true})}
document.addEventListener('click',e=>{
 const action=e.target.closest('[data-act]')
 if(action){dispatch(action.dataset.act);return}
 if(!video&&e.target.closest('summary'))pause()
 if(!video&&e.target.closest('.draft'))explain('The purple guide types the author’s example into this box. Use the highlighted action below to see the next contribution.')
})
document.addEventListener('keydown',e=>{
 if(video||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||e.isComposing||e.defaultPrevented)return
 const k=e.key, forward=k==='Enter'||k===' ',back=k==='ArrowLeft'||k==='Backspace'
 if(!forward&&!back)return
 if(e.target.isContentEditable||e.target.closest('input,textarea,select'))return
 if($('dialog').open)return
 if(forward&&e.target.closest('a,summary,button:not(#advance)')&&e.target.matches(':focus-visible'))return
 e.preventDefault()
 if(e.repeat)return
 dispatch(back?'back':'advance')
})
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!video)pause()})
window.addEventListener('resize',()=>{if(current&&!manual)seek(time,true)})
window.addEventListener('hashchange',()=>{
 if(video)return
 const id=location.hash.slice(1)
 if(Object.hasOwn(tapes,id))load(id,true)
 else if(!id)home()
})
if(video)document.body.classList.add('video')
else if(matchMedia('(prefers-color-scheme: dark)').matches){
 document.documentElement.classList.add('dark')
 $('theme').setAttribute('aria-pressed','true')
}
if(location.pathname.startsWith('/beta/'))$('videoLink').textContent='private-fiction.top/beta/'
const requested=video?params.get('demo')||location.hash.slice(1):location.hash.slice(1)||params.get('demo')
load(Object.hasOwn(tapes,requested)?requested:'writing',false)
if(capture){
 window.replay={total:tape.total,at:ms=>{seek(ms);return index},cues:tape.cues.map(({start,duration,motion,button,marks,key})=>({start,duration,motion,button,marks,key}))}
}else if(video)resume(true)
else if(Object.hasOwn(tapes,requested))intro()
else home()
