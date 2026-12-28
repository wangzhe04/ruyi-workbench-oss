#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness'), { openLab } = require('./lib/one-folder-lab');
const t = createRunner('PERMISSION FILE CALLS');

async function main() {
  const lab = await openLab({ config: { permissionMode: 'default', allowOutsideWorkspace: true } });
  try {
    const main = lab.project('main'), folder = path.join(lab.project('more'), 'drafts'), file = path.join(folder, 'a.txt');
    fs.mkdirSync(folder);
    fs.writeFileSync(file, 'old');
    lab.plan.review = [{ call: ['file_delete', { path: folder, recursive: true }] }];
    const turn = lab.turn(main, 'review');
    const question = await lab.until('file question', () => turn.events.find(event => event.type === 'permission_request'));
    const impact = question.fileImpact;
    t.ok(impact?.partial === false && impact.paths.length === 1 && impact.paths[0] === file && impact.bytes === 3, 'The question names and counts the file in the allowed folder');
    fs.writeFileSync(file, 'revised');
    await lab.api('/api/permission/decision', { requestId: question.requestId, behavior: 'allow' });
    await turn.done;
    t.ok(lab.steps.review[0].result?.code === 'workspace_file_changed' && fs.readFileSync(file, 'utf8') === 'revised', 'The revised file stays in place');
  } finally { await lab.close(); }
}
main().catch(error => t.fail(String(error.stack || error))).finally(() => t.done({ exit: true }));
