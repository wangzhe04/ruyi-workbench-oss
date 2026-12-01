'use strict';
// 汇总 auto-recall-eval.cjs 的逐题报告。用法：node auto-recall-summary.cjs <新汇总.json> <报告1.json> [报告2.json ...]
// 口径（152 文末）：
//   补回：基线记忆段里没有目标、该臂记忆段里有。挤掉：基线里有目标、该臂里没有。
//   无答案误注入：该臂记忆段相对基线新增了至少一条记忆的无答案回合数 / 无答案回合数（新增的必然不适用）。
//   整条路径无答案误召回：记忆段里有至少一条「被判为相关」的记忆（排除基线的规则补位）的无答案回合数 / 无答案回合数。
//   有答案回合的错补：记忆段新增了不适用记忆的有答案回合数。
//   语义接纳了已在段里的补位条目（记忆段文本不变）单独记为「补位改判」，不计入误注入。
//   延迟：同一题各臂与基线的成对差（查询向量均已缓存）；首发是每题第一次（含查询编码）的基线耗时。
//   回退：语义状态不是 reranked 的次数。「去掉争议题」口径排除独立复核标为有争议的题。
const fs = require('node:fs');
const assert = require('node:assert/strict');

function quantile(values, q) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1)];
}
const r3 = x => x === null ? null : Math.round(x * 1000) / 1000;
const idOf = key => key.split(':').slice(1).join(':');

function tally(rows, arm) {
  const s = { positives: 0, baselineHit: 0, baselineHitAsMatch: 0, armHit: 0, recovered: 0, lost: 0, positiveWrongAdd: 0,
    negatives: 0, falseInjection: 0, promotedFill: 0, wholePathFalseBaseline: 0, wholePathFalseArm: 0, additions: 0, fallback: {}, latency: [], latencyDelta: [] };
  for (const row of rows) {
    const a = row.arms['A-baseline'], v = row.arms[arm];
    const fills = new Set(row.baselineFills);
    const added = v.shown.filter(id => !a.shown.includes(id));
    if (added.length) s.additions++;
    const fbKey = String(v.status ?? 'none') + (v.fallback ? '/' + v.fallback : '');
    if (v.status !== 'reranked') s.fallback[fbKey] = (s.fallback[fbKey] || 0) + 1;
    if ((v.added || []).some(key => a.shown.includes(idOf(key)))) s.promotedFill++;
    s.latency.push(v.elapsedMs); s.latencyDelta.push(v.elapsedMs - a.elapsedMs);
    const judged = shown => shown.filter(id => !fills.has(id));
    if (row.relevant.length) {
      s.positives++;
      const hitA = row.relevant.some(id => a.shown.includes(id)), hitV = row.relevant.some(id => v.shown.includes(id));
      if (hitA) s.baselineHit++;
      if (row.relevant.some(id => a.shown.includes(id) && !fills.has(id))) s.baselineHitAsMatch++;
      if (hitV) s.armHit++;
      if (!hitA && hitV) s.recovered++;
      if (hitA && !hitV) s.lost++;
      if (added.some(id => !row.relevant.includes(id))) s.positiveWrongAdd++;
    } else {
      s.negatives++;
      if (added.length) s.falseInjection++;
      if (judged(a.shown).length) s.wholePathFalseBaseline++;
      if (judged(v.shown).length) s.wholePathFalseArm++;
    }
  }
  return { ...s, latency: { median: r3(quantile(s.latency, 0.5)), p95: r3(quantile(s.latency, 0.95)) },
    latencyDelta: { median: r3(quantile(s.latencyDelta, 0.5)), p95: r3(quantile(s.latencyDelta, 0.95)) } };
}

function table(title, data) {
  const lines = ['### ' + title, '',
    '| 库 | 臂 | 有答案命中 | 补回 | 挤掉 | 有答案错补 | 无答案误注入 | 整路径无答案误召回 | 补位改判 | 回退 | 延迟中位/p95 | 相对基线 Δ中位/p95 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const [size, byArm] of Object.entries(data)) for (const [arm, s] of Object.entries(byArm)) {
    const fb = Object.entries(s.fallback).map(([k, n]) => k + ' ' + n).join(', ') || '0';
    lines.push(`| ${size} | ${arm} | ${s.armHit}/${s.positives} | ${s.recovered} | ${s.lost} | ${s.positiveWrongAdd} | ${s.falseInjection}/${s.negatives} | ${s.wholePathFalseArm}/${s.negatives} | ${s.promotedFill} | ${fb} | ${s.latency.median}/${s.latency.p95} | ${s.latencyDelta.median}/${s.latencyDelta.p95} |`);
  }
  return lines.join('\n');
}

function main() {
  const [output, ...inputs] = process.argv.slice(2);
  assert.ok(output && inputs.length, 'usage: auto-recall-summary.cjs <out.json> <report.json>...');
  assert.ok(!fs.existsSync(output), 'output must be new');
  const reports = inputs.map(file => JSON.parse(fs.readFileSync(file, 'utf8')));
  const arms = reports[0].arms;
  for (const r of reports) assert.deepEqual(r.arms, arms, 'all reports must share the same arms');
  const sizes = reports.map(r => r.size);
  assert.equal(new Set(sizes).size, sizes.length, 'one report per library size');
  for (const field of ['serverSha256', 'corpusSha256', 'harnessSha256', 'model']) assert.equal(new Set(reports.map(r => r[field])).size, 1, field + ' differs between reports');
  const out = { kind: '152-auto-semantic-recall-dev-summary',
    inputs: reports.map(r => ({ size: r.size, serverSha256: r.serverSha256, corpusSha256: r.corpusSha256, harnessSha256: r.harnessSha256, model: r.model, prewarmMs: r.prewarmMs })),
    bySize: {}, bySizeClean: {}, byDir: {}, byGroup: {}, firstCall: {} };
  for (const r of reports) {
    out.bySize[r.size] = Object.fromEntries(arms.map(arm => [arm, tally(r.rows, arm)]));
    out.bySizeClean[r.size] = Object.fromEntries(arms.map(arm => [arm, tally(r.rows.filter(row => !row.ambiguous), arm)]));
    const first = r.rows.map(row => row.firstCall.elapsedMs);
    out.firstCall[r.size] = { median: r3(quantile(first, 0.5)), p95: r3(quantile(first, 0.95)),
      notReranked: r.rows.filter(row => row.firstCall.status !== 'reranked').length,
      fillCountMismatches: r.rows.filter(row => row.fillCountMatches === false).length };
    for (const [key, field] of [['byDir', 'dir'], ['byGroup', 'group']]) {
      const groups = {};
      for (const row of r.rows) (groups[row[field]] ||= []).push(row);
      out[key][r.size] = Object.fromEntries(Object.entries(groups).map(([g, rows]) => [g, Object.fromEntries(arms.map(arm => [arm, tally(rows, arm)]))]));
    }
  }
  fs.writeFileSync(output, JSON.stringify(out, null, 1) + '\n', { flag: 'wx' });
  console.log([table('全部题', out.bySize), '', table('去掉争议题', out.bySizeClean), '', '首发（含查询编码）基线耗时：' + JSON.stringify(out.firstCall)].join('\n'));
}
main();
