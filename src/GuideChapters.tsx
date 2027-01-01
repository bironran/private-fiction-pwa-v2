import type { ReactNode } from 'react';
import { storyVoices } from './domain';
import { Icon, type IconName } from './Icon';
import { VoiceExampleLink } from './VoiceExamples';

export const chapters = [
  { id: 'writing', title: 'Writing your story', icon: 'pencil' },
  { id: 'coauthor', title: 'Meet your Coauthor', icon: 'conversation' },
  { id: 'ideas', title: 'Ideas and situations', icon: 'bulb' },
  { id: 'brainstorm', title: 'Brainstorm', icon: 'conversation' },
  { id: 'foundation', title: 'Foundation and memory', icon: 'book' },
  { id: 'pov', title: 'POV and agency', icon: 'users' },
  { id: 'generators', title: 'Story Builder', icon: 'copy' },
] as const satisfies readonly { id: string; title: string; icon: IconName }[];

export function GuideChapter({ chapter, existingMaterial, introVideo }: {
  chapter: number; existingMaterial: () => void; introVideo?: ReactNode;
}) {
  switch (chapter) {
    case 0: return <>
      <p>Each story has its own narrative, characters, ideas, memory and creative partnership.</p>
      <p>In an empty Library, choose <strong>Play a character</strong>, <strong>Develop an idea</strong>, or <strong>Continue my writing</strong>. If a reply needs a key, choose <strong>Connect AI</strong>. Save your connection, then use Write, Continue or Retry to ask for the reply.</p>
      <p><strong>Continue my writing</strong> opens <strong>Add passage</strong> after creation. Save your text first and choose when to continue with Coauthor. Use <strong>Import PF archive</strong> for a Private Fiction backup or export.</p>
      <p>Choose <strong>New story</strong> in the Library, enter a title, and select <strong>Create story</strong>. In the optional setup, choose <strong>Start writing</strong> when ready. The Story pane contains your narrative and Coauthor is alongside it. On a phone, switch between Story and Coauthor to return to either draft.</p>
      <div className="card guide-example">
        <p><strong>Write</strong> adds your words to the retained story when saved.<br /><em>Mara opened the door and listened.</em></p>
        <p><strong>Instruct</strong> tells the AI what you want to happen without inserting your instruction into the story.<br /><em>Have Mara discover something unexpected inside.</em></p>
        <p><strong>Continue</strong> lets the AI continue the scene when you leave the input empty. Write and Instruction each keep their own draft.</p>
      </div>
      <h4>Set how you want the story to read</h4>
      <p>Open <strong>Settings → AI connection → Writing prompt</strong> from a story or the Library. <strong>Standard</strong> emphasizes scene progression, continuity and author control. <strong>Guided</strong> gives more direction on prose, pacing and voice. <strong>Selective</strong> focuses on choices and consequences and leaves the length and rhythm open.</p>
      <p><strong>Recommended for this model</strong> suggests a starting point for the selected provider and Model ID. Some suggestions are estimates. A manual choice stays selected when you change models. Save to apply your choice across your stories and generators. Warnings are advisory. You can enter a Model ID directly.</p>
      <p>In a saved story, open <strong>Settings → This story’s partnership → Custom writing instructions</strong>. For example, “Keep the humor dry. Let people talk over each other when they’re nervous.” Use <strong>Foundation</strong> for story facts and lasting constraints, and <strong>POV &amp; agency</strong> for perspective, tense and who writes whom. A longer description you request for one turn takes precedence over a standing preference for brevity. The writing agreement and established story still apply.</p>
      <p><strong>Analyze instructions</strong> optionally sends the current draft, your saved writing agreement and Foundation when it fits to your selected AI. <strong>Use suggestion</strong> or <strong>Clear draft</strong> changes the editor and can be undone before saving. The review can make one extra request to repair malformed JSON. Session Diagnostics shows the requests and visible replies. Save to apply your instructions to future prose in this story. Clear the field and save to remove them. Saved instructions go to your provider for narrative requests and are included in encrypted story backups. Plain exports omit them.</p>
      <p>Choose <strong>Guided</strong> or <strong>Selective</strong> in Writing prompt to use saved styles. Guided uses <strong>Natural</strong> as its starting style. Standard keeps your saved styles for later. Open <strong>Settings → Narrative style</strong> for standing emphases such as Drama, Dialogue and Action. The generator has the same editor under <strong>Story settings</strong>. Profiles can share techniques, and the editor shows when a profile adds no guidance. Uncheck a profile and save to remove it. Use custom writing instructions for preferences in your own words, and Director instructions for temporary guidance across replies.</p>
      <p>Use a story’s Library actions to move it into a folder, favorite it or archive it. In <strong>Settings → This device</strong>, draft recovery and resuming the last open item are on by default and can be switched off independently. Drafts are encrypted and stored only on this device.</p>
      <h4>Revise the last reply</h4>
      <p>Choose <strong>Revise</strong> next to Write and Instruction. You can leave the box empty or tell Coauthor what to change.</p>
      <p><strong>Edit</strong> uses the existing reply as a starting point. You can ask it to keep part of the current reply exactly as written. For example, “Keep the first sentence exactly. Replace the explanation with one line of dialogue.” While you keep editing that reply, it can use earlier corrections. Your latest direction takes priority.</p>
      <p><strong>Retry</strong> writes a fresh alternative from the story up to that reply. Both keep your original contribution and viewpoint.</p>
      <p>Use <strong>direct edit</strong> to change the text yourself, or <strong>Remove</strong> to remove the latest turn and its related Coauthor discussion. Saved ideas and accepted Memory changes stay. To edit an earlier turn, open its ··· menu and choose <strong>Edit turn</strong>.</p>
    </>;
    case 1: return <>
      <p>Coauthor is your creative partner. Discuss the unfolding story, explore alternatives, ask for feedback or steer what happens next.</p>
      <p><strong>Coauthor discussion is noncanonical, but it influences the story.</strong> You can discuss motives, possibilities and what should happen next. The narrative and explicitly accepted story details establish what is true.</p>
      <p>Open a Coauthor reply’s <strong>···</strong> menu to retry it in place or roll the discussion back to that reply. Retry uses the original question or retained passage. Rollback removes later messages in that conversation and keeps the story, accepted summaries and saved changes. The menu also opens Diagnostics when the request is still available.</p>
      <p><strong>Earlier reaction</strong> and <strong>Recover rolled-back passages</strong> are available until you lock or reload. Restoring rolled-back passages also restores applicable reactions. <strong>Recover removed turn</strong> remains available on this device.</p>
      <div className="card guide-example">
        <p><strong>You</strong><br />I want this scene to feel tense, but without an actual confrontation yet.</p>
        <p><strong>Coauthor</strong><br />Perhaps Mara notices a second cup of coffee, still warm. That creates tension without revealing too much.</p>
      </div>
      <p><strong>Discuss</strong> sends your message without advancing the story. With Guided or Selective, Coauthor can also point out a possibility in the current exchange. Recent Writing discussion can inform your next passage. To use your direction for the next passage, leave it in the Coauthor composer and submit the Story composer with <strong>Discuss and write</strong>, <strong>Discuss and instruct</strong> or <strong>Discuss and continue</strong>. This uses your direction without a separate discussion request. In <strong>Revise</strong>, <strong>Edit</strong> and <strong>Retry</strong> use the revision box and keep your Coauthor draft in its own composer.</p>
      <h4>Recognize a change of scene</h4>
      <p>A situation changes when the story moves far enough that the current writing direction may no longer fit. An argument can continue through a doorway. Later, a character left alone in that same room might begin a new situation. See <strong>Ideas and situations</strong> to bring back a saved idea at either moment.</p>
      <p>After an eligible saved reply, one small additional call to your selected model looks for the most significant change across your Write contribution and the reply. One valid change adds a divider and a <strong>Situation changed</strong> card. If several suggestions arrive, use <strong>Review situation changes</strong> to view their starts, select one, and choose <strong>Confirm change</strong>, or choose <strong>Dismiss all</strong>. You can keep writing during review. Use the arrow keys to move between radio choices and Enter on View or Back to Coauthor. Consecutive turns can each have a change.</p>
      <p>If delayed Memory finds an earlier change, Coauthor links back to the original passage. Use <strong>View in story</strong> and <strong>Back to Coauthor</strong> to check its position. <strong>Adjust</strong> moves or names a change, and <strong>Undo</strong> reverses a recent decision while its saved basis still matches.</p>
      <p>Use <strong>Mark a change here</strong> in Coauthor actions whenever you want to place a boundary. Open <strong>Memory → Remembered details → Situations</strong> to revisit ranges, review suggestions or summaries, plan a future situation or discuss a retained passage.</p>
      <p>Use <strong>Coauthor personality</strong> to customize how Coauthor speaks and suggests ideas.</p>
    </>;
    case 2: return <>
      <p>Save a possibility while it’s fresh. You can put it away, keep writing and let Coauthor bring it back when the time is right. An active idea can guide a reply. The story can still surprise you.</p>
      <h4>When should an idea come back?</h4>
      <p>In an open story, go to <strong>Brainstorm → Ideas → + Add → Add idea</strong>. Use <strong>Activate</strong> to set the start.</p>
      <ul>
        <li><strong>Now</strong> lets the idea guide upcoming writing.</li>
        <li><strong>When the situation changes</strong> means the next confirmed situation change, wherever the story goes.</li>
        <li><strong>Upcoming situation… → Describe when</strong> waits for something you can recognize in the writing. It can happen within the same scene.</li>
        <li>For a named plan, choose <strong>Upcoming situation…</strong> and select the plan or <strong>New planned situation…</strong>. It waits for a situation linked to that plan.</li>
        <li><strong>Later in this situation</strong> and <strong>Later in the story</strong> let Coauthor suggest a time for you to review.</li>
        <li><strong>Someday / Maybe</strong> keeps the idea until you choose to use it.</li>
      </ul>
      <div className="card guide-example">
        <h4>Try it with a hidden parcel</h4>
        <p>Ada is still at the funeral. You want to save a discovery for her childhood bedroom. The next scene might be the drive home.</p>
        <p>Choose <strong>Upcoming situation… → Describe when</strong>.</p>
        <p><strong>When should Coauthor suggest this?</strong><br />When Ada returns to her childhood bedroom.</p>
        <p><strong>Idea</strong><br />Ada finds a parcel under the bed. She recognizes the handwriting.</p>
        <p>Set <strong>Active for</strong> to <strong>3 turns</strong>. Leave the box unchecked for review, or check <strong>Activate automatically when this condition is met</strong> after editing. Choose <strong>Save idea</strong> and return to Writing.</p>
        <p>At the front door, the idea waits. Upstairs, Ada sits on her old bed. There’s still time to find the parcel. Look in Coauthor for the idea before you choose <strong>Continue</strong>.</p>
      </div>
      <h4>Review or let it start</h4>
      <p>By default, a described match comes to you for review. Choose <strong>Use now</strong> to guide future writing. Choose <strong>Keep waiting</strong> to skip this opening. Skipping turns off automatic use for this condition. <strong>Ask again</strong> in Ideas resumes checking. <strong>Dismiss</strong> moves the idea to Someday / Maybe.</p>
      <p>For the next change or a named plan, look for <strong>Activate automatically when the situation begins</strong>. Editing an idea, its timing or its duration can clear your permission. Check the box again if you still want it. Copies and imports ask first for described conditions.</p>
      <p><strong>Starts with the next reply</strong> means the idea is ready. It counts as used when a reply that included it is saved. A check that finishes after you send can only guide later writing.</p>
      <p>After an eligible generated reply is saved, Private Fiction checks up to three waiting ideas. They take turns. A brief chance can pass, and discussing a future visit alone won’t trigger it. In Ideas, choose <strong>Activate early</strong> for a scheduled idea that’s still waiting. Use <strong>Reactivate</strong> to bring back an ended or completed idea.</p>
      <h4>Keep track of suggestions</h4>
      <p>Coauthor can suggest ideas too. If “Remember that one” could mean two things, name the one you want and check its card. <strong>Schedule for the next change</strong> approves that start in advance. <strong>Save for when this happens</strong> keeps a suggestion for review.</p>
      <p>Check <strong>Later</strong> for waiting ideas, <strong>Now</strong> for active ones and <strong>Done</strong> for completed or retired ones. <strong>Active for</strong> also offers <strong>Until the situation changes</strong> and <strong>Until I deactivate it</strong>.</p>
      <p>An unresolved change can hold a start. If you see <strong>Review timing</strong>, check whether the intended situation has already passed. See <strong>Meet your Coauthor</strong> for how to review, adjust or mark a change in Story.</p>
      <h4>Direct the writing</h4>
      <p>Ask Coauthor “For the next few turns, can we keep the answers short and let pauses carry the tension?” or use <strong>+ Add → Add director instructions</strong>. Coauthor’s Director proposals open for review in Writing and Brainstorm. You choose the wording and duration. One direction can be active at a time. A successor replaces the earlier direction when it takes effect. Use <strong>Next reply</strong> for a single response and <strong>Foundation</strong> for lasting guidance.</p>
    </>;
    case 3: return <>
      <p>Explore the bigger picture with Coauthor without advancing the story. Develop plotlines, characters and possible endings.</p>
      <p><strong>Same Coauthor, different conversation.</strong> Writing discussion focuses on the unfolding story. Brainstorm keeps a separate, ongoing planning conversation.</p>
      <figure className="card guide-diagram">
        <span>Brainstorm discussion</span><Icon name="down" />
        <strong>Accept summary</strong><Icon name="down" />
        <span>Writing discussion</span>
        <figcaption>Both use shared saved Ideas and Memory.</figcaption>
      </figure>
      <p>With Guided or Selective, try an ordinary conversation in Story Builder or Brainstorm. Coauthor can pick up a detail from your premise or recent story and show where it could lead. Your Narrative style choices can also shape the suggestion.</p>
      <p>In <strong>Narrative style → Preview guidance</strong>, see what your choices add to prose and conversation. A profile can change either one even when its other suggestions are already covered.</p>
      <p>When the planning draft is empty, <strong>What stands out?</strong> sends one question to Coauthor. You can skip it, type your own request or ask for a different direction. A passing thought can stay in the conversation.</p>
      <p>Choose <strong>Sketch… → Sensory details</strong> to develop a voice, a room, a tool or another part of the current story. The starter goes into your draft. Use <strong>Sketch options</strong> to focus it or <strong>Undo</strong> to restore the draft before editing. Choose <strong>Sketch several…</strong> under <strong>Sensory details</strong> to list people, animals and places. Use <strong>Detailed</strong> for a full sketch and <strong>Brief</strong> to group shorter ones. Add a subject again to try a different focus. Review the request count before running, then edit and select the passages you want to keep. When an individual reply has a detail you want to keep, select the wording and choose <strong>Save to Background</strong>. You can edit it before saving and find the passage again in <strong>Memory</strong>.</p>
      <p>Ask for specific names, appointments, notes or other material in Brainstorm. To keep a group of details, review the sources, choose rows and use <strong>Save selected details</strong>. Accepting the unchanged summary by itself leaves your current selections pending. If you edit the summary, check its wording against the earlier details and choose <strong>Review details again</strong> when offered. If the discussion or saved details also changed, ask Coauthor for a fresh review.</p>
      <p>When you edit a suggested detail, Memory uses the wording you save. To reverse a correction later, open the existing detail in <strong>Memory</strong> and save your new wording there.</p>
      <p>Ordinary ideas created in Brainstorm save automatically for <strong>Later</strong> with their usable timing and review before activation. Ambiguous timing and Director suggestions await review. You can edit or activate saved ideas at any time.</p>
      <p>Choose <strong>Summarize</strong>, review the draft, then choose <strong>Accept summary</strong> to bring the planning discussion into Writing. Writing uses the summaries you accept, and saved ideas already follow their usual visibility rules. The summary carries a plan into Writing while the narrative establishes events.</p>
      <p>Open <strong>···</strong> on a planning or setup reply to retry it, roll the discussion back to that point or inspect Diagnostics. In Diagnostics, choose <strong>Select</strong> to copy multiple requests, then use <strong>Copy redacted</strong> or <strong>Copy with content</strong>. The content option immediately copies private prompts and replies.</p>
    </>;
    case 4: return <>
      <h4>Foundation</h4>
      <p>Memory shows the saved text. Open <strong>Edit foundation</strong> or <strong>Edit opening</strong> to change it, then save that field. Draft recovery in <strong>Settings → This device</strong> can restore paused edits after lock. If the saved text changed, review it against your local draft before replacing it. When creating a story from a generator, you can finish your included edits or explicitly use the saved versions, with your drafts still available in the generator.</p>
      <p>Choose <strong>From character card…</strong> in either creation dialog to import into that story or generator. In Brainstorm → Memory, you can also import an original PNG or JSON card from <strong>Story foundation</strong> or <strong>Background &amp; reference</strong>. Enter the character’s story name. If the card uses a player placeholder, answer <strong>Who does the card's player character ({'{{user}}'}) refer to?</strong> for that card. The review shows the mapped names, editable material, and any proposed changes to ownership, voice, or tense.</p>
      <p>A local scan sends compact profiles to Foundation and recommends Background analysis for richer material. Open <strong>Advanced options</strong> to route card material to Foundation or Background, use a card as reference, adjust POV &amp; agency, or select fields, lore and greetings. You can save without analysis. If you choose to analyze, the app saves first, then uses your selected provider to prepare a Background Brief for separate review.</p>
      <p>Review any proposed opening before saving. When you import directly into a new story, the reviewed opening becomes its first passage. In Story Builder, it starts as an editable draft. Save it as the Opening and include it when you create the story. Existing story passages stay in place. Voice examples and lore are reference material, and lore triggers and reveal rules do not carry over.</p>
      <p>Describe your world, characters, relationships, premise and writing preferences in ordinary language.</p>
      <p className="card guide-example">Mara is a retired detective in a small coastal town. She hides her anxiety behind dry humor. Keep dialogue understated and tension gradual.</p>
      <p>Edit the foundation yourself, or ask Coauthor in Writing or Brainstorm to suggest changes. Review changes before accepting them. Brainstorm gives you room to develop the larger foundation.</p>
      <h4>Background material</h4>
      <p>Open <strong>Background &amp; reference</strong> to add existing material. <strong>Background insights (Brief)</strong> is optional study of saved Background.</p>
      <button type="button" className="guide-link" onClick={existingMaterial}>Writing with existing material</button>
      <h4>Remembered details</h4>
      <p>Private Fiction automatically remembers useful details as your story develops. Memory catches up independently of writing.</p>
      <p className="guide-note"><small>Remembered detail</small><br />Mara keeps a spare key beneath the garden bench.</p>
      <p>Review, correct or add facts in <strong>Memory</strong>. Automatic memory can miss or misunderstand details. Your corrections take precedence, and you can record important details in the foundation.</p>
    </>;
    case 5: return <>
      <p>Decide how you and Coauthor share the writing. Open <strong>POV &amp; agency</strong> in the story menu.</p>
      <p><strong>Voice</strong> determines how the narrative is told.</p>
      <div className="guide-voice-links">
        {(Object.keys(storyVoices) as (keyof typeof storyVoices)[]).map(voice =>
          <VoiceExampleLink key={voice} voice={voice}>{storyVoices[voice]}</VoiceExampleLink>)}
        <VoiceExampleLink voice="third">Narrative voice examples</VoiceExampleLink>
      </div>
      <p><strong>POV</strong> is whose perspective you contribute from. Select an author-controlled character or <strong>Narrator / No POV</strong> for Write and Instruction. Revise uses the original turn’s viewpoint. The selected voice still applies.</p>
      <p><strong>Ownership</strong> determines which characters you and Coauthor control.</p>
      <p><strong>Agency</strong> governs how freely AI writes for your characters.</p>
      <ul>
        <li><strong>Minimal.</strong> You make meaningful choices. AI develops the situation and other characters.</li>
        <li><strong>Shared.</strong> AI can fill in ordinary actions and dialogue. Important decisions remain yours unless authorized.</li>
        <li><strong>Broad.</strong> AI can substantially co-write your characters while respecting your direction and reserved choices.</li>
      </ul>
      <p><strong>Knowledge limits</strong> restrict narration to what the viewpoint character knows. <strong>Tense</strong> sets past, present or follows the existing text.</p>
    </>;
    case 6: return <>
      <p><em>The disconnected phone in a lighthouse starts to ring.</em></p>
      <p>Story Builder saves a reusable starting point called a <strong>story generator</strong>. Here, keeping the sisters’ secret knock gives Mara a way to recognize Nell on the first page before either of them speaks.</p>
      {introVideo}
      <h4>Begin with a question</h4>
      <p>In the Library, choose <strong>New story generator</strong> (<strong>New generator</strong> on a phone). Enter a title, paste an opening into <strong>Opening prose (optional)</strong> if you have one, and choose <strong>Create generator</strong>.</p>
      <p>Use <strong>Develop an idea</strong> in an empty Library to start with only a title. From <strong>New story generator</strong>, the same shortcut also saves any opening prose you entered. Use <strong>Back to edit opening</strong> to return to that prose before creating the generator.</p>
      <p>Brainstorm opens in <strong>Story Builder</strong>. Type a premise in the composer, use <strong>Import background</strong> if you have material to bring in, or choose <strong>Sketch a premise</strong> to put a starter in your editable draft. Try asking, “How could Mara recognize her missing sister Nell before either of them speaks?” Choose <strong>Discuss</strong> when you’re ready to send.</p>
      <h4>Choose what to keep</h4>
      <p>Find <strong>Story tools</strong> beside Ideas and Memory on a wide screen or in the conversation header on a phone. Choose <strong>Expand Story tools</strong> if the compact summary is shown. The topics and <strong>Next</strong> offer optional suggestions. A topic checkmark saves no facts.</p>
      <p>In <strong>Organize notes</strong>, review the suggestions. Select the sisters’ secret knock, leave the gull imitation unselected, and choose <strong>Save selected (1)</strong>. Use <strong>Scan discussion</strong> when you want to look through earlier exchanges for details you may have missed.</p>
      <h4>Sketch a character</h4>
      <p>In <strong>Story tools</strong>, choose <strong>Sketch</strong> beside <strong>Main characters</strong>. Edit the starter yourself, or open <strong>Sketch options</strong> and enter Mara under <strong>Who?</strong> Choose <strong>Tailor with AI</strong> for suggested questions. Select the ones you like and choose <strong>Use selected</strong>. You can still edit the draft before you choose <strong>Discuss</strong>. For <strong>Sensory details</strong>, try <strong>Who or what?</strong> with Mara, the station at dawn or a familiar object. Ask what a regular only notices when it changes. To sketch several subjects or explore the same subject more than once, choose <strong>Sketch several…</strong> beside the topic. The questions run separately from your discussion draft.</p>
      <blockquote className="card guide-example">
        <p>What does Mara still do the way her father taught her? How did she comfort Nell after a fight?</p>
      </blockquote>
      <p>In the demo, Mara still logs the weather with her father’s yellow pencil. As a girl, Nell knew the click of its brass cap through the bedroom wall. One tap meant “I’m here,” even on nights the sisters weren’t speaking.</p>
      <p>Choose <strong>Save to Background</strong> under the reply. Give the passage a title, edit it down to what you want to keep and choose <strong>Save passage</strong>. This can be your first piece of Background. You can start without importing a file.</p>
      <h4>Save the plan and the prose separately</h4>
      <p><strong>Foundation</strong> holds the premise and lasting constraints. <strong>Opening</strong> is the first passage. In Story tools, open <strong>Foundation</strong>, choose <strong>Draft Foundation</strong>, then review and choose <strong>Accept Foundation</strong>. Open <strong>Opening</strong> and choose <strong>Draft Opening</strong>. Use <strong>Write my own</strong> to start either document by hand.</p>
      <p>On the Opening, choose <strong>Discuss</strong> and ask, “Can we lose the explanation and let Nell say something that hurts?” When offered, <strong>Use feedback in Revise</strong> puts the feedback into editable directions. If you already have directions, you can append the feedback or replace them.</p>
      <p><strong>Edit</strong> revises the selected version, <strong>Retry</strong> gives you a fresh alternative, and <strong>direct edit</strong> lets you change the prose yourself. Review the result and save it separately with <strong>Accept Opening</strong> or <strong>Accept revised Opening</strong>, depending on the version. Here’s one way the saved knock could change the first page.</p>
      <blockquote className="card guide-example">
        <p>Two quick taps. A pause. One more.</p>
        <p>“Nell?”</p>
        <p>“You said you’d keep looking.”</p>
      </blockquote>
      <h4>Start an independent story</h4>
      <p>Whenever you’re ready, open <strong>Review &amp; create story</strong> (<strong>Create story</strong> on a phone). Review the title, saved Foundation, <strong>Remembered details</strong> and story settings. Choose whether to include the saved <strong>Opening</strong> as the first passage, <strong>Starting ideas</strong>, <strong>Background &amp; Brief</strong> together, and any accepted discussion summaries.</p>
      <p>Saved facts carry over even if you leave summaries out. Pending proposals and the conversation stay with the generator. Choose <strong>Create independent story</strong>. You can return to the generator to try a different opening or create another version.</p>
      <p>To follow Mara into Writing, open <strong>Start with one line</strong> below and choose <strong>Jump to character sketch</strong>. Watch what she does with the pencil when Nell finally speaks.</p>
      <h4>Optional tools and other starting points</h4>
      <ul>
        <li>Use <strong>Versions</strong> to revisit saved text and earlier proposals. <strong>Story settings</strong> lets you adjust POV, agency, Coauthor and prose preferences.</li>
        <li>Choose <strong>Summarize discussion</strong> in Story tools or open <strong>Discussion summary</strong> in creation review. Edit and accept the summary to carry decisions and open questions forward. <strong>Update summary</strong> checks for changes, including replaced replies. <strong>Review omitted discussion</strong> lets you pick a range to summarize.</li>
        <li>Bring in existing material through <strong>Background &amp; reference</strong>, or use <strong>Create story generator</strong> from an existing story’s menu to reuse its reviewed material.</li>
        <li>To go straight to Writing, choose <strong>New story</strong> in the Library. <strong>Story setup…</strong> in the story menu reopens the optional setup.</li>
      </ul>
      <button type="button" className="guide-link" onClick={existingMaterial}>Writing with existing material</button>
    </>;
  }
}
