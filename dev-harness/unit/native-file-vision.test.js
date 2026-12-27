'use strict';
require('../lib/self-isolate-home.js');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-native-vision-'));
const ws = path.join(root, 'workspace');
const home = path.join(root, 'data');
fs.mkdirSync(ws); fs.mkdirSync(home);
process.env.RUYI_HOME = home;
process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
if (process.env.RUYI_NATIVE_READ_TEST_PYTHON) process.env.RUYI_BUNDLED_PYTHON = process.env.RUYI_NATIVE_READ_TEST_PYTHON;
const app = process.env.RUYI_TEST_SERVER_JS ? path.dirname(path.resolve(process.env.RUYI_TEST_SERVER_JS))
  : path.resolve(__dirname, '../../ruyi-workbench/app');
const internals = require('../lib/server-internals').loadServerInternals(['module', 'handleApi', 'RUNTIME', 'recordSessionExecutionOwner', 'registerSessionExecutionChild', 'activeChildren', 'turnSettlers', 'InternalMcpRelay']);
const srv = internals.module.exports;
const V = srv.dispatchTestHooks.VisualPipeline;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
fs.writeFileSync(path.join(ws, 'pic.png'), png);
fs.writeFileSync(path.join(ws, 'renamed.dat'), png);
const config = { defaultWorkspace: ws, workspaces: [{ path: ws, read: true, write: true, execute: true }], permissionMode: 'bypass',
  includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [],
  toolLoadingMode: 'full', allowDesktopTools: false, stewardEnabledV1: true, stewardThreadBriefV1: false };
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
const ctx = () => ({ config, workingDir: ws, session: { id: 'visiontest', cwd: ws }, signal: null });
const read = args => srv.toolCall('file_read', args, ctx());
const py = process.env.RUYI_BUNDLED_PYTHON || 'python';
const available = cp.spawnSync(py, ['-I', '-B', '-c', 'import zipfile'], { windowsHide: true }).status === 0;
const pillowAvailable = available && cp.spawnSync(py, ['-I', '-B', '-c', 'import PIL'], { windowsHide: true }).status === 0;
const pdfAvailable = available && cp.spawnSync(py, ['-I', '-B', '-c', 'import pdfplumber, reportlab, PIL'], { windowsHide: true }).status === 0;
after(() => fs.rmSync(root, { recursive: true, force: true }));

if (available) {
  const fixtures = cp.spawnSync(py, ['-I', '-B', '-X', 'utf8', '-c', String.raw`
import sys, os, zipfile, base64
d=sys.argv[1]; pic=base64.b64decode(sys.argv[2])
parts={
 'sample.docx': {'word/document.xml': '<document><p>Hello 文档</p><p>Second paragraph</p></document>', 'word/media/pic1.png':pic,'word/media/pic2.png':pic,'word/media/pic3.png':pic},
 'sample.pptx': {'ppt/presentation.xml':'<presentation/>','ppt/slides/slide1.xml':'<slide><p>Slide 1 chart</p></slide>','ppt/media/pic.png':pic},
 'sample.xlsx': {'xl/workbook.xml':'<workbook/>','xl/sharedStrings.xml':'<sst><si><t>Header</t></si></sst>','xl/worksheets/sheet1.xml':'<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>1+1</f><v>2</v></c></row></worksheet>','xl/media/pic.png':pic},
 'sample.odt': {'content.xml':'<document><p>ODF paragraph</p></document>','Pictures/pic.png':pic},
 'entities.docx': {'word/document.xml':'<!DOCTYPE document [<!ENTITY x "secret">]><document><p>&x;</p></document>'},
 'bomb.docx': {'word/document.xml':'<document><p>'+'x'*(9*1024*1024)+'</p></document>'},
}
for name, entries in parts.items():
 with zipfile.ZipFile(os.path.join(d,name),'w',zipfile.ZIP_DEFLATED) as z:
  for n, data in entries.items(): z.writestr(n,data)
`, ws, png.toString('base64')], { encoding: 'utf8', windowsHide: true });
  assert.equal(fixtures.status, 0, fixtures.stderr);
}

test('native image bytes, renamed image, bounds, errors and read-only proxy', async () => {
  const offered = srv.buildOpenAiTools(config, null, {});
  assert.ok(srv.createToolLoadingState({ ...config, toolLoadingMode: srv.defaultConfig().toolLoadingMode }, '这张照片里有什么', null, offered, null, null).current().some(t => t.function.name === 'file_read'));
  for (const name of ['pic.png', 'renamed.dat']) {
    const r = await read({ path: name });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.mode, 'image');
    assert.deepEqual(V.extractToolImages(r), ['data:image/png;base64,' + png.toString('base64')]);
    assert.ok(!JSON.stringify(V.stripToolImageFields(r)).includes(png.toString('base64')));
    assert.match(JSON.stringify(V.stripToolImageFields(r, 'no-vision')), /model has no vision/);
  }
  const quiet = await read({ path: 'pic.png', includeImages: false });
  assert.equal(V.extractToolImages(quiet).length, 0);
  assert.equal((await read({ path: 'missing.png' })).code, 'not_found');
  fs.writeFileSync(path.join(ws, 'huge.png'), Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.equal((await read({ path: 'huge.png' })).code, 'file_too_large');
  const proxy = await srv.toolCall('tool_invoke_read', { name: 'file_read', arguments: { path: 'pic.png' } }, ctx());
  assert.equal(V.extractToolImages(proxy).length, 1);
});

test('local Markdown/HTML links opt in, paginate and retain per-target permission checks', async () => {
  fs.writeFileSync(path.join(root, 'outside.png'), png);
  fs.writeFileSync(path.join(ws, 'links.md'), '![local](pic.png)\n![outside](../outside.png)\n![remote](https://example.invalid/pic.png)');
  assert.equal(V.extractToolImages(await read({ path: 'links.md' })).length, 0);
  const remoteConfig = { ...config, providers: [{ id: 'p', baseUrl: 'https://example.invalid/v1', model: 'v' }], activeProvider: 'p' };
  const r = await srv.toolCall('file_read', { path: 'links.md', includeImages: true, imageLimit: 2 }, { ...ctx(), config: remoteConfig });
  assert.equal(r.ok, true);
  assert.equal(r.images.length, 1);
  assert.equal(r.nextImageOffset, 2);
  assert.equal(r.imageWarnings.length, 1, 'outside-workspace link denied');
  const last = await read({ path: 'links.md', includeImages: true, imageOffset: r.nextImageOffset });
  assert.equal(last.imageWarnings[0].code, 'non_local_image');
  fs.writeFileSync(path.join(ws, 'page.html'), '<img src="pic.png">');
  assert.equal((await read({ path: 'page.html', includeImages: true })).images.length, 1);
});

test('linked image reads return several images and resume exactly at the byte budget', async () => {
  const bytes = Buffer.alloc(3 * 1024 * 1024 + 5);
  png.copy(bytes);
  const names = ['large-a.png', 'large-b.png', 'large-c.png'];
  for (const name of names) fs.writeFileSync(path.join(ws, name), bytes);
  const links = [...Array(1050).fill('pic.png'), ...names];
  fs.writeFileSync(path.join(ws, 'large-links.md'), links.map(name => '![](' + name + ')').join('\n'));
  const args = { path: 'large-links.md', includeImages: true, imageLimit: 12 };
  const first = await read(args);
  assert.deepEqual(first.images.map(image => image.source), ['pic.png', ...names.slice(0, 2)]);
  assert.equal(first.totalImages, 4);
  assert.equal(first.imageBudgetReached, true);
  assert.equal(first.nextImageOffset, 3);
  const next = await read({ ...args, imageOffset: first.nextImageOffset });
  assert.deepEqual(next.images.map(image => image.source), [names[2]]);
  assert.equal(next.nextImageOffset, undefined);
});

test('OOXML/ODF text and embedded media; continuation; malicious/corrupt archives', { skip: !available }, async () => {
  for (const [name, text] of [['sample.docx', 'Hello 文档'], ['sample.pptx', 'Slide 1 chart'], ['sample.xlsx', 'A1: Header'], ['sample.odt', 'ODF paragraph']]) {
    const r = await read({ path: name });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(r.content.includes(text), r.content);
    assert.ok(r.images.length > 0);
  }
  assert.equal((await read({ path: 'sample.docx' })).images.length, 3);
  const r = await read({ path: 'sample.docx', limit: 12, imageLimit: 2 });
  assert.equal(r.truncated, true);
  assert.equal(r.nextImageOffset, 2);
  const next = await read({ path: 'sample.docx', offset: r.nextOffset, imageOffset: r.nextImageOffset });
  assert.equal(next.images[0].name, 'word/media/pic3.png');
  assert.equal(next.nextImageOffset, undefined);
  assert.equal((await read({ path: 'sample.docx', includeImages: false })).images.length, 0);
  for (const name of ['entities.docx', 'bomb.docx']) assert.equal((await read({ path: name })).code, 'document_invalid');
  fs.writeFileSync(path.join(ws, 'invalid.docx'), 'PK\x03\x04broken');
  assert.equal((await read({ path: 'invalid.docx' })).code, 'document_invalid');
});

test('PDF text + rendered scan/chart pages and page continuation', { skip: !pdfAvailable }, async () => {
  const made = cp.spawnSync(py, ['-I', '-B', '-c', String.raw`
import sys
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
import io,base64
c=Canvas(sys.argv[1],pagesize=(300,400))
for i in range(3):
 if i != 1: c.drawString(20,350,'Page '+str(i+1))
 c.drawImage(ImageReader(io.BytesIO(base64.b64decode(sys.argv[2]))),20,20,200,200)
 c.showPage()
c.save()
`, path.join(ws, 'pages.pdf'), png.toString('base64')], { windowsHide: true, encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const full = await read({ path: 'pages.pdf', pageLimit: 12 });
  assert.equal(full.images.length, 3);
  assert.equal(full.nextPageOffset, undefined);
  const r = await read({ path: 'pages.pdf', pageLimit: 2 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.totalPages, 3);
  assert.equal(r.nextPageOffset, 3);
  assert.equal(r.images.length, 2, 'includes scan-only second page');
  assert.equal(r.imageWarnings.length, 0);
  assert.match(r.content, /Page 1/);
  const last = await read({ path: 'pages.pdf', pageOffset: r.nextPageOffset, includeImages: false });
  assert.match(last.content, /Page 3/);
  assert.equal(last.nextPageOffset, undefined);
  assert.equal(last.images.length, 0);
});

test('BMP/TIFF/ICO convert to provider-compatible PNG without desktop tools', { skip: !pillowAvailable }, async () => {
  const made = cp.spawnSync(py, ['-I', '-B', '-c', String.raw`
import sys,os
from PIL import Image
im=Image.new('RGB',(32,32),'red')
for ext in ['bmp','tiff','ico']: im.save(os.path.join(sys.argv[1],'convert.'+ext))
`, ws], { windowsHide: true, encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  for (const ext of ['bmp', 'tiff', 'ico']) {
    const r = await read({ path: 'convert.' + ext });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.images[0].mimeType, 'image/png');
    assert.match(V.extractToolImages(r)[0], /^data:image\/png;base64,/);
  }
});

test('native FBX returns scene rows, stable revisions and deterministic geometry previews', {
  skip: process.platform !== 'win32' || !fs.existsSync(path.join(app, '../resources/native-fbx/ruyi-fbx-inspect.exe')),
}, async () => {
  const fixture = '; FBX 7.4.0 project file\n' + String.raw`
FBXHeaderExtension: {
    FBXHeaderVersion: 1003
    FBXVersion: 7400
}
GlobalSettings: {
    Version: 1000
    Properties70: {
        P: "UpAxis", "int", "Integer", "",1
        P: "UpAxisSign", "int", "Integer", "",1
        P: "UnitScaleFactor", "double", "Number", "",1
    }
}
Objects: {
    Geometry: 1, "Geometry::Shape", "Mesh" {
        GeometryVersion: 124
        Vertices: *9 { a: 0,0,0,10,0,0,0,20,5 }
        PolygonVertexIndex: *3 { a: 0,1,-3 }
    }
    Model: 2, "Model::Previewable", "Mesh" {
        Version: 232
    }
}
Connections: {
    C: "OO",1,2
    C: "OO",2,0
}
`;
  const file = path.join(ws, 'scene.fbx');
  fs.writeFileSync(file, fixture);
  const first = await read({ path: 'scene.fbx', limit: 1 });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.counts.meshes, 1);
  assert.equal(first.nextOffset, 1);
  const second = await read({ path: 'scene.fbx', offset: first.nextOffset });
  assert.equal(second.mediaRevision, first.mediaRevision);
  assert.equal(second.rows[0].name, 'Previewable');
  assert.equal(second.rows[0].triangles, 1);
  const previews = { path: 'scene.fbx', as: 'image' };
  const visual = await read(previews);
  assert.equal(visual.ok, true, JSON.stringify(visual));
  assert.deepEqual(visual.views, ['x-y', 'x-z', 'z-y']);
  assert.equal(V.extractToolImages(visual).length, 3);
  assert.deepEqual(V.extractToolImages(await read(previews)), V.extractToolImages(visual));
  fs.writeFileSync(file, 'invalid file');
  assert.equal((await read({ path: 'scene.fbx' })).code, 'fbx_parse_failed');
});

test('native subtitle read extracts a bounded WebVTT window without running the video worker', {
  skip: !process.env.FFMPEG_BINARY,
}, async () => {
  const src = path.join(ws, 'synthetic.srt'), target = path.join(ws, 'caption-fixture.mkv');
  fs.writeFileSync(src, '1\n00:00:00,500 --> 00:00:01,000\nFIRST_CAPTION\n\n2\n00:00:03,000 --> 00:00:04,000\nLATER_CAPTION\n');
  const ffmpeg = process.env.FFMPEG_BINARY;
  const r = cp.spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=32x32:d=5', '-i', src,
    '-c:v', 'ffv1', '-c:s', 'srt', '-t', '5', target], { encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  const args = { path: 'caption-fixture.mkv', as: 'text', subtitleStream: 0, subtitleDurationSeconds: 2 };
  const first = await read(args);
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.match(first.content, /FIRST_CAPTION/);
  assert.doesNotMatch(first.content, /LATER_CAPTION/);
  assert.equal(first.timestampsRelativeToStart, true);
  const next = await read({ ...args, startSeconds: 2 });
  assert.equal(next.mediaRevision, first.mediaRevision);
  assert.match(next.content, /LATER_CAPTION/);
  assert.doesNotMatch(next.content, /FIRST_CAPTION/);
  assert.equal((await read(args)).content, first.content);
});

test('actual native image result encodes as Responses input_image and Anthropic base64 image', async () => {
  const r = await read({ path: 'pic.png' });
  const messages = [{ role: 'assistant', content: '', tool_calls: [{ id: 'read1', type: 'function', function: { name: 'file_read', arguments: '{"path":"pic.png"}' } }] },
    { role: 'tool', tool_call_id: 'read1', content: JSON.stringify(V.stripToolImageFields(r)) },
    { role: 'user', content: V.extractToolImages(r).map(url => ({ type: 'image_url', image_url: { url } })) }];
  const response = srv.providerWireProtocol('responses').encodeMessages({ model: 'vision', messages, stream: true });
  assert.ok(response.input.some(m => (m.content || []).some(p => p.type === 'input_image' && p.image_url.endsWith(png.toString('base64')))));
  const anthropic = srv.providerWireProtocol('anthropic').encodeMessages({ model: 'vision', messages, stream: true, hasTools: true });
  const parts = anthropic.messages.flatMap(m => m.content);
  assert.ok(parts.some(p => p.type === 'image' && p.source.media_type === 'image/png' && p.source.data === png.toString('base64')));
  assert.ok(parts.some(p => p.type === 'tool_result'));
});

test('native MCP returns real image content blocks, with base64 stripped from JSON text', async () => {
  const host = require('node:http').createServer((req, res) => {
    void internals.handleApi(req, res, new URL(req.url, 'http://local').pathname).catch(() => { if (!res.headersSent) res.writeHead(500); res.end('{}'); });
  });
  await new Promise((resolve, reject) => { host.once('error', reject); host.listen(0, '127.0.0.1', resolve); });
  const prior = { host: internals.RUNTIME.host, port: internals.RUNTIME.port, token: internals.RUNTIME.token };
  Object.assign(internals.RUNTIME, { host: '127.0.0.1', port: host.address().port, token: 'f'.repeat(32) });
  let session, client, child, reg, settle;
  const owner = { promise: new Promise(resolve => { settle = resolve; }), source: 'fixture-cli', driverRunId: 'unit-native-image', phase: 'starting', cancelRequested: false, cancel() { this.cancelRequested = true; } };
  try {
    session = await srv.createSession({ title: 'Synthetic image CLI owner', cwd: ws });
    internals.recordSessionExecutionOwner(session.id, owner);
    const grant = internals.InternalMcpRelay.create({ session, executionOwner: owner, config });
    client = new srv.McpStdioClient({ id: 'native', command: process.execPath, args: [path.resolve(__dirname, '../lib/internal-mcp-fixture.js'), '--cli'],
    env: { RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, ...internals.InternalMcpRelay.launchEnv(grant) }, cwd: ws });
    // start() synchronously spawns before its first await. Register this actual
    // wrapper in the same stack, before the host can process initialize's HTTP
    // verification. Neither the verifier nor McpStdioClient RPC path is replaced.
    const started = client.start(); child = client.child;
    assert.ok(child && child.pid);
    reg = { child, pid: child.pid, kind: 'claude', state: 'running', exited: false, session };
    internals.registerSessionExecutionChild(session.id, reg, owner); internals.InternalMcpRelay.bind(grant, reg, owner);
    await started;
    const r = await client._rpc('tools/call', { name: 'file_read', arguments: { path: path.join(ws, 'pic.png') } }, 10000);
    assert.equal(r.isError, false);
    assert.equal(r.content[1].type, 'image');
    assert.equal(r.content[1].data, png.toString('base64'));
    assert.ok(!r.content[0].text.includes(png.toString('base64')));
    assert.match(r.content[0].text, /image attached in MCP content/);
  } finally {
    const closed = child && child.exitCode === null && child.signalCode === null ? new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Image CLI close deadline')), 5000); child.once('close', () => { clearTimeout(timer); resolve(); });
    }) : Promise.resolve();
    try { client?.kill(); await closed; }
    finally {
      if (session && reg && internals.activeChildren.get(session.id) === reg) internals.activeChildren.delete(session.id);
      if (session && internals.turnSettlers.get(session.id) === owner) internals.turnSettlers.delete(session.id);
      settle(); Object.assign(internals.RUNTIME, prior); host.closeAllConnections();
      await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Image host close deadline')), 5000); host.close(error => { clearTimeout(timer); if (error) reject(error); else resolve(); }); });
    }
  }
});

test('main and subagent tool loops send pixels after tool replies; non-vision never sends base64 text', async () => {
  const files = ['pic.png', 'renamed.dat', 'loop3.png', 'loop4.png'];
  for (const name of files.slice(2)) fs.writeFileSync(path.join(ws, name), png);
  const fake = await startFakeProvider({ handler(req) {
    const replies = req.messages.filter(m => m.role === 'tool').length;
    if (!req.stream || replies === files.length) return textFrames('done');
    return toolCallFrames('file_read', { path: path.join(ws, files[replies]) }, 'read_pixels_' + replies);
  } });
  try {
    for (const vision of [true, false]) {
      const provider = { id: 'fake', baseUrl: fake.url, model: 'fake-model', ...(vision ? { vision } : { visionOff: true }) };   // a person's yes, a person's no
      const cfg = { ...config, providers: [provider], activeProvider: 'fake' };
      fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(cfg));
      const session = await srv.createSession({ title: 'pixels', cwd: ws });
      const before = fake.requests.length;
      const main = await srv.runSessionTurn({ sessionId: session.id, message: 'Read pic.png', cwd: ws, source: 'http', onEvent() {} });
      assert.equal(main.result.ok, true, JSON.stringify(main.result));
      const mainReq = fake.requests.slice(before).find(q => q.messages.filter(m => m.role === 'tool').length === files.length);
      assert.ok(mainReq);
      const subBefore = fake.requests.length;
      const sub = await srv.runSubAgentCore({ parentSession: { id: session.id, cwd: ws }, provider, config: cfg, task: 'Read pic.png',
        toolTier: 'read', maxIters: 6, onEvent() {}, subagentId: 'test-vision-sub', depth: 1 });
      assert.equal(sub.ok, true, JSON.stringify(sub));
      const subReq = fake.requests.slice(subBefore).find(q => q.messages.filter(m => m.role === 'tool').length === files.length);
      assert.ok(subReq);
      for (const req of [mainReq, subReq]) {
        const toolIndex = req.messages.findIndex(m => m.role === 'tool');
        assert.ok(!req.messages[toolIndex].content.includes(png.toString('base64')));
        const imageParts = req.messages.flatMap(m => Array.isArray(m.content) ? m.content.filter(p => p.type === 'image_url') : []);
        assert.equal(imageParts.length, vision ? files.length : 0);
        if (vision) assert.equal(req.messages[toolIndex + 1].role, 'user');
        else assert.match(req.messages[toolIndex].content, /model has no vision/);
      }
    }
  } finally { await fake.close(); }
});
