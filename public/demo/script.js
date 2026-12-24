// A cue owns its duration, caption, workspace snapshot and optional motion.
// Authored strings in material.js are the only story data.
function timeline(id,M) {
  const builder=id!=='writing', premise=id==='story-builder-premise', cues=[],chapters=[]
  const s={project:builder,premise,page:builder?'tools':'story',chat:[],story:[],view:'write',idea:'',started:false}
  if(builder)Object.assign(s,{source:false,prepared:false,accepted:false,topics:0,selected:false,fact:'',
    doc:'',proposal:'',feedback:'',foundation:'',opening:'',summary:false})
  if(premise)Object.assign(s,{sketch:'',passage:false})
  let ms=0,ch,cap,section='Session excerpt'
  if(!builder){
    s.story=[['text','priorStory']]
    s.chat=[['partner','priorChat']]
  }
  function chapter(name,guide,action,evidence){
    ch={name,guide,action,evidence,start:ms,index:chapters.length}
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
    section=premise?'The Cut Line':'Last Star · Adapted excerpt'
    const fact=premise?'knock':'evie',plan=premise?'plan':'foundation',opening=premise?'revision':'opening'
    if(premise){
      chapter('One sentence','A disconnected phone rings in a lighthouse. Sketch Mara, the keeper, and find out how two sisters used to make up after a fight. Start with one sentence, with no background to import.','Start here',
        [['','What’s the story so far?']])
      beat(3300,'The phone has no cord. Who picks up?',{where:'chat'})
      chapter('Sketch a premise','Sketch a premise puts a question in the composer. You can change every word before you send it.','Sketch a premise',
        [['starter','Sketch the heart of this story.'],['premise','The disconnected phone in a lighthouse starts to ring.']])
      click('sketch','A sketch gives you a draft you can change.')
      beat(2400,null,{draft:'starter',where:'chat'})
      type('premise',2650,'Make it yours. Nothing has been sent yet.')
      beat(1650,null,{draft:'premise',where:'chat'})
      chapter('Ask Coauthor','The writer sends the shorter question. Coauthor suggests who cut the cord and when.','Discuss',
        [['ring','Mara cut the cord herself']])
      cap='Mara cut the cord the night the search ended.'
      send('premise')
      s.topics=2
      stream('partner','ring',2050,null,false)
      mark(3050,null,['ring','Mara cut the cord herself'])
      chapter('Two possibilities','How could Mara recognize her sister without hearing her voice? Listen to both suggestions before choosing a detail.','Ask about Nell',
        [['ask','before Nell says a word?'],['choices','Two quick taps, a pause, then one more.']])
      discuss('ask','choices',2400,2400,'How would Mara know it was Nell?')
      s.topics=4
      mark(4050,'A childhood knock or a terrible imitation of a gull?',['choices','Two quick taps, a pause, then one more.'],['choices','terrible imitation of a gull'])
    }else{
      chapter('Start with your notes','An actor has spent 25 years impersonating a statesman. What happens when an old colleague recognizes him? Start a sequel to Double Star with a continuity reference.','Begin',
        [['','Import background']])
      beat(3600,'Start a sequel with 3,307 words of background.',{where:'chat'})
      chapter('Import the background','Use Import background to reach Background & reference. Choose Add background and Paste text. You can inspect the four parts of the reference.','Import background',
        [['source','LAST STAR — BACKGROUND MATERIAL'],['','Continue the story']])
      click('import','Paste the notes and review the material.')
      page('add');click('add','Paste the notes and review the material.')
      page('format');click('paste')
      page('import')
      beat(1680,null,{motion:'paste',key:'source',where:'material',fast:true})
      s.source=true
      click('review')
      page('route')
      beat(2200,'Choose Continue the story.',{where:'material'})
      chapter('Read and review','The writer selects the reading scope and approves it. In the app, review the requests and token allowances before starting. This replay uses prepared excerpts.','Prepare background',
        [['','Review reading plan'],['voice','precise, composed, and persuasive']])
      click('continue','Review the plan before Coauthor reads.')
      page('prepare');click('prepare')
      page('scope');click('plan')
      page('approve');click('read',null,1450)
      page('analysis');beat(2060,null,{motion:'scan',fast:true,where:'material'})
      s.prepared=true;page('background')
      click('voice','In public, a statesman. In private, still an actor.',1150)
      page('voice')
      mark(4300,null,['voice','precise, composed, and persuasive'],['voice','sharper, more theatrical, and self-critical'])
      chapter('Discuss the premise','Review the prepared background and accept what you want to use. What connects a planetary disappearance with Lorenzo’s private secret?','Accept background',
        [['b1','a continuation to Double Star'],['b2','symmetry of the two crises']])
      click('acceptBackground','Accept the background. Ask about the sequel.')
      s.accepted=true;page('tools')
      discuss('b1','b2',1700,2300,'Accept the background. Ask about the sequel.')
      s.topics=2
      mark(3550,'A missing population. A man living under a borrowed name.',['b2','symmetry of the two crises'],['b2','a constructed identity'])
      chapter('Set the viewpoint','The writer chooses shared first person. Put a former colleague just outside the briefing room.','Set the scene',
        [['b3','First person'],['b5','She has evidence of who he is.']])
      discuss('b3','b4',1180,1160,'Write in Lorenzo’s first person.',true)
      discuss('b5','b6',2050,1350,'Evie recognizes him. She has proof.',true)
      s.topics=4
      mark(3200,null,['b3','First person'],['b5','She has evidence of who he is.'])
    }
    chapter('Organize notes','Topic checks help you see what you’ve discussed. They are optional. In Story tools, open Organize notes and review the suggested details.','Organize notes',
      [['','Organize notes'],[fact,premise?'two quick taps, a pause, then one more.':'recognizes him']])
    beat(2200,'Topic checks track the conversation. You choose what to save.',{where:'material'})
    click('organize')
    page('notes')
    beat(1700,premise?'Keep the knock. Leave the gull in the conversation.':'Keep the fact that Evie recognizes Lorenzo.',{where:'material'})
    click('selectFact')
    s.selected=true
    mark(2000,null,[fact,premise?'two quick taps, a pause, then one more.':'recognizes him'])
    chapter('Save one fact','Select a detail and save it. The saved fact will travel with the story even if you leave the discussion summary out.','Save selected (1)',
      [[fact,premise?'The sisters’ secret knock':'Evelyn Rosenblum']])
    click('saveFact',premise?'One detail saved. The gull stays in chat.':'Evie’s secret is now in Memory.')
    s.selected=false;s.fact=fact
    mark(2350,null,[fact,premise?'The sisters’ secret knock':'Evelyn Rosenblum'])
    if(premise){
      chapter('Sketch Mara','In Story tools, choose Sketch beside Main characters. Even a topic already discussed can be explored again. The prompt is yours to edit.','Sketch Mara',
        [['','Main characters'],['characterStarter','a gesture, a way of speaking and a private ambition']])
      click('backTools','Who is Mara when the phone isn’t ringing?')
      page('tools')
      beat(1450,null,{where:'material'})
      click('sketchCharacter',null,900)
      s.sketch='starter'
      beat(2350,'Sketch gives you a starting question.',{where:'chat',draft:'characterStarter'})
      chapter('Tailor the sketch','Open Sketch options, enter Mara under Who? and choose Tailor with AI. The suggested questions are optional. Here the writer keeps two and drops the question about clothing.','Sketch options',
        [['searchName','Mara'],['bondQuestion','comfort Nell after a fight?']])
      beat(800,'Choose Mara in Sketch options.',{motion:'click',button:'sketchOptions',draft:'characterStarter',where:'chat'})
      page('sketchOptions')
      type('searchName',760,null,'material')
      s.sketch='named'
      click('tailor',null,950)
      page('questions')
      beat(2250,'Ask about her father and her sister.',{where:'material'})
      click('dropCoat')
      s.sketch='chosen'
      mark(2150,null,['bondQuestion','comfort Nell after a fight?'])
      chapter('Choose two questions','Use selected copies the two questions into your draft. You can edit them before sending. Tailoring alone never adds a message to the story discussion.','Use selected',
        [['customSketch','the way her father taught her?']])
      click('selectedQuestions','Read the questions before sending.')
      s.sketch='draft'
      page('tools')
      beat(2600,null,{draft:'customSketch',where:'chat'})
      chapter('A voice and a habit','Mara inherited her father’s pencil and his way of talking. Nell knows a more private side of her. Even after a fight, one tap meant “I’m here.”','Discuss',
        [['sketchReply','Never trust the sky enough to use ink'],['sketchReply','Mara always tapped back once.']])
      cap='Listen for her father’s voice.'
      send('customSketch')
      s.sketch='answer'
      stream('partner','sketchReply',3700,null,false)
      mark(3100,null,['sketchReply','father’s yellow pencil'],['sketchReply','Never trust the sky enough to use ink'])
      mark(3800,'For Nell, a single tap meant “I’m here.”',['sketchReply','Mara always tapped back once.'])
      chapter('Keep the character sketch','Choose Save to Background under the reply. Give the passage a title and edit it. It can be the first piece of Background in a new generator.','Save to Background',
        [['passageTitle','Mara and Nell on foggy nights'],['savedSketch','Even after a fight']])
      click('saveSketch','Give this memory a title.')
      page('editSketch')
      beat(1300,null,{where:'material'})
      type('passageTitle',1300,null,'material')
      s.sketch='edited'
      mark(2950,'Keep the details that belong in her story.',['savedSketch','Even after a fight'])
      chapter('Save the passage','The short knock pattern is a remembered fact. The longer passage about Mara’s father and Nell is in Background. You choose whether to include it in the story.','Save passage',
        [['passageTitle','Mara and Nell on foggy nights']])
      click('savePassage','The sisters now have a shared history.')
      s.sketch='';s.passage=true
      page('tools')
      mark(2350,null,['passageTitle','Mara and Nell on foggy nights'])
    }
    chapter('Draft Foundation','Foundation sets the lasting premise and constraints. The writer can draft it with Coauthor or write it by hand. Review the proposal before saving.','Draft Foundation',
      [[plan,premise?'Leave the line itself a mystery.':'technical observations of a professional actor']])
    if(premise)cap='Keep the call a mystery.'
    else click('backTools','Give the statesman an actor’s eye.')
    page('tools');click('foundation')
    s.doc='Foundation';click('draftDoc')
    s.proposal=plan
    streamDoc(plan,premise?1900:2500)
    mark(3000,null,[plan,premise?'Leave the line itself a mystery.':'technical observations of a professional actor'])
    chapter('Save the plan','Accept Foundation saves the plan on its own. The opening is still yours to write, request or leave out.','Accept Foundation',
      [['','Saved']])
    click('acceptDoc','Foundation saved. The first page is still blank.')
    s.foundation=plan;s.proposal=''
    beat(2100,null,{where:'chat'})
    chapter('Draft Opening','The opening is the prose that can become the first passage. Read the proposal before you decide what to keep.','Draft Opening',
      [premise?['firstDraft','It was the code she and Nell had used as children']:['opening','The statesman vanished']])
    click('closeDoc',premise?'The draft gives the secret away.':'A glimpse of Evie takes Lorenzo back to the theatre.')
    s.doc='';click('opening')
    s.doc='Opening';click('draftDoc')
    s.proposal=premise?'firstDraft':opening
    streamDoc(s.proposal,premise?2400:3000)
    if(premise){
      mark(3100,null,['firstDraft','It was the code she and Nell had used as children'])
      chapter('Discuss this version','Ask about the proposal before accepting it. Coauthor can suggest an edit while the original stays available.','Discuss the opening',
        [['critique','lose the explanation'],['advice','a grievance she’s had years to rehearse.']])
      click('discussDoc','What if the reader had to work out the code?')
      s.feedback='ask'
      type('critique',2400,null)
      send('critique','askDoc')
      s.feedback='offered'
      stream('partner','advice',2100,'Give Nell something she has waited years to say.',false)
      mark(3200,null,['advice','a grievance she’s had years to rehearse.'])
      chapter('Choose the directions','Use feedback in Revise offers to append the feedback or replace your directions. Review the new instructions before asking for an edit.','Use feedback in Revise',
        [['directions','Cut the childhood explanation.']])
      click('feedback','Read the directions before you use them.')
      s.feedback='copy'
      beat(2600,null,{where:'chat'})
      click('replace')
      s.feedback='ready'
      beat(2350,null,{where:'chat',draft:'directions'})
      chapter('Edit the opening','Edit works from the proposal you just discussed. Retry asks for a fresh version. The writer chooses Edit.','Edit',
        [['revision','Two quick taps. A pause. One more.'],['revision','You said you’d keep looking.']])
      beat(690,'Start with the taps.',{button:'editDoc',motion:'click',draft:'directions',where:'chat'})
      s.feedback='edited';s.proposal=opening
      streamDoc(opening,2850)
      mark(3600,'Now Nell can speak for herself.',['revision','Two quick taps. A pause. One more.'],['revision','You said you’d keep looking.'])
    }else{
      mark(4100,null,['opening','The statesman vanished'],['opening','smelling greasepaint and desperation'])
    }
    chapter('Save the opening','Accept Opening saves just this passage. The Foundation and the earlier discussion remain in the generator.','Accept Opening',
      [['','Saved']])
    click('acceptDoc','Save the opening separately.')
    s.opening=opening;s.proposal='';s.feedback=''
    beat(1950,null,{where:'chat'})
    if(!premise){
      chapter('Carry the plan forward','Summarize discussion is optional. Review and accept the decisions and open questions you want to bring into Writing.','Summarize discussion',
        [['summary','Shared first-person POV'],['summary','a former colleague who recognizes him']])
      click('closeDoc','Review the decisions to carry forward.')
      s.doc='';click('summary')
      page('summary');click('summarize')
      reveal('summaryDraft','summary',2450,'Review the decisions to carry forward.')
      mark(3600,'The opening starts the scene. The summary keeps the plan.',['summary','Shared first-person POV'],['summary','a former colleague who recognizes him'])
    }
    chapter('Review & create story','Review the saved Foundation, facts, opening and optional material. Creating a story keeps the generator available for a different beginning.','Review & create story',
      premise?[['knock','secret knock'],['passageTitle','Mara and Nell on foggy nights']]:[['','Remembered details'],['evie','Evelyn Rosenblum']])
    if(!premise){
      click('acceptSummary','Review the saved material.')
      s.summary=true;page('tools')
    }else{
      click('closeDoc','Review the saved material.')
      s.doc=''
    }
    click('reviewStory')
    page('review')
    if(premise)mark(3600,'Include the sketch with the opening. The chat stays here.',['knock','secret knock'],['passageTitle','Mara and Nell on foggy nights'])
    else mark(3500,'Include the opening, background and accepted summary.',['evie','Evelyn Rosenblum'])
    chapter(premise?'The first page':'Write the first turn',premise?'The accepted opening is now the first passage. Check Memory for the saved detail. Return to the generator in the app to try another version.':'Add one sentence. The scripted continuation lets Penny quietly help Lorenzo keep watching Evie.','Create independent story',
      premise?[['revision','Two quick taps. A pause. One more.'],['revision','You said you’d keep looking.']]:
      [['opening','The air in the briefing room'],['bWrite','I counted to three'],['bAnswer','Penny left the jug exactly where I could see it.'],['','Start your own story ↗']])
    click('createStory',premise?'The knock reaches the first page.':'Open the independent story.')
    s.project=false;s.started=true;page('story');s.chat=s.summary?[['summary','summary']]:[];add('text',opening)
    if(premise){
      beat(2000,null,{where:'story'})
      mark(3600,'How will Mara answer her sister?',['revision','Two quick taps. A pause. One more.'],['revision','You said you’d keep looking.'])
      chapter('One tap back','The writer gives Mara a single action. The sisters’ old signal lets her answer the accusation. The pencil gives Nell something to recognize in return.','Answer Nell',
        [['oneTap','tapped the mouthpiece once.'],['pencilReply','Still using Dad’s pencil?']])
      type('oneTap',2350,'Mara answers the way she always did.','story')
      send('oneTap','submit','line')
      stream('text','pencilReply',2450,'Now Nell recognizes Mara.',false)
      beat(6500,null,{motion:'end',where:'story',marks:[['oneTap','tapped the mouthpiece once.'],['pencilReply','Still using Dad’s pencil?'],['savedSketch','Mara tapped back once for “I’m here.”']]})
    }else{
      beat(1400,null,{where:'story'})
      section='Scripted first turn'
      type('bWrite',1770,'Add one line. Lorenzo buys himself three seconds.','story')
      send('bWrite','submit','line')
      stream('text','bAnswer',2300,'Add one line. Lorenzo buys himself three seconds.')
      mark(3900,'Penny turns a water jug into a rear-view mirror.',['bAnswer','Penny left the jug exactly where I could see it.'],['summary','lingering outside the meeting room'])
      beat(6300,'What story would you continue?',{motion:'end',marks:[['bAnswer','Penny left the jug exactly where I could see it.']]})
    }
    function streamDoc(key,duration){
      beat(duration,null,{motion:'stream',where:'chat',key,fast:true})
    }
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
  const proof=builder?chapters.map(ch=>ch.evidence):[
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
  cues.at(-1).credit=premise?'scripted':builder?'$0.01–$0.02':'$0.02–$0.05'
  return {id,chapters,cues,total:ms}
}
