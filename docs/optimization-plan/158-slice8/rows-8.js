'use strict';
// The exact edits of slice 8 outside the three modules. Text is found by symbol and sentence, never by line number.
//   { file, fn, body }            the whole top-level function fn is replaced by body ('' = it goes)
//   { file, old, put }            this text stands exactly once in the file
//   { file, fn, from, to, put }   inside fn, from the first line that starts with `from` up to and including the first following line that starts with `to`
const rows = [];
const add = (file, ...list) => list.forEach(row => rows.push({ file, ...row }));
add('02-session-store.js',
  { id: 'C1', fn: 'sessionHeadStore', old: "    keys: workDataKeys, writeJson: atomicWriteJson,\n    enabled: () => readConfig()", put: "    writeJson: atomicWriteJson,\n    enabled: () => readConfig()", why: 'the key object goes (C10)' },
  { id: 'C2', fn: 'sessionBodyWriteText', body: "async function sessionBodyWriteText(file, lines) {\n  return Array.isArray(lines) && lines.length ? lines.join('\\n') + '\\n' : '';\n}", why: '`encodeLine` goes. The four callers in `saveSession` stay as they are' },
  { id: 'C3', fn: 'decodeSessionJournalText', body: "async function decodeSessionJournalText(sessionId, kind, raw) {\n  const text = String(raw || ''), lines = text.split('\\n');\n  for (let at = 0; at < lines.length; at++) {\n    if (!lines[at] || !sessionJournalRecordCandidate(lines[at])) continue;\n    // Half a last row was never completed: the next append cuts it off, readers skip it.\n    if (at === lines.length - 1) { try { JSON.parse(lines[at]); } catch { continue; } }\n    WorkDataStore.refuseSealed();\n  }\n  return text;\n}", why: '`decodeLine` goes. A sealed row is refused, the text is given back byte for byte' },
  { id: 'C4', fn: 'sessionJournalAppendState', body: "async function sessionJournalAppendState(file) {\n  const stamp = sessionJournalStamp(await fsp.stat(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; }));\n  const cached = sessionJournalAppendStates.get(file);\n  if (cached && cached.stamp === stamp) return cached;\n  let raw = '';\n  try { raw = await fsp.readFile(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }\n  const lines = raw.split('\\n');\n  if (lines.some(sessionJournalRecordCandidate)) WorkDataStore.refuseSealed();\n  const state = { stamp, count: lines.length - 1 };\n  if (sessionJournalAppendStates.size >= 4096) sessionJournalAppendStates.delete(sessionJournalAppendStates.keys().next().value);\n  sessionJournalAppendStates.set(file, state); return state;\n}", why: 'no mode, no key; a read that fails still refuses the append' },
  { id: 'C5', fn: 'repairSealedSessionJournalTail', body: '', why: 'its only caller was the sealed half of C6. The plain repair is `repairMissionChangeTornTail` / `repairInterventionTornTail`' },
  { id: 'C6', fn: 'appendProtectedSessionJournal', body: "async function appendProtectedSessionJournal(file) { await sessionJournalAppendState(file); return false; }", why: 'false = the caller appends the plain row itself, as today. The two callers stay' },
  { id: 'C7', fn: 'encodeSessionJournalReplacement', body: "async function encodeSessionJournalReplacement(file, sessionId, kind, plain) { await sessionJournalAppendState(file); return plain; }", why: 'a file with a sealed row is not rewritten' },
  { id: 'C8', old: "// M3-2: 草稿本接 WorkDataStore。开关关时落盘字节与旧 DurableJsonStore 完全一致；开时写 WorkDataCrypto\n// v2 容器。坏 JSON/形状不合仍是「当空 + 诊断」的旁车合同，但【解不开的密文】必须抛出：读侧\n// readSessionScratchpad 照旧回落空表，写侧 updateSessionScratchpad 直接失败——不许用空表覆盖密文。\n// 键集与原子写由本模块注入（WorkDataStore 不静态依赖 01-config，免得把新模块拖进依赖环）。\n", put: "// 坏 JSON、形状不合 =「当空 + 诊断」;3.1 留下的密文文件必须抛出:读侧 readSessionScratchpad 照旧回落空表,\n// 写侧 updateSessionScratchpad 直接失败 —— 不许用空表覆盖它。\n", why: 'comment' },
  { id: 'C9', fn: 'sessionScratchpadStore', old: "    keys: workDataKeys,\n    writeJson: atomicWriteJson,", put: "    writeJson: atomicWriteJson,", why: 'the key object goes (C10)' },
  { id: 'C10', from: 'const workDataKeys = WorkDataKeys.create({', to: 'WorkDataStore.Hooks.keys = workDataKeys;', put: '', why: 'the key object and the hook go, and with them the only reader of `work-data-key-v1.json` in 02' },
  { id: 'C11', fn: 'readSessionBodyFile', from: '  const bodyCodec = sessionBodyCodec(p);', to: '  let bodyCredential = null, encodedLines = 0;', put: '', why: '' },
  { id: 'C12', fn: 'readSessionBodyFile', from: '      if (WorkDataRecords.isEncodedLine(line)) {', to: '      }', put: "      // A row of the withdrawn encryption: neither set aside nor cut off, loadSession says it. It must never pass as text of the chat.\n      if (WorkDataRecords.isEncodedLine(line)) return { locked: true, code: 'work_data_store.downgrade_refused' };", why: '`decodeLine` goes' },
  { id: 'C13', fn: 'readSessionBodyFile', old: "stamp, buf, encoded: encodedLines > 0 };\n  } finally { if (bodyCredential) await bodyCredential.release(); }\n", put: "stamp, buf, encoded: false };\n  } finally { /* 9a: the try has nothing to close any more */ }\n", why: '`encoded` stays false until 9a takes it out of `loadSession`' },
  { id: 'C14', fn: 'readCommittedSessionMessageTail', from: '      if (WorkDataRecords.isEncodedLine(line)) {', to: '      }', put: "      if (WorkDataRecords.isEncodedLine(line)) WorkDataStore.refuseSealed();", why: 'the catch below hands on every `work_data*` code' },
  { id: 'C15', fn: 'readCommittedSessionMessageTail', from: '  let credential;', to: '  let credential;', put: '', why: '' },
  { id: 'C16', fn: 'readCommittedSessionMessageTail', old: "throw error; return null; }\n  finally { if (credential) await credential.release(); }\n}\nasync function readSessionBodiesOmittingProvider", put: "throw error; return null; }\n}\nasync function readSessionBodiesOmittingProvider", why: '' },
  { id: 'C17', done: 'slice 4', from: '        if(WorkDataRecords.isEncodedLine(line)){', to: '        }', put: "        if(WorkDataRecords.isEncodedLine(line))WorkDataStore.refuseSealed();", why: 'the check of an observation source: ciphertext is not a proof' },
  { id: 'C18', done: 'slice 4', old: "    let handle=null,credential=null,failure=null;\n", put: "    let handle=null,failure=null;\n", why: '' },
  { id: 'C19', done: 'slice 4', old: "      try{if(credential)await credential.release();}catch(error){cleanup.push(error);}\n", put: '', why: '' },
  { id: 'C20', fn: 'createSessionFullTextSource', old: "const maximum=256*1024*1024,physicalMaximum=WorkDataChunks.maxFileBytes(maximum)+64;", put: "const maximum=256*1024*1024,physicalMaximum=358985120;   // the longest row that is read; the limit is the one of 3.2", why: '`WorkDataChunks` goes, the limit stays (value calculated from the old function)' },
  { id: 'C21', fn: 'createSessionFullTextSource', from: '      if(probe.reserved()){', to: '      }', put: "      if(probe.reserved())WorkDataStore.refuseSealed();", why: '' },
  { id: 'C22', fn: 'createSessionFullTextSource', old: "let count=0,credential=null,handle=null,requiresEncryption", put: "let count=0,handle=null,requiresEncryption", why: '' },
  { id: 'C23', fn: 'createSessionFullTextSource', old: "closeFailed=false,releaseFailed=false;", put: "closeFailed=false;", why: '' },
  { id: 'C24', fn: 'createSessionFullTextSource', old: "    try{if(credential)await credential.release();}catch(error){releaseFailed=true;errors.push(error);}\n", put: '', why: '' },
  { id: 'C25', fn: 'createSessionFullTextSource', old: "error.releaseFailed=releaseFailed;error.cleanupFailed=closeFailed||releaseFailed||errors", put: "error.cleanupFailed=closeFailed||errors", why: '' });
add('02-session-store.js',
  { id: 'C46', from: '// Unlike the legacy 64 KiB repair, a sealed record can span several windows.', to: '// Search backwards to a real LF, never truncate into another authenticated line.', put: '', why: 'the comment of the function that C5 takes out would otherwise stand above C6' },
  { id: 'C44', from: '// 开关关:同一份 payload 字符串仍交给 atomicWriteJson', to: '// 否则一次缺钥就会让整库会话静默消失', put: '// 同一份 payload 字符串原样交给 atomicWriteJson。读侧遇到 3.1 留下的密文【抛错】—— 不能当成「会话不存在」或「空会话」。', why: 'comment' });
add('01-config.js',
  { id: 'C45', from: '    // M3-2: 工作数据加密（默认关）。', to: '    // M3-2: 工作数据加密（默认关）。', put: '    // 3.1 的工作数据加密已撤回(3.3)。这个键到 9e 才删,此前必须一直是 false;下面两行说的是当时的样子。', why: 'comment' });
add('04-permission-runtime.js',
  { id: 'C26', fn: 'rememberAuditLogFailure', from: '    // A later unavailable policy must not turn', to: "      || failure.code !== 'work_data_journal.switch_unavailable')", put: '    auditLogFailures.set(file, failure);', why: 'the log does not ask for the mode any more, so there is only one kind of failure' },
  { id: 'C27', fn: 'auditLogEnabled', body: '', why: 'PLAN 0.1 no. 12: a damaged config.json does not stop the log' },
  { id: 'C28', fn: 'workbenchAuditJournal', from: "  return WorkDataJournals.create({ file, context: { kind: 'audit-log'", to: '    validateSealedLine:', put: "  return WorkDataJournals.create({ file, context: { kind: 'audit-log' } });", why: '`auditLogEnabled` is gone' },
  { id: 'C29', fn: 'recoverWorkbenchAudit', body: '', why: '`recoveryPending()` could only be true after a sealed append' },
  { id: 'C30', fn: 'writeWorkbenchLogChunks', from: '      // Only refusals already observed when this read', to: '      }', put: '', why: 'the second look after an unreadable policy has no case any more' },
  { id: 'C31', fn: 'writeWorkbenchLogChunks', old: "      await recoverWorkbenchAudit(journal);\n", put: '', why: '' },
  { id: 'C32', fn: 'flushWorkbenchLogs', from: '    const policyFailures = [...auditLogFailures]', to: '    logStream.write({ barrier: true, finish, policyFailures });', put: '    logStream.write({ barrier: true, finish });', why: '' });
add('06-provider-engine.js',
  { id: 'C33', fn: 'sweepLogsStore', old: "    if (proof.sealedTail || proof.tornReserved) throw auditLogError(", put: "    if (proof.tornReserved) throw auditLogError(", why: '`sealedTail` is not reported any more; half a sealed row still stops the deletion' });
add('08-agent-runs.js',
  { id: 'C34', fn: 'agentRunEventsArchiveText', body: "async function agentRunEventsArchiveText(sessionId, runId, operation) {\n  const text = zlib.gunzipSync(await agentRunEventsArchiveStore(sessionId, runId, operation).read()).toString('utf8');\n  for (const line of text.split('\\n')) {\n    const probe = WorkDataRecords.lineProbe(); probe.feed(Buffer.from(line));\n    if (probe.reserved()) WorkDataStore.refuseSealed();\n  }\n  return text;\n}", why: '`decodeRecordLine` and `MAX_RECORD_BYTES` go' },
  { id: 'C35', fn: 'syncRunEventSeqWithin', from: '  if (journal.recoveryPending()) {', to: '  } else {', put: '  {', why: 'only the branch goes, the reading of the tail stays word for word (9c takes out the braces)' });
add('13i-steward-inbox.js',
  { id: 'C36', fn: 'stewardLoadState', from: '  const recovering = journal.recoveryPending();', to: '  if (stewardRuntime.loaded && !recovering) return;', put: '  await journal.preflight(operation);\n  if (stewardRuntime.loaded) return;', why: 'PLAN 0.1 no. 8: only the lines that ask `recoveryPending()`' },
  { id: 'C37', fn: 'stewardLoadState', from: '  let rows, recovered, recoveredMax = 0;', to: '  } else rows = await stewardReadInboxRows(operation);', put: '  const rows = await stewardReadInboxRows(operation);', why: '' },
  { id: 'C38', fn: 'stewardLoadState', from: '  const carried = recovering ?', to: '  if (carried) Object.assign(stewardRuntime, carried);', put: '  stewardResetRuntimeState();', why: '' },
  { id: 'C39', fn: 'stewardLoadState', from: '  stewardRuntime.inboxSeq = Math.max(stewardRuntime.inboxSeq, recoveredMax);', to: '  stewardRuntime.inboxSeq = Math.max(stewardRuntime.inboxSeq, recoveredMax);', put: '', why: '' },
  { id: 'C40', fn: 'stewardLoadState', from: '  if (recovering) {', to: '  }', put: '', why: '' });
add('13s-scheduler.js',
  { id: 'C41', fn: 'schedulerFireJournal', from: '    onRollbackFailure:', to: '    onRollbackFailure:', put: '', why: 'nobody calls it' },
  { id: 'C42', fn: 'schedulerFirePreflight', from: '      if (journal.recoveryPending()) {', to: '      }', put: '', why: 'PLAN 0.1 no. 8. The cut of half a last row right below (defect 26) stays' });
add('13ap-session-fulltext-index.js',
  { id: 'C43', old: "root:()=>paths.sessions,keys:workDataKeys,writeJson:atomicWriteJson,", put: "root:()=>paths.sessions,writeJson:atomicWriteJson,", why: 'the key object goes (C10); `keys:host.keys` in `storage` becomes undefined and is not read' });
module.exports = { rows };
