import { storyVoices } from './domain';
import { Icon, type IconName } from './Icon';
import { VoiceExampleLink } from './VoiceExamples';

export const chapters = [
  { id: 'writing', title: 'Writing your story', icon: 'pencil' },
  { id: 'coauthor', title: 'Meet your Coauthor', icon: 'conversation' },
  { id: 'ideas', title: 'Ideas', icon: 'bulb' },
  { id: 'brainstorm', title: 'Brainstorm', icon: 'conversation' },
  { id: 'foundation', title: 'Foundation and memory', icon: 'book' },
  { id: 'pov', title: 'POV and agency', icon: 'users' },
  { id: 'generators', title: 'Create and reuse story generators with your Coauthor', icon: 'copy' },
] as const satisfies readonly { id: string; title: string; icon: IconName }[];

export function GuideChapter({ chapter }: { chapter: number }) {
  switch (chapter) {
    case 0: return <>
      <p>Each story has its own narrative, characters, ideas, memory and creative partnership.</p>
      <p>Choose <strong>New story</strong> in the Library, enter a title, and select <strong>Create story</strong>. In the optional setup, choose <strong>Start writing</strong> when ready. The Story pane contains your narrative and Coauthor is alongside it. On a phone, switch between Story and Coauthor to return to either draft.</p>
      <div className="card guide-example">
        <p><strong>Write</strong> adds your words to the retained story when saved.<br /><em>Mara opened the door and listened.</em></p>
        <p><strong>Instruct</strong> tells the AI what you want to happen without inserting your instruction into the story.<br /><em>Have Mara discover something unexpected inside.</em></p>
        <p><strong>Continue</strong> lets the AI continue the scene when you leave the input empty.</p>
      </div>
      <h4>Revise the last reply</h4>
      <p>Choose <strong>Revise</strong> next to Write and Instruction. You can leave the box empty or tell Coauthor what to change.</p>
      <p><strong>Edit</strong> uses the existing reply as a starting point. For example, “Keep the conversation, but make her response more restrained.”</p>
      <p><strong>Retry</strong> writes a fresh alternative from the story up to that reply. Both keep your original contribution and viewpoint.</p>
      <p>Use <strong>direct edit</strong> to change the text yourself, or <strong>Remove</strong> to remove the latest turn and its related Coauthor discussion. Saved ideas and accepted Memory changes stay. To edit an earlier turn, open its ··· menu and choose <strong>Edit turn</strong>.</p>
    </>;
    case 1: return <>
      <p>Coauthor is your creative partner. Discuss the unfolding story, explore alternatives, ask for feedback or steer what happens next.</p>
      <p><strong>Coauthor discussion is noncanonical, but it influences the story.</strong> You can discuss motives, possibilities and what should happen next. The narrative and explicitly accepted story details establish what is true.</p>
      <div className="card guide-example">
        <p><strong>You</strong><br />I want this scene to feel tense, but without an actual confrontation yet.</p>
        <p><strong>Coauthor</strong><br />Perhaps Mara notices a second cup of coffee, still warm. That creates tension without revealing too much.</p>
      </div>
      <p><strong>Discuss</strong> sends your message without advancing the story. To use your direction for the next passage, leave it in the Coauthor composer and submit the Story composer with <strong>Discuss and write</strong>, <strong>Discuss and instruct</strong> or <strong>Discuss and continue</strong>. This uses your direction without a separate discussion request. In <strong>Revise</strong>, <strong>Edit</strong> and <strong>Retry</strong> use the revision box and keep your Coauthor draft in its own composer.</p>
      <p>Use <strong>Coauthor personality</strong> to customize how Coauthor speaks and suggests ideas.</p>
    </>;
    case 2: return <>
      <p>Ideas are possibilities for your story. Add your own or let Coauthor suggest them.</p>
      <div className="card guide-example">
        <p>The second cup of coffee belongs to someone Mara thought had disappeared.</p>
        <p><small>Next few turns · Use now / Save for later / Dismiss</small></p>
      </div>
      <p><strong>Now</strong> ideas can guide upcoming passages within their chosen timeline. The story can still develop in another direction.</p>
      <p><strong>Later</strong> holds possibilities for the future without steering the current narrative.</p>
      <p><strong>Done</strong> holds completed or retired ideas.</p>
      <p>Choose a timeline of <strong>Next few turns</strong>, <strong>This scene</strong> or <strong>Permanent</strong>. You can accept or dismiss Writing suggestions, and edit, activate or retire saved ideas.</p>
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
      <p>Structured ideas created in Brainstorm save automatically, normally for <strong>Later</strong>. You can edit or activate them at any time.</p>
      <p>Choose <strong>Summarize</strong>, review the draft, then choose <strong>Accept summary</strong> to bring the planning discussion into Writing. Writing uses the summaries you accept, and saved ideas already follow their usual visibility rules. The summary carries a plan into Writing while the narrative establishes events.</p>
    </>;
    case 4: return <>
      <h4>Foundation</h4>
      <p>Choose <strong>From character card…</strong> in either creation dialog to import into that story or generator. In Brainstorm → Memory, you can also import an original PNG or JSON card from <strong>Story foundation</strong> or <strong>Background &amp; reference</strong>. Enter the character’s story name. If the card uses a player placeholder, answer <strong>Who does the card's player character ({'{{user}}'}) refer to?</strong> for that card. The review shows the mapped names, editable material, and any proposed changes to ownership, voice, or tense.</p>
      <p>A local scan sends compact profiles to Foundation and recommends Background analysis for richer material. Open <strong>Advanced options</strong> to route card material to Foundation or Background, use a card as reference, adjust POV &amp; agency, or select fields, lore and greetings. You can save without analysis. If you choose to analyze, the app saves first, then uses your selected provider to prepare a Background Brief for separate review.</p>
      <p>Review any proposed opening before saving. It becomes the first passage when you create a story, or stays an editable draft in Story Builder. Existing story passages stay in place. Voice examples and lore are reference material, and lore triggers and reveal rules do not carry over.</p>
      <p>Describe your world, characters, relationships, premise and writing preferences in ordinary language.</p>
      <p className="card guide-example">Mara is a retired detective in a small coastal town. She hides her anxiety behind dry humor. Keep dialogue understated and tension gradual.</p>
      <p>Edit the foundation yourself, or ask Coauthor in Writing or Brainstorm to suggest changes. Review changes before accepting them. Brainstorm gives you room to develop the larger foundation.</p>
      <h4>Background material</h4>
      <p>Open <strong>Background</strong> to bring in existing material about your world. Review the Brief before using it. Coauthor can use the reviewed context to explore new directions with you.</p>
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
      <p>You can also choose <strong>Create story generator</strong> in an existing story’s menu to copy its reviewed foundation and selected ideas.</p>
      <p>Discuss your premise and set <strong>POV &amp; agency</strong> before asking Coauthor to <strong>Suggest foundation &amp; opening</strong>. The request uses saved discussion, the writing agreement, and reviewed source direction and Background. Review each proposal separately, or edit and save Foundation and Opening directly in Memory.</p>
      <figure className="card guide-diagram">
        <strong>The Coastal Town</strong><small>Story generator</small><Icon name="down" />
        <div className="guide-branches"><span>The Last Train</span><span>The Empty House</span><span>Winter Secrets</span></div>
        <figcaption>Independent stories</figcaption>
      </figure>
      <p><strong>Review &amp; create story</strong> shows the saved essentials and lets you choose whether to include the opening, Background and Brief, starting ideas, and accepted discussion summaries. On narrow screens the header says <strong>Create story</strong>. Edit the title or revisit any row before you create the independent story.</p>
      <p>Use <strong>Summarize</strong> beside <strong>Discuss</strong>, or open <strong>Discussion summary</strong> in preparation and review. Edit and accept the summary to carry decisions and questions forward. Accepted summaries are included by default. If you discuss more afterward, the review shows that newer details may stay in the generator.</p>
      <h4>Adapt an existing story or world</h4>
      <p>Open <strong>Background &amp; reference</strong> from preparation, Memory or creation review. Choose <strong>Adapt source material…</strong> and add pasted text, text files or a ZIP. Select a mode and describe where you want to start, who you’ll play or what you’d like to change. The same entry shows the selected mode, saved coverage and whether there is distilled material to review.</p>
      <ul>
        <li><strong>Continue the story</strong> begins after the ending or point you choose.</li>
        <li><strong>Analyze as reference</strong> uses the material for lore, portrayal or inspiration.</li>
        <li><strong>Same world, new story</strong> keeps the setting while you develop a new cast and plot.</li>
        <li><strong>Same characters, new plot</strong> keeps the chosen cast as they are at your starting point.</li>
        <li><strong>Replay the original story</strong> follows the original trajectory while your choices can change what happens. Future beats are planning for the writer.</li>
      </ul>
      <p>Automatic reading reviews the beginning of every document for modes such as Same world, new story. You can change which documents to read and how far to read into each before confirming the analysis. Continue the story reads the chosen scope. Comprehensive covers every selected passage. Quick samples the collection and can miss important developments.</p>
      <p>Review the call and token estimates before sending material to your chosen provider. Its charges may vary. You can pause and confirm a new plan for the remaining work, or reuse saved findings for another starting point or mode.</p>
      <p>Source files, findings and unaccepted candidates stay encrypted on this device. Review the proposed distilled Background and Foundation direction before accepting. Accepted material can travel with the stories you create. You can then ask for a <strong>Background Brief</strong> to study the saved Background. A <strong>discussion summary</strong> records the conversation you had with Coauthor.</p>
      <h4>Set up a new story</h4>
      <p><strong>New story</strong> opens Writing with optional setup for POV, Coauthor, Foundation and existing material. Choose <strong>Start writing</strong> when ready. <strong>Story setup…</strong> in the story menu opens it again. In Settings, <strong>Show setup for new stories</strong> controls whether it opens automatically.</p>
      <p><strong>You’re ready to write.</strong> Start with a sentence, a fully developed world, or an idea you’d like to explore.</p>
    </>;
  }
}
