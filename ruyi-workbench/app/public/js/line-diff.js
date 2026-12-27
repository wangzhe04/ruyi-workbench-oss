// Myers bisection. Each diagonal stores only its furthest x. The two searches
// meet after d + d (even distance) or d + d - 1 steps, measured from opposite ends.
function middle(left, right, a, b, n, m, expired) {
  const delta = n - m, odd = delta & 1, limit = Math.ceil((n + m) / 2), zero = limit + 1;
  const front = new Int32Array(2 * zero + 1).fill(-1);
  const back = new Int32Array(front.length).fill(-1);
  front[zero + 1] = back[zero + 1] = 0;
  for (let d = 0; d < limit; d++) {
    if (expired()) return null;
    for (let reverse = 0; reverse <= 1; reverse++) {
      const v = reverse ? back : front, other = reverse ? front : back;
      // Clip diagonals that require more insertions or deletions than exist.
      for (let k = Math.max(-d, d - 2*m); k <= Math.min(d, 2*n - d); k += 2) {
        const i = zero + k;
        let x = k === -d || (k !== d && v[i-1] < v[i+1]) ? v[i+1] : v[i-1] + 1;
        let y = x - k;
        while (x < n && y < m && (reverse
          ? left[a+n-1-x] === right[b+m-1-y]
          : left[a+x] === right[b+y])) { x++; y++; }
        v[i] = x;
        if (reverse === odd || Math.abs(delta-k) > d - odd) continue;
        const opposite = other[zero + delta - k];
        if (opposite >= 0 && x + opposite >= n) {
          return reverse ? [a+n-x, b+m-y] : [a+x, b+y];
        }
      }
    }
  }
  return []; // No common token.
}

function compare(left, right, expired) {
  const edits = [];
  let addedTotal = 0, removedTotal = 0, timedOut = false, endA, endB;
  function visit(a, b, x, y) {
    while (a < x && b < y && left[a] === right[b]) { a++; b++; }
    while (a < x && b < y && left[x-1] === right[y-1]) { x--; y--; }
    endA ??= x;
    endB ??= y;
    if (a === x && b === y) return;
    if (a < x && b < y) {
      const split = middle(left, right, a, b, x-a, y-b, expired);
      if (!split) {
        // Left first traversal: everything up to (a,b) is final. Keep the outer suffix.
        timedOut = true;
        x = endA;
        y = endB;
      } else if (split.length) {
        visit(a, b, split[0], split[1]);
        if (!timedOut) visit(split[0], split[1], x, y);
        return;
      }
    }
    const prior = edits.at(-1);
    if (prior && prior.a + prior.removed === a) {
      prior.removed += x-a;
      prior.added += y-b;
    } else edits.push({ a, b, removed: x-a, added: y-b });
    removedTotal += x-a;
    addedTotal += y-b;
  }
  visit(0, 0, left.length, right.length);
  return { edits, addedTotal, removedTotal, timedOut };
}

function lines(text) {
  const rows = text.split('\n');
  const breaks = rows.length - 1;
  if (rows[breaks] === '') rows.pop();
  // Keep the exact target terminators even when the comparison ignores them.
  // 0 = unterminated, 1 = LF, 2 = CRLF. A lone CR is part of the text.
  const endings = new Uint8Array(rows.length).fill(1, 0, breaks);
  if (text.includes('\r\n')) {
    for (let i = 0; i < breaks; i++) if (rows[i].endsWith('\r')) {
      rows[i] = rows[i].slice(0,-1);
      endings[i] = 2;
    }
  }
  return { rows, endings };
}

function changedEndings(old, current, edits) {
  let a = 0, b = 0;
  // Compare aligned rows, including paired replacements. Skip insertions and deletions.
  function changedUntil(end) {
    for (; a < end; a++, b++) if (old[a] && current[b] && old[a] !== current[b]) return true;
    return false;
  }
  for (const edit of edits) {
    if (changedUntil(edit.a + Math.min(edit.removed, edit.added))) return true;
    a = edit.a + edit.removed;
    b = edit.b + edit.added;
  }
  return changedUntil(old.length);
}

function endingKind(endings) {
  let lf = false, crlf = false;
  for (const kind of endings) {
    if (kind === 1) lf = true;
    else if (kind === 2) crlf = true;
  }
  return lf && crlf ? '' : crlf ? 'CRLF' : lf ? 'LF' : '';
}

export function lineDiff(before, after, now = () => performance.now()) {
  const deadline = now() + 60;
  const { rows:left, endings:old } = lines(before), { rows:right, endings } = lines(after);
  const diff = compare(left, right, () => now() >= deadline);
  const eof = before && after ? Number(after.endsWith('\n')) - Number(before.endsWith('\n')) : 0;
  return { left, right, endings, ...diff, eof, eol:changedEndings(old, endings, diff.edits), eolFrom:endingKind(old), eolTo:endingKind(endings) };
}

// Zero-based offsets; a folded span retains both coordinates, even after an insertion.
export function* ranges({ left, edits, eof }) {
  let a = 0, b = 0;
  function* context(end, last) {
    const head = a || b ? Math.min(3, end-a) : 0;
    const tail = last && !eof ? 0 : Math.min(3, end-a-head);
    const hidden = end-a-head-tail;
    if (hidden <= 1 && end > a) yield { kind:'ctx', a, b, count:end-a };
    if (hidden <= 1) return;
    if (head) yield { kind:'ctx', a, b, count:head };
    yield { kind:'fold', a:a+head, b:b+head, count:hidden };
    if (tail) yield { kind:'ctx', a:end-tail, b:b+head+hidden, count:tail };
  }
  for (const edit of edits) {
    yield* context(edit.a, false);
    const pairs = Math.min(edit.removed, edit.added);
    if (edit.removed) yield { kind:'del', a:edit.a, b:edit.b, count:edit.removed, pairs };
    if (edit.added) yield { kind:'add', a:edit.a, b:edit.b, count:edit.added, pairs };
    a = edit.a + edit.removed;
    b = edit.b + edit.added;
  }
  if (edits.length || eof) yield* context(left.length, true);
}

// Keep Han characters separate even when adjacent to a Latin identifier.
const words = text => text.match(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}_])+|./gsu) || [];
export function wordDiff(before, after) {
  if (Math.max(before.length, after.length) > 4096) return null;
  const left = words(before), right = words(after);
  let steps = 512;
  const { edits, timedOut } = compare(left, right, () => --steps < 0);
  if (timedOut) return null;
  const length = s => [...s].length;
  let kept = length(before);
  for (const { a, removed } of edits) kept -= length(left.slice(a,a+removed).join(''));
  const mark = 3 * kept >= Math.max(length(before), length(after));
  if (!mark && !/\t| $/.test(before) && !/\t| $/.test(after)) return null;
  function parts(tokens, pos, size) {
    const out = [];
    let start = 0;
    for (const edit of edits) {
      const i = edit[pos], end = i + edit[size];
      if (start < i) out.push({ text:tokens.slice(start,i).join('') });
      if (i < end) out.push({ text:tokens.slice(i,end).join(''), changed:mark, whitespace:!mark });
      start = end;
    }
    if (start < tokens.length) out.push({ text:tokens.slice(start).join('') });
    return out;
  }
  return [parts(left,'a','removed'), parts(right,'b','added')];
}
