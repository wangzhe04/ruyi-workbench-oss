'use strict';
// 用 auto-recall-pairwise 的逐对判定，在 auto-recall-eval 报告上离线合成「提名＋成对判别」臂（开发用近似）。
// 用法：node auto-recall-pairwise-replay.cjs <pairwise.json> <auto-recall-eval 报告.json>...
// 近似之处：提名取报告里基线前 5 的记忆头分数（≥0.70、不在基线记忆段里），参照差值按字段最高分算；
// 新增条目替换记忆段末位的规则补位（真实运行的各臂挤掉数均为 0，这里照此假定），不重跑预检、不计预算回退。
const fs = require('node:fs');

const [pairFile, ...inputs] = process.argv.slice(2);
const pairs = new Map(JSON.parse(fs.readFileSync(pairFile, 'utf8')).rows.map(r => [r.query + '|' + r.memory, r]));
const variants = {
  'P-n3-pairwise': { ref: false, n: 3 },
  'P-top1-pairwise': { ref: false, n: 1 },
  'P-n3-ref+pairwise': { ref: true, n: 3 },
};
for (const file of inputs) {
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [name, v] of Object.entries(variants)) {
    const s = { positives: 0, hit: 0, recovered: 0, wrong: 0, negatives: 0, injected: 0, cleanNegatives: 0, cleanInjected: 0, calls: 0, missingPairs: 0 };
    for (const row of report.rows) {
      const shown = new Set(row.arms['A-baseline'].shown);
      const nominees = (row.top || []).filter(t => t.score >= 0.70 && !shown.has(t.id) && (!v.ref || t.score - row.reference >= 0.070)).slice(0, v.n);
      let added = null;
      for (const t of nominees) {
        const judged = pairs.get(row.id + '|' + t.id);
        if (!judged) { s.missingPairs++; continue; }
        s.calls++;
        if (judged.yes) { added = t.id; break; }
      }
      if (row.relevant.length) {
        s.positives++;
        const hitA = row.relevant.some(id => shown.has(id));
        if (hitA || row.relevant.includes(added)) s.hit++;
        if (!hitA && row.relevant.includes(added)) s.recovered++;
        if (added && !row.relevant.includes(added)) s.wrong++;
      } else {
        s.negatives++;
        if (added) s.injected++;
        if (!row.ambiguous) { s.cleanNegatives++; if (added) s.cleanInjected++; }
      }
    }
    console.log(report.size, name.padEnd(18), `hit ${s.hit}/${s.positives} recovered ${s.recovered} wrong ${s.wrong} falseInjection ${s.injected}/${s.negatives} (clean ${s.cleanInjected}/${s.cleanNegatives}) judgeCalls ${s.calls} missing ${s.missingPairs}`);
  }
}
