// A cue owns its duration, caption, workspace snapshot and optional motion.
// Authored strings in material.js are the only story data.
function timeline(id,M) {
  const builder=id==='story-builder', cues=[],chapters=[]
  const s={project:builder,page:builder?'setup':'story',chat:[],story:[],view:'write',status:'',brief:false,accepted:false,idea:'',source:false,generated:false,summary:false,started:false}
  let ms=0,ch,cap,section='Session excerpt'
  if(!builder){
    s.story=[['text','priorStory']]
    s.chat=[['partner','priorChat']]
  }
  function chapter(name,guide,action){
    ch={name,guide,action,start:ms,index:chapters.length}
    chapters.push(ch)
  }
  function beat(duration,caption,params={}){
    if(caption)cap=caption
    const item={start:ms,duration,end:ms+duration,chapter:ch.index,caption:cap,source:section,state:JSON.parse(JSON.stringify(s)),...params}
    ms+=duration
    cues.push(item)
    ch.end=ms
  }
  function page(name){s.page=name}
  function type(key,duration,caption,where='chat',fast=false){
    beat(duration,caption,{motion:'type',key,where,fast})
  }
  function click(button,label,duration=650){
    beat(duration,label,{motion:'click',button})
  }
  function add(role,key){(role==='user'||role==='partner'?s.chat:s.story).push([role,key])}
  function send(key,button='discuss',role='user'){
    beat(490,null,{motion:'click',button,where:role==='user'?'chat':'story',draft:key})
    add(role,key)
  }
  function stream(role,key,duration,caption,fast=true){
    add(role,key)
    beat(duration,caption,{motion:'stream',key,where:role==='partner'?'chat':'story',fast})
  }
  function reveal(pageId,key,duration,caption){
    page(pageId)
    beat(duration,caption,{motion:'stream',where:'material',key,fast:true})
  }
  function mark(duration,caption,...pairs){
    beat(duration,caption,{motion:'focus',marks:pairs})
  }
  function discuss(key,reply,time,answer,caption,fast=false){
    type(key,time,caption,'chat',fast);send(key);stream('partner',reply,answer)
  }
  if(builder){
    chapter('Start with an empty project','An actor has spent 25 years impersonating a statesman. What happens when an old colleague recognizes him? Bring in notes for a sequel to Double Star.','Meet the story')
    beat(3950,'How do you start a sequel with 3,307 words of background?')
    chapter('Import the background','The sample pastes a four-part continuity reference. You can inspect the source in the workspace.','Import background')
    click('background','Paste your story notes.')
    page('import')
    beat(1650,'Paste your story notes.',{motion:'paste',key:'source',where:'material',fast:true})
    s.source=true
    click('review','Choose to continue the story.')
    page('route');beat(1350,'Choose to continue the story.')
    chapter('Study the source','Open the voice section. It distinguishes what people hear from what Lorenzo thinks.','Find the two voices')
    click('study','Study the background. Look what the Brief found about voice.')
    page('analysis');beat(1900,'Study the background. Look what the Brief found about voice.',{motion:'scan',fast:true})
    s.brief=true;page('brief')
    beat(1070,'Study the background. Look what the Brief found about voice.')
    click('voice')
    page('voice')
    mark(4400,'In public, a statesman. In private, still an actor.',['voice','precise, composed, and persuasive'],['voice','sharper, more theatrical, and self-critical'])
    chapter('Discuss the premise','Ask Coauthor what connects a planetary disappearance with Lorenzo’s private secret.','Discuss the sequel')
    click('acceptBrief','Accept the Brief. Ask Coauthor what connects the two crises.')
    s.accepted=true;page('ready')
    discuss('b1','b2',1900,2350,'Accept the Brief. Ask Coauthor what connects the two crises.')
    mark(3850,'A missing population. A man living under a borrowed name.',['b2','symmetry of the two crises'],['b2','a constructed identity'])
    chapter('Set the viewpoint','The author chooses shared first person and puts an old colleague outside the briefing room.','Set up the briefing')
    discuss('b3','b4',1180,1160,'Write in Lorenzo’s first person.',true)
    discuss('b5','b6',2050,1350,'The writer puts a familiar face outside the room.',true)
    mark(3150,'Evie knew him before he became Bonforte. She has proof.',['b5','She has evidence of who he is.'])
    chapter('Generate the foundation','The foundation gives the narrator a lasting rule for how to sound.','Suggest foundation & opening')
    page('ready');click('suggest','Turn the discussion into a lasting rule for the narrator.')
    add('user','b8')
    stream('partner','b9',1460,'Turn the discussion into a lasting rule for the narrator.')
    s.generated=true
    reveal('foundation','foundation',1860,'Turn the discussion into a lasting rule for the narrator.')
    mark(3050,'A statesman’s voice. An actor’s eye.',['foundation','technical observations of a professional actor'],['b9','the statesman and the fugitive'])
    chapter('Review the opening','Look for the exact instant the statesman’s polished voice gives way to the actor.','Read the opening')
    click('opening','Listen for those two voices in the opening.')
    reveal('opening','opening',2860,'Listen for those two voices in the opening.')
    mark(4100,'A glimpse of Evie takes Lorenzo straight back to the theatre.',['opening','The statesman vanished'],['opening','smelling greasepaint and desperation'],['b5','a familiar figure'])
    chapter('Carry the plan forward','The summary keeps the agreed direction available in Writing. It is separate from the opening prose.','Review the summary')
    click('summary','Review the decisions you want to keep.')
    reveal('summary','summary',2550,'Review the decisions you want to keep.')
    mark(3400,'The opening starts the scene. The summary keeps the plan.',['summary','Shared first-person POV'],['summary','a former colleague who recognizes him'])
    click('acceptSummary','Accept the summary.')
    s.summary=true;page('review')
    beat(1720,'Accept the summary.')
    chapter('Write the first turn','Add one sentence. The scripted continuation lets Penny quietly help Lorenzo keep watching Evie.','Start writing')
    click('start','Open the new story.')
    s.project=false;s.started=true;page('story');s.chat=[['summary','summary']];add('text','opening')
    beat(1400,'Open the new story.')
    section='Scripted first turn'
    type('bWrite',1770,'Add one line. Lorenzo buys himself three seconds.','story')
    send('bWrite','submit','line')
    stream('text','bAnswer',2300,'Add one line. Lorenzo buys himself three seconds.')
    mark(3900,'Penny turns a water jug into a rear-view mirror.',['bAnswer','Penny left the jug exactly where I could see it.'],['summary','lingering outside the meeting room'])
    beat(6300,'What story would you continue?',{motion:'end',marks:[['bAnswer','Penny left the jug exactly where I could see it.']]})
  }else{
    chapter('The story so far','Lorenzo is an actor secretly living as a statesman. Half the Martians have vanished. In a lunar briefing he’s watching his political rival, Pheano, and a Martian envoy. What might give Pheano away?','Join the briefing')
    beat(4600,'An actor posing as a statesman. A rival who knows too much.')
    chapter('Discuss a suspicion','Tell Coauthor the effect you want. Leave the detail of the slip open.','Discuss the slip')
    discuss('w3','w4',3380,2180,'Pause the story. Ask for a slip only an actor would catch.',true)
    mark(3240,'Coauthor suggests a glitch in Pheano’s performance.',['w4',"'glitch' in the performance"])
    chapter('Write one line','Your own line becomes part of the story. Watch for the place name that nobody supplied.','Write as Lorenzo')
    type('write',2330,'The writer gives Lorenzo one small action.','story')
    send('write','submit','line')
    stream('text','slip',2640,'Pheano names a place the briefing never mentioned.')
    mark(6600,'You asked for a slip. The story supplied the Southern Canyons.',['slip','Southern Canyons'],['slip','Lorenzo felt the glitch.'],['slip','The briefing notes'],['slip','explicitly omitted any specific geographic clusters'],['w3','just a small slip'])
    chapter('Push back on Coauthor','Coauthor suggests the envoy might sense the tension. The writer wants to delay that reaction.','Challenge the suggestion')
    stream('partner','w5',750,'Should the Martian notice the tension?')
    discuss('w6','w7',1290,1200,'Should the Martian notice the tension?',true)
    mark(2160,'Coauthor thinks so.',['w7','likely perceive the atmospheric shift'])
    discuss('w8','w9',2450,540,'The writer disagrees. Not on the next turn.')
    mark(3550,'Wait for the shouting.',['w8','start shouting'],['w8','later, not next turn'])
    chapter('See what changed','Compare your direction with the next passage. The two panes show the conversation and its effect.','Continue the scene')
    click('submit','Continue the scene.')
    stream('text','still',2180,'Continue the scene.')
    mark(4030,'The tension is there. The Martian misses it.',['w8',"shouldn't recognize the tension yet"],['still','entirely unmoved'])
    chapter('Penny notices','Penny sees both the slip and Lorenzo’s reaction. The envoy is still waiting.','Watch Penny')
    stream('partner','w10',850,'Penny notices the slip.')
    click('submit');stream('text','penny',1160,'Penny notices the slip.')
    mark(4100,'Penny notices the slip.',['penny','She had seen the slip'],['penny','she had seen the way Lorenzo had caught it'])
    chapter('Return to the cue','The author repeats the cue. Watch what finally makes the envoy move.','Start the argument')
    type('w12',2750,'When the argument starts, the writer repeats the cue.','chat',true);send('w12')
    type('retort',900,'When the argument starts, the writer repeats the cue.','story',true);send('retort','submit','line')
    stream('text','payoff',2110,'A hand hits the table.')
    mark(4750,'Now the Martian steps back.',['payoff','slapped the table again'],['w12','the Martian will step back'],['payoff','slowly, deliberately stepped back'])
    chapter('Give an instruction','Switch from Write to Instruction. The direction stays out of the narrative. This turn is scripted.','Direct the next passage')
    stream('text','exit',1120,'Pheano leaves. Direct a silent exit with Instruction.')
    section='Scripted instruction'
    click('instruct','Pheano leaves. Direct a silent exit with Instruction.')
    s.view='instruct'
    type('inst',2520,'Pheano leaves. Direct a silent exit with Instruction.','story')
    send('inst','submit','instruction')
    stream('text','instOut',2020,'Watch Penny.')
    mark(4900,'No dialogue. Penny changes the route home.',['instOut','She touched the control for the long way down.'])
    chapter('Save a possibility','The proposal text comes from the saved story. Save it for later so it remains available without making it a fact.','Save an idea')
    s.view='write';section='Recreated proposal · Saved idea text'
    discuss('askIdea','propose',1230,1040,'Keep an idea for later.')
    s.idea='proposal'
    mark(2490,'Could Pheano expose him?',['idea',"expose Lorenzo's fraud"])
    click('later','Save it for later.')
    s.idea='later'
    beat(1500,'Save it for later.')
    chapter('Use the idea','Move the saved idea into Now, then write a neutral line. The scripted reply turns Pheano’s motive into a concrete clue.','Use the idea now')
    section='Scripted activation & payoff'
    click('brain','Find it in Brainstorm.')
    page('ideas')
    mark(1600,'Find it in Brainstorm.',['idea',"expose Lorenzo's fraud"])
    click('activate','Select Use now.')
    s.idea='now'
    beat(1190,'Select Use now.')
    click('writing','Write a neutral line.')
    page('story')
    type('next',1420,'Write a neutral line.','story');send('next','submit','line')
    stream('text','applied',2410,'A theatre ad appears.')
    mark(4120,'The ad leads back to Pheano. An idea has become a clue.',['idea',"expose Lorenzo's fraud"],['applied','office of Gerald Pheano'])
    beat(6300,'Write the story. Talk about the story.',{motion:'end',marks:[['idea',"expose Lorenzo's fraud"],['applied','office of Gerald Pheano']]})
  }
  // One evidence group per distinct header, in its order of appearance.
  // A control or earlier screen can be revisited in the evidence popover.
  const proof=builder?[
    [['','Build your story']],
    [['source','LAST STAR — BACKGROUND MATERIAL'],['','✓ Continue the story']],
    [['','Background insights (Brief)'],['voice','precise, composed, and persuasive']],
    [['b1','a continuation to Double Star'],['b2','symmetry of the two crises']],
    [['b3','First person'],['b5','a familiar figure'],['b5','She has evidence of who he is.']],
    [['b9','the statesman and the fugitive'],['foundation','technical observations of a professional actor']],
    [['b5','a familiar figure'],['opening','The statesman vanished']],
    [['summary','Shared first-person POV'],['summary','a former colleague who recognizes him'],['','✓ Accepted discussion summary']],
    [['opening','The air in the briefing room'],['bWrite','I counted to three'],['bAnswer','Penny left the jug exactly where I could see it.'],['','Start your own story ↗']]
  ]:[
    [['priorStory','Lunar Assembly']],
    [['w3','just a small slip'],['w4',"'glitch' in the performance"]],
    [['write','watching Pheano from the corner of his eye'],['slip','Southern Canyons'],['slip','Lorenzo felt the glitch.']],
    [['w7','if the Martian recognizes the tension'],['w7','likely perceive the atmospheric shift'],['w8','later, not next turn'],['w8','start shouting']],
    [['w8',"shouldn't recognize the tension yet"],['still','entirely unmoved']],
    [['penny','She had seen the slip']],
    [['w12','the Martian will step back'],['payoff','slapped the table again'],['payoff','slowly, deliberately stepped back']],
    [['inst',M.inst],['instOut','Penny had seen that little performance before.'],['instOut','She touched the control for the long way down.']],
    [['propose','someone who remembers Lorenzo'],['idea',"expose Lorenzo's fraud"],['','Later']],
    [['idea',"expose Lorenzo's fraud"],['','Now · Active in Writing'],['next','The lift stopped one floor early.'],['applied','a small advertisement'],['applied','office of Gerald Pheano'],['','Start your own story ↗']]
  ]
  for(const chapter of chapters){
    const part=cues.filter(c=>c.chapter===chapter.index), groups=[]
    for(const c of part){
      if(groups.at(-1)?.title!==c.caption){
        const [key,quote]=proof[chapter.index][groups.length]
        if(key&&!M[key].includes(quote))throw Error(quote)
        groups.push({title:c.caption,key,quote,marks:(c.marks||[]).slice()})
      }else if(c.marks){
        // A caption can stay on screen from the submission through its result.
        groups.at(-1).marks=c.marks.slice()
      }
      c.headers=groups.slice()
      c.final=c.end===chapter.end
      if(c.final){
        c.marks=c.marks||[]
        c.focusMarks=c.marks.slice()
        for(const earlier of part)for(const pair of earlier.marks||[]){
          if(!c.marks.some(([k,q])=>k===pair[0]&&q===pair[1]) &&
             (pair[0]!=='summary'||c.state.page!=='review'))c.marks.push(pair)
        }
      }
    }
    if(groups.length!==proof[chapter.index].length)throw Error(chapter.name+' header count')
  }
  cues.at(-1).credit=builder?'$0.01–$0.02':'$0.02–$0.05'
  return {id,chapters,cues,total:ms}
}
