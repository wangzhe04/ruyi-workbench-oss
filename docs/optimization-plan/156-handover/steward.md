# Hand-over of the steward line (25 December 2026, evening)

For somebody on another computer who knows nothing of this. All paths are inside the repository. Everything is committed; nothing of this
line lies only in a folder of the old computer, except the other notes named here (for example `w34-activity-record-plan.md`): they are not in this repository.

## Branches

| Branch | Commit | State |
|---|---|---|
| `claude/w33-early-click` | `e39018223` | Ready. In int/3.3 and int/3.4. |
| `claude/w33-traps` | `d41805fe7` | Ready. In int/3.3 since `235e50a07`. Not yet in int/3.4 (`a4dfb818f`). |
| `claude/w34-activity-record` | `eccc16f24` | Ready. In int/3.4, merged there by the planning session. Not for int/3.3. |
| `claude/w34-activity-record-first` | `fbc45b2b0` | Old first version. Not for merging, may be deleted. |
| `claude/w33-page-rest`, `-page-rest-2`, `-stumbles`, `claude/w321-steward` | see Git | Ready, in int/3.3 and int/3.4. |

No branch of this line is unfinished.

## What was built last

**Clicks while the page is starting** (`claude/w33-early-click`). `ruyi-workbench/app/public/js/early.js` is a plain script in the head, no
module on purpose: it notes clicks, words and Enter before anybody listens. `js/page-start.js` takes over and decides about a sentence that
was sent early. The rule: it goes out by itself only when no thread was opened or chosen meanwhile, or when "new thread" was pressed before it.
In every other case it stays in the box and the page says so. Tests: `early-clicks.browser.e2e.js`, `unit/page-start.test.js`.

**Four traps** (`claude/w33-traps`), one commit each:

1. `7d3460b7c` Esc. `js/esc-stop.js`: one press shows a line, a second one stops, never while the thread on the screen waits for an answer.
2. `b8b72a5d2` Settings. `js/settings-unsaved.js` asks before the window closes with something typed and unsaved. A form with a button of its
   own has to be in the list `FORMS` there. Two events: `settings:clean` (the form says: what stands here is what is saved) and
   `settings:discard` (the form shall forget its draft). `typedIn(root)` keeps a status that arrives from drawing over a form in use.
3. `aae1a13bf` First-start guide. "Ready" needs `answered: true` from POST `/api/provider/test`.
4. `0bdaf012f` Old talks with the steward. GET `/api/steward/talks`, `js/steward-old-talks.js`. Read only.

Tests: `quiet-losses.browser.e2e.js` (1 and 2), `unit/escape-order.test.js`, `unit/onboarding-wizard-page.test.js`,
`steward-new-conversation.browser.e2e.js`, `unit/personal-visits-work-data.test.js`.

**Activity record for 3.4**: the plan and what was built differently stand in `w34-activity-record-plan.md`. Decided: in the simple mode the
tab stays hidden and the small link stays.

## Not proven

- No complete run on GitHub yet for `claude/w33-traps`, nor for the activity record.
- After its last merge with int/3.3 `claude/w33-traps` saw only the build check and three static tests (facts, route inventory, module graph).
  All its related tests were green just before that merge.
- An independent agent read all four traps. Not read again after their correction: the last changes of `js/settings-unsaved.js` and the forms it
  talks to, and the four corrections of the guide (wrong page for the steward's model, "tried, no answer", taking over the protocol, a deleted
  service of the steward).

- The activity record was checked on int/3.4 `a4dfb818f`, after its merge with the removal of the encryption: `unit/activity-record.test.js` and
  `activity-record.e2e.js` are green there. Its other tests were not run again on int/3.4.

## Tests that were red, and why

| Test | What was seen | Judgement |
|---|---|---|
| `unit/function-size` | `src/09-workflow.js#runOpenAiTurn` is 2133 lines, its cap is 2132 | Real, already in int/3.3 on 25 December. Move a line out, do not raise the cap. |
| `rail-session-search.browser` S7b, S7c | the search has not read all threads in time | S7b was red on plain int/3.3 as well. S7c was only seen with the early-click branch. Both waited for the search index. |
| `thread-say.browser` G2 | the next question comes later than the test waits | Red once on plain int/3.3 too. Too short a wait on a busy computer. |
| `first-chat-provider-default.browser` | red only at the end, in "fixture close" | Red in the same place without the traps. Deserves a look by itself. |
| `settings-wave1.browser` W14c, W5f to W5h | red once | Load: fixed waits of 0.8 and 0.9 s. Green on int/3.3 `254879080`, which has the traps. |
| `settings-ia.browser` | `local_crypto.process_timeout`, once | Load. Green on int/3.3 `254879080`. |
| `walkthrough-round1.browser` E3, E4 | the menu of a chip was not open yet | Comes and goes, also without these changes. |
| "CDP target unavailable" in any browser test | the browser did not start within 15 s | Load, says nothing about the code. |

## Next steps, in this order

1. Bring int/3.3 (with the four traps) into int/3.4. Expect conflicts in the generated files and the language files, see below.
2. Read the GitHub run of int/3.3 for `quiet-losses`, `chat-ux-wave1`, `onboarding*` and `steward-*`.
3. Have somebody else than the author read the corrections named under "Not proven".
4. Small gaps in the guide, none of them blocks 3.3:
   - Opened again later it can say "ready" for the main model, although new threads take the engine that was used last
     (`newThreadEngine` is "last" by default, `src/02-session-store.js`).
   - The test question sends `temperature: 0` and does not try again without it (`src/04i-provider-wire.js`,
     `probeProviderCompletion` in `src/07-autonomy.js`). A model that refuses the setting never gets "ready", a real turn works.
   - A gateway that always streams counts as "no answer".
   - The page for the key still says "connected, N models" when only a list came back.
5. Small gaps in the old talks: no way to the part before the last 300 messages, no year in the dates, "reading" and errors stand at the top of the
   dialog and are not seen from far down, the search does not find these talks and they cannot be continued.
6. Settings: pressing "Edit" on a privacy rule and typing nothing still brings the question. `CHANGELOG.md` has no entry for the four traps.

## Traps for whoever goes on

- The rail is drawn from `/api/missions`, before the page has asked for the thread of last time. A test that clicks a row "while the last thread
  is still loading" has to wait for that request first.
- `sessionSelectionSeq()` counts every opening, also the restoring of the last thread at the start.
- The send button gets its action from `updateSendBtn` in `js/chat-stream-runtime.js` again and again. Whoever changes it in `app.js` alone changes
  nothing.
- `js/settings-skills.js` imports no other module on purpose, and its head says so.
- `app.js` has 1277 lines, the lowest of four limits is 1279. Several page functions stand exactly at their cap: put new code into new files, and
  new files into the list in `ruyi-workbench/tools/build-overlay.js`.
- `git rebase` and `git cherry-pick` under `timeout` are cut off half way on a slow disk and can mix up two commit messages. Run them without a limit.
- Conflicts between lines are nearly always the same files. Language files: keep both sides, then check for keys that stand there twice.
  `docs/architecture/*`, `facts.json`, `ruyi-workbench/app/server.js`: take either side and make them again, in this order: `node
  ruyi-workbench/app/build.js`, `node dev-harness/module-dependency-graph.js --write`, `node dev-harness/route-inventory.js`, `node
  dev-harness/facts-generate.js`. Then the numbers in `README.md` and `README_EN.md`; `node dev-harness/facts.static.e2e.js` names what does not fit.
- A change of a style sheet needs a new `LEGACY_STYLES_SHA256` in `dev-harness/read-frontend-css.js` with a comment line like the ones above it.

## Three small tools that were only in a scratch folder

Set a text in all four language files (`python txt.py texts.json`, from the root of the repository, with `{"key": ["中文", "English"]}`):

```python
# txt.py <json file with {key:[zh,en]}>: sets a text in the four language files, or adds it at the end
import json,sys,re
want=json.load(open(sys.argv[1],encoding='utf8'))
for lang,i in (('zh-CN',0),('en-US',1)):
    for base in ('ruyi-workbench/app/public/locales/','docs/i18n/locales/'):
        p=base+lang+'.json'
        s=open(p,encoding='utf8',newline='').read()
        nl='\r\n' if '\r\n' in s else '\n'
        for key,texts in want.items():
            line='"%s": %s'%(key,json.dumps(texts[i],ensure_ascii=False))
            pat=re.compile(r'"%s": "(?:[^"\\]|\\.)*"'%re.escape(key))
            n=len(pat.findall(s))
            assert n<2,(p,key,n)
            if n: s=pat.sub(lambda m:line,s)
            else:
                at=s.rstrip().rindex('}')
                s=s[:at].rstrip()+nl+'  ,'+line+nl+s[at:]
        json.loads(s)
        open(p,'w',encoding='utf8',newline='').write(s)
print('ok',list(want))
```

The new value for `LEGACY_STYLES_SHA256` (`node css.js "<absolute path of the repository>"`):

```js
const cr = require('crypto'), m = require(process.argv[2] + '/dev-harness/read-frontend-css.js');
console.log(cr.createHash('sha256').update(m.readLayerPayload()).digest('hex'));
```

After a conflict in the language files: keep both sides and refuse double keys (`python union.py`):

```python
import io,json,re
for base in ('ruyi-workbench/app/public/locales/','docs/i18n/locales/'):
    for lang in ('zh-CN','en-US'):
        p=base+lang+'.json'; s=io.open(p,encoding='utf8',newline='').read()
        s=re.sub(r"^(<<<<<<<|=======|>>>>>>>)[^\n]*\n","",s,flags=re.M)
        keys=[]; json.loads(s,object_pairs_hook=lambda pairs: keys.extend(k for k,_ in pairs) or dict(pairs))
        assert len(keys)==len(set(keys)),(p,[k for k in keys if keys.count(k)>1][:5])
        io.open(p,'w',encoding='utf8',newline='').write(s)
print('union ok')
```
