'use strict';
// 走查 W1 #3 / #9(04-visual-pipeline):图像载荷判定与图片附件 MIME。真源码、临时 HOME、零网络;
// VisualPipeline 经 server.js 已导出的 dispatchTestHooks 取,不增加导出面。
//   [P] looksLikeImagePayload 的非 data: 分支不再只看字符集:`{image:'bitnami/postgresql'}` 这类全小写标识符(容器镜像名等)恰好全是 base64
//       字符集,修前被当成截图,生成非法图片块 → provider 400,还写进 providerHistory 反复 400,并抹掉原字段。现在:魔数认得出的是图;
//       认不出时排除全小写标识符形状(镜像名按规范必须全小写)。真图(PNG/JPEG/GIF/WEBP/BMP 的 base64,含 base64url)照旧识别;
//       魔数认不出的未知格式 / 占位串(unit/tool-dispatch-hardening F3 与 vision-loop 夹具锁着的行为)照旧当图。
//   [M] 图片附件的 MIME 以字节魔数为准、扩展名兜底:文件名 .png 字节却是 JPEG 时,Anthropic Messages 协议对 media_type 与字节不符直接 400。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-visual-payload-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { VisualPipeline } = srv.dispatchTestHooks;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
PNG.writeUInt32BE(1, 16); PNG.writeUInt32BE(1, 20);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF'), Buffer.alloc(40, 2)]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(40, 3)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x20, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(40, 4)]);
const BMP = Buffer.concat([Buffer.from('BM'), Buffer.alloc(40, 5)]);

test('[P1] 全小写标识符(镜像名/路径片段)不是图像:不被提取、字段不被抹掉', () => {
  const samples = ['bitnami/postgresql', 'library/ubuntu2204lts', 'nginx-ingress-controller', 'my_module_release_v2', 'registry/team/service-api', 'abcdefghijklmnop'];
  for (const text of samples) {
    const result = { image: text, image_base64: text, screenshot: { image: text }, images: [{ mimeType: 'image/png', data: text }], note: 'keep' };
    assert.deepEqual(VisualPipeline.extractToolImages(result), [], `${text}:不当截图`);
    const stripped = VisualPipeline.stripToolImageFields(result);
    assert.equal(stripped.image, text, `${text}:原字段不被占位文本替换`);
    assert.equal(stripped.image_base64, text);
    assert.equal(stripped.screenshot.image, text);
    assert.equal(stripped.images[0].data, text);
    assert.equal(VisualPipeline.stripToolImageFields(result, 'no-vision').image, text, `${text}:非视觉路径同样不抹`);
  }
  // 太短 / 带非 base64 字符的老规则不变
  for (const text of ['redis/redis', 'nginx:latest', 'C:\\pics\\a.png', 'a b c d e f g h']) assert.deepEqual(VisualPipeline.extractToolImages({ image: text }), [], text);
});

test('[P1b] 魔数认不出的未知格式 / 占位串(混合大小写)照旧当图 —— 既有 F3 行为不被收窄', () => {
  assert.match(VisualPipeline.extractToolImages({ image: 'FAKE_IMAGE_B64' })[0], /^data:image\/png;base64,/, '无任何线索:回落 png');
  assert.match(VisualPipeline.extractToolImages({ screenshot: { image: 'FAKE_IMAGE_B64', format: 'jpeg' } })[0], /^data:image\/jpeg;base64,/, '兄弟键声明的类型生效');
  // 魔数优先于「看起来像标识符」:真 PNG 头即使整串都落在小写标识符字符里也不会被误排除(此处用带大写的真头验证主路径)
  assert.equal(VisualPipeline.extractToolImages({ image: PNG.toString('base64') }).length, 1);
});

test('[P2] 真图照旧识别(PNG/JPEG/GIF/WEBP/BMP,标准 base64 与 base64url),mime 由魔数给出', () => {
  const cases = [[PNG, 'image/png'], [JPEG, 'image/jpeg'], [GIF, 'image/gif'], [WEBP, 'image/webp'], [BMP, 'image/bmp']];
  for (const [buf, mime] of cases) {
    const b64 = buf.toString('base64');
    assert.deepEqual(VisualPipeline.extractToolImages({ image: b64 }), [`data:${mime};base64,${b64}`], `${mime}:顶层 image`);
    assert.equal(VisualPipeline.extractToolImages({ screenshot: { image: b64 } }).length, 1, `${mime}:screenshot.image`);
    assert.equal(VisualPipeline.extractToolImages({ images: [{ data: b64 }] }).length, 1, `${mime}:images[].data`);
    const stripped = VisualPipeline.stripToolImageFields({ image: b64, w: 1 });
    assert.notEqual(stripped.image, b64, `${mime}:真图仍会被占位替换(视觉路径另走图片消息)`);
  }
  const urlSafe = Buffer.concat([PNG, Buffer.from([0xfb, 0xff, 0xfe])]).toString('base64url');
  assert.equal(VisualPipeline.extractToolImages({ image: urlSafe }).length, 1, 'base64url 字符集的真图也认');
  // data: 分支不变:声明 image/* 就算图;非 image 的 data URI 不算
  assert.equal(VisualPipeline.extractToolImages({ image: 'data:image/png;base64,AAAA' }).length, 1);
  assert.deepEqual(VisualPipeline.extractToolImages({ image: 'data:text/plain;base64,AAAA' }), []);
});

test('[P3] sniffImageMime:五种魔数各一,其余空串', () => {
  const sniff = b => VisualPipeline.sniffImageMime(b.toString('base64'));
  assert.deepEqual([PNG, JPEG, GIF, WEBP, BMP].map(sniff), ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);
  assert.equal(VisualPipeline.sniffImageMime(Buffer.from('<svg xmlns="x"></svg>').toString('base64')), '');
  assert.equal(VisualPipeline.sniffImageMime('bitnami/postgresql'), '');
});

test('[M] 图片附件 MIME:字节魔数优先,扩展名兜底', async () => {
  const dir = path.join(root, 'att');
  fs.mkdirSync(dir, { recursive: true });
  const write = (name, buf) => { const p = path.join(dir, name); fs.writeFileSync(p, buf); return { name, path: p }; };
  const mimeOf = async att => {
    const parts = await VisualPipeline.buildUserContentParts('hi', [att]);
    const img = parts.find(p => p.type === 'image_url');
    assert.ok(img, `${att.name}:产出了图片块`);
    return /^data:([^;]+);base64,/.exec(img.image_url.url)[1];
  };
  assert.equal(await mimeOf(write('shot.png', JPEG)), 'image/jpeg', '.png 却是 JPEG 字节 → image/jpeg(修前按扩展名发 image/png,Anthropic 400)');
  assert.equal(await mimeOf(write('photo.jpg', PNG)), 'image/png', '.jpg 却是 PNG 字节 → image/png');
  assert.equal(await mimeOf(write('real.png', PNG)), 'image/png', '名实相符不变');
  // 165 号文 62 点:服务商一定不收的字节不发(修前按扩展名发出去,回 400,而且它留在历史里,这条线程从此每句话都是 400)。
  for (const [name, bytes] of [['anim.gif', Buffer.alloc(64, 9)], ['empty.png', Buffer.alloc(0)], ['iphone.jpg', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(64)])]]) {
    const parts = await VisualPipeline.buildUserContentParts('hi', [write(name, bytes)]);
    assert.deepEqual(parts.map(p => p.type), ['text'], name); assert.ok(parts[0].text.includes(name) && /PNG/.test(parts[0].text), parts[0].text);
  }
  // sendPath(上传时压缩出的派生件)的 mime 跟实际发送的文件走
  const orig = write('big.png', PNG);
  const derived = write('big.sent.jpg', JPEG);
  assert.equal(await mimeOf({ ...orig, sendPath: derived.path }), 'image/jpeg', '派生件按它自己的字节');
});

test('[M2] 165 号文 62 点:BMP 转成 PNG 再发;历史里已经躺着的那一张也一样,线程重新能用', { skip: process.platform !== 'win32' }, async () => {
  const bmp = Buffer.alloc(54 + 2 * 8); bmp.write('BM'); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(2, 18); bmp.writeInt32LE(2, 22); bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28); bmp.fill(200, 54);
  const file = path.join(root, 'paint.bmp'); fs.writeFileSync(file, bmp);
  const of = part => { const bytes = Buffer.from(part.image_url.url.split(',')[1], 'base64'); return [part.image_url.url.split(';')[0], VisualPipeline.imageSizeFromBuffer(bytes)]; };
  const parts = await VisualPipeline.buildUserContentParts('hi', [{ name: 'paint.bmp', path: file }]); assert.deepEqual(of(parts[1]), ['data:image/png', { width: 2, height: 2 }]);
  const inline = (mime, bytes) => ({ type: 'image_url', image_url: { url: `data:${mime};base64,${bytes.toString('base64')}` } });
  const history = [{ role: 'user', content: [{ type: 'text', text: 'old' }, inline('image/bmp', bmp), inline('image/png', Buffer.alloc(0)), inline('image/jpeg', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(64)])), inline('image/png', PNG)] }];
  await VisualPipeline.fitRetainedImages(history); const [, first, ...rest] = history[0].content;
  assert.deepEqual(of(first), ['data:image/png', { width: 2, height: 2 }]); assert.deepEqual(rest.map(part => part.type), ['text', 'text', 'image_url']); assert.deepEqual(rest[2], inline('image/png', PNG));
});

test('visual history pressure removes only enough old inline bytes and preserves a new batch', () => {
  const image = (bytes, label) => ({ role: 'user', content: [
    { type: 'text', text: label },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,' + 'A'.repeat(bytes) } },
  ] });
  const mib = 1024 * 1024;
  const reply = { role: 'tool', tool_call_id: 't', content: '{"ok":true}' };
  const history = [image(5 * mib, 'oldest'), image(5 * mib, 'old'), image(5 * mib, 'recent'),
    { role: 'assistant', tool_calls: [{ id: 't' }] }, reply];
  const fresh = [image(5 * mib, 'new 1'), image(5 * mib, 'new 2')];
  const batchStart = history.length;
  const recent = history[2].content[1];
  history.push(...fresh);
  assert.equal(VisualPipeline.pruneOldImages(history, batchStart), 1);
  assert.equal(history[0].content[1].type, 'text');
  assert.equal(history[0].content[0].text, 'oldest');
  assert.equal(history[2].content[1], recent);
  assert.equal(history[4], reply);
  assert.equal(history[5].content[1].type, 'image_url');
  assert.equal(VisualPipeline.pruneOldImages(history, batchStart), 0);
  const oversized = image(25 * mib, 'unsent');
  const nextStart = history.length;
  history.push(oversized);
  assert.equal(VisualPipeline.pruneOldImages(history, nextStart), 4);
  assert.equal(oversized.content[1].type, 'image_url');
  history.push({ role: 'user', content: 'Continue' });
  assert.equal(VisualPipeline.pruneOldImages(history, history.length - 1), 0);
  assert.equal(oversized.content[1].type, 'image_url');
});

test('visual history provider budgets expand direct routes and honor overrides and fallbacks', () => {
  const { providerVisionHistoryBudgetBytes, sanitizeProvider } = require('../lib/server-internals').loadServerInternals(
    ['providerVisionHistoryBudgetBytes', 'sanitizeProvider']);
  const mib = 1024 * 1024;
  const direct = { id: 'work', baseUrl: 'https://api.openai.com/v1' };
  assert.equal(providerVisionHistoryBudgetBytes(direct), 96 * mib);
  assert.equal(providerVisionHistoryBudgetBytes({ baseUrl: 'https://api.anthropic.com/v1' }), 80 * mib);
  assert.equal(providerVisionHistoryBudgetBytes({ ...direct, extraBaseUrls: ['https://proxy.invalid'] }), 24 * mib);
  assert.equal(providerVisionHistoryBudgetBytes({ baseUrl: 'https://api.openai.com.proxy.invalid/v1' }), 24 * mib);
  assert.equal(providerVisionHistoryBudgetBytes(sanitizeProvider({ ...direct, visionHistoryBudgetMiB: '48' })), 48 * mib);
  assert.equal(sanitizeProvider({ ...direct, visionHistoryBudgetMiB: 10000 }).visionHistoryBudgetMiB, 96);
  assert.equal(sanitizeProvider({ ...direct, visionHistoryBudgetMiB: '' }).visionHistoryBudgetMiB, undefined);
  const img = () => ({ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + 'A'.repeat(8 * mib) } }] });
  const history = [img(), img(), img(), img(), img()];
  assert.equal(VisualPipeline.pruneOldImages(history, 4, 48 * mib), 0);
  assert.equal(history[0].content[0].type, 'image_url');
  assert.equal(VisualPipeline.pruneOldImages(history, null, 24 * mib), 3);
  assert.equal(history.at(-1).content[0].type, 'image_url');
  assert.equal(VisualPipeline.pruneOldImages(history, null, 24 * mib), 0);
});

process.on('exit', () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } });

test('cache: repeated screenshot batches retire in groups and preserve every fresh image',()=>{
  for (const apiStyle of ['chat','responses']) {
    const wire=srv.providerWireProtocol({apiStyle}), history=[];
    let previous=[],stable=0,images=0;
    for (let i=0;i<36;i++) {
      const url='data:image/png;base64,iVBOR'+String(i);
      history.push({role:'user',content:[{type:'text',text:'frame '+i},{type:'image_url',image_url:{url}}]});
      VisualPipeline.pruneOldImages(history,history.length-1);
      const body=wire.encodeMessages({model:'fixture',messages:history,stream:true});
      const rows=(body.messages||body.input).map(m=>JSON.stringify(m));
      if (i && previous.every((m,index)=>rows[index]===m)) stable++;
      images+=rows.filter(m=>m.includes('data:image/')).length;
      assert.ok(rows.at(-1).includes(url));
      previous=rows;
      history.push({role:'assistant',content:'ok'});
    }
    assert.equal(stable,32);
    assert.equal(images,261);
  }
});
test('a large unconsumed image batch is never replaced by a text-only summary',()=>{
  const history=[{role:'user',content:'prior'},{role:'assistant',content:'done'}];
  const pictures=Array.from({length:18},(_,i)=>({role:'user',content:[{type:'text',text:'frame '+i},{type:'image_url',image_url:{url:'data:image/png;base64,live'}}]}));
  history.push(...pictures);
  for (const trigger of ['auto','forced_400']) {
    const plan=srv.CompactionPlan.create({trigger,pendingInput:true,history,budgetOverride:9000,config:srv.defaultConfig()});
    assert.deepEqual(plan.kept,pictures);
    assert.equal(srv.CompactionPlan.reseed(plan,'summary').at(-1),pictures.at(-1));
  }
});
test('text-only replay omits media without changing saved messages or tool pairs',()=>{
  const original=[{role:'user',content:[{type:'text',text:'task'},{type:'input_image',image_url:'data:image/png;base64,raw'},
    {type:'video_url',video_url:{url:'data:video/mp4;base64,raw'}}]},{role:'assistant',content:'answer'}];
  const view=VisualPipeline.textOnlyHistory(original);
  assert.ok(view[0].content.includes('task'));
  assert.ok(!JSON.stringify(view).includes('base64'));
  assert.equal(view[1],original[1]);
  assert.equal(original[0].content.length,3);
});

test('8000 pixel bound uses actual bytes, preserves original and reuses model copies', async t => {
  const { deflateSync, crc32 } = require('node:zlib');
  const word = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const chunk = (kind,data) => {
    const body = Buffer.concat([Buffer.from(kind),data]);
    return Buffer.concat([word(data.length),body,word(crc32(body))]);
  };
  const png = (w,h) => Buffer.concat([PNG.subarray(0,8),
    chunk('IHDR', Buffer.concat([word(w),word(h),Buffer.from([8,2,0,0,0])])), chunk('IDAT',deflateSync(Buffer.alloc((3*w+1)*h))), chunk('IEND',Buffer.alloc(0))]);
  const uri = b => 'data:image/png;base64,' + b.toString('base64');
  const dimensions = p => VisualPipeline.imageSizeFromBuffer(Buffer.from(p.image_url.url.split(',')[1], 'base64'));
  const same = uri(png(8000, 8));
  assert.equal((await VisualPipeline.modelImageParts([same]))[0].image_url.url, same);
  const src = png(16,16000);
  const name = path.join(root,'long.png');
  fs.writeFileSync(name,src);
  t.after(() => fs.unlinkSync(name));
  const parts = await VisualPipeline.buildUserContentParts('inspect', [{ path: name, name: 'long.png' }]);
  assert.deepEqual(fs.readFileSync(name),src);
  const history = [{role:'user',content:[{type:'image_url',image_url:{url:uri(png(16000,16))}}]}];
  await VisualPipeline.fitRetainedImages(history);
  if (process.platform === 'win32' || parts[1].type === 'image_url') {
    assert.deepEqual(dimensions(parts[1]),{ width:8,height:8000 });
    assert.deepEqual(dimensions(history[0].content[0]),{ width:8000,height:8 });
  } else {
    assert.match(parts[1].text, /未发送/);
    assert.match(history[0].content[0].text, /未发送/);
  }
  const responses = [{ role: 'user', content: [{ type: 'input_image', image_url: uri(src), detail: 'low' }] }];
  await VisualPipeline.fitRetainedImages(responses);
  const img = responses[0].content[0];
  if (parts[1].type === 'image_url') {
    assert.equal(img.type, 'input_image');
    assert.equal(img.detail, 'low');
    assert.deepEqual(dimensions({ image_url: { url: img.image_url } }), { width: 8, height: 8000 });
  } else assert.match(img.text, /未发送/);
  const prior = history[0].content[0];
  await VisualPipeline.fitRetainedImages(history);
  assert.equal(history[0].content[0],prior);
});
// A package without the bundled Python (Slim) scales with Windows' own decoder. As PNG a photo is far above 5 MB.
test('a large photo is scaled as JPEG, small enough and upright, without the bundled Python', { skip: process.platform !== 'win32' }, async t => {
  const none = path.join(root, 'no-runtime'), name = path.join(root, 'phone.jpg'), before = process.env.RUYI_MEDIA_RUNTIME_ROOT;
  fs.mkdirSync(none, { recursive: true }); process.env.RUYI_MEDIA_RUNTIME_ROOT = none;
  t.after(() => { if (before === undefined) delete process.env.RUYI_MEDIA_RUNTIME_ROOT; else process.env.RUYI_MEDIA_RUNTIME_ROOT = before; });
  // 9000x3000 noise, stored lying on its side with EXIF orientation 6 as a phone does: shown upright it is 3000x9000. The first 600 columns are white.
  const make = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName PresentationCore
    $w=9000; $h=3000; $noise=New-Object byte[] ($w*64); [Random]::new(1).NextBytes($noise); $row=New-Object byte[] ($w*$h)
    for($y=0;$y -lt $h;$y++){ [Buffer]::BlockCopy($noise,($y%64)*$w,$row,$y*$w,$w) }
    $white=New-Object byte[] 600; for($i=0;$i -lt 600;$i++){$white[$i]=255}; for($y=0;$y -lt $h;$y++){ [Buffer]::BlockCopy($white,0,$row,$y*$w,600) }
    $b=[Windows.Media.Imaging.BitmapSource]::Create($w,$h,96,96,[Windows.Media.PixelFormats]::Gray8,$null,$row,$w)
    $m=[Windows.Media.Imaging.BitmapMetadata]::new('jpg'); $m.SetQuery('/app1/ifd/{ushort=274}',[uint16]6)
    $e=[Windows.Media.Imaging.JpegBitmapEncoder]::new(); $e.QualityLevel=20; $e.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($b,$null,$m,$null))
    $s=[IO.File]::Create('${name}'); $e.Save($s); $s.Close()`;
  const { execFileSync } = require('node:child_process');
  const ps = script => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from("$ProgressPreference='SilentlyContinue';" + script, 'utf16le').toString('base64')], { encoding: 'utf8' });
  ps(make);
  const parts = await VisualPipeline.buildUserContentParts('look', [{ path: name, name: 'phone.jpg' }]);
  assert.equal(parts[1].type, 'image_url', JSON.stringify(parts[1]).slice(0, 200));
  const bytes = Buffer.from(parts[1].image_url.url.split(',')[1], 'base64'), size = VisualPipeline.imageSizeFromBuffer(bytes);
  assert.match(parts[1].image_url.url, /^data:image\/jpeg;/); assert.ok(bytes.length <= 5 * 1024 * 1024);
  assert.ok(size.height <= 8000 && Math.abs(size.height / size.width - 3) < 0.02, JSON.stringify(size));
  const out = path.join(root, 'sent.jpg'); fs.writeFileSync(out, bytes);
  const at = ps(`Add-Type -AssemblyName System.Drawing; $b=[Drawing.Bitmap]::new('${out}'); $b.GetPixel([int]($b.Width/2),20).R; $b.Dispose()`);
  assert.ok(Number(at) > 240, 'the white edge is on top: ' + at);
});
// The rows as 09 / 08 / 07 write them: the turn prompt carries the send-time line.
const shot = (text, n = 1) => ({ role: 'user', content: [{ type: 'text', text },
  ...Array.from({ length: n }, () => ({ type: 'image_url', image_url: { url: 'data:image/png;base64,' + 'A'.repeat(64) } }))] });
const opening = (text, n, locale) => shot(text + '\n\n' + getPromptPack(locale).turnTime(localTurnTimeParts(Date.now())), n);
const images = history => history.map(row => Array.isArray(row.content) ? row.content.filter(p => p.type === 'image_url').length : 0);
const { getPromptPack, localTurnTimeParts, evaporateHistory } = require('../lib/server-internals').loadServerInternals(
  ['getPromptPack', 'localTurnTimeParts', 'evaporateHistory']);
for (const locale of ['zh-CN', 'en-US']) {
  test('image count pressure retires tool screenshots and keeps the uploads of the current turn ' + locale, () => {
    const history = [shot('[以下是工具 screenshot 返回的图像（来源与页码见工具结果）]', 3), opening('older', 2, locale), { role: 'assistant', content: 'ok' },
      opening('compare these', 14, locale)];
    assert.equal(VisualPipeline.pruneOldImages(history, null), 0);
    history.push({ role: 'assistant', content: 'done' }, opening('and in plain words?', 0, locale));
    assert.equal(VisualPipeline.pruneOldImages(history, null), 0, 'a text follow-up keeps the uploads');
    history.push(shot('[用户插话] this one too'));
    let retired = 0;
    for (let i = 0; i < 9; i++) {
      history.push(shot(i % 2 ? '[工具 file_read 返回的图像，来源与页码见工具结果]' : '[以下是工具 screenshot 返回的图像（来源与页码见工具结果）]'));
      retired += VisualPipeline.pruneOldImages(history, history.length - 1);
    }
    assert.ok(retired > 0);
    const left = images(history);
    assert.deepEqual([left[0], left[3], left[6], left.at(-1)], [0, 14, 1, 1]);
  });
  test('automatic compaction leaves the images of the current turn and the protected tail ' + locale, () => {
    const call = id => ({ role: 'assistant', content: '', tool_calls: [{ id }] });
    const rows = () => [opening('old', 1, locale), { role: 'assistant', content: 'seen' }, opening('older still', 0, locale), { role: 'assistant', content: 'yes' },
      opening('look', 2, locale), call('a'), { role: 'tool', tool_call_id: 'a', content: 'a' }, shot('[以下是工具 a 返回的图像（来源与页码见工具结果）]'),
      call('b'), { role: 'tool', tool_call_id: 'b', content: 'b' }, shot('[以下是工具 b 返回的图像（来源与页码见工具结果）]'), call('c'), { role: 'tool', tool_call_id: 'c', content: 'c' }];
    const auto = rows(), overflow = rows(), tail = rows().slice(0, 3);
    evaporateHistory(auto, { media: 'auto' });
    assert.deepEqual(images(auto).filter(Boolean), [2, 1, 1]);
    evaporateHistory(overflow, { media: 'overflow' });
    assert.deepEqual(images(overflow).filter(Boolean), []);
    evaporateHistory(tail, { media: 'auto' });
    assert.equal(images(tail)[0], 1, 'the last exchange is protected');
  });
}
