'use strict';
// 整份 JSON 的写入(155 号文 BS-02 后半):写之前要确认旧文件不是密文,但不为此把旧文件
// 整份解码、解析,同一次写入也不读第二遍。
// 前半是判定表:每一种旧内容能不能被明文覆盖。JSON 读写都去掉开头的 BOM。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { loadWorkDataChunks } = require('../lib/work-data-chunks-fixture');

const SLASH = String.fromCharCode(92), u = hex => SLASH + 'u' + hex;
// workData 的每个字母都可以写成 \uXXXX;两种大小写都要认得。
const escapedKey = '"' + [u('0077'), u('006F'), u('0072'), u('006b'), u('0044'), u('0061'), u('0074'), u('0061')].join('') + '"';
const REFUSED = 'work_data_store.downgrade_refused', CORRUPT = 'work_data_store.corrupt', OK = 'ok';
// [名字, 旧文件内容, 文本写入的结果, JSON 写入的结果(默认同文本)]
const TABLE = [
  ['缺文件', null, OK], ['空文件', '', OK], ['普通对象', '{"schema":1,"a":1}', OK], ['普通数组', '[1,2]', OK],
  ['坏掉的明文', '{"schema":1,"a":', OK], ['不是 JSON', 'hello 中文', OK],
  ['密文容器', '{"workData":2,"envelope":{}}', REFUSED], ['排过版的密文容器', '{\n  "workData": 2,\n  "envelope": {}\n}', REFUSED],
  ['键名转义', '{' + escapedKey + ':2,"envelope":{}}', REFUSED], ['只转义一个字母', '{"work' + u('0044') + 'ata":2}', REFUSED],
  ['键在很长的值后面', '{"pad":"' + 'x'.repeat(200000) + '","workData":2}', REFUSED], ['值是 null 也算占用', '{"workData":null}', REFUSED],
  ['容器版本 3', '{"workData":3,"keyId":"k"}', REFUSED], ['分块容器(首行头)', '{"workData":3,"keyId":"k"}\n{"i":0}\n', REFUSED],
  ['截断的容器', '{"workData":2,"envelope":{"cipher', CORRUPT], ['截断且键名转义', '{' + escapedKey + ' : 2,"env', CORRUPT],
  ['截断的分块头', '{"workData":3,"keyId":', REFUSED], ['键与冒号隔着不换行空格', '{"workData"\u00a0:2}', CORRUPT],
  ['开头有 BOM 的容器', '\ufeff{"workData":2}', CORRUPT, REFUSED],
  ['嵌在里层的同名键不是容器', '{"schema":1,"notes":{"workData":2}}', OK], ['正文里提到这个键', '{"text":"' + SLASH + '"workData' + SLASH + '": 2"}', OK],
  ['值恰好叫这个名字', '{"schema":1,"key":"workData"}', OK], ['ANSI 控制符很多的明文', '{"t":"' + u('001b') + '[0m workData"}', OK],
];
const VARIANTS = {
  create: ({ store }, host, value) => store.create(host).write(value),
  createJson: ({ store }, host, value) => store.createJson({ ...host, schemaVersion: 1, quarantine: true }).write(value),
  createText: ({ store }, host, value) => store.createText(host).write(JSON.stringify(value)),
  handsOnReadErrors: ({ store }, host, value) => store.createText({ ...host, passReadError: true }).write(JSON.stringify(value)),
  markdownText: ({ store }, host, value) => store.createText({ ...host, legacyText: 'markdown' }).write(JSON.stringify(value)),
};
function fixture(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-plain-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = loadWorkDataChunks(overrides), file = path.join(dir, 'record.json');
  const host = { file: () => file, writeJson: base.atomicWriteJson };
  return { base, file, host, dir };
}
test('JSON reads and writes with a BOM allow a nested workData term and refuse a top-level marker', async t => {
  const { base, file, host } = fixture(t);
  const record = base.store.createJson({ ...host, schemaVersion: 1 });
  await fsp.writeFile(file, '\ufeff{"schema":1,"terms":{"workData":{"term":"workData"}}}');
  const dictionary = await record.read();
  assert.equal(dictionary.terms.workData.term, 'workData');
  dictionary.base = false;
  await record.write(dictionary);
  const saved = await record.read();
  assert.equal(saved.terms.workData.term, 'workData');
  assert.equal(saved.base, false);
  await fsp.writeFile(file, '\ufeff{"workData":2}');
  await assert.rejects(record.read(), { code: REFUSED });
  await assert.rejects(record.write(dictionary), { code: REFUSED });
  assert.equal(await fsp.readFile(file, 'utf8'), '\ufeff{"workData":2}');
});
test('plain writes protect containers and leave refused files unchanged', async t => {
  const f = fixture(t), value = { schema: 1, fresh: true };
  for (const [name, old, expected, jsonExpected = expected] of TABLE) for (const [variant, write] of Object.entries(VARIANTS)) {
    await fsp.rm(f.file, { force: true }); await fsp.rm(f.file + '.corrupt', { force: true });
    if (old !== null) await fsp.writeFile(f.file, old);
    let outcome = OK; try { await write(f.base, f.host, value); } catch (error) { outcome = error.code; }
    const label = name + ' / ' + variant;
    assert.equal(outcome, variant === 'create' || variant === 'createJson' ? jsonExpected : expected, label);
    if (outcome === OK) assert.deepEqual(JSON.parse(await fsp.readFile(f.file, 'utf8')), value, label);
    else assert.equal(await fsp.readFile(f.file, 'utf8'), old, label + ': refused writes leave every byte');
  }
});
test('a damaged plain record is still kept as .corrupt before it is replaced', async t => {
  const f = fixture(t), damaged = '{"schema":1,"broken":';
  await fsp.writeFile(f.file, damaged); await VARIANTS.createJson(f.base, f.host, { schema: 1 });
  assert.equal(await fsp.readFile(f.file + '.corrupt', 'utf8'), damaged);
});
// 一个字符串最多约 5 亿字符:按字节摊开的旧记录不能整份变成一个字符串,否则超大的中文记录从此存不进去。
test('the search for a container key works in windows and misses no key at a window edge', async t => {
  const f = fixture(t), slice = Buffer.prototype.latin1Slice; let longest = 0;
  Buffer.prototype.latin1Slice = function (start, end) { if (this.length > 1 << 20) longest = Math.max(longest, (end ?? this.length) - (start ?? 0)); return slice.call(this, start, end); };
  t.after(() => { Buffer.prototype.latin1Slice = slice; });
  await fsp.writeFile(f.file, JSON.stringify({ schema: 1, text: '长'.repeat(1 << 20) })); await VARIANTS.create(f.base, f.host, { schema: 1 });
  assert.ok(longest > 0 && longest <= (1 << 20) + 4096, 'longest piece turned into one string: ' + longest);
  for (let shift = 0; shift <= escapedKey.length + 1; shift++) {
    const lead = '{"pad":"', gap = (1 << 20) - Buffer.byteLength(lead + '",') - shift, old = lead + 'x'.repeat(gap) + '",' + escapedKey + ':2}';
    await fsp.writeFile(f.file, old); await assert.rejects(VARIANTS.create(f.base, f.host, { schema: 1 }), { code: REFUSED }, 'key starts ' + shift + ' bytes before the edge');
  }
});
test('replacing an ordinary large record reads it once and never parses it only to look for a container', async t => {
  const parsed = []; const json = { stringify: JSON.stringify, parse: text => { if (String(text).includes('OLD-RECORD')) parsed.push(text.length); return JSON.parse(text); } };
  const reads = []; const io = { ...fsp, readFile: (file, ...rest) => { reads.push(String(file)); return fsp.readFile(file, ...rest); } };
  const f = fixture(t, { JSON: json, require: name => name === 'node:fs/promises' ? io : require(name) });
  const old = JSON.stringify({ schema: 1, mark: 'OLD-RECORD', rows: Array.from({ length: 4000 }, (_, id) => ({ id, text: '中文 ' + String.fromCharCode(27) + '[0m' })) });
  for (const [variant, write] of Object.entries(VARIANTS)) {
    await fsp.writeFile(f.file, old); parsed.length = 0; reads.length = 0;
    await write(f.base, f.host, { schema: 1, fresh: true });
    assert.equal(reads.filter(name => name === f.file).length, 1, variant + ' reads the old record once');
    // createJson 还要按老规矩判断旧记录坏没坏(坏的先留一份 .corrupt):解析一次、规整时复制一次。改动前是三次。
    assert.equal(parsed.length, variant === 'createJson' ? 2 : 0, variant + ' parses');
  }
});
