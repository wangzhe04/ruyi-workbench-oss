'use strict';
// 2026-12-22 用户:「Anthropic Messages 协议下,是不是之前改了就看不到工具接口」。取证:连接器里有【一个】工具的参数结构不合规,Messages 就拒收整份请求,
// rc.13 随即把这一回合的工具全部去掉、也不说一声;同一批工具走 Chat 协议没事。真协议的端到端在 anthropic-connector-schema.e2e。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conformingToolSchema: fit, anthropicInputSchema: forMessages } = require('../lib/server-internals').loadServerInternals(['conformingToolSchema', 'anthropicInputSchema']);

test('a valid schema is passed on as the very same object', () => {
  for (const schema of [{ type: 'object', properties: {} }, { type: 'object', description: 'd', properties: { a: { type: ['string', 'null'], enum: ['x', null] }, b: { $ref: '#/$defs/B' }, c: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }] } } }, required: ['a'], additionalProperties: false, $defs: { B: { type: 'object', properties: { n: { type: 'integer', minimum: 0, exclusiveMaximum: 9 } } } } }])
    assert.equal(fit(schema), schema);
});

test('what the Messages API refuses is repaired, and the meaning is kept', () => {
  assert.deepEqual(fit(undefined), { type: 'object', properties: {} }); assert.deepEqual(fit('nonsense'), { type: 'object', properties: {} });
  assert.deepEqual(fit({ properties: { q: { type: 'string' } } }), { type: 'object', properties: { q: { type: 'string' } } });
  const either = fit({ type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, anyOf: [{ required: ['a'] }, { required: ['b'] }] });
  assert.ok(!either.anyOf && !either.required && /Give one of: a, or b/.test(either.description), JSON.stringify(either));
  const forms = fit({ oneOf: [{ type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }] });
  assert.deepEqual([Object.keys(forms.properties).sort(), forms.type, forms.oneOf], [['id', 'url'], 'object', undefined]);
  assert.deepEqual(fit({ allOf: [{ properties: { a: { type: 'string' } }, required: ['a'] }, { properties: { b: { type: 'int' } }, required: ['b'] }] }), { type: 'object', properties: { b: { type: 'integer' }, a: { type: 'string' } }, required: ['a', 'b'] });
  const odd = fit({ type: 'object', properties: { when: { type: 'datetime' }, files: { type: 'array', items: [{ type: 'string' }] }, n: { type: 'number', minimum: 0, exclusiveMinimum: true }, who: { type: 'string', required: true }, x: { type: 'Whatever', description: 'kept' }, e: { enum: [] } }, required: ['when', 'missing'] });
  assert.deepEqual(odd.properties, { when: { type: 'string' }, files: { type: 'array', prefixItems: [{ type: 'string' }] }, n: { type: 'number', minimum: 0 }, who: { type: 'string' }, x: { description: 'kept' }, e: {} });
  assert.deepEqual(odd.required, ['when', 'who']);
  const pointed = fit({ $ref: '#/definitions/Args', definitions: { Args: { type: 'object', properties: { a: { type: 'str' } }, required: ['a'] } } });
  assert.deepEqual([pointed.properties, pointed.required, pointed.$ref], [{ a: { type: 'string' } }, ['a'], undefined]);
});

// 2026-12-22 独立复审:几选一合并时丢取值、丢指针,连 Chat 协议下本来能用的连接器工具也一起改坏了。
test('joining the forms loses no value, field or required name', () => {
  const pick = value => ({ type: 'object', properties: { action: { const: value }, [value === 'create' ? 'title' : 'id']: { type: 'string' } }, required: ['action', value === 'create' ? 'title' : 'id'] });
  const act = fit({ oneOf: [pick('create'), pick('delete')] });
  assert.deepEqual([act.properties.action, act.required], [{ enum: ['create', 'delete'] }, ['action']]);
  assert.match(act.description, /action=create \+ title, or action=delete \+ id/);
  const $defs = { A: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }, B: { allOf: [{ $ref: '#/$defs/A' }], properties: { id: { type: 'string' } }, required: ['id'] } };
  assert.deepEqual(Object.keys(fit({ $defs, anyOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }] }).properties).sort(), ['id', 'url']);
  assert.deepEqual(fit({ $defs, allOf: [{ $ref: '#/$defs/B' }, { properties: { n: { type: 'integer' } }, required: ['n'] }] }).required, ['id', 'url', 'n']);
  assert.deepEqual(fit({ anyOf: [{ properties: { v: { type: 'string' } } }, { properties: { v: { type: 'integer' } } }] }).properties.v, { anyOf: [{ type: 'string' }, { type: 'integer' }] });
  const open = fit({ additionalProperties: false, allOf: [{ $ref: 'https://x.example/base' }, { properties: { a: { type: 'string' } } }] });
  assert.equal(open.additionalProperties, true, '有一份没展开出来,就不能说「只有这些字段」');
  assert.deepEqual(fit({ $ref: '#/$defs/L', $defs: { L: { $ref: '#/$defs/L' } } }).properties, {});
});

test('names the Messages API does not take are described, not refused', () => {
  const schema = { type: 'object', properties: { '姓名': { type: 'string', description: '全名' }, ok: { type: 'string' } }, required: ['姓名', 'ok'], additionalProperties: false };
  const sent = forMessages(schema);
  assert.deepEqual([Object.keys(sent.properties), sent.required, sent.additionalProperties], [['ok'], ['ok'], undefined]);
  assert.match(sent.description, /"姓名" \(string; required; 全名\)/);
  const plain = { type: 'object', properties: { a: { type: 'array', items: { type: 'object', properties: { b: { type: 'string' } } } } } };
  assert.equal(forMessages(plain), plain);
  assert.match(forMessages({ type: 'object', properties: { rows: { type: 'array', items: schema } } }).properties.rows.items.description, /姓名/);
});

test('a hostile schema costs nothing: deep nesting and odd values end quickly', () => {
  let deep = { type: 'string' }; for (let i = 0; i < 5000; i++) deep = { type: 'object', properties: { a: deep } };
  const at = Date.now(); assert.equal(fit(deep).type, 'object'); assert.ok(Date.now() - at < 1000);
  for (const value of [null, [], 7, { type: [] }, { type: 'object', properties: [] }, { type: 'object', properties: null, required: 'a' }]) assert.deepEqual([fit(value).type, typeof fit(value).properties], ['object', 'object']);
  assert.ok(!Object.hasOwn(fit(JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string"}}}')), '__proto__'));
});
