# Ruyi User Guide

> This guide is for everyday users who do not need to write code. It explains how to delegate work such as
> combining spreadsheets, renaming files, extracting text from scans, and drafting a weekly report while keeping
> execution records visible and supported file changes reversible through checkpoints. The UI is authoritative if a label differs from this guide.

See also: [Chinese edition](USER-GUIDE_CN.md) · [administrator guide](ADMIN-GUIDE_EN.md).

## 1. Get started in three minutes

### Open the workbench

Double-click Start-Workbench.cmd or the shortcut prepared by your administrator. Ruyi opens in its own window,
or in the browser when this computer cannot show that window; the window title reads Ruyi Workbench and the top bar carries a **Steward | Workbench** segmented control. If
neither opens, open the local address supplied by the administrator; the default port is 8765.

**The first time, Windows may stop the double click.** "Windows protected your PC" appears because the program is not
signed. If the package came from the release page or from your administrator, click **More info**, then **Run anyway**;
in "Open File - Security Warning", click **Run**. If there is no **Run anyway**, a policy of your organisation forbids
it: ask your administrator.

### Complete first-run setup

A new install opens in the **steward view**. Choose **Start the guide** in the welcome content, or use the model-setup prompt when no model is ready. The wizard follows **Language → Engine → Provider → Steward model → Workspace → Safety → Done**; complete the steps needed for your engine.

1. **Connect a model.** Local Ollama and LM Studio need no key. A cloud or on-prem provider needs its address, model name and the appropriate credentials; test the connection after entering them. An installed Claude Code can be selected as an Agent CLI instead.
2. **Choose a workspace and permission mode.** Select the materials for this task and decide which actions should ask you first. The workspace is not an operating-system sandbox; see section 2.
3. **Send a task.** Finishing returns to the steward view, where you can describe the work directly. The workbench view also offers task cards in an empty conversation.

You can skip setup and reopen it from the **top-bar gear menu → Help → Reopen the setup guide**. Skipping does not mean the model is ready.

A new install starts in Smart auto: low-risk work runs without asking, while deleting data, installing software, pushing and
sending outbound stop for you (recognized by rules over the command text — common phrasings are covered, but it is not a
sandbox; see SECURITY.md in the repository). An upgraded install keeps the level it had. Switch to Ask me every step from the shield
button when you want Ruyi to ask before each change.

### Send your first request

Write naturally, as if assigning work to a colleague:

- Combine every Excel workbook in this folder into Summary.xlsx.
- Read this project and explain what it does in a few sentences.
- Extract the text from these scanned documents.

Press Enter to send and Shift+Enter for a newline. The conversation explains progress while the tool panel shows
the local files and actions involved.

## 2. The concepts that matter

### Workspace

The workspace identifies the materials and output location for a task. File-tool access also depends on permissions and settings: Ask me every step and Edit files without asking normally enforce configured workspace roots; Smart auto, Fully automatic and the outside-workspace setting allow broader access. Scripts, commands and Ruyi Computer Control (RCC) are not isolated to that folder. **Choosing a folder does not create a sandbox**; check the permission mode and keep your own backups for important material.

Below the input box, the folder icon marks the working folder. Press it to switch folders. Hover over a name for the full path. Press **+ Folder** and hold Ctrl to select several folders in Windows. Older dialogs add one at a time. On the start page this creates a thread first. Before the first message, if you have not chosen a working folder, the first of several selections becomes the working folder. You can also press an editable folder and choose **Make this the working folder**.

Press a name to make the folder read only, or × to remove it. Choose it again in the dialog to restore access or allow changes. The stricter permission applies where folders overlap. Removing a read-only folder also makes overlapping additional folders read only. **Read only limits file tools. Commands and connectors can still change files.** A working folder inside a read-only folder remains writable, and automatic Claude Code actions may still change nearby files. CLAUDE.md or AGENTS.md files share 16 KB in selection order, starting with the working folder. Copies and imports of the conversation omit additional folders.

### Thread

A thread is one conversation about one piece of work. The left rail, titled Tasks, groups all your threads by
state (Waiting on you / Running / Queued / Wrapped up today / Earlier); you can search threads, rename, pin and
delete them, and **New thread** starts another (in the steward view the same button reads **Start a task**). Use
separate threads for unrelated work to keep histories clear.

### One workbench, two views

Ruyi has one interface with two **views**, switched with the **Steward | Workbench** segmented control in the
middle of the top bar (shortcut ``Ctrl+` ``):

- The **steward view** is a conversation: tell it what you want, and the steward opens threads to do it, reports
  back, and keeps an eye on everything in flight.
- The **workbench view** is the three-pane layout where every step is visible: threads on the left, the
  conversation in the middle, files and changes on the right.

Both views read the **same** threads, messages, pending decisions and checkpoints. Switching moves and deletes
nothing, and the thread rail on the left is the same list in both. A new install starts in the steward view; to
start in the workbench instead, change **Settings → General → General → Default view on launch**. Section 4 says
what is in each view.

In the steward view the right column shows the thread you picked, on four pages: **Overview, Process, Artifacts,
Changes**. Process is its whole conversation, for reading. Artifacts and Changes are the same panels as in the
workbench, with preview and undo. You can write to the thread there and attach files (paper clip, pasted pictures, or
drop files on the column). What you have started to write to a thread, and its files, are the same in both views. While
the thread works, your words go into the running turn; while it waits for an answer, they are the answer; while it
waits for permission, a sentence is no yes, use the card. If the question is settled elsewhere while you are writing the
answer and another one takes its place, your words stay and say which question they were for; they are not sent to the new one.

### Permission modes

Pick the default for new threads from the **shield** in the top bar (or Settings → General → Permissions &
safety); set a single thread from the **permission chip** in its header.

| Mode | Meaning | Good for |
|---|---|---|
| Ask me every step | Asks before editing files or running commands (reads never ask). | First use and important files. |
| Edit files without asking | File edits proceed; commands and outbound actions still ask. | Trusted editing tasks. |
| Plan only | Ruyi writes a plan and does not act. | Complex work you want to review first. |
| Smart auto | Stops asking and reports back. Deleting data (including Git discarding uncommitted changes), closing programs by name, installing software, pushing, sending outbound, network access started from a command or script (curl, Invoke-WebRequest, Python or Node requests, … — plain reads count too), reading secret files in the Ruyi data folder, and spliced or encoded commands whose real intent cannot be read stop (rule-based, not a sandbox). The steward may approve some of them under its rules, but never payments, shutdowns, sending mail or reading secret files (see section 9). | Handing the work to the steward without step-by-step interruptions. |
| Fully automatic | Never asks and nothing is vetted - even floor actions such as payments, shutdown, or sending mail run straight away; only system folders stay write-protected (red warning style). | Only in an isolated environment or when you fully trust the task. Scheduled tasks never use it. |

Switching to Smart auto or Fully automatic asks you to confirm first, each with its own explanation. When unsure, use
Ask me every step. You can change the mode at any time, also while work is going on:

- It holds from the next step, for the later rounds of a task that continues by itself and for its helpers, too. In a thread
  without a mode of its own, changing the default counts as well.
- A step that has already begun is finished. To end the work at once, press Stop.
- A scheduled task with a mode of its own follows when you make the thread stricter, but not when you make it looser.
- In threads with Claude Code, Ruyi tells the running program right away. Now and then it cannot take the change;
  the thread says so, and the next turn follows the new mode.

A permission window can offer "Do not ask again for this in this thread". While that is active, a line above the
message box names the actions, with "Ask again now" beside it. Making the mode stricter, pressing Stop or reloading the page
ends it as well.

### Questions from the AI

When information is missing, Ruyi opens a question card instead of guessing. A question may accept one choice,
multiple choices, or typed text. Option descriptions explain their effects, and an Other choice can accept a
custom response when available. Submit answers becomes available only after every question is answered; use
Ctrl+Enter (or Command+Enter on macOS) as a shortcut.

Ruyi does not preselect an answer. Closing the card cancels the question. After submission, the card stays open
until delivery is confirmed, so a temporary network failure can be retried without losing the response.

### Questions from a connected service

A connected tool service (an MCP connector) may need something in the middle of its work that only you know, such as
which project or which day, or it may want you to confirm something on its web page. Since 3.3 it can ask you.

- **What you see**: a window headed "“name” asks you something". It holds either a small form, which you send with
  **Submit answers**, or a request to open a web page: the full address is shown, and the page opens only after you
  choose **Open** and submit. To refuse, press **Do not answer**.
- **Who gets the answer**: that service only. Ruyi does not write it into the conversation or the log and does not show
  it to the model. The service itself may mention it in its result, and then it does stand in the conversation. While
  privacy protection is on and your answer holds something that it usually hides, you are asked once more before it goes.
- **When it can ask**: only a service connected over the new MCP protocol (2026-07-28), only in a thread that uses a
  model provider, and only in a turn that you started yourself on the page. It cannot ask in the steward conversation,
  from a helper, or in a turn that the steward, a schedule or a background task started. Nor can it in the further
  rounds that a task takes while it is advancing automatically, even one that you started. In Claude Code
  threads that program handles connectors itself.
- **Passwords and card numbers**: a form that visibly asks for a password, key or card number is declined by Ruyi and
  not shown. That only stops thoughtless services, so do not type such things even if asked.

### Checkpoints, audit, and rollback

Ruyi separates recovery points, execution records and rollback controls. **Automatic recovery requires a supported operation and the necessary saved checkpoint.**

- **Checkpoints** save originals before supported file writes, edits and deletes. A size limit or another failure can prevent an original from being stored; rollback reports this.
- **Activity** says who started what, what was allowed or refused and what was put in or taken out; the technical entries are another view of the same page (in Simple mode: the **Record** link at the top of the **AI work** tab).
- **Changes** rolls back recoverable edits individually or by turn, reporting successful and unsuccessful restores separately.

Renames that the file tools make of files up to 5 MB can be undone per round; larger files keep the new name. Renames by a script, outbound messages, payments and arbitrary script side effects cannot all be undone. An audit entry shows what happened; it does not guarantee a recovery point.

### Privacy before sending

The following is available since 3.1. Open Local privacy protection in settings, or More → Privacy protection in the composer. Redaction and credential encryption default to off on a new install; upgrades keep existing choices.

- **Credential encryption** protects credentials such as model keys in local configuration. **Redaction before sending** replaces recognized sensitive text with tokens for the model; tools restore values only for supported purposes and fields under existing permissions. Redaction requires explicit opt-in to credential encryption. It does not encrypt all work data.
- Supported local file, text-search and session tools add no routine password or repeated confirmation. Original-value restoration into scripts, arbitrary HTTP, unadapted MCP inputs and network drives may be refused. Follow the explanation and use a supported structured local tool; repeatedly copying the same token does not grant authorization. Calls without references and redaction-off behavior retain their normal semantics. This is not script or operating-system isolation.
- The three profiles are Key protection (basic), Personal information protection (enhanced), and Confidential content protection (strict, adding explicitly marked confidential content). Technical information has a separate switch. Add confidential terms, fields or regex rules and try synthetic samples locally. Trials use the current draft without calling a cloud model; save to apply it. Detection can miss content or hide too much.
- A credential recovery package has its own password and restores supported provider, connector and related credential settings. It **does not restore chats, privacy rules or token mappings**, and is not a complete backup; for that, see section 11.
- M2-7 covers managed MCP text results, resources and bounded notifications in native turns; original-value inputs still require purpose adapters. M2-8 independent MCP passed this batch’s runtime validation: only a local connection explicitly created for a named app, limited to granted workspace file tools and safe summary resources, with no OS isolation. Direct access without issued credentials and protected CLI execution remain unsupported.
- **Pictures and videos with redaction on**: the originals do not go to a model. A picture that you attach is first drawn again on this computer, and sensitive text that is recognized in it, also inside QR codes and barcodes, is covered in black. You can look at the result and cover more by hand. This needs the Full package and a model that accepts pictures. Faces, signatures and text that was not recognized stay visible, so look at the picture before you send it. Pictures that the model reads from files itself, and at most four stills of a video at a time, are covered the same way, but without a preview.
- **Speech recognition with redaction on**: a recording goes only to a speech component on this computer that states that nothing leaves the computer. A cloud recognizer gets nothing. Components from the time of 3.1 do not state this. They have to be updated first, to a version that does. Settings → Tools & integrations → Add-on components shows what each component states; Ruyi cannot check what it does inside. The recognized text is redacted as usual before it goes to a model.
- **Encryption of all work data**, including chats, attachments and indexes, has been withdrawn and cannot be turned on any more. From 3.3 on Ruyi does not open data that was encrypted this way either: it stops at a page that explains it and changes no file. How to turn it into normal data is in "Data that 3.1 encrypted" in section 11.
- App copy buttons use a protected copy bound to its source. For content without a verifiable source, literal copying requires the host to confirm protection is currently off; aliases are never restored by this fallback. The startup-failure diagnostic-copy button always produces a safe summary. Manual text selection and Ctrl+C remain under your control.
- "Review privacy settings" and "Choose this thread’s engine" in a privacy error only open the relevant page; they do not disable protection or resend. Explicitly save recovered settings or select a native engine, then start a fresh request. If a result was withheld, check local changes or delivery status before repeating any operation.

While privacy protection is on, three things are not offered: local voice, separate project copies for helpers, and the HyperLink project page with its records of works. Each would leave more unencrypted content on this computer.

## 3. Common tasks

### Combine Excel workbooks

Ruyi joins the Excel and CSV files of a folder into one table. Columns with different names for the same thing are
brought together, amounts in thousands or ten-thousands (万元) are converted, subtotals, totals and unrelated tables are
left out, and the same slip submitted twice counts once. A source-file column shows where each row comes from.
Columns that only a few files have (such as remarks) are left out and named at the end; say so first if you want them. At the end Ruyi says how many
rows and what sums there are, what was left out and why, and where it is not sure. **Please read the points it is not sure
about**: whether two columns mean the same, or whether amounts include tax, is sometimes known only to you. Say which
columns and rules you want in the same sentence for a steadier result. Save old .xls files as .xlsx first. Example:
Combine all Excel files in D:\Reports\October and save the result as Summary.xlsx.

### Rename a group of files

State the folder and naming rule. Ruyi shows a proposed mapping first so you can spot collisions before any file is
renamed.

### Summarize PDFs or run OCR

Ruyi can extract text from PDFs and write a Markdown summary. The optional component **Scan text** reads the
printed text in scanned PDFs, scans and photos, on your own PC. On our drawn test pages it read figures far more
accurately than the recognition built into Windows; it has not been measured on real scans. Without it, pictures go through RCC, which you enable in
Settings, and scanned PDFs through a model that can see. If neither is available, Ruyi says so instead of claiming
success. Scanned PDFs met while reading or searching files in any thread can go to the component, too. Handwriting cannot be read, and tables come as lines of text, without cells. Places marked `[?]` are uncertain, and others can be wrong too:
**compare figures and names with the original**. The same goes for pictures pasted into the chat:
if the current model cannot see them, Scan text reads the words for it, or Windows if the component is not installed.
The attachment says who read them; one picture often takes several seconds, sometimes more than ten.
Choose **Vision support** under Settings → Models & Services → Model providers → Capabilities & options.
Existing services keep their settings. New services default to Automatic. Ruyi checks the model list, then the model name.
If support is unclear, Ruyi sends the picture with any text it can read. If the request fails, Ruyi may retry without the picture.
Choose Disabled to stop sending pictures to this service. Ruyi can still send text it reads from them.

### Draft a report or export a PDF

Provide your notes and ask for a report. Ruyi summarizes supplied information rather than inventing outcomes. It can
export a completed report to PDF; Chinese-capable fonts are selected automatically when available.

### Inspect or save project changes

For a Git workspace, ask what changed or ask Ruyi to save the current work with a commit message. You do not need
to remember Git commands, but you should review the proposed change summary before approving it.

### Search the web

Ruyi includes **built-in search with no API key required**; searches still need a working network. The Web search settings page lets you choose another service or disable search. Existing cached material may remain available offline; when no usable cache exists, Ruyi reports the failure.

### Find words in many files

When you ask Ruyi to find a word in the workspace, the text of Word, Excel, PowerPoint and PDF files is searched, too.
Files with links, comments, forms, attachments or macros are searched as well; what was not searched (comments,
filled-in form fields, attachments, link addresses) is listed. Files with open tracked changes or a password are not
searched and are listed. Scanned pages hold no text to search, see "Summarize PDFs or run OCR" above. On Slim this needs
Python on the computer, and for PDF also `pdfplumber`. Example: Which files in D:\Contracts mention a penalty?

## 4. Tour of the interface

Ruyi is **one workbench with two views**. The screen has a top bar, a left rail, a middle area and a right pane: the
top bar and the left rail are shared by both views, while the middle and the right change with the view.

### Top bar (shared; from the middle to the right)

- **The view control, Steward | Workbench**: click to switch views, shortcut ``Ctrl+` ``. A new install starts in
  the steward view.
- **"N running · M waiting"**: a global status pill counting running threads and items waiting for you;
  click it and the rail scrolls to the matching group. It is hidden while there are no threads.
- **The shield**: the default permission level for new threads; open it to pick one of the five levels (section 2).
  A single thread can be changed from its own permission chip without affecting others.
- **The power button, "Stop the steward"**: halts the steward's own polling and in-flight turns (threads already
  running carry on); once stopped, the same button reads "Wake the steward".
- **The gear**: Settings, Help (user manual, administrator manual, reopen the setup guide, view logs, open data folder), keyboard
  shortcuts, dark / light theme, interface (simple / expert), the capability matrix, and, below a line, "Thread actions" and the
  destructive "Clean up history".

### New look

From 4.0 on the page opens in the new look. To go back to the one before, switch off **New look** in Settings → General →
General, under Appearance; switch it on there to return. On the first day after an update a line on the page offers
**Back to the old one**, too. If you have switched it on or off yourself before, your choice stays. Conversations, drafts
and settings stay as they are. The rest of this guide describes the old look. In the new one these things stand somewhere else:

| Before | New look |
|---|---|
| **Steward / Workbench** in the top bar | Two words at the top of the left rail |
| The gear, and the four entries at the foot of the rail | **Settings** and **More** at the lower left. More holds scheduled tasks, action log, what it remembers, health and usage, the board, help and cleaning up history; the theme and Simple / Expert are in Settings |
| The shield | Below the steward's box, after "New tasks:" |
| The power button, "Stop the steward" | **Stop all** at the lower left, there only while something runs. It stops every thread that runs or waits in line, and the steward too if it is at work; write to the steward or choose **Wake the steward** and it watches again. Threads that wait for your answer are left alone |
| Groups by state in the rail | One line for each thread, and the line keeps its place. The word at its end says how it is: Waiting (for you), Running, Queued, Done, Awaiting review, Failed, Stopped |
| The three rows above the conversation: task and thread name, state, the steward's strip, working folder, permission, model, engine, context meter, Chat / Crew | One line: the name of the thread. Press it for its menu: rename, pin, the steward's eye on it, back to the steward, another one in the same task, open or change the folder, crew, export, delete. The state is the word in the left rail; the line speaks up only when the connection is lost |
| The task progress bar and the step bar above the conversation | One word beside the name of the thread, for example "Running · 1/4". Press it for the list: the milestones, with the steps under the one in work; without milestones, the steps alone. The round of going on by itself and **Stop** are in there, too. Press the word again, ×, `Esc` or anywhere else to close it. When all is done the word goes away by itself; the list stays under **Details** |
| Tool cards, folded groups and the turn record in an answer | One line above the answer, "17 steps". Press it: one row for each step, and a step that failed says why. Press a row to see what it was given and what came back. **Details** at the right has the same rows, and they open too. `Esc` closes the step first, then the list |
| The time and the model above an answer, the duration below it | One grey line under the answer: when it was finished, how long it took and which model; the service, too, when there are several. The tokens are behind the "⋯" beside it |
| "+ New thread" opens an empty thread at once | "New task" shows an empty page first. The thread is made with the first message. The folders, model, level and skills you chose and what you have not sent stay on that page while you look at other threads, and after a refresh |
| The tool panel button at the upper right, and the seven tabs of the right pane | Two words at the right, **Details** and **Results**; the pane is closed until you press one. Results holds artifacts and changes, Details the rest; **Close** shuts it |
| Model, engine, reasoning effort, context meter | The first sentence below the box, for example "DeepSeek V3, as usual". Its menu has how long it thinks and the model; **More models and engines** has all of them. Its last line says how much room is left in this thread, and **Tidy up** compacts it |
| Permission | The second sentence below the box, for example "Asks every step". Its menu says what each level asks you about; **New tasks, too…** uses it for new tasks from then on; threads without a choice of their own change with it, and you are asked first. **Follow new tasks** takes this thread back, and says which level that is now |
| The five names of the permission levels: Ask me every step, Edit files without asking, Plan only, Smart auto, Fully automatic | **Asks every step**, **Changes files freely**, **Plan first**, **Asks before risky steps**, **Never asks**; the steward's page and Settings use the same names; the steward itself still says the old ones. A thread on Claude Code says **Claude Code decides** instead of "Asks before risky steps": it judges by itself which steps it takes and does not ask you |
| Agent team, skills, attach files | The **+** at the left of the box |
| The windows for questions and permissions | Answer at the end of the conversation. Pick one answer or confirm several. You can enlarge pictures. For a series of questions, you can go back until the last answer sends them together. Type an answer when the box offers that option. Permission requests describe the action and any limits on undoing it. To allow it, click the approval button or focus it and press Space. The keys 1, 2 and Enter cannot grant permission. If you type an alternative, read the prompt before sending again. Sending again declines the step and gives your message as the reason |
| The list "Needs you" and the quiet cards at the lower right | A line above the box shows reminders and other threads that need you, failed or finished. **Answer** opens a card and keeps your draft in the box. Click the count to see the list. **N more** counts other threads waiting for you. Closing a card leaves the request unanswered. Choose **Later** to set another reminder |
| One button to send and to stop | Two: **Stop** stands left of the microphone, only while something runs; the round arrow sends. What the microphone is doing is written on the upper edge of the box |
| The main model and the default engine for new threads, under **Model assignment** | **New tasks** comes first: the one last used, or fixed to one model. **Background work** is below it: the steward and dictation fixes use it when they have no model of their own, and changing it leaves new tasks alone |
| One card for each model provider | One line each: name, address, number of models, and whether it worked or had trouble the last time it was used. Press a line for its card. A provider you add is called by the host of its address until you give it a name |
| "Workspace" | Always "folder". Two folders with one name also show the folder each of them is in |

In the new look `Esc` only closes windows; it stops no work. In a window as narrow as a phone the rail becomes the word
**Tasks** at the upper left, in one line with the name of the thread, **Results** and, while something runs, **Stop all**;
**Details** is in the menu of the name.

### Left rail: the thread list (shared)

- The number beside the title "Tasks" is the thread count; "Search threads" searches titles and bodies. The results
  come in two groups: "Contains these words" lists only threads that really contain them; "May be related" is found by
  meaning, is only a guess, may not contain the answer, and can be empty. In a very narrow window the rail shows dots
  only and you search from `Ctrl+K`: full dots belong to the first group, hollow dots to the second.
- **New thread** opens a thread (in the steward view the button reads **Start a task** and asks the steward to
  start it).
- Threads are grouped by state: **Waiting on you** (a pending permission, question, plan or proposal),
  **Running**, **Queued**, **New**, **Stopped today**, **Wrapped up today** and **Earlier**. "At most" and
  "Pause everything" control concurrency.
- At the foot are five entries: **Scheduled tasks**, **What we agreed**, **Action log**, **What it remembers**, **Health · usage**.
- **What we agreed** is the list between you and the steward: what you want, threads to leave alone, what the steward promised you and
  what is not finished yet, each with its end. Tell the steward and it is noted: a wish as your whole message, or the sentences about it when the
  message is long. A line under the answer says what was noted. Only you can change it. A thread that is to be left alone is held back by the program: the steward does not go on with
  it by itself until the day has come. You always can. To let a thread go earlier, send a message that says only that, with its full name:
  "You can go on with the monthly report". With anything else in the message the entry stays, and the answer has a button: one press does
  it. What you asked for ends only with that button or with "Take off" in the list.

### The steward view

Describe the result, inputs and acceptance criteria in one message. The steward uses conversation context to decide whether to start a task or continue one. Typing no longer triggers keyword-based target suggestions. Pick a thread manually for direct delivery, or mention its name and workspace to distinguish tasks with similar titles.

- Ask what this installation can do. The steward can check its own tools and those offered to provider threads. Execution still depends on permissions, connectivity and the target engine.
- The steward can pass selected uploads from this turn to a new thread, a quick check or a follow-up. Confirm protected images in the destination thread. Ordinary images exceeding 8,192 pixels on either side are scaled locally with their aspect ratio preserved. Originals remain unchanged. Unsupported or excessively large images produce a text notice if conversion fails.
- What you clearly ask for is done directly, for example "switch the monthly report to Smart auto", "approve that request" or "set the hourly turn limit to 60". Section 9, "What the steward does directly and what needs your click", lists what still waits for you.
- Name a task and say "keep an eye on it" or "stop watching it", and it takes effect. When watching is the steward's idea, you confirm it with a button. Stopping monitoring leaves the task intact. A checked-off task stays active while a turn, queue entry or team is live. Pending decisions take priority. A dispatch receipt confirms acceptance. Ask for results and verification separately.

If a direct delivery loses its response or the page reloads while sending, this tab recovers the text, attachments, target and receipt check. Check whether it arrived first; recovered records never resend automatically. A missing receipt, service restart or expired window does not prove non-execution. Restore the draft and inspect the target task before deciding to send separately; a newer draft is kept. If recovery storage is unavailable or full, sending stops before clearing the draft. Remove a recovery record only when you no longer need it.

After accepting a task result, click **Save as one-click task** below that answer in the Workbench. Select the result, key corrections (including later feedback), inputs for next time and acceptance criteria, then draft. Review and edit before saving; **Restore opening values** or Cancel discards unsaved edits. From the Skill Library, **Copy and edit rules** preserves the original. Fill in new materials and output paths, choose **Verify on new materials**, and check the actual artifacts against the listed criteria. Saving or a model claiming completion does not imply machine verification. Drafting requires a configured model provider; CLI engines do not yet offer equivalent drafting.

A new task group can have 2–8 ordered steps, such as “check the materials, then write a comparison.” One coordinator thread runs them; a successor starts only after its predecessor succeeds, and results are delivered together. Open the task’s Crew tab to see each step. Permissions still require individual decisions; denial blocks successors, and stopping the coordinator stops its steps. Unknown results after a service restart are never replayed automatically: check existing artifacts before explicitly resuming or retrying. This first version does not connect existing threads into an automatic chain.

The steward can answer status questions, explain a small amount of material or check a delivered artifact through its existing restricted read-only tools. Independent investigation, longer work, file edits and commands go to a lookup or task thread; a matching task continues in its original thread. It asks for missing details that affect the target, scope or outcome. Reading a document does not authorize settings changes or other actions described inside it.

The middle is the conversation with the steward (the box reads "Say something to Ruyi"): you ask for something, it
opens a thread to do it (or hands it to an existing one) and reports back; ask "how are these going?" and it
answers thread by thread. The right pane shows the thread selected in the rail: what it is waiting for, the Allow /
Deny buttons you can press right there, its permission / model / engine, a box to **talk to that thread directly**
(the message goes straight to it, not through the steward), and "Open in the workbench" and "Stop".

The steward speaks up only when it should: trouble in another thread shows a **quiet card** at the bottom right that
does not steal focus, question pop-ups never interrupt you while you are typing, and every pending decision gathers
in the "Waiting for you" tray at the bottom right. A permission request from another thread is answered there too, with
Allow, Deny or Answer, and does not cover the whole screen. If a command is too long to show, open the details first.

### The workbench view

| Area | What is there |
|---|---|
| Thread header | The thread name and state, the **workspace folder** button (click it to change folder), the "Let the steward watch" toggle and a way back to the steward, this thread's own **permission / model / engine** chips (affecting only this thread), the **context meter** (used / limit; click it to see usage, set the limit, or **Compact now**), and the connection status |
| Middle | **Conversation** and **Crew** (the live multi-agent canvas) tabs; under each answer: the turn record (tool calls), the turn's file changes (undoable) and the turn's usage |
| Composer | See the next paragraph; while a turn runs you can steer it or stop it |
| Right pane | Below |

The tabs on the right (all seven of Expert mode):

- **Files**: the workspace tree. Click a text file to preview it; ask Ruyi in chat when you need to search content or
  read a specific path.
- **Artifacts**: the files generated in this thread, grouped by turn, which you can preview and open. The easiest
  place to collect the result of a job. "HyperLink project" on this tab holds motion, voice-overs, transcripts and
  generated media, see section 10.
- **Changes**: reversible file edits grouped by turn; undo one at a time or roll back a whole turn.
- **Memory**: workbench memory (section 6).
- **Workflows**: run summaries, pending approvals and issues. Expand details for member tasks, logs and handled items, or launch a template. The **Crew** tab in the middle shows the collaboration canvas.
- **Usage**: tokens for today, this week, this month or all time (section 6).
- **Activity**: what was done, line by line; switch to the technical entries for a filterable timeline and click a row for the full record.

A new installation starts in Simple mode (switch in the gear menu). There the right pane has five tabs: **Usage** and **Activity** are not among them, and the **Workflows** tab is called **AI work**. Open the two pages with the small links at the top of that tab, **Usage** and **Record**.

Simple mode emphasizes files, artifacts, changes, and progress with plain-language labels. Expert mode shows fuller
status and details in the conversation and the right pane; the settings are the same in both modes. In both, low-level terminal, desktop, MCP, search, and read operations remain model tools
governed by permissions rather than manual runners. Connector management lives in Settings → Tools &
integrations → Integrations and MCP; diagnostics and raw logs live in Settings → System → Diagnostics, and data,
storage use, clean-up and performance in Settings → System → Storage & data.

The right tool panel can be closed and reopened; its category tabs remain at the top while long content scrolls. Optional components such as local speech recognition, long recordings to text and text from scans are installed with the Ruyi component manager: download it from the [ruyi-toolbox releases](https://github.com/wangzhe04/ruyi-toolbox/releases), extract the whole archive, double-click `组件管理器.cmd`, then reopen Ruyi. **Settings → Tools & integrations → Add-on components** shows what is installed and turns components off.

### Turns started elsewhere

Since 3.3 you can watch turns that you did not just send: those of the steward, of a schedule, of another window, and
your own from before a page reload.

- **Where**: open the thread in the workbench view and the answer appears word by word, with tool cards, questions and
  permission requests as usual. The right column of the steward view shows what it is saying and which tool it is using.
- **What you can do**: stop it, or add a sentence to the running turn. Watching changes nothing in the turn.
- **Limits**: a browser opens only a few connections at a time. When several Ruyi windows use them up, or the connection
  is not there quickly, the content is refreshed every so often, as before. In a very long turn that you open late, the
  earliest part of the process may be missing. The steward's own conversation is not covered.

### Composer

The composer supports attachments, task cards, slash commands, and ordinary natural-language requests, and it
exists in both views (with a microphone beside Send; until speech recognition is configured it is a grey "set up" button).
Each thread keeps the text and files you have not sent; they do not follow you to another thread. Text survives a reload, attached files do not. **Ctrl+K** jumps quickly: threads
that wait for you come first, then recent ones, and typing a few letters searches the names (and folders) of all
threads, the actions and the settings pages. A model that you choose here is for the thread you look at, and Ruyi says so; the
button behind that sentence makes it the one for new tasks, too. To find what was said in a thread, choose the last row, "Search “…” inside
all threads", or use the search box on the left (it reads the texts from two characters on).
Switch between simple and expert mode from the gear menu, under "Interface" (also under Settings → General →
General).

### Making Ruyi stop while it uses your mouse and keyboard

- While Ruyi uses the mouse and keyboard, a small line at the top of the screen says so and names the key that stops it. As shipped this is **Ctrl + Alt + Esc**. It works in every program; you need not switch back to Ruyi first.
- When you press it, Ruyi stops at once, releases the keys and mouse buttons it holds, puts the text of your clipboard back and drops the remaining steps. Every thread, helper and scheduled task that used the desktop stops; the others go on. The thread says "You pressed the stop key".
- After that Ruyi does not touch the desktop again by itself, not from another thread either. A line at the top of Ruyi's page stays until you click "Let it go on". If you want the stopped work continued, tell Ruyi. A scheduled task that was stopped this way, or that needs the desktop meanwhile, is recorded as needing you, not as done. Before you run it again, open the thread and see how far it got.
- Under Settings → General → Permissions & safety → Stop key you can choose Ctrl + Alt + Backspace or Pause instead, or no key at all. If another program owns the chosen key, Ruyi takes another one and tells you.
- The same place has "Let go when I use the mouse or keyboard", off as shipped. Switched on, Ruyi lets go and waits as soon as you move the mouse or press a key while it is acting. The thread does not end; Ruyi says what is left to do. It acts again only after you click "Let it go on" and tell it to.
- 20 seconds after Ruyi's last action the key belongs to your other programs again. Ruyi knows this one combination only; it neither sees nor stores any other key you press.
- What has left already cannot be taken back, for example a "Send" that was just clicked.
- RCC has to be updated together with this version of Ruyi; an older component has no stop key.

### You do your work, Ruyi does its own: hand over first

Switch on "Use windows, mouse and keyboard only when I hand them over" under Settings → General → Permissions & safety → Stop key. As shipped it is off, and everything is as before.

- **Whose a window is**: the one in front of you is yours, and so are those you used in the last minutes. What Ruyi opens is Ruyi's until you use it. When Ruyi needs one of yours, a line at the top of the page asks. Click "Hand over", then tell Ruyi to go on.
- **What you say aloud**: with talking to Ruyi switched on, work that you asked for by voice follows these rules until it is done, without the switch above. Typed and scheduled work does not, unless something you asked for aloud is still running. Saying yes hands nothing over, only the press does. To stop the questions, switch off "Ask before it touches your windows" in the voice settings.
- **Mouse and keyboard**: Ruyi asks for them, too. Once it has them, a key or a click of yours stops it at once, and it goes on only after you click "Let it go on". Typing in Ruyi's own window does not count. When the turn is over they are yours again, and the pointer and the windows are back where they were.
- **Taking back**: click or type in the window you handed over, or click "Take back".
- **A second screen**: Ruyi asks once whether you want to lend it. It then looks at that one only, works there, and puts what it opens there. When you unplug or move it, Ruyi stops and says so; it does not go on on your screen.
- **While a game or a test run has locked the mouse**, Ruyi touches neither mouse nor keyboard and shows no windows.
- **I am presenting**: switch it on while others can see your screen. Ruyi shows no windows, makes no sound and touches nothing on your screen.

## 5. Settings

Steward setting receipts show actual values, scope and effective timing in chat and the activity ledger. Simple settings that require no confirmation offer guarded undo: later changes to the same value block the old undo. If a response is unconfirmed, check current settings before submitting again. Other settings can be reviewed and changed in Settings.

Choose a model in the task’s top menu for this task only. It applies from the next turn, preserves current execution and does not change new-task defaults, including the last-used route. Use the separate **Make this the default for new tasks** action to change future defaults. Waiting limits apply to waits created with fresh configuration; existing waits keep their timers and current turns may retain old configuration. Global default permissions also affect existing tasks without an override. The proactive notification cap has no separate error exemption.

Open the **gear** at the top right of the top bar and choose Settings. The left side has five groups: **General**
(General / Permissions & safety / Usage & limits), **Steward**, **Models & Services** (Model assignment / Model
providers / Speech recognition / Agent CLI / Agent roles), **Tools & integrations** (Web search / Integrations and
MCP / Add-on components / Skills & templates / Migration center) and **System** (Diagnostics / Storage & data /
Advanced / Update Center). The "?" on each page opens the matching section of this guide.

**Claude Code** stays available if you already use it in Ruyi. To start using it, open Models & Services → Model assignment
and turn on "Use Claude Code on this computer". Sign in with a Claude subscription to use it without an API key.
If Ruyi cannot find the program, enter its path on the "Agent CLI" page.
Turning the switch off hides Claude Code for new threads. Threads already using it keep it.
If Ruyi lists roles, settings or connectors below the switch, "Take them out" removes those entries from Claude Code.
Ruyi saves a copy of the role files in its data folder first.

For everything else configure an OpenAI-compatible provider (Models & Services → Model providers: press "+ Add Provider" and pick a starting point from the
drop-down beside it: local Ollama, local LM Studio, or the one "custom" entry (OpenAI-compatible / self-hosted). A cloud
API and an Anthropic-compatible gateway both use "custom": enter the base URL and key the service gave you. The
protocol drop-down sits right under the Base URL and **follows the address automatically**: `api.anthropic.com`, an
address whose path ends in `/anthropic` (or `/anthropic/vN`) or in `/messages` means Anthropic Messages; one ending in
`/chat/completions` means Chat Completions; one ending in `/responses` means the Responses API. Once you pick a protocol
by hand the address stops changing it, and when the address box loses focus a pasted `/v1/messages`,
`/chat/completions` or `/responses` suffix is stripped. For an Anthropic-compatible gateway, for example, add a
"custom" card and paste `https://api.example.com/anthropic`; the protocol switches by itself. "Test connection" reads the
model list and then really sends one very small request with the model you entered. If the protocol is wrong, it names the
one that works. If the endpoint has no model list and you entered no model, it asks for one. Finally press "Save providers"); one configured
engine is enough to start. Ruyi ships **no vendor presets**. Once configured, choose it from the engine chip in a
thread's header, or decide who uses which model under Models & Services → Model assignment. Provider keys are
stored locally and masked in UI responses.

**You can change the provider or protocol in the middle of a thread** and change back at any time; the earlier content
stays. A running turn finishes with its model, the next turn uses the new one. Google's OpenAI-compatible address can be
entered as it is. This was tested for real with DeepSeek; Google, OpenAI, Mistral and Kimi were tested only with simulated
services.

Choose **Task decisions** in the Steward header to review pending items by task group. Expand an item to see its source and effects, then allow or deny that call, decide on its plan, or send its answers. Identical questions remain separate. Failed refreshes preserve answer drafts and disable decisions until a successful read.

Each item has its own receipt. Use **Check receipt** for an unconfirmed outcome; refreshing during submission reads the source record without resending. Items answered elsewhere and stale versions cannot be approved again. Closing the list makes no decision. Open the source task when full details are unavailable. The list shows up to 500 items; refresh recovery relies on this browser’s short-lived receipt cache.

On a delivery card, choose **Open files**, then a file name. Same-named files include their paths. Text, images and HTML use the safe preview; PDF and Office documents open through your configured local application. **View checks** distinguishes machine verification, human confirmation, model claims and unfinished work. Changed files and later turns make old checks historical.

Choose **Request changes** to select the source task and turn, enter the change, then send. Existing drafts, attachments and targets are protected. If the source or files change before sending, delivery is rejected and your words remain available; refresh the card and prepare a new revision. Older records without snapshots say evidence was not recorded. **Refresh file status** checks the files; it does not rerun acceptance tests.

In the Steward composer, select an existing task and attach materials to continue it. Idle tasks receive the words and files together. Running, queued or waiting tasks reject the whole delivery and keep the original materials and target for retry. Upload expired files again. Task candidates use a bounded text index; no match does not mean the work never happened.

The Web search page (Settings → Tools & integrations) defaults to built-in search without a key. You can choose SearXNG, Bing, Brave, Tavily, Bocha, DeepSeek, or a custom endpoint and enter the address or key it requires. For DeepSeek, enter a DeepSeek API key and leave Base URL empty for the official service. Tasks and the Steward share its Search / Fetch APIs; fetched Markdown supports paging. Disabling search leaves local file tools available; it does not disable a configured remote model or other network tools.

On the General page (Settings → General → General), choose the Simple or Expert interface, detailed or concise response style,
language (Follow system, Simplified Chinese, or English), and the **Default view on launch**: whether the next start
lands in the **Steward (default)** or the **Workbench**. That is only a local interface preference: it migrates and
rewrites no thread data, you can switch back at any time, and the top-bar control always works too. While the
steward master switch is off, only the workbench view is available.

### Threads that Kimi Code used to answer

Ruyi no longer starts the Kimi Code program on your computer. Those threads are all there: the content, the tools that were
used, the plan, the changed files, undo and export are as before, marked as answered by Kimi Code. Open one and press
"Choose a model" above the input box to go on. With a service of a model provider, what was said so far comes along; with
Claude Code only the latest part does (about 24,000 characters at most). To keep using Kimi models, enter their key under
Model providers. A scheduled task that points at such a thread is paused; switch it on again after choosing a model, or, if
it runs once and its time has passed, press "Run now" or set a new time. Importing connectors, skills and global
instructions from Kimi Code stays in the Migration center.

### Notify me when I am needed

To be alerted while away, explicitly enable **Settings → General → General → Notify me when I am needed**. It is off
by default and stores only a local preference. The browser asks for system-notification permission on that click.
Quiet hours default to 22:00–08:00 and can be changed; they apply only once local notifications are switched on (with notifications off, quiet cards appear as usual).

A notification is sent in two situations only:

- In the **workbench view**, when you are sitting on a different thread and a quiet card appears at the bottom
  right, a system notification goes out with it.
- In the **steward view**, when the steward leaves a permission request for you or has something to call you about,
  and only while the window is not in the foreground (minimised or unfocused).

Each event notifies once and a notification is not withdrawn afterwards. Items that arrive during quiet hours, or
while permission is denied, are not replayed later, and restarting the workbench does not emit a backlog. The desktop
shell uses a tray balloon.

### The Steward tab

**Settings → Steward.** The steward is a conversational view (section 4): you say one sentence and it dispatches the
work to threads and reports back. **It is on from the factory** (a new install lands in the steward view). The page
has these groups from top to bottom:

- **Steward switch**: "Turn the steward on", "Switch to the steward view" and "Stop the steward". Turning the switch
  off stops the steward at once and leaves no background activity; if you are in the steward view at that moment you
  are returned to the workbench view straight away. "Stop the steward" only halts its own polling and in-flight
  turns; threads already running carry on under their own permission.
- **Steward persona**: a name and a tone preference. It changes only how the steward speaks, never permissions or
  discipline.
- **Steward's rights** (4.0, new look): one table with three levels, Careful, As now and Free hand. As now is the
  default. Each cell says what the steward does at that level, and below it stands what always needs your yes. See
  section 9, "Three levels of the steward's rights".
- **What the steward may do on its own** (in the new look under "Adjust one by one"): retry once after a failure, resume after a restart, hand off within a
  task, open a new thread when needed, keep an unfinished thread going on its own, answer a thread's question for you
  while you are away, decide where a due scheduled task runs, and approve a permanently exempt action under its rules (the
  last three: section 9). This list covers what the steward does on its own initiative; anything left unticked is only
  suggested. What you clearly ask for in your message is not limited by it. Since RC14, answering for you and arranging
  scheduled tasks are on by default.
- **Pace & context**: how often to check the inbox, the idle time that starts a new visit, how long to keep the
  steward conversation, the steward's context budget and the compaction trigger. **"Name each thread
  automatically" is in this group too**: for each new thread it spends one small call to produce a short name and a
  one-line gist instead of using your whole message as the title; your own words are never rewritten (hover to see
  them in full).
- **Task index**: how many recent threads the rail keeps (10 to 200); threads outside that window can still be
  found by search.
- **Scheduled tasks**: see section 9.
- **What the steward remembers about you**: the preferences and habits it noted. Every entry can be edited, vetoed or
  restored, and the whole set can be exported or cleared. They enter only the steward's own prompt, never ordinary
  threads.
- **Action log**: the record of everything the steward did for you: what, on which thread, when, and whether it can be
  undone.

The model the steward uses (blank follows the main model, but the steward cannot run when the main model runs on a
command-line engine, and the page says which setting to change) is chosen under Settings → Models & Services →
Model assignment, and in the new look also with the model name after "Steward:" below his box; its hourly turn cap and how many threads may run at once are under Settings →
General → Usage & limits; and the default permission level for new threads is under Settings → General →
Permissions & safety (the top-bar shield is the same setting). **Switching to Smart auto or Fully automatic always
asks you to confirm again** (each with its own explanation); Settings, the top-bar shield and a thread header's
permission chip go through the same gate. A single thread can be changed from its own chip, which
affects only that thread.

Keyboard: in the steward view **Esc closes one layer at a time**: the topmost layer first (menu, candidate list,
evidence pop-over), and the thread drawer on the right only once they are all closed.

## 6. Skills, memories, usage, and workflows

**Enable for chat** sends the selected guides to the current model as reference material. The model can combine relevant guidance across skills. If your task requires a particular order, say so in the message.

Short guides fit first. Longer guides may appear as excerpts (`PARTIAL`). The model can read missing details, scripts and supporting files as needed. File writes still follow the usual permissions and can proceed without reading every guide. Check custom skills for private material before sharing them with a provider.

**Keep resident** makes a skill available across chats through a short index. The model can open the guide when relevant. If both switches are on, **Enable for chat** takes precedence.

Built-in commands insert the same editable full task template in both engines (in Claude Code they exist only as
`/offline-toolkit:name`, once the installer has added the plugin); your own commands in `~/.claude/commands` insert
`/name` under the Claude Code engine and the CLI expands them. Playbook forms can also reveal their complete execution
guide before run.

### Browser and tool settings through conversation

Opening a URL now defaults to a new tab/window in your system browser and existing signed-in session. The current
Ruyi Workbench tab is protected: browser tools do not navigate, reuse, or close it. Chrome for Testing is used only
when you explicitly select "Bundled Chrome for Testing (isolated testing)" under **Settings → Tools & integrations → Integrations and MCP → Browser target**.
Use CDP mode to reuse an already attached browser when element-level DOM automation is required.

If a hardware-accelerated page exposes only browser chrome through UI Automation, the AI switches to CDP/DOM,
OCR, or screenshot coordinates. A purely Direct3D-drawn application has no semantic buttons unless the app itself
implements an accessibility provider, so pixel capture and recognition are the available fallback there.

You can also ask the AI to retarget the browser or add, disable, or remove an MCP connector. It first shows the
sanitized current state and proposed difference, then waits for an execution-level permission confirmation before
saving. Secret environment values are never returned in the inventory.

### Tool servers of the new MCP kind

MCP is the common way for other programs to offer tools to an AI. Version 2026-07-28 changed how a connection is made
(there is no handshake any more), and since 3.3 a server that speaks only this new way can be connected, too.

- **Where and how**: as before, add it under **Settings → Tools & integrations → Integrations and MCP**, or ask the AI in
  chat to add it. There is no version to choose: Ruyi connects the old way first and asks the new way only if that is
  refused. Connectors that worked before work as before.
- **Limits**: an old-style SSE address is only connected the old way. The new way was tried only against the official
  example server. A server that speaks only a newer version does not connect, and the reason names both versions.
  Whether it works in Claude Code threads depends on that program.
- Such a server can ask you something in the middle of its work: see "Questions from a connected service" in section 2.

Workbench memory stores personal practices or project conventions after a draft-and-confirm step. Project memories
are retrieved by relevance with global memories by default; a session can pin a selection or disable memory. Active reads respect that selection, exclusions, project scope and expiry. Keep repository-wide shared rules in
CLAUDE.md and personal habits in workbench memory.

The **Memory** page on the right starts with the current project: its name, how many memories it has and which folders share them. Under **Project actions** you can rename the project, put it together with another one, separate the current folder, or delete all memories of the project (you are first told which project and how many; they cannot be brought back). The other projects are in the closed list **Other projects** at the bottom. You can move their memories to the current project, even if their folder is gone.

**For one conversation.** “Memory 3” under the title (in the new look: below the message box) says how many memories go along with your
next message for sure. Press it to open “What this conversation remembers” at the top of the Memory page: each one says whether you added it, or the steward gave it and why.
“Add one” gives it another. × takes one away from this conversation only; the steward cannot add it again, and “Give it back” undoes it.
Switching memory off for the whole conversation and on again does not bring back what you took away one by one.
You can also ask the steward (“let that conversation remember to use thousands”), and it gives a conversation it opens what that work needs.
With a message to a conversation that is there already, it passes on only what you asked it to remember this time.
What it knows about you can be given the same way, as that one sentence. It cannot give memories of another project or anything that looks
like a password, and after it has read a web page in the same turn it only offers a button, which shows each sentence before anything is given.

Memory is reference material; the current request takes precedence. Superseded entries are marked as historical. If selection or memory changes during an ordinary provider turn, later requests discard the old summary snapshot and use active reads within the current scope or the next turn's preflight. This never saves a new memory automatically. Already sent requests and historical tool results remain intact.

The Usage tab in the right pane (in Simple mode: the **Usage** link at the top of the **AI work** tab) groups tokens and turns by engine, provider, thread, and day, sub-agent and
compaction usage and cache-hit tokens included. It names no amounts of money: providers set the prices, and Ruyi neither
estimates what you spent nor warns or stops you because of it. Prices, budgets and daily spending caps from an older
version are no longer used.

### Several helpers at once

Ruyi can split a job among several helpers (sub-agents) that work at the same time. The card shows what each helper is doing and how many are finished.

- **Separate folders.** When several helpers run commands in the same Git project, each works in its own copy and they do not wait for each other. The copy contains your uncommitted changes. When a helper finishes, its work is merged into the project, and you can undo it like any other change.
- **When in doubt, it stops.** If both sides changed the same place, or merging would lose your uncommitted work, nothing is written there and the card names the files. You can merge into the project, open the folder or discard the changes. Unmerged folders are kept for 7 days.
- **Test once more after merging.** Each helper has tested only its own copy.
- **Some projects get no copies**, for example folders without Git, very large projects, and Unreal or Unity projects. Helpers then run commands in turn in the original folder, and the card says why.
- **Programs that exist only once are used in turns.** An editor, a phone or a test database is used by one helper at a time, and waiting costs no tokens. Common ones are recognized automatically. If Ruyi gets it wrong, change "One agent at a time" in the connector list under Settings → Tools & integrations → Integrations and MCP.

To turn copies off, switch off "Separate folders for helpers" under Settings → General → Usage & limits. See [agent coordination](../../../docs/agent-coordination_EN.md) for more.

### Workflows: steering a member and approving tasks

In a multi-agent workflow, the middle **Crew** tab shows members and dependencies, while **Workflows** in the right panel shows run summaries. Select a member for details or use the run selector to inspect earlier runs. Open a running member to send a directed instruction; the interface states when it can be delivered. A proposed task card identifies the proposed work and its budget; choose Approve or Decline.

Crew and Workflows distinguish run faults from failed reads. Persistence failures, idle aborts and resource waits can appear together. If a refresh fails, the last result stays visible with a warning; unavailable details are not presented as an empty crew. A successful refresh clears the read warning. An older snapshot does not establish that the task is now complete.

Steward stop controls distinguish an accepted request, nothing running, a rejection and an unconfirmed result. Check the task state when the result is unconfirmed; the interface does not automatically resend the request. Feedback beside a button refers to the latest stop request and does not establish that a later turn has also stopped.

Stop actions and Steward rewinds bind to the execution you saw. If another turn starts during confirmation, or the server restarts, the old action is rejected; check the task again before acting. "Rewind the whole thread" checks for intervening executions even if the thread was idle when confirmation opened. A Steward rewind first stops an active task and waits for it to settle; a timeout prevents rollback. Older undo records without reliable execution identity no longer offer an undo that could affect a newer task. Per-message rewind in Workbench retains its existing behavior.

Steward lists and details show persistence failures, idle aborts and resource waits. Failed task, decision or acceptance reads retain the previous content with a warning instead of showing an empty or completed task. A server restart triggers fresh reads automatically; a restored connection alone does not establish that the content has refreshed successfully.

## 7. FAQ

**No engine is ready.** Add a model provider in Settings (section 5), or, with a Claude subscription and no key, use the Claude Code of this computer; the connection status in the thread header turns green once one works.

**Why am I seeing a permission prompt?** Ruyi is asking before a sensitive action. Review the action, scope, and
reversibility, then approve or reject it. If you ignore it, it **waits without a time limit by default** (the prompt folds
into the small tray at the bottom right); if you or an administrator set a limit under Settings → General →
Permissions & safety, a permission request is rejected at the deadline (Ruyi never approves for you), and an
unattended scheduled-task prompt is rejected after 30 minutes (configurable).

**How do I undo a change?** Open the Changes tab in the right pane to undo one edit or a whole turn, and the
Activity tab to see what Ruyi did; each answer also carries a turn-changes card. Operations without a usable
before-snapshot are explicitly marked as not automatically reversible and are never counted as undone.

**Does Ruyi work offline?** Yes, with an available model: a local model or a reachable intranet model can work without public internet, while a model endpoint that needs public internet cannot answer. File tools, scripts, RCC, Office work, PDF export and OCR can run locally; individual tasks that access remote services still need a network. Web search reports offline failures, and existing cached material may remain available.

**A turn failed and an error card appeared.** The card states the reason and the next step, for example a wrong key, used-up
credit, an unknown model or too many requests. Waiting does not help when the credit is used up: top it up at the provider
or choose another one. Expand "Original message" to see the exact text.
In the new look, when the credit is used up, the key is refused, the model is unknown or the service cannot be reached, the
first button is "Try another model": choose one, and the same message goes to it with its files. The same failure again stays
one card, which says "Tried 2 times".

**The conversation is long.** Open the context meter in the thread header and use Compact now. Manual compaction runs in
the same order as automatic compaction: it saves a snapshot, then folds old tool results (free, and the originals stay
recoverable); if that is enough it stops there, and only if it is not does it summarise earlier context. A summary is
followed by an index of the tool calls already made, and the AI can fetch the originals by that index with
`observation_recall`, so the chat carries on. To compact earlier and save money, enter a number for "Auto-compact at this
many tokens" under Settings → General → Usage & limits. 0, the default, leaves it off. A smaller number makes each message
cheaper, but early details are lost more easily.

**The AI handed work to background agents and then went quiet.** By default, when background agents, commands or component jobs (motion, voice) finish the
workbench starts a turn by itself and hands the results to the AI, so you do not have to say anything (each delivered result wakes
the conversation once; wake-ups caused only by background commands or component jobs stop after 5 in a row, those by background agents have no fixed number, and your next message resets the count; stopped, cancelled or
restart-interrupted agents and the steward conversation never wake it; neither do runs you started yourself from the Agent workflows panel, nor anything after you pressed Stop or rewound the conversation - those results wait for your next message). If you turned off "Wake the conversation when background tasks finish" under Settings →
General → Usage & limits → Concurrency, the results arrive with your next message instead.

## 8. Local models (Ollama / LM Studio)

Ruyi can talk to a model running on your own computer. This route needs **no API key and no internet access**.

### Three steps

1. Install Ollama or LM Studio on this computer and leave its local server running.
2. In Ruyi, open step 3 of the welcome wizard (gear menu → Help → Reopen the setup guide brings it back any time) and pick the
   **Ollama (local models, no key needed)** or **LM Studio (local models, no key needed)** preset card.
3. Leave the API key blank and press Test connection. Ruyi asks the local server which models it has and fills
   the model list under Advanced; choose one, press Save and continue, and Ruyi switches to it (the engine and model chips in the thread header show it).

Settings → Models & Services → Model providers behaves the same way: neither preset requires a key, and the key field says so.

### Test connection says it cannot connect

Almost always the local server is not running right now. Start Ollama or LM Studio (LM Studio also needs its
built-in local server enabled), then press Test connection again.

The default addresses are `http://127.0.0.1:11434/v1` (Ollama) and `http://127.0.0.1:1234/v1` (LM Studio). If you
changed the port, edit the address under Advanced.

### Is it worth it

Local models cost nothing, never leave the machine, and work offline, which suits tidying files, rewriting text,
and translation. They are usually weaker than hosted models on long multi-step work, coding, and long-document
analysis. Configuring both and switching with the engine and model chips in the thread header is the least painful setup.

---

## 9. Voice input, scheduled tasks, service entry, and steward delegation

These arrived step by step since 2.8.0. Each part is written the same way: **how to do it, what you will see, and what to do
when it does not work.**

### Voice input: speak instead of typing

**Configure it once.** Open **Settings → Models & Services → Speech recognition**: pick a level under "Voice input"
(Light / Standard / Heavy need the matching ruyi-toolbox speech add-on installed first), or open "Pick each part
yourself (advanced)" and choose a **provider** and a **model** under "Full-clip recognition (attachments · sentence
re-listen)". If the model you want is not listed, use "Add a speech recognition model" below it: choose the provider,
type the model name, pick the **interface type** and press "Add and enable" (it is also selected as the full-clip
model). Once saved, the page confirms that speech recognition is on; choosing **Off** turns it back off. Until it is
configured, the microphone in the composer is a grey "set up" button, and pressing it takes you straight to this page.

> **The prerequisite, stated plainly.** Transcription endpoints come in two dialects. Ruyi speaks both, but
> **you have to tell it which one this provider speaks**. The default is the OpenAI-shaped
> `/audio/transcriptions`; of the four ASR models tested on the developer's own machine — MiMo, two on Bailian,
> and Hunyuan — **not one offers it; all four returned 404**, because they expose ASR through the chat endpoint
> instead. So **record one short take right after you configure it**. If it fails, you did not configure it
> wrong — the interface type is most likely set wrong. Ask your administrator to go to Settings → Models & Services
> → Model providers → expand that provider's "Capabilities & options" → set "Speech-to-text interface" to
> **Chat-based (Alibaba Bailian, Xiaomi MiMo and similar)**, or add the model again under "Add a speech recognition
> model" on the Speech recognition page with the right interface type, then try again. MiMo and Bailian work over the chat-based interface on the developer's machine; the Hunyuan
> one was never verified on either.

**Using it.** Once configured, the microphone next to the send button in the composer of **both the Workbench
lens and the Steward lens** is the record switch (before that it is a grey "set up" button that opens the page
above; if the browser itself cannot record, the button is not shown at all).

- Click once to start; the button counts up (`0:01`). At every pause the sentence you just said is turned into text
  and put into the composer while the microphone keeps recording; with a live recognition component the text appears as
  you speak and each finished sentence is corrected once more. Click again to finish.
- The text is **inserted at the caret** (replacing a selection you had when you started). It is **never sent
  automatically** — read it, edit it, then press send yourself.
- Press **Esc** while recording to cancel: recording stops and what is not text yet is dropped. **Sentences already in
  the composer stay there**; delete them yourself if you do not want them.
- **Three minutes per take.** Recording ends itself at the limit and transcribes what it has.
- Keyboard-only use works the same: Tab to the microphone, Space or Enter to start, press again to finish. Each
  step is announced for screen readers (recording, turning speech into text, added to the input box, cancelled,
  failed).

**What failure looks like.** Every one of these is only a message; nothing already in the composer is removed.

| Message | What it means and what to do |
|---|---|
| Microphone permission was not granted | The browser or the operating system blocked the microphone. Allow this page in the browser's site permissions. |
| No microphone was found | This machine has no recording device, or another program holds it exclusively. |
| Speech recognition is not set up yet | No provider and model pair is selected, or that provider was deleted. Choose them again in Settings. |
| This recording is too long to transcribe | Over the 25 MB transcription limit; you will not normally reach it inside three minutes. |
| The speech-to-text service returned an error | Most likely a wrong model name or an outage at the provider. Check the model name and try again later. |
| This provider does not accept the current speech interface type | The prerequisite above: under Settings → Models & Services → Speech recognition, add the model again and choose the other interface type. |
| The speech-to-text provider rejected the API key | The key is wrong, or this account has no access to the speech model. Check the key under Settings → Models & Services → Model providers. |
| Transcription did not succeed | Usually a passing problem of the network or the service. Try again later. |
| No words were recognized | The transcript came back empty. Try a quieter room, closer to the microphone, and say it again. |

**Two known limits.** First, microphone permission inside the desktop shell (the WebView2 host) **has not been
verified**: the button is still drawn, and if pressing it lands on "Microphone permission was not granted", open
Ruyi in a browser instead. Second, the only recording format is webm/opus, and a browser that does not support it
shows no microphone at all — there is no fallback path.

**Also**: you can **attach a recording as a file**. Ruyi transcribes it best-effort and hands the text to the
model with the file. A failed transcription never blocks the upload, and the original file stays downloadable.

**Names and jargon keep coming out wrong? Use the voice vocabulary.** Settings → Models & Services → Speech recognition, the last card: one term per line for words you say often that keep getting misrecognized (names, projects, jargon), optionally followed by how they tend to be misheard, e.g. `Kubernetes = 酷伯奈提斯`; then click "Save vocabulary". These are **hints, never blind replacements**: live recognition uses them as hotwords, and the end-of-sentence re-listening (local Qwen3-ASR or a Whisper-style cloud endpoint) and LLM correction switch to a term only when both the sound and the context fit. A built-in list of 472 common Chinese/English terms (tech, office, AI, game engines) is on by default and is only hinted when a sentence looks like a mishearing of one; you can turn it off. Conversational cloud recognizers (e.g. MiMo) don't get the list yet.

**It remembers what you fix.** After dictating, the words you correct by hand before sending (say, `张伟` → `张玮`, or `刀客` → `Docker`) are checked when you send: if the change sounds alike and looks like a name or a term that was misheard, it goes into this vocabulary so recognition leans that way next time. A term is learned after you make the same fix twice (once is enough for terms on the built-in list or words you have typed yourself); if LLM correction is configured, that model is also asked to double-check, and when it agrees the term is learned at once, with names learned in full. A short notice ("Learned: 刀客 → Docker") tells you when a new word is learned. English proper nouns you type yourself without dictating (such as `useState` or `GitHub Actions`) are collected too once they show up in three messages. Learned words appear in the vocabulary text box; delete one and it will never be learned again, and one you keep changing back is retired on its own after two reversals. To stop learning, untick "Learn from my edits" on the card. It all stays on this machine: the edited text never goes into the logs, and only when LLM double-checking is configured are the edited sentences sent to that model.

### Talk to Ruyi

Only in the new look, and off as shipped. Switch it on in Settings → All options → Speech recognition → "Talk to Ruyi".

- **Hold the microphone and speak.** Letting go sends your words. The edge of the box says who gets them; click that name to change it. Speech recognition on this computer is used if there is one, otherwise the service you chose in Settings.
- **Go on listening**: click the microphone and choose "Go on listening". Just speak. After half a second of silence the words turn pale, after a full second they are sent. Click the microphone again to stop listening.
- **When to say its name**: with another program in front, or after two minutes without mouse or keyboard, say "如意" (Ruyi) first; right after that you can go on without it. If it is often misheard, choose a longer one under "Its name".
- **What is said without the name** goes to your model, with the names of your threads and what was last said there, to find out whom it was meant for. If it sounds meant for another thread, Ruyi names it and waits three seconds. If you do not want that, choose "Is not taken".
- **While it reads a result aloud**, it stops as soon as you speak. Say "stop" and it is silent and lets go of mouse and keyboard until you click "Let it go on". Other work goes on; to end the work, press Stop. "Read on" goes back to what was interrupted.
- **Saying "yes" or "delete it" allows nothing.** It takes you to the card, and you click. Saying "no" counts.
- **Work you asked for aloud** asks once before it touches a window of yours.

Going on listening uses only the speech recognition of this computer, and no sound is kept. Without such a component, or with one that does not state that nothing leaves this computer, you can only hold the microphone and speak. Install or update it once with the [component manager](https://github.com/wangzhe04/ruyi-toolbox/releases).

**A service that answers at once** can be Qwen or Doubao; none is used as shipped. When it is on, the sound of what it hears goes to that service, which charges by use. It only replies and passes things on; Ruyi does the work.

**If it does not work**: when the edge says that speech recognition does not answer, click the microphone again. Words that were not sent stay in the box. Nobody has used this for long with a real microphone yet; if something differs from this page, please tell us.

### Read an answer aloud

In the **Workbench view**, point at an answer and choose **Read aloud** at its top right. **Stop reading** stops at once.
Opening another thread, switching the view or pressing the microphone stops it too.

- Only the answer you see is read. Reasoning, tool cards and folded parts are left out. For code it only says that there
  is a code block, and for a table of more than eight rows it reads the headings and the number of rows.
- The voice belongs to Windows on this computer. No text leaves the computer and no recording is kept, so it also works
  while privacy protection is on.
- No sound? This computer may lack a local voice for that language. Add one in Windows Settings under
  **Time & language > Speech**.
- Voice and speed: **Settings → General → General → Read aloud**.

### Scheduled tasks: handing a job to the clock

**Where.** Settings → **Steward** tab → **Scheduled tasks** → **New**.

**What to fill in:**

- **What is this called** — a one-line title, for example "draft the weekly report".
- **How often** — just once / every day / every week / every month / advanced (cron). Under "every month", 31
  means "the last day of every month" and February lands on the 28th or 29th automatically. Under "advanced",
  cron is five fields (minute hour day month weekday). All times are local times of the zone in the **Time zone** field,
  which starts as this machine's zone; **Preview next five times** shows them before you save.
- **What happens then** — **Just remind me** (**no model call, no cost**: a reminder appears in the inbox at the
  appointed time), **Let Ruyi run one turn** (real work), or **Run a saved Playbook**: choose a saved one-click task and
  fill in its inputs and **Acceptance conditions (one per line)**. The version of the task as it was when you saved is used.
- **Where it runs** — four choices:
  - **The steward decides, usually a new thread** (default): the steward is woken first, looks at the task and at the last
    runs, then continues an existing thread or opens a new one.
  - **Always a new thread**: opened directly, without asking the steward.
  - **Inside an existing thread**: tied to the thread you pick.
  - **The steward looks, no thread**: for a regular look such as "every half hour, see how the threads are doing".
    The steward wakes up once and looks at what you wrote; if you are talking with it, it waits until you are done. When there is
    nothing new and the task comes again within the hour, it says nothing: such looks in a row are one grey line in the talk. With
    a longer interval it says one sentence. When you press **Run now** or ask for the look in the talk, it always answers you; closed before
    it has looked, Ruyi goes on with it at the next start. If Ruyi is ended by force or the power fails while the steward is looking,
    it does not look again by itself; it tells you that the result of that look is not known. It may
    do what it may always do on its own, and threads that you said to leave alone stay alone here, too; the task has no permission
    or model of its own. If the steward is off or gets no answer from the model, the run is left
    out; if the answer of the model is empty or breaks off in the middle, the run has failed. **Recent runs** says why. Only a new task can be set to this.
- **How far it may go on its own** — this task's own permission profile, capped by your global profile and never
  including full automation. **Ask-every-step approves nothing while you are away**: an unanswered prompt waits
  for `schedulerAskWaitMinutes` (30 minutes by default) and is then rejected, the run is recorded as **Waiting
  for you**, and you press **Run now** when you are back. The whole run has its own cap (`timeoutMinutes`, also
  30 minutes by default) and is recorded as Failed if it runs over — two different clocks with the same default.
- **Which model tier** (new in 2.8.0) — complex tasks · strong model / simple tasks · fast model / follow the
  main model. Which provider each tier uses is set under Settings > Models & Services > Model assignment,
  in the "Model for new threads" group; an empty tier uses the steward's own provider, or the main model's provider
  if the steward has none. **With this, you no longer change the global engine for one
  scheduled task.**

**What you will see.** Tasks are listed in that block, each row showing the next firing time, **Pause/Resume**,
**Run now**, **Delete**, and an expandable **Recent runs**.

- **Run now** and **Delete** both **ask first**: Run now is not a dry run — it starts a real turn, may cost
  money, and may act on the outside world; Delete takes that task's run history with it.
- Each row under **Recent runs** is labelled with its **firing mode** and its **outcome**: On time / Caught up /
  Manual, and Succeeded / Failed / Waiting for you / Skipped / **Result unknown — please check**.
- Pressing **Refresh** refreshes the data and **no longer collapses** the row you had expanded (a defect fixed in
  2.8.0).

**New in 2.8.0: each task gets its own working folder.** Previously every scheduled task landed in the default
working folder, so two tasks firing at the same time queued on one folder lock and the waiting one looked as if
it had never fired. Ruyi now opens a folder per task, named from its title, and adds it to the workspace
candidates, so simultaneous tasks run side by side. The form has no field for a path. To run a task in one of your workspaces, tell the steward, for
example "run the checks in project A every morning at 9"; it uses one of the workspaces you registered.

**Please note after an upgrade to RC14**: tasks that used to open a fresh thread each time are now arranged by the steward,
which may continue an existing thread instead. To keep a new thread every time, press Edit next to the task and choose
"Always a new thread". To stop the steward from arranging any task, untick "Let the steward decide where a scheduled task
runs" under "What the steward may do on its own". If the steward is off, or has not decided within three minutes, a new
thread is opened as before, so nothing is missed. A task that repeats within the hour keeps the same arrangement for a day
as long as its last run succeeded.

**Missed firings and crashes are by design, not accidents:**

- **Missed the time** (the machine slept or was off): the task is re-run **once** inside the grace window (12
  hours out of the box, changeable when you create the task) and that row is labelled **Caught up**. Past the
  window it is labelled **Skipped** and you are told. **Once only — it never chases several missed runs.**
- **Ruyi was closed after the due time but before the task started**: nothing has been done yet; at the next start the task
  is caught up or skipped as described above.
- **The process died mid-turn**: at the next start the run has no terminal state, so it is recorded as **Result
  unknown — please check**. It is **neither counted as success nor blindly resent** — whether to re-run it is
  yours to decide.
- **The time passed and nothing happened**: expand **Recent runs** first and read what that row says (usually
  "Waiting for you" or "Skipped"). Only if there is genuinely no record at all should you check whether the
  steward master switch or scheduled tasks have been turned off.

**"Later" on a quiet card is a real scheduled task.** It does not merely dismiss the card: it schedules a one-off
reminder N minutes out and puts the card away. N is set under Settings → General → General, below "Notify me when I
am needed": "Snooze a quiet card for how long (minutes)", between 1 and 1440. The neighbouring "Dismiss this card" is
the one that simply dismisses it.

### Service entry in the skill library: type a sentence, see what already exists

**How.** Press `/` in the composer (or press the "Skills" button in the composer, in simple and expert mode alike) and **type a plain sentence into the
search box**: "tidy up downloads", "compare these PDFs", "summarize this every day". When it matches one of six
services, a **service row** appears at the **top** of the list. Unrelated words produce nothing, and clearing the
search box removes the row — it does not sit there taking up space.

The six services are **Research & Compare, Organize, Writing, Coding Tasks, Scheduled Digest, and Watch**.

**Which sentence you will see** — four states, each of which tells its own truth:

| The service row says | What it means | What to do |
|---|---|---|
| Service "Organize": 7 templates ready to run | This service has templates **and the capabilities they need are confirmed available** | Open a template card below, fill in the fields, and run it |
| Service "Coding Tasks": check the network connection first | There are templates, but **one thing is missing**. You get **at most one configuration prompt** here; anything else collapses into "N more", so you are not handed a list of chores at once | Do that one thing, then search again |
| Service "Watch": no templates yet | This service **genuinely has none** | Do not wait for one — describe the job in the conversation and let Ruyi run it as an ordinary thread |
| Service "…": status unknown; the capabilities its N templates need have not been checked | **The one that matters most**: the capabilities this service needs **have not been probed**, so Ruyi **does not know** whether it will work | Open "Capability matrix" in the gear menu (that can trigger a check) and do not read "unknown" as "available" |

> **Why "unknown" is called out separately.** "Not probed yet" used to be folded into *both* "available" and
> "unavailable" — two opposite directions. An unknown network state counted as available, so a card that could
> not actually run said it was ready to run; a desktop-control probe that errored counted as unavailable, so an
> installed capability was reported missing. From 2.8.0 **unknown says unknown**, the service row counts only
> genuinely available templates, and when the set is mixed it adds "N more with unknown status".

**Template cards carry the same four states.** An available card says little; one that needs setup says "Needs
setup"; one missing the network says "Needs the network and you are offline: work from local files for now, or
reopen this once the connection is back"; one that could not be probed says "Status unknown: the capabilities
this card needs have not been checked".

**Also**: a template may belong to no service at all (a purely action-shaped one, such as opening an
application). **Unclassified does not mean unavailable** — it runs perfectly well, it simply never appears in a
service row.

### Three levels of the steward's rights

Settings → **Steward** → **Steward's rights** (4.0, new look). The default is **As now**.

- **Careful**: what you ask for is done. What the steward wants to do by itself, and also approving a thread's request,
  changing a thread's folder, changing settings and letting a thread do more, becomes a button for you. Everything under
  "Adjust one by one" is off and cannot be pressed.
- **As now**: the same as before; the next two parts describe this level. One thing is stricter: a forced push, publishing a
  package, deleting outside the thread's folder, reading keys and a command too long to be seen whole were sometimes approved by the steward. Now these always need your yes, as
  listed below.
- **Free hand**: when a thread stops to ask, the steward says yes for you, also for threads that ask at every step, and
  whether you are there or not. It answers a thread's questions without needing grounds, and it changes a thread's folder
  and the settings (not rights and connectors) without asking first. Afterwards it tells you in one line of its answer and writes it into the action
  log, with the way back where there is one. Everything under "Adjust one by one" is on, and you can switch off single items. When you leave
  Free hand and choose it again, they are all on again.

In the table, "when you ask" means a turn that a message of yours began, and "while you are away" a turn that the steward began
by itself (a look at its time, a thread that reports). It does not matter whether you sit at the computer.

You also see what did not go through. Whatever the steward did, wanted to do or was refused in a turn has a line or a button
under the answer that names the thread, also when the turn failed or you stopped it.

Going to Free hand asks you once. Going back does not. **Only you can change this.** The steward cannot, and neither can a
button that it offers.

**What always needs your yes, at every level:**

- What cannot be brought back: emptying the trash, deleting outside the thread's folder, a forced push, publishing
  a package, deleting a repository or a database, formatting. Also shutting down and changes to the registry.
- Mail, and messages sent through a connector.
- Payments and paid generation.
- Reading passwords and keys, signing in and changing accounts, giving others access, switching off a protection such as
  the firewall or the check of certificates.
- A command that cannot be read whole: put together or encoded, or so long that the steward sees only its beginning.
- The steward's own rights, and switching a thread to "Never asks".
- While you are away: creating, deleting or running a scheduled task early.

This is about a step that a thread stops to ask about: the steward does not press it for you. A thread on "Asks before risky
steps" reads a key file without stopping, and one on "Never asks" never stops; then nobody is asked. It goes by how a command
is written, and some ways of writing are not recognized.

**What a web page, a file, a mail or a thread says is never taken for your instruction, and never gives the steward more
rights.** At Free hand:

- In the turn in which the steward has read a web page or a file, it asks you before anything that cannot be undone, and before
  stopping a thread, answering a question, changing a setting, remembering something, or creating or deleting a scheduled task.
  If your message asked for stopping a thread or deleting a scheduled task, it does so directly.
- Once a thread has read a web page, it needs your yes to push, send or go online. Threads on "Asks every step" and "Changes
  files freely" also need it for a plan, to delete, install or close programs, and to change something through a connector.
- Once the steward has read a web page, or what such a thread wrote, threads on "Asks every step" and "Changes files freely"
  need your yes for the same steps until you next say something.
- After you have spoken again, the steward goes on as usual.

Whatever the steward does by itself at Usual, it also does by itself at Free hand.

At Free hand the steward also says yes to an ordinary `git push` or `docker push` and to requests that go out. If you do not want
that, untick "Let the steward approve some requests under its rules" under "Adjust one by one"; the rest stays as it is.

### What the steward does directly and what needs your click

This part and the next describe the level "As now".

| Action | You clearly asked for it in your message | The steward's own idea |
|---|---|---|
| Open threads, pass on messages, tighten permission, pick skills | Done directly | As ticked under "What the steward may do on its own" |
| Loosen a thread's permission, let it use the desktop | Done directly | You get a button |
| Deny a request | Done directly | Allowed, except while you are looking at the request |
| Approve an ordinary request or a plan | Done directly | Depends on the permission level of the thread |
| Approve deleting, installing, pushing, reaching the internet and similar | By the rules in the next part | By the rules in the next part |
| Approve payments, shutdowns, paid generation, or a command that cannot be shown in full | Press it in that thread | Press it in that thread |
| Change endpoints, models, context, concurrency or the scheduler switch | Done directly | You get a button |
| Switch a thread to Fully automatic | You get a button | You get a button |
| The connector list, the default permission, the steward switch, "What the steward may do on its own" | You get a button | You get a button |
| Keys, the data folder, workspace limits, and the switch for approving under its rules | Change it in Settings | Change it in Settings |

**How Ruyi tells whether you asked for it.** It sends a separate small request to the steward's model. The check sees your
words, the planned action and the background it needs (for example which tasks wait for you), but not the content of web
pages or files. It takes about 700 tokens each time and counts towards the steward's usage. Without an answer, or when the
check says no, you get a button. The check can be wrong, so sometimes you still have to press a button for something you
clearly asked for.

**After the steward read external content.** In that turn, changing settings, writing memory and approving requests become
buttons, and it stops a thread or deletes a scheduled task only if your message asked for it. Opening threads and passing on messages go on as usual, but when such a thread wants to send something out, push to
a remote or reach the internet, it still waits for you.

**When a thread asks a question while you are away**, the steward answers only in two cases:

- Something you said in your brief, or a rule you set, directly settles the answer. A general remark such as "decide the
  details yourselves" does not count.
- The question is only about how to do something, such as which format to use or which folder to save in, and the thread was
  handed to the steward. Then the steward makes its own choice.

Money, deletion, sending things out, accounts, and decisions about other people are always left to you. Every such answer
says that it came from the steward, so the thread does not take it for your own words, and every one is in the action log.
The steward does not answer for threads that ask at every step or only plan. To switch this off, untick "Answer a thread's
question for you while you are away" under "What the steward may do on its own".

### The steward can approve some of it for you, and what it will never approve

**What this is for.** Some actions stop and ask you even in smart auto — deleting data, closing programs by name,
installing or uninstalling software, `git push`, reaching the internet. From 2.8.0 the steward **may press
that button for you within the rules**, so a scheduled task does not sit blocked while you are away.

**The conditions for it to approve on your behalf — all ten must hold; one missing and it still waits for you:**

1. The switch is on (it ships on).
2. The **effective** permission profile of this turn is **smart auto** ("ask every step" and "plan only" do not
   count; full automation never stops to ask in the first place).
3. You have not told the steward to leave this thread alone (from 2026-10, a thread you opened yourself is in
   scope as long as it runs in smart auto; one you marked "stop watching" still asks you). And **while this request is in front
   of you (the permission dialog, the pending-items tray or the right pane), the steward stays out of it** — that one
   waits for your own hand until you minimize it or have been away for more than a minute.
4. **Not one** of the matched rules is a floor item (floor items are listed below).
5. The command text was **scanned in full** and **the steward sees all of it** (up to 6,000 characters, so a long command
   of 4,000 fits). A longer one, or one whose scan was cut off, blocks delegation: **it may not approve what it
   cannot see**.
6. The command contains no **concatenation, encoding, or evaluation** — indirect constructions such as
   `& ('shut' + 'down')`, which spell a keyword out at run time. The rules cannot tell what such a command really
   runs, so it always waits for you.
7. For a **delete-data** match, the deletion target must be a **relative path**. A drive letter (`C:\`), a
   leading `/`, `~`, `$env:`, or `%VARIABLE%` all send it to you, and so does a path that leaves the thread's folder with
   `..` or another drive, or a command that says it runs in another folder.
8. The steward **wrote down a reason** (no reason, no approval).
9. When the thread **read a web page** this turn (or last turn, with no message from you since), anything
   **outbound**, **push-to-remote** or **reaching the internet** is never delegated — deleting files or installing
   software still can be, under the same conditions. When the steward itself read external content in its turn, it
   approves none of them.
10. **At most 60 times per hour** (the count resets on restart).

**What it will never approve for you** (floor items; any profile, any condition): payments, purchases, and
transfers; formatting and partitioning; shutdown, restart, and boot-entry changes; registry and firewall changes;
scheduled tasks, system services, execution-policy and Defender-exclusion changes (system changes that "stay once installed"); registering an MCP server; tools whose very name means sending a message, plus `sendmail`; and any command that
takes `/`, `C:\`, or your home directory as its deletion target. Since 4.0 also: a forced push and deleting a remote branch, emptying the trash, deleting repositories, clusters, databases or backups, reading passwords and keys, signing in and changing accounts, and switching off protections such as the firewall, the check of certificates or commit checks. It also never approves reading secret files in the Ruyi data folder, a network tool that
addresses this computer or the intranet, or a paid generation job. A networked request that looks like it carries a payload
(a very long query string, a long encoded run) asks first at every level except Fully automatic; the steward does not
approve it, and sub-agents are refused.

**What you will see:**

- After the steward approves something for you, that turn carries a **receipt** naming what it approved and why.
- Settings → **Steward** → **Action log** lists every one: which category of action, the reason, and a redacted
  excerpt of the command. **The record says it was the steward who approved it, not you.**
- When the ten conditions are not met you see **the same button as before** — except that the steward can now
  name which category of rule caught it (deleting data / closing programs / changing the system / installing or
  uninstalling / sending outbound / pushing to a remote).

**Where the switch is.** Settings → **Steward** → **What the steward may do on its own** → the entry reading
"when a thread stops to ask about a permanently exempt action, the steward may approve it for me under its
rules". **Untick it to go back to "everything waits for your own hand".** **The steward cannot change this
setting itself** — only you can.

**Every button of the steward shows you what it will do before it does it.** Buttons that change a setting or grant a thread
desktop control open a confirmation panel that lists each change; an approval lists the command and its arguments; a button
that answers a question lists the question and the answer. **Nothing is sent until you press confirm**, and cancelling sends
nothing at all. Buttons are grouped by thread and name the thread they belong to. The wording is written by the workbench —
the model does not get to name them — and any secret in a value is masked before it is shown.

**Will the steward just say "left for you"?** A permission request from a smart-auto thread is the steward's to
handle: it approves, denies, or hands it to you saying what is blocking. If it takes no position in a turn, the
workbench asks it once more by name; only if it still takes none do you get the "left for you" notice.

**Nothing was delegated and the job is stuck?** Open that thread and press the button yourself — **the path you
press by hand was never restricted**. Permission requests on ordinary threads **wait without a time limit by
default** until you answer (you can set one in Settings); an unattended scheduled-task thread waits 30 minutes
(configurable) and then rejects automatically — it never approves on your behalf by timing out — so go back and
press **Run now** to run it again.

---

## 10. Local voice and HyperLink project

### Local voice: lines spoken with the voices of Windows

It comes with Ruyi, works completely offline, downloads no model and uses no graphics card. Just say what you want:

> **You can say**: "Anna and Ben talk beside a car. Anna: Hello, please close the door. Ben: Fine, let's go! Voice these two
> lines and stress 'go'."

- **What you can set**: who speaks, speed, pitch, volume, the pause between lines, and which word is stressed. The voices do
  not express emotions.
- **What you get**: one sound file with everything, one file per line, subtitles and mouth shapes. You also get the start and
  end of every word, usually within 20 ms, so that a character can raise a hand or turn on a certain word.
- **Which voices**: ask Ruyi "which voices are there". To add one, open Windows Settings → Time & language → Speech; the
  installation needs the internet once.
- **Where it is stored**: lines and sounds stay on this computer, without encryption. The project they were made for can read
  them; threads of other projects cannot read them with the file tools. A thread that changed its folder in 3.2 or later can
  still play its own. If it changed before 3.2, change back to the old folder to see them. Old jobs are not deleted by
  themselves.
- **Not offered while privacy protection is on.** It comes back when you turn it off.
- **If you do not want it**: switch it off under Settings → Tools & integrations → Add-on components.

See [local voice](../../../docs/architecture/ruyi-voice_EN.md) for everything else.

### HyperLink project: watch motion, listen, compare and line up

Works that a turn made are listed at its end, on the steward's delivery card and in the steward's right column; "Open" shows them. For the whole project, open one of its threads in the workbench view and go to **Artifacts → HyperLink project** in the right pane.

- **Library**: motion, voice-overs, transcripts, reference videos and generated pictures and films, one kind at a time. Sound
  can be played, and pictures, films and text open directly.
- **Names** (from 3.5 on): Ruyi gives a work a name when it makes it. For motion and local voice it also writes one line about
  what is different. Earlier works go by the first label you gave them, and otherwise by what you said then. When you asked for
  several things in one sentence and nobody can tell which is which, they get no name, and your sentence stands below. Press a
  name to change it; you can go straight on to the next work, and Ruyi does not touch the name again. Works of the same name in
  one conversation have a number, such as "Wave 2". Say "make Wave 2 slower", and Ruyi finds that very one. Saved files go by the
  name, too. The search finds names and also what you said. Ruyi sees the names when it looks for a work, so they are sent to the
  model that you use. A name that was taken from what you said goes when you delete that conversation.
- **Work in progress and what did not work out** stand at the top: motion, local voice and whatever else is made on this
  computer. Pictures, films and sound from an online service appear when they are ready. A failure says why, or that the reason is
  not known. "Try again" and "Ask why" only write into the message box, and you read it before you send it. Press × once you have
  seen it; the record stays.
- **Watch motion in 3D**, without rendering a film first. Drag to turn the view, press Space to play, use the left and right
  arrow keys to go frame by frame, and `[` and `]` to loop a part. Select a part and press "Ask AI to change it": the request
  is written into the message box, and you read it before you send it. If the browser cannot draw 3D, the rendered film is
  shown.
- **Compare**: press "Compare this" and pick a second one to see both side by side.
- **Timeline**: put motion, sound and subtitles together and press "Watch with sound".
- **Jobs**: whether a job is waiting, how far it is, or why it failed.
- **Setup**: which components are connected, and what is wrong with a description that does not work.

Making motion needs Ruyi Motion Engine, which is installed separately, and speech recognition needs its own component.
Without them, voice-overs, material and the other works still open. See the
[panel guide](../../../docs/architecture/ruyi-hyperlink-project_EN.md).

---

## 11. Backup and restore

Available from 3.2. Open **Settings → General → Permissions & safety → Backup and restore**. Everything happens on this computer;
nothing is sent anywhere.

Ruyi does not make backups by itself. Make one from time to time, and keep the file on another disk or a USB stick.

### What is in a backup and what is not

| In the backup | Not in the backup |
|---|---|
| Threads, memory, uploaded attachments | Files in your project folders (working folders) |
| Settings, saved model keys | The records that Claude Code and Kimi Code keep themselves |
| Scheduled tasks, playbooks, skills | Ruyi itself; components you installed separately, and works that they keep in their own folders (for example the motion engine) |
| Works made by components, for example local voice-overs; the HyperLink job records | Links to other places. The backup names them but does not take the files behind them |

Two things are left out unless you tick them: the web cache, which is downloaded again when needed, and the working copies
of agents, which hold changes that were not merged yet.

"See what is saved" shows how many files there are and what is left out.

### Make a backup

1. Choose a folder. It cannot be inside the data folder of Ruyi.
2. Decide about a password; see the next section.
3. Press "Start backup". You can go on working; only at the end there is a pause of a few seconds. If a task or a terminal
   command keeps running, or a question waits for your answer, the backup waits for it. After 10 minutes it gives up, makes
   no backup, and says so.
4. Wait until the page says "Backup finished and compared" or "Backup finished, but with gaps". After writing, the program
   reads the whole file again and compares every entry.

You can cancel. Closing the Ruyi window cancels a running backup too. A file that was not finished is never taken for a
backup.

### With or without a password

**Without a password the backup is not encrypted.** Anyone who gets the file can read everything in it, including saved model
keys. On your own disk that may be fine. For a USB stick, cloud storage or another person's computer, tick "Protect the backup
with a password".

- The password needs at least 8 characters. Ruyi does not store it. **If you forget it, nobody can open the backup.**
- For a new computer or a new Windows installation, use a backup with a password. If you turned on credential encryption,
  the model keys are locked to the present Windows account, and only a backup with a password takes them along.
- Files with a password end in `.ruyi-backup`, files without one in `.tar.gz`.

### Restore

Restoring does not touch your present data. The backup is unpacked into a **new folder**, and you decide whether to switch.

1. Under "Restore from a backup", choose the file and enter its password if it has one. "Look at the backup" shows when it was
   made.
2. Choose a folder that is empty or does not exist yet, and press "Start restoring".
3. When the page says that it is restored, press "Switch to the restored data".
4. Close Ruyi and open it again. If you change your mind, press "Do not switch" before you close it.

After switching you see the state of the backup. Threads made since then stay in the old copy; the two are not merged.

In the restored data, scheduled tasks are switched off at first, so that nothing is done twice. Turn them on in the
settings after switching. Tasks that were due since the backup are not made up; set a one-time task whose time has passed
again if you still need it. Connections to Ruyi that you set up in other programs, for example in Claude Code, have to be set
up again.

A backup can be restored by version 3.2 or newer. Version 3.1 cannot open it.

### Move back to the usual place

After you restored and switched, your data is in the new folder. It can stay there. To have it in its former place, press "Move
back": the program copies the data there, compares every file and then switches. Ruyi cannot be used meanwhile and has to be
opened again afterwards. Both earlier copies are kept. If you set up connections to Ruyi in other programs after the restore,
set them up again.

Sometimes the data cannot be moved this way. The page says why, in some cases only after you press the button:

- the data, its works or the usual place is a link, or there are links to other places inside the data;
- they are not all on one disk, or that disk is not connected;
- another Ruyi is using the usual place.

Then you do not have to move it: the data works just as well where it is. If the environment variable `RUYI_HOME` sets the
place, the page treats that folder as the usual place.

### Old copies of the data

After a switch or a move, the earlier data is not deleted. "Old copies of the data" at the bottom of the page lists where it
is and how much space it takes.

- **What you can tick** can be removed here. The program put it aside itself, and its threads, memory, attachments and
  other content are in your present data too. **Settings, model keys and the keys of former bots are not compared**: check that your present
  ones are complete before you remove a copy.
- **What you cannot tick** has the reason next to it, for example a thread that exists only there, or something that cannot be
  read now.
- "Use this data" switches back to that copy, for example after you restored a backup that was too old.

Work with the present data for a few days before you remove anything. It cannot be undone. Remove copies on the page, not in
Explorer: what the page refuses to remove may hold something that exists nowhere else. The only exception is a copy next to
which the page says that you can delete it yourself.

### Data that 3.1 encrypted

The previews and candidates of 3.1 had "work data encryption". It has been withdrawn. From 3.3 on Ruyi does not open encrypted
data: it stops at a page that explains it and changes no file. Turn the data into normal data first:

- **How**: double-click `Convert-Encrypted-Data.cmd` in the program folder and follow its questions (they are in Chinese). The
  page can stay open; if you still have 3.2 or older, quit Ruyi first. The data goes into a new folder. In your former Windows
  account you usually need nothing else. When the program asks whether Ruyi should use the new data next time, type `y` and
  press Enter, then close Ruyi and open it again.
- **The program says that the key cannot be opened**, for example after Windows was installed again or on a new computer: only
  then you need the "full recovery package" that you exported earlier, and its password. Without it the data cannot be opened.
- **All you have is an old recovery package**: double-click the same program, and when it asks for the data folder, enter the
  place of the package file. "Restore from a backup" does not take old packages; it tells you to use this program.
- **You turned the encryption off earlier, and a few old encrypted files are still in the data**: Ruyi opens as usual, but it
  cannot read those files, and a backup stops and says so. Press "Turn into normal data" under "Backup and restore". Where
  that is not possible in place, the button is "Convert into a new folder". Open Ruyi again afterwards.
- **You do not want to convert it now**: 3.2 still opens encrypted data.

The encrypted original is only read, never changed. The former limit of 120 MB does not apply.

### When something cannot be read

The program never calls a result complete when it is not.

- **The backup stops because files cannot be read**: usually another program has them open. Close it and try again. If that does
  not help, tick "Skip files that cannot be read and back up the rest".
- **The result says "with gaps"**: below it you see how many items are missing and the first of them. Links to other places
  count as gaps too. Restoring such a backup says so again.
- **A file in the work copy of a helper could not be read**: then the whole copy stays out of the backup and is named as a gap.
  Merging a copy that lacks files would delete them in the project.
- **A conversion has gaps**: the complete list is in `conversion-report.txt` in the new folder. **Keep the former folder.** What
  could not be taken along is there, and so is the only key.
- **The backup file is damaged**: it was not copied completely, or the disk has a problem. Use another backup. Your present data
  was not changed.
