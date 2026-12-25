# What others do today (25 December 2026)

For the designers of the 3.5 interface. Only ideas and patterns. Nothing here may be copied as a name, picture, text or code.

**How to read the marks**

- **[R]** I opened the page through a reading tool, which gave me its content, often as a summary.
- **[S]** I saw only what the search engine said about the page. Check it before leaning on it.
- **[J]** My own judgement for Ruyi.
- I looked at no program with my own eyes. Everything about others comes from help pages, makers' posts, reviews and forums. Makers praise themselves; forum posts come from the annoyed.
- Everything about sources is in my own words, with one short quotation in the whole file (section 1).

---

## 0. The short version

1. **In the last four months three large programs took away the choice people had to make before they could start.** Claude (September), ChatGPT (14 December) and Tencent's WorkBuddy (November) each removed or merged their modes. All gave the same reason: people did not know where a job belonged.
2. **All of them are thinning the frame, not the abilities.** One input box in the middle, a dim sidebar, a few groups with plain names, and detail that opens when asked for.
3. **The same year shows how to fail at it.** ChatGPT hid history and projects in July and had to put them back within days. Office tried menus that hid rarely used items by themselves, and dropped them. Simple means fewer things that stay in fixed places. It does not mean hidden things.

What this says about Ruyi's two views is in section 1. In short: the evidence speaks against **choosing a mode**, not against **two ways to look at the same jobs**.

---

## 0b. The maintainer's three subjects, answered from outside

| Subject | What others do | Take | Leave |
|---|---|---|---|
| **Left column** | New, search, pinned, a short recent list. Everything that extends the program behind one entry. Account and settings at the lower edge. Linear dims the whole column (sections 2, 3, 10) | One sign per job, waiting ones first; one door for the rest; dim it | An icon-only column as the *normal* state on a wide screen: hidden navigation is found less, most of all on desktops |
| **Right column** | Opens with a thing to show, and its tabs are things (this file, that page). Each job keeps its own set (section 4) | Closed until there is a result, a change or a question; the result first | Fixed tabs by kind, shown while empty |
| **Around the input box** | A box, a "+", one label for model and strength, one for rights, send. Folder beside the rights (sections 5, 6) | Two labels in words without frames; one menu behind each | Separate controls for model, strength, engine, service, context |

**First start.** Good empty screens tell the state, teach a little and offer the direct way to the first job [S21]. Programs that sell their own model can put the input box there. Ruyi cannot work before a model is connected: so its first screen should show **that one step only**, and the box after it. This is Ruyi's own problem; I found no large program to learn it from.

---

## 1. Modes at the door: the big change of the year

| Program | Before | Now | What went wrong or right |
|---|---|---|---|
| Claude | Chat, bigger work and visual work were separate places | One place since 16 September; code stays apart | The maker says deciding where a task belonged was the frustrating part, and work begun in one place did not carry over [R1] |
| ChatGPT desktop | July: chat and the coding program put into one app, with a "work" mode added | 14 December: chat and work are one; the coding part stays separate [R2][R3] | July: history and projects had vanished from the sidebar; they came back within about a week, with tabs as a stopgap [R4]. The company's president conceded in an interview: "there should be no Work tab" [R5] |
| WorkBuddy (Tencent) | Three modes on the first screen (office, development, design) and 19 scene buttons | November: modes gone, 8 scene buttons (6 in the first test version), example prompts gone | Two articles by one reviewer: the modes overlapped, so people could not tell which was right [R6][R7]. A reader objects that the choice may only move into the conversation |
| Cursor | A second window for agents beside the editor | Staff moved away from two windows, saying many found it unintuitive; people with two screens protested | Also anger that the new window opened by itself at start [S1] |
| Kimi, Doubao | "Work" and "Chat" tabs (Kimi); quick, expert, task at the top (Doubao, June) | As far as I found, still so [R8][R9] | A Chinese reviewer: ordinary people do not know when to ask a question and when to hand over a whole job [R10] |

**Why merging works:** a person comes with a job, not with a category. A wrong choice costs twice: the job sits in the wrong place, and afterwards it cannot be found.

**Limits of this evidence**

- Merged programs still keep a separate place for programmers. Full unity is nobody's result yet.
- ChatGPT's merger brought new anger, mostly because one allowance now covers both and the program may switch to costlier thinking by itself [R11][S2]. **Automatic switching that costs money needs a visible, reversible sign.**

**Does it fit Ruyi?** [J] Yes, but read it carefully.

- Ruyi's steward and workbench show **the same jobs in the same left column**. The July failure, two separate histories, is exactly what that avoids. So this is *not* good evidence for removing the two views.
- What it does question:
  - Does a new person meet the pair "管家 / 工作台" at the very top before knowing what either is?
  - Does the "+" mean something different in each view? It does, by the September plan (34, section 2.3).
  - Is there a second switch on top? There is: simple or expert interface. Two views times two interfaces makes four programs to learn, describe and test.
- **Cheapest test before any decision:** give five ordinary people a job, and watch whether they ever touch the view switch and whether they can say what it does.

---

## 2. First sight: what is shown, what is put away

**Common picture today** [R12][R8][R35]

- Shown: new job, pinned, recent, projects or folders; one input box; under it a short row with the place of work, rights and model.
- One step away: extensions, skills, connectors, scheduled jobs. Claude's newest look puts all four into one entry [R12]. Qwen's office program puts them under one word as well [R13].
- At the edge: account and settings, in the lower left corner.

| Pattern | Who | Why it works | Fit for Ruyi |
|---|---|---|---|
| **One entry for everything that extends the program** | Claude, Qwen | People who never extend it see one word, not five | Good. No network needed |
| **Sidebar recedes once you have arrived** | Linear dimmed its sidebar, shrank icons, removed coloured icon backgrounds and softened lines [R14] | Not everything on screen may be equally loud | Very good. Costs nothing in ability |
| **Page actions always in the same spot** | Linear found sharing, copying and opening had drifted and aligned them [R14] | The hand learns places, not labels | Very good |
| **Recent list is short; the rest is in a library with search** | Claude shows the last day or the latest few [R12]; Claude Code archives finished work by itself [R15] | The list stays about what is alive | Good. Archiving must be findable and reversible |
| **Sidebar in parts, each person chooses the parts** | Notion split a crowded sidebar into four areas in March, optional at first [S4] | Relief for heavy users | Only partly. New people do not arrange anything. Good defaults first |
| **No numbers beside groups** | WorkBuddy removed the counts [R6] | Numbers ask for attention without asking for action | Matches Ruyi's own rule in plan 34: a number only where it changes what you do |
| **Commands by typing** | Raycast, Linear, Things (start typing and it searches [R16]) | Depth for experts without one more button | Good as an extra. Never the only way: a reviewer disliked having to know "/" to reach Doubao's skills [R17] |
| **Details of an item tucked away until opened** | Things [R16] | The list reads like a sheet of paper | Very good for job rows |

---

## 3. Several running jobs and waiting questions

**What they converge on**

- One list of jobs, whatever started them.
- Very few states that a person can act on: **running**, **waiting for you**, **finished and not yet seen**.
- One place gathering what waits. ChatGPT has a bell listing chats that are unread, running or waiting [R18]. Cursor can group its list by state, with a "needs attention" group for approvals, questions and unread results [S5].
- Notices: only when you are looking elsewhere, or never, or always, with separate switches for permissions and questions [R18].
- Several jobs side by side exists (Claude, Cursor), as an act of the expert, not as the first screen.

**What people complain about: the signs lie**

- Claude: a "working" sign stayed lit after the job ended; two lists disagreed about the same job [S6].
- Cursor: jobs stuck in "needs attention"; a waiting helper hidden from view [S5].
- WorkBuddy: a remaining time that stood at 33 minutes throughout [R19].

**Lesson:** three true signs beat nine fine ones. A false "running" is worse than none.

**Fit for Ruyi** [J]

- The September plan already has this: groups by state and one pill "N running, M waiting for you". It is ahead of several others here. **Keep it, and make it the one home for waiting questions.** Every additional place that shows waiting (small window, focus column, steward's speech, board) must open the same question and vanish with it.
- Check "finished, not yet seen" as a state of its own. Others treat it as important as waiting.

---

## 4. Results (files)

- **The panel appears with the thing.** Doubao (August) opens files, pages, documents and terminals as tabs at the right; each conversation keeps its own set and gets it back when you return [R20]. Claude has separate panels opened by buttons [R21]. The coding app of OpenAI has shown plan, sources and results of the running job at the right [S7].
- **Result where people already keep files.** Kimi writes into the linked folder, no download step [R22]; Doubao leaves the finished file on the desktop [R9].
- **Doubtful things are set aside, not deleted:** Kimi's sample job moves unclear files into a folder for you to check [R22].
- **What people really judge is whether the file can be used tomorrow morning.** Reviewers find the text fine and the finished look weak [R23].

**Fit for Ruyi** [J]

- Strong. Files are local, so "open", "show in folder" and "what changed" are more honest here than in cloud programs.
- The difference to notice: others' tabs are **things** (this report, that table). Ruyi's right column has fixed tabs that are **kinds** (files, results, changes, memory, workflow, usage, record), present even when empty. For an ordinary person the finished file is the point; the other kinds are tools.

---

## 5. Rights

**Convergence on three choices, placed under the input box**

| Idea | Kimi [R8] | Manus [R24] | ChatGPT and its coding part [R25] |
|---|---|---|---|
| Ask every time | yes | yes | yes |
| Ask only when it matters (usual start) | default | default | default in the desktop app if nothing else is set |
| Do not ask | yes | yes, with a warning first | yes; must first be enabled in settings according to [S8] |

Claude Code has five (ask, edits allowed, plan only, automatic, none), and shows the most dangerous only after a setting allows it [R21].

**Why "ask only when it matters" is winning:** the maker of Claude Code reports that people accept 93 percent of the questions anyway, and that asking too often makes them stop reading [R26]. It is the maker's own number, without a published method, and the maker sells the alternative.

Also useful:

- State the folder next to the right. Manus advises the smallest folder that will do, and allowing one more folder does not raise the general level [R24].
- A change during a job counts only for that job [R24].
- WorkBuddy shows a plan first for batches of files and asks a second time before deleting, also in its fenced-off mode [R13].

**Fit for Ruyi** [J]

- Ruyi has five: 每步都问, 改文件不问, 只做计划, 智能自动, 全自动. The words are plain and good. Five is what programs for programmers have; programs for everybody have three.
- "只做计划" is not a level of trust but a way of working. ChatGPT offers it in the menu that starts a job [R36], and Doubao as a way of doing a job [S3]; Claude Code, like Ruyi, counts it among the rights.
- The checking helper of others runs in the cloud. Offline, Ruyi can lean only on fixed rules or the local model. **So the hard limits (paying, shutting down, deleting) must be rules, not a promise that the model is clever.**

---

## 6. Model, thinking strength, engine

**The clearest agreement of all: one name at the input box, one menu behind it, model and thinking strength together.**

| Program | What stands at the input box | What is behind it |
|---|---|---|
| Claude | The current model and strength as one label, beside the send button | Models, "more models", strength, thinking. The recommended strength is marked as the default [R37] |
| ChatGPT | The model name | One slider from quick to thorough. With the default chosen, the slider moves model *and* strength; click the model's name to keep it fixed [R38] |
| Kimi | One switch at the lower left of the box | Model, then three strengths. Advice in plain words: low or high for daily work, the top only for the hardest [R39] |

More details:

- Kimi says which model is for everyday jobs and which for long, hard ones [R8].
- WorkBuddy and Doubao offer several makers' models, as Ruyi does [S9][S20]. Doubao is said to mark each with how fast it uses up the allowance [S20].
- **The word for the engine does not appear** at the input box in any description I read.
- How full the memory of the talk is: a small meter under the box in Claude Code; the breakdown opens on a click [R21].
- **Warning from August 2025:** OpenAI replaced the list by automatic choice; the switching failed on the first day, old models had vanished, and the list came back within a week [S10].

**Fit for Ruyi** [J]

- Very good: one quiet label such as "model · strength", one menu. Mark the recommended one. Three strengths in everyday words for most people; the seven that Ruyi's texts name (from 不思考 to 最大) only where a model really has them, and one step further in.
- Do **not** let one slider jump between models: it works within one maker's family. In Ruyi it could silently move from a free local model to a paid one.
- Engine and maker belong inside the menu. They are how, not what.
- Automatic choice only if the person sees what was chosen and can fix it for good.

---

## 7. Settings

**What the better-ordered ones do**

- Search across all settings (Raycast's new version covers every single one [R27]).
- One page called advanced for the rare things (Raycast [R28]).
- Change it where you use it: Raycast lets you set a shortcut on the command itself [R27].
- Proxies and certificates sit on that advanced page, not among the general things [R28].

**What Microsoft asks of Windows programs** [R29]

- Few settings, good defaults, one place for all of them.
- About four or five in the recommended page; less used ones folded, at most one fold deep.
- Every change takes effect at once, without a confirming button.
- One-word headings.
- Things that belong to the everyday work do not belong in settings.
- What does not apply is shown greyed with a reason, not hidden.

**Ruyi today, counted in the page source** (commit d18541db5)

- 18 settings pages in 5 groups.
- About 130 fixed input fields written into those pages; more are drawn while running. The steward's page alone has 45.
- I found no search across settings.

**Fit** [J]

- Four or five is right for a small Windows program, not for Ruyi; Raycast has about eleven groups. But **a first page with the five things people really change, a search box, and the rest behind it** fits fully and needs no network.
- Test by the question "who has ever changed this?" There is no data from users here (the program sends none, and that is right). Ask the maintainer and three users to mark what they have touched.

---

## 8. Simple for new people, deep for experts

| Way | Evidence | Verdict |
|---|---|---|
| **Two steps: the usual, and the rest behind one clear door** | Nielsen Norman Group: helps beginners and experts; more than two steps and people get lost [S11] | The main rule. Ruyi's steward card, settings and tool cards should never need a third door |
| **Block dangerous or rare functions at first** | IBM study of 1984: beginners with a reduced word processor were faster and later did better with the full one. Small groups (12 people in one) [S12] | Supports a reduced start. Old, but clean |
| **Program hides what you do not use** | Office 2000 did; Microsoft's own designer lists the reasons it failed: no right short list exists, people search twice, things move [R30] | **Do not do it** |
| **Hide the main navigation behind an icon on a large screen** | Study with 179 people: found less, used less, slower; worse on desktop than on phones [S13] | Do not do it. Dim it instead |
| **A switch for the whole program (beginner or expert)** | People slip when they forget which mode is on [S14]. The nearest today: guides describe a setting in OpenAI's coding app that swaps technical for everyday output [S19]; its present settings page does not show it. Claude Code sets the detail per conversation | Doubtful. Detail per place is better |
| **Amount of detail of the running work as a small choice** | Claude Code: usual, with thinking, everything. An earlier, still shorter version was withdrawn [R21] | Good. Two or three, at the conversation |
| **More steps shown to a new person, fewer later** | Study with 45 people: seeing intermediate steps raised trust and made waiting feel shorter; interviews: a lot at first, less later, more again when stakes are high [R31] | Good. But the *person* turns it down, not the program (see Office) |
| **Fewer special inventions** | The makers of the Arc browser: 5.5 percent of daily users regularly used more than one of its "spaces"; most people found too much to learn [R32] | A warning for Ruyi's own inventions |

A frequent claim to handle with care: "more than six choices paralyse people" (used by the WorkBuddy reviewer). A review of 50 experiments found an average effect of nearly zero, with large differences between cases [S15]. **Overlapping, unclear choices are the problem, not the number seven.**

---

## 9. Words, for ordinary Chinese-speaking people

- A review in Tencent News says it plainly: skill, MCP, connector, cloud computer, multi-agent are words for the trade and for reporters; an office worker needs none of them, he wants the job done. It calls all three big Chinese office programs more complicated than ChatGPT's work mode, and WorkBuddy the most crowded [R10]. (Ten weeks later WorkBuddy cut its first screen.)
- WorkBuddy then renamed things: 空间 became 分组, 任务 became 最近, 更多 became 发现, because "space" is an engineer's word [R6].
- Doubao is praised for telling each step in everyday words [R17].
- Billing words confuse as well: the points of three programs are not comparable [R17].

**Fit** [J]: very high, cheap, offline. In Ruyi's settings I read "Agent CLI", "Agent 角色", "集成与 MCP" as page names, and "Agent 团队" at the input box. Everyday name first, technical word second and only inside the page, where an expert or a help page needs it.

---

## 10. Calm

- Calm technology (Weiser and Brown, later Case): take as little attention as possible, inform without alarming, use the edge of the field of view [S16].
- Pages of low complexity that look the way people expect are liked best, and the judgement falls in a fraction of a second. It concerns websites and first impressions, not work over a day [S17].
- Clutter lengthens search measurably, in pictures and maps [S18].
- Microsoft's new Copilot look: clean start, controls appear when they matter, a text box that grows with the text. They report more use and twice the loading speed; the feedback behind the design is 8 interviews and 79 answers, by their own word only a direction [R33]. **Speed is part of calm.**
- Linear's order of work: measure the frame first (sidebar, tabs, headers), leave the way of navigating alone, use the accent colour less, warm the grey a little, ship behind a switch and compare daily [R14][R34]. A small team did it.

**Fit** [J]: the best model for a first step in 3.5. It answers "crowded" without taking away one ability or teaching anybody anything new.

---

## 11. How to change a program people already know

| Do | Seen at |
|---|---|
| Let people try the new look and go back, with everything kept | Claude's newest look [R12]; Notion [S4] |
| Never lose sight of history, projects, own work | ChatGPT's July failure [R4] |
| Do not open something new by itself at start | Cursor [S1] |
| Say in advance what goes | OpenAI after August 2025 [S10] |
| Small, reversible steps behind a switch | Linear [R34] |

---

## 12. What does not carry over to Ruyi

- **"Work goes on while the computer is off."** Needs their cloud. Ruyi should say honestly: it works as long as this computer is on.
- **Automatic choice between cheap and strong** rests on one maker's family of models. Ruyi has whatever the person has connected.
- **A second model watching every step** costs time and money with a weak local model.
- **Shops for skills and connectors** on the first screen. Offline they are an empty shelf.
- **One place for everything, coding included.** Not even the big ones have done it.

---

## 13. Ten rules I would hand to the designers [J]

1. A person starts with a sentence. Nothing has to be chosen first.
2. One job, one place, one history, whichever view shows it.
3. Two steps deep, never three.
4. What is hidden stays hidden in the same place; nothing moves by itself.
5. Three signs for jobs: running, waiting for you, finished and unseen. Each must be true.
6. One home for waiting questions.
7. The result comes to the front; tools for looking behind it stay behind it.
8. At the input box two labels: how it thinks, what it may do. Three levels of trust; the way of working is a separate matter.
9. Settings: five on the first page, a search box, everything else behind.
10. The frame is quieter than the work. First dim, then remove, last rebuild.

---

## Sources

Opened [R]:

- R1 https://claude.com/blog/cowork-is-now-claude
- R2 https://learn.chatgpt.com/docs/whats-new.md
- R3 https://smartscope.blog/en/blog/chatgpt-combines-chat-work-into-one-conversation-use-2026/ (not official)
- R4 https://daringfireball.net/linked/2026/07/17/openai-chatgpt-mess (a critic)
- R5 https://9to5mac.com/2026/07/29/openai-president-admits-new-chatgpt-desktop-app-is-kind-of-a-mess-teases-tab-free-design/ (Greg Brockman; the one quotation in this file)
- R6 https://www.woshipm.com/ai/6494409.html
- R7 https://www.woshipm.com/?p=6489841
- R8 https://www.kimi.com/zh-cn/help/kimi-work/overview and https://www.kimi.com/academy/kimi-work-getting-started
- R9 https://www.woshipm.com/ai/6453952.html
- R10 https://news.qq.com/rain/a/20260825A0DB1Q00
- R11 https://techcrunch.com/2026/11/25/openai-says-heavy-chatgpt-users-may-hit-limits-sooner-as-it-merges-chat-and-work/
- R12 https://support.claude.com/en/articles/18694317-get-started-with-the-new-look-in-claude
- R13 https://cj.sina.com.cn/articles/view/1891330474/70bb69aa001026ug0
- R14 https://linear.app/now/behind-the-latest-design-refresh
- R15 https://claude.com/blog/claude-code-desktop-redesign
- R16 https://culturedcode.com/things/features/
- R17 https://www.huxiu.com/article/4875072.html
- R18 https://learn.chatgpt.com/docs/notifications?surface=app
- R19 https://www.tmtpost.com/8074357.html
- R20 https://www.csdn.net/article/2026-08-21/163945137
- R21 https://code.claude.com/docs/en/desktop (first two thirds of the page)
- R22 https://www.kimi.com/academy/kimi-work-getting-started
- R23 https://www.huxiu.com/article/4879294.html
- R24 https://manus.im/docs/features/desktop
- R25 https://learn.chatgpt.com/docs/permission-modes
- R26 https://www.anthropic.com/engineering/claude-code-auto-mode
- R27 https://manual.raycast.com/new-in-v2
- R28 https://manual.raycast.com/settings
- R29 https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings
- R30 https://learn.microsoft.com/en-us/archive/blogs/jensenh/combating-the-perception-of-bloat-why-the-ui-part-3
- R31 https://arxiv.org/abs/2602.15569
- R32 https://browsercompany.substack.com/p/letter-to-arc-members-2025
- R33 https://microsoft.com/en-us/microsoft-365/blog/2026/05/28/introducing-a-new-design-for-microsoft-365-copilot
- R34 https://linear.app/now/how-we-redesigned-the-linear-ui
- R37 https://support.claude.com/en/articles/8664678-change-the-model-effort-and-thinking-settings
- R38 https://help.openai.com/en/articles/20001354-choosing-a-model-in-chatgpt
- R39 https://www.kimi.com/zh-sg/help/others/model-mode-selection
- R35 https://help.openai.com/en/articles/20001276
- R36 https://learn.chatgpt.com/docs/features

Seen only through search results [S]:

- S1 https://forum.cursor.com/t/agents-window-feedback/160057 ; https://forum.cursor.com/t/please-stop-pushing-the-agent-window-so-aggressively-in-ide/160204 ; https://forum.cursor.com/t/the-cursor-agent-window-and-the-editor-window-can-no-longer-be-open-simultaneously/160237
- S2 https://tbreak.com/chatgpt-chat-work-merger-complaints/
- S3 https://www.stdaily.com/web/gdxw/2026-09/23/content_586578.html (Doubao's plan mode)
- S4 https://www.notion.com/releases/2026-03-26
- S5 https://forum.cursor.com/t/chat-stuck-in-needs-attention/177279 ; https://forum.cursor.com/t/subagent-waiting-for-user-action-is-hidden/169164 ; https://forum.cursor.com/t/agent-window-statuses-broken/157310
- S6 https://claudeissues.com/issue/74172-desktop-app-sidebar-running-indicator-stays-pulsing-on-idle-sessions-esp-after-i ; https://claudeissues.com/issue/68464-bug-session-status-inconsistent-between-welcome-screen-sessions-panel-and-sideba
- S7 https://developers.openai.com/codex/app/features (now redirects elsewhere; the new page no longer describes this)
- S8 https://learn.chatgpt.com/docs/permission-modes, search summary. The page as I read it does not mention the enabling step
- S9 https://www.huxiu.com/article/4875072.html, search summary
- S10 https://techcrunch.com/2025/08/12/chatgpts-model-picker-is-back-and-its-complicated/
- S11 https://www.nngroup.com/articles/progressive-disclosure/
- S12 https://www.nngroup.com/articles/training-wheels-user-interface/ ; https://pure.psu.edu/en/publications/blocking-learner-error-states-in-a-training-wheels-system/
- S13 https://www.nngroup.com/articles/hamburger-menus/ (2015 study, websites)
- S14 https://www.nngroup.com/articles/modes/
- S15 https://abcwest.cogs.indiana.edu/pmwiki/pdf/scheibehenne.options.2010.pdf (criticised later; other reviewers do find an effect under certain conditions)
- S16 https://en.wikipedia.org/wiki/Calm_technology
- S17 https://research.google/pubs/pub38315/
- S18 https://pubmed.ncbi.nlm.nih.gov/18217832
- S19 https://www.mindstudio.ai/blog/chatgpt-codex-non-coding-work-setup-guide
- S20 https://www.woshipm.com/ai/6495261.html (the page I opened confirms the makers' models, not the marking)
- S21 https://www.nngroup.com/articles/empty-state-interface-design/

## Not found, not checked

- No interface seen in action, no pictures measured. "First sight" is from descriptions.
- Several sites could not be opened by the reading tool (Nielsen Norman Group, Cursor's forum, Notion, OpenAI's forum). I did not try to get round that. They are marked [S].
- No numbers from makers on whether removing modes helped. Their posts give reasons, not results.
- No systematic survey of Chinese ordinary people on AI interfaces, only reviewers.
- Sidebars and right panels of Qwen's office program and WorkBuddy are described only in outline.
