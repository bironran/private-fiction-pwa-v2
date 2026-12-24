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
  { id: 'generators', title: 'Create and reuse story generators with your Coauthor', icon: 'copy' },
] as const satisfies readonly { id: string; title: string; icon: IconName }[];

export function GuideChapter({ chapter, existingMaterial }: { chapter: number; existingMaterial: () => void }) {
  switch (chapter) {
    case 0: return <>
      <p>Each story has its own narrative, characters, ideas, memory and creative partnership.</p>
      <p>Choose <strong>New story</strong> in the Library, enter a title, and select <strong>Create story</strong>. In the optional setup, choose <strong>Start writing</strong> when ready. The Story pane contains your narrative and Coauthor is alongside it. On a phone, switch between Story and Coauthor to return to either draft.</p>
      <div className="card guide-example">
        <p><strong>Write</strong> adds your words to the retained story when saved.<br /><em>Mara opened the door and listened.</em></p>
        <p><strong>Instruct</strong> tells the AI what you want to happen without inserting your instruction into the story.<br /><em>Have Mara discover something unexpected inside.</em></p>
        <p><strong>Continue</strong> lets the AI continue the scene when you leave the input empty. Write and Instruction each keep their own draft.</p>
      </div>
      <h4>Set how you want the story to read</h4>
      <p>Open <strong>Settings → Writing partnership → System prompt version</strong> from a story or the Library. The app defaults to v2.1. Try v2.2 (Beta) to explore how a character’s motives and the person they’re talking to shape their voice. Save your choice in Settings. You can select v2.1 again for future requests.</p>
      <p>In a saved story, open <strong>Settings → This story’s partnership → Custom writing instructions</strong>. For example, “Keep the humor dry. Let people talk over each other when they’re nervous.” Use <strong>Foundation</strong> for story facts and lasting constraints, and <strong>POV &amp; agency</strong> for perspective, tense and who writes whom. A longer description you request for one turn takes precedence over a standing preference for brevity. The writing agreement and established story still apply.</p>
      <p><strong>Analyze instructions</strong> optionally sends the current draft, your saved writing agreement and Foundation when it fits to your selected AI. <strong>Use suggestion</strong> or <strong>Clear draft</strong> changes the editor and can be undone before saving. The review can make one extra request to repair malformed JSON. Session Diagnostics shows the requests and visible replies. Save to apply your instructions to future prose in this story. Clear the field and save to remove them. Saved instructions go to your provider for narrative requests and are included in encrypted story backups. Plain exports omit them.</p>
      <p>Choose <strong>v2.3 (Beta)</strong> in System prompt version to use <strong>Natural</strong>. It gives the characters’ habits and surroundings room in the prose. Open <strong>Settings → Narrative style</strong> for standing emphases such as Drama, Dialogue and Action. The generator has the same editor under <strong>Prepare your story</strong>. Profiles can share techniques, and the editor shows when a profile adds no guidance. Uncheck a profile and save to remove it. Use custom writing instructions for preferences in your own words, and Director instructions for temporary guidance across replies.</p>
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
      <p><strong>Discuss</strong> sends your message without advancing the story. In v2.3, Coauthor can also point out a possibility in the current exchange. Recent Writing discussion can inform your next passage. To use your direction for the next passage, leave it in the Coauthor composer and submit the Story composer with <strong>Discuss and write</strong>, <strong>Discuss and instruct</strong> or <strong>Discuss and continue</strong>. This uses your direction without a separate discussion request. In <strong>Revise</strong>, <strong>Edit</strong> and <strong>Retry</strong> use the revision box and keep your Coauthor draft in its own composer.</p>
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
      <p>With v2.3 (Beta), try an ordinary conversation in Story Builder or Brainstorm. Coauthor can pick up a detail from your premise or recent story and show where it could lead. Natural works from the start. Your Narrative style choices can also shape the suggestion.</p>
      <p>In <strong>Narrative style → Preview guidance</strong>, see what your choices add to prose and conversation. A profile can change either one even when its other suggestions are already covered.</p>
      <p>When the planning draft is empty, <strong>What stands out?</strong> sends one question to Coauthor. You can skip it, type your own request or ask for a different direction. A passing thought can stay in the conversation.</p>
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
      <p>Review any proposed opening before saving. It becomes the first passage when you create a story, or stays an editable draft in Story Builder. Existing story passages stay in place. Voice examples and lore are reference material, and lore triggers and reveal rules do not carry over.</p>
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
      <p>A story generator is a brainstorming session with your Coauthor, creating a reusable starting point for new stories. Develop a premise, characters, world, ideas and an optional opening before writing.</p>
      <p>Choose <strong>New story generator</strong> in the Library (<strong>New generator</strong> on narrow screens). Name it and optionally paste existing prose as the opening. <strong>Create generator</strong> opens Brainstorm with <strong>Prepare your story</strong>. Use any rows that help, or continue to the conversation. Reopen preparation from the card at the beginning of the conversation or from the generator menu.</p>
      <p>Open <strong>Checklist</strong> beside the discussion to see which topics you have explored. <strong>Ask me</strong> or <strong>Sketch it for me</strong> adds editable text to your draft. Send it when you are ready. You can check or reopen any topic yourself.</p>
      <p>Review Coauthor’s suggested details and save only the wording you choose. Use <strong>Save to Background</strong> on a reply to preview a titled reference passage. You can edit or remove a saved detail from its card or from Memory.</p>
      <p><strong>Story tools → Organize notes</strong> can review the saved discussion for details, Background, later ideas and important issues in your saved Foundation or Opening. Choose <strong>Start review</strong> to send the requests. You can hide progress and return in the same unlocked generator. If you generate a revision from a finding, compare it and use <strong>Accept revised opening</strong> when you want to update the saved draft. You can also create a story without running a review.</p>
      <p>You can also choose <strong>Create story generator</strong> in an existing story’s menu to copy its reviewed foundation and selected ideas.</p>
      <p>You can start with <strong>Suggest foundation &amp; opening</strong> or discuss your premise and set <strong>POV &amp; agency</strong> first. Coauthor drafts fresh suggestions from saved planning, the writing agreement and Background. Use Brainstorm for a specific edit. <strong>Discuss</strong> lets Coauthor see that proposal for critique. For a fresh version, describe what should change and choose one document or both. Use <strong>Keep these exact words</strong> for a phrase you want included in this attempt and its Retry. You can compare the versions before choosing one.</p>
      <figure className="card guide-diagram">
        <strong>The Coastal Town</strong><small>Story generator</small><Icon name="down" />
        <div className="guide-branches"><span>The Last Train</span><span>The Empty House</span><span>Winter Secrets</span></div>
        <figcaption>Independent stories</figcaption>
      </figure>
      <p><strong>Review &amp; create story</strong> shows the saved essentials and lets you choose whether to include the opening, Background and Brief, starting ideas, and accepted discussion summaries. On narrow screens the header says <strong>Create story</strong>. Edit the title or revisit any row before you create the independent story.</p>
      <p>Use <strong>Summarize</strong> beside <strong>Discuss</strong>, or open <strong>Discussion summary</strong> in preparation and review. Edit and accept the summary to carry decisions and questions forward. Accepted summaries are included by default. A replaced reply can leave a gap, even without new discussion. <strong>Update summary</strong> offers a fresh review, and <strong>Review omitted discussion</strong> lets you choose a range. Earlier accepted summaries stay available.</p>
      <h4>Adapt an existing story or world</h4>
      <p>Open <strong>Background &amp; reference</strong> from preparation, Memory or creation review to bring in existing material and choose how to use it.</p>
      <button type="button" className="guide-link" onClick={existingMaterial}>Writing with existing material</button>
      <h4>Set up a new story</h4>
      <p><strong>New story</strong> opens Writing with optional setup for POV, Coauthor, Foundation and existing material. Choose <strong>Start writing</strong> when ready. <strong>Story setup…</strong> in the story menu opens it again. In Settings, <strong>Show setup for new stories</strong> controls whether it opens automatically.</p>
      <p><strong>You’re ready to write.</strong> Start with a sentence, a fully developed world, or an idea you’d like to explore.</p>
    </>;
  }
}
