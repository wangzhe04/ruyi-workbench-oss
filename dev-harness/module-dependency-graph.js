#!/usr/bin/env node
'use strict';
// Wave 103b: zero-dependency dependency contracts for the build-time concatenated backend.
//
// The source modules intentionally share one script scope. This scanner turns that implicit scope into
// a reviewable contract without changing runtime loading: top-level declarations are `provides`, and
// identifier reads/calls resolved to another module are `requires`. Generated files are committed so a
// source-only cross-module reference fails --check until its contract/documentation is reviewed.
//
// Usage:
//   node dev-harness/module-dependency-graph.js --write
//   node dev-harness/module-dependency-graph.js --check
//   node dev-harness/module-dependency-graph.js --bootstrap-policy  # maintainer-only baseline creation
//
// Line-number free (architecture-debt batch 2): the committed graph/contract/markdown carry no app/src line
// numbers. A `requires` entry is identified by provider + symbol + kinds, so adding or removing a comment or
// blank line anywhere in src leaves every artifact byte-identical; only a changed symbol, reference or module
// edge needs --write. (Token line numbers still exist inside the tokenizer; they never reach an artifact.)
// buildGraph({ srcDir }) scans another copy of app/src - used by the line-stability unit test.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'ruyi-workbench', 'app', 'src');
const DOCS = path.join(ROOT, 'docs', 'architecture');
const CONTRACT_PATH = path.join(SRC, 'module-contracts.json');
const POLICY_PATH = path.join(SRC, 'module-dependency-policy.json');
const GRAPH_PATH = path.join(DOCS, 'module-dependency-graph.json');
const MARKDOWN_PATH = path.join(DOCS, 'module-dependency-graph.md');

const KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from',
  'function', 'get', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return',
  'set', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined',
  'var', 'void', 'while', 'with', 'yield',
]);

function rel(file) { return file.replace(/\\/g, '/'); }
function stableJson(value) { return JSON.stringify(value, null, 2) + '\n'; }
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

// 110-2-pre: 所有层允许单字母后缀(见 ENGINEERING-SPEC §1)
function moduleLayer(file) {
  if (/^00[a-z]?-/.test(file)) return 'bootstrap';
  if (/^0[1-4][a-z]?-/.test(file)) return 'foundation';
  if (/^0[56][a-z]?-/.test(file)) return 'engine';
  if (/^(07|08|09|10)[a-z]?-/.test(file)) return 'orchestration';
  if (/^(11|12)[a-z]?-/.test(file)) return 'tools';
  if (/^13[a-z]?-/.test(file)) return 'transport';
  if (/^14[a-z]?-/.test(file)) return 'entrypoint';
  return 'unclassified';
}

function isIdentifierStart(ch) { return /[A-Za-z_$]/.test(ch || ''); }
function isIdentifierPart(ch) { return /[A-Za-z0-9_$]/.test(ch || ''); }

// 117q-G1: tokenize() renders a rest/spread marker `...` as three consecutive '.' punct tokens (there is no
// dedicated token type for it - see tokenize() below). Every place in this file that decides "is the
// identifier at `idx` a genuine reference, or a property read I should ignore because the preceding token is
// '.'" must tell that apart from a spread/rest target, whose preceding token is *also* '.' (the third of the
// three). A bare `previous === '.'` check conflates the two: `[a, ...B]`, `{...B}` and `fn(...B)` all put a
// single '.' immediately before `B`, identical to what `x.B` puts before a real property access. Without this
// distinction, `B` in a spread position is silently treated as member access and dropped - which is exactly
// how `06f-autonomy-grants.js`'s `[/regex/, ...AUTOEXEC_DENYLIST]` reference to 03-bridge-guard.js's exported
// `AUTOEXEC_DENYLIST` went unrecorded. This helper is shared by every call site that needs the distinction;
// collectArrowParamLocals() below used to compute the same three-token lookback inline, and now delegates here.
function precededByRestDots(tokens, idx) {
  return !!(tokens[idx - 1] && tokens[idx - 1].value === '.' &&
    tokens[idx - 2] && tokens[idx - 2].value === '.' &&
    tokens[idx - 3] && tokens[idx - 3].value === '.');
}

// Shared "is this identifier token a property/key read I should ignore, rather than a genuine reference"
// check used by the cross-module requires scan in buildGraph() below. A single preceding '.' or '?.' means
// member access (`x.B`); a following ':' means an object-literal key. Excluded from all three: a preceding
// '.' that is actually the third dot of a `...` spread/rest marker (precededByRestDots()), which places an
// identical single '.' immediately before its target and must NOT be treated as member access.
function isMemberAccessSkip(tokens, index) {
  const previous = tokens[index - 1] && tokens[index - 1].value;
  const next = tokens[index + 1] && tokens[index + 1].value;
  const isSpreadTarget = previous === '.' && precededByRestDots(tokens, index);
  return (previous === '.' && !isSpreadTarget) || previous === '?.' || next === ':';
}

// Tokenizer deliberately discards comments, string/regex bodies and template literal text. `${...}` inside
// templates is retained by a small recursive code-mode stack, so dependencies used only in interpolation
// are not silently missed. It is not a general parser; node --check remains the syntax authority.
function tokenize(source) {
  const tokens = [];
  let i = 0, line = 1;
  const modeStack = [{ type: 'code', templateExprDepth: null }];
  let prev = null;
  const push = (type, value, start, tokenLine) => {
    const token = { type, value, start, line: tokenLine };
    tokens.push(token);
    prev = token;
  };
  const regexCanStart = () => {
    if (!prev) return true;
    if (prev.type === 'id') return new Set(['return', 'throw', 'case', 'delete', 'void', 'typeof', 'instanceof', 'in', 'of', 'yield', 'await', 'else', 'do']).has(prev.value);
    // Digits arrive one by one as punctuation: after a number a slash divides (`bytes / 1024 / 1024`).
    return !/^\d/.test(prev.value) && !new Set([')', ']', '}', '++', '--']).has(prev.value);
  };
  while (i < source.length) {
    const mode = modeStack[modeStack.length - 1];
    const ch = source[i], next = source[i + 1];
    if (mode.type === 'template') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { modeStack.pop(); i++; continue; }
      if (ch === '$' && next === '{') {
        modeStack.push({ type: 'code', templateExprDepth: 1 });
        push('punct', '{', i, line);
        i += 2;
        continue;
      }
      if (ch === '\n') line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) { if (ch === '\n') line++; i++; continue; }
    if (ch === '/' && next === '/') {
      i += 2; while (i < source.length && source[i] !== '\n') i++; continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) { if (source[i] === '\n') line++; i++; }
      i += 2; continue;
    }
    if (ch === '\'' || ch === '"') {
      const quote = ch; i++;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote) { i++; break; }
        if (source[i] === '\n') line++;
        i++;
      }
      continue;
    }
    if (ch === '`') { modeStack.push({ type: 'template' }); i++; continue; }
    if (ch === '/' && regexCanStart()) {
      i++; let inClass = false;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === '[') inClass = true;
        else if (source[i] === ']') inClass = false;
        else if (source[i] === '/' && !inClass) { i++; while (/[A-Za-z]/.test(source[i] || '')) i++; break; }
        if (source[i] === '\n') line++;
        i++;
      }
      continue;
    }
    if (isIdentifierStart(ch)) {
      const start = i, tokenLine = line;
      i++; while (isIdentifierPart(source[i])) i++;
      push('id', source.slice(start, i), start, tokenLine);
      continue;
    }
    const three = source.slice(i, i + 3), two = source.slice(i, i + 2);
    const punct = ['===', '!==', '>>>', '**=', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '++', '--', '&&', '||', '??', '?.', '**', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='].includes(three)
      ? three : (['=>', '==', '!=', '<=', '>=', '++', '--', '&&', '||', '??', '?.', '**', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='].includes(two) ? two : ch);
    push('punct', punct, i, line);
    i += punct.length;
    if (mode.templateExprDepth != null) {
      if (punct === '{') mode.templateExprDepth++;
      else if (punct === '}') {
        mode.templateExprDepth--;
        if (mode.templateExprDepth === 0) modeStack.pop();
      }
    }
  }
  return tokens;
}

function declarationInfo(tokens) {
  const provides = [];
  const declarationTokenIndexes = new Set();
  let braces = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const atTop = braces === 0;
    if (atTop && token.type === 'id' && (token.value === 'function' || token.value === 'class')) {
      let j = i + 1;
      if (tokens[j] && tokens[j].value === '*') j++;
      if (tokens[j] && tokens[j].type === 'id') {
        provides.push({ name: tokens[j].value, kind: token.value, line: tokens[j].line });
        declarationTokenIndexes.add(j);
      }
    }
    if (atTop && token.type === 'id' && ['const', 'let', 'var'].includes(token.value)) {
      let parens = 0, brackets = 0, objects = 0, expectBinding = true, destructure = false;
      for (let j = i + 1; j < tokens.length; j++) {
        const part = tokens[j];
        if (part.value === ';' && parens === 0 && brackets === 0 && objects === 0) { i = j; break; }
        if (expectBinding && part.value === '{' && parens === 0 && brackets === 0 && objects === 0) { destructure = true; objects = 1; continue; }
        if (destructure) {
          if (part.value === '{') objects++;
          else if (part.value === '}') { objects--; if (objects === 0) { destructure = false; expectBinding = false; } }
          else if (objects === 1 && part.type === 'id' && !KEYWORDS.has(part.value)) {
            const previous = tokens[j - 1] && tokens[j - 1].value;
            const next = tokens[j + 1] && tokens[j + 1].value;
            // 117q-G1: a rest binding here (`const { a, ...rest } = Foo;`) puts a single '.' right before
            // `rest`, same as the `previous === '.'` guard below is trying to exclude for property reads.
            // Without carving out the spread case, `rest` is never added to declarationTokenIndexes - which,
            // once the cross-module requires scan in buildGraph() below stops blanket-skipping every
            // preceding-'.' identifier (see that fix further down), would make a destructured rest name that
            // happens to collide with another module's top-level export look like a genuine reference to it.
            const isRestBinding = previous === '.' && precededByRestDots(tokens, j);
            if ((previous !== '.' || isRestBinding) && previous !== '?.' && next !== ':') {
              provides.push({ name: part.value, kind: token.value, line: part.line });
              declarationTokenIndexes.add(j);
            }
          }
          continue;
        }
        if (expectBinding && part.type === 'id' && !KEYWORDS.has(part.value)) {
          provides.push({ name: part.value, kind: token.value, line: part.line });
          declarationTokenIndexes.add(j);
          expectBinding = false;
          continue;
        }
        if (part.value === '(') parens++;
        else if (part.value === ')') parens--;
        else if (part.value === '[') brackets++;
        else if (part.value === ']') brackets--;
        else if (part.value === '{') objects++;
        else if (part.value === '}') objects--;
        else if (part.value === ',' && parens === 0 && brackets === 0 && objects === 0) expectBinding = true;
      }
    }
    if (token.value === '{') braces++;
    else if (token.value === '}') braces = Math.max(0, braces - 1);
  }
  collectArrowParamLocals(tokens, declarationTokenIndexes);
  collectNestedLocals(tokens, declarationTokenIndexes);
  return { provides, declarationTokenIndexes };
}

// Record only bindings inside their enclosing lexical block. In particular,
// generator parameters and IIFE-local declarations must not resolve to a
// same-named module global. This deliberately leaves top-level provides alone.
function collectNestedLocals(tokens, marked) {
  const pairs = new Map(), stack = [], enclosing = [];
  for (let i = 0; i < tokens.length; i++) {
    const v = tokens[i].value;
    enclosing[i] = stack.length ? stack[stack.length - 1] : null;
    if (v === '{') stack.push(i);
    else if (v === '}' && stack.length) { const start = stack.pop(); pairs.set(start, i); }
  }
  const markBody = (names, start, end) => {
    for (let i = start; i <= end; i++) if (tokens[i].type === 'id' && names.has(tokens[i].value) && !isMemberAccessSkip(tokens, i)) marked.add(i);
  };
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].value === 'function') {
      let j = i + 1;
      if (tokens[j]?.value === '*') j++;
      const name = tokens[j]?.type === 'id' ? j++ : null;
      const previous = tokens[i - 1]?.value;
      const beforeAsync = previous === 'async' ? tokens[i - 2]?.value : previous;
      const declaration = beforeAsync === '{' || beforeAsync === '}' || beforeAsync === ';';
      if (name !== null && declaration && enclosing[i] !== null) {
        const end = pairs.get(enclosing[i]);
        if (end !== undefined) markBody(new Set([tokens[name].value]), enclosing[i] + 1, end - 1);
      }
      if (tokens[j]?.value !== '(') continue;
      let depth = 1, close = j + 1;
      for (; close < tokens.length && depth; close++) { if (tokens[close].value === '(') depth++; else if (tokens[close].value === ')') depth--; }
      if (depth || tokens[close]?.value !== '{') continue;
      const end = pairs.get(close); if (end === undefined) continue;
      if (name !== null && !declaration) { marked.add(name); markBody(new Set([tokens[name].value]), close + 1, end - 1); }
      const names = collectParamNames(tokens, j, close - 1);
      markBody(names, close + 1, end - 1);
      // Parameter identifiers themselves are bindings; default expressions must
      // stay visible, so only mark names before their own top-level '='.
      let nesting = 0, inDefault = false; const bound = new Set();
      for (let k = j + 1; k < close - 1; k++) {
        const v = tokens[k].value;
        if (v === '=' && nesting === 0) inDefault = true;
        else if (v === ',' && nesting === 0) inDefault = false;
        else if (v === '{' || v === '[' || v === '(') nesting++;
        else if (v === '}' || v === ']' || v === ')') nesting--;
        if (tokens[k].type === 'id' && names.has(v) && !isMemberAccessSkip(tokens, k)) {
          if (!inDefault) { marked.add(k); bound.add(v); }
          else if (bound.has(v)) marked.add(k);
        }
      }
    }
    if (!['const', 'let', 'var'].includes(tokens[i].value) || enclosing[i] === null || tokens[i - 1]?.value === '(') continue;
    // Destructuring declarations need full pattern scopes; conservatively leave
    // them visible rather than misclassifying a property key as a binding.
    if (tokens[i + 1]?.value === '{' || tokens[i + 1]?.value === '[') continue;
    const block = enclosing[i], end = pairs.get(block);
    if (end === undefined) continue;
    let j = i + 1, nesting = 0, expect = true;
    for (; j < end; j++) {
      const v = tokens[j].value;
      if (nesting === 0 && (v === ';' || v === 'of' || v === 'in' || v === ')')) break;
      if (expect && (v === '{' || v === '[')) break;
      if (expect && tokens[j].type === 'id' && !KEYWORDS.has(v)) { markBody(new Set([v]), block + 1, end - 1); expect = false; }
      if (v === '(' || v === '[' || v === '{') nesting++;
      else if (v === ')' || v === ']' || v === '}') nesting--;
      else if (v === ',' && nesting === 0) expect = true;
    }
  }
}

// 110-h1: arrow-function parameters are local bindings and must not be resolved against another module's
// top-level provides. The block above only ever records TOP-LEVEL (brace depth 0) function/class names and
// const/let/var binders, so a nested `const appendText = (type, text) => String(text)` left both the
// parameter `text` and its in-body reads free for the cross-module scan in buildGraph() to match against
// any other module that happens to provide a top-level `text`. Fix: scan every `=>` in the token stream
// (arrows can appear at any depth, so this intentionally ignores `braces`), recover the arrow's parameter
// list and body span, and add every occurrence of a bound parameter name inside that span to the same
// declarationTokenIndexes set the top-level scan already uses to mark tokens as local. This does not touch
// `provides` (arrow params are never module-level symbols) and does not change edge/layer classification.
function collectArrowParamLocals(tokens, declarationTokenIndexes) {
  for (let k = 0; k < tokens.length; k++) {
    if (tokens[k].value !== '=>') continue;
    let paramsStart = k - 1;
    if (paramsStart < 0) continue;
    if (tokens[paramsStart].value === ')') {
      let depth = 0, j = paramsStart;
      for (; j >= 0; j--) {
        if (tokens[j].value === ')') depth++;
        else if (tokens[j].value === '(') { depth--; if (depth === 0) break; }
      }
      if (j < 0) continue; // unbalanced / not a real param list - skip defensively, no worse than before
      paramsStart = j;
    } else if (!(tokens[paramsStart].type === 'id' && !KEYWORDS.has(tokens[paramsStart].value))) {
      continue; // whatever precedes `=>` is not a paren list or a bare identifier param - not our arrow
    }
    const names = collectParamNames(tokens, paramsStart, k - 1);
    if (!names.size) continue;
    const bodyEnd = findArrowBodyEnd(tokens, k + 1);
    for (let t = paramsStart; t <= bodyEnd; t++) {
      const tok = tokens[t];
      if (tok.type !== 'id' || KEYWORDS.has(tok.value) || !names.has(tok.value)) continue;
      // A single preceding '.' means member access (skip); three preceding '.' tokens are this tokenizer's
      // rendering of the rest/spread marker '...' (see tokenize() above and precededByRestDots()) and are not
      // member access - a rest-bound name's own declaration site (`...text`) must still be marked local.
      if (isMemberAccessSkip(tokens, t)) continue;
      declarationTokenIndexes.add(t);
    }
  }
}

// Parses a param-list token range: either the interior of `(...)` for a multi-param arrow, or the single
// token of a bare `x => ...` param. Recognizes plain identifiers, defaults (`a = expr`), rest (`...a`, which
// this tokenizer emits as three separate '.' punct tokens - see tokenize() above), and one or more levels of
// object/array destructuring (`{a, b: c, d = 1, ...e}`, `[a, , b]`), recursing into nested patterns. This is
// a strict superset of the one-level-only `{...}` destructuring declarationInfo() gives top-level
// const/let/var above; array destructuring in particular is handled properly here (the top-level const/let/
// var path above has a pre-existing, untouched quirk where it only captures the first array element - not
// fixed by this change, out of scope for the arrow-parameter gap this function closes).
function collectParamNames(tokens, start, end) {
  const names = new Set();
  let i = start;
  const isRestDots = idx => tokens[idx] && tokens[idx].value === '.' && tokens[idx + 1] && tokens[idx + 1].value === '.' && tokens[idx + 2] && tokens[idx + 2].value === '.';
  const skipDefaultExpr = () => {
    let depth = 0;
    while (i <= end) {
      const v = tokens[i].value;
      if (v === '(' || v === '[' || v === '{') depth++;
      else if (v === ')' || v === ']' || v === '}') { if (depth === 0) return; depth--; }
      else if (v === ',' && depth === 0) return;
      i++;
    }
  };
  const parseTarget = () => {
    if (i > end) return;
    if (isRestDots(i)) { i += 3; parseTarget(); return; }
    if (tokens[i].value === '{') {
      i++;
      while (i <= end && tokens[i].value !== '}') {
        if (isRestDots(i)) { i += 3; if (i <= end && tokens[i].type === 'id') { names.add(tokens[i].value); i++; } }
        else if (tokens[i].type === 'id' && !KEYWORDS.has(tokens[i].value)) {
          const next = tokens[i + 1] && tokens[i + 1].value;
          if (next === ':') { i += 2; parseTarget(); }
          else { names.add(tokens[i].value); i++; if (i <= end && tokens[i].value === '=') { i++; skipDefaultExpr(); } }
        } else { i++; } // defensive: computed keys / stray punctuation
        if (i <= end && tokens[i].value === ',') i++;
      }
      if (i <= end && tokens[i].value === '}') i++;
      return;
    }
    if (tokens[i].value === '[') {
      i++;
      while (i <= end && tokens[i].value !== ']') {
        if (tokens[i].value === ',') { i++; continue; } // hole
        parseTarget();
        if (i <= end && tokens[i].value === '=') { i++; skipDefaultExpr(); }
        if (i <= end && tokens[i].value === ',') i++;
      }
      if (i <= end && tokens[i].value === ']') i++;
      return;
    }
    if (tokens[i].type === 'id' && !KEYWORDS.has(tokens[i].value)) { names.add(tokens[i].value); i++; return; }
    i++; // defensive: unrecognized token in binding position, do not loop forever
  };
  while (i <= end) {
    parseTarget();
    if (i <= end && tokens[i].value === '=') { i++; skipDefaultExpr(); }
    if (i <= end && tokens[i].value === ',') i++;
  }
  return names;
}

// Finds the last token index of an arrow function's body starting at bodyStart (the token right after
// `=>`). A `{` body is a block: walk to its matching `}`. Otherwise it is an expression body, which ends at
// the first depth-0 `,`/`;` or at an unmatched depth-0 closing bracket that belongs to the enclosing
// context (e.g. the arrow is the last argument in `foo(x => x + 1)`).
function findArrowBodyEnd(tokens, bodyStart) {
  if (bodyStart >= tokens.length) return tokens.length - 1;
  if (tokens[bodyStart].value === '{') {
    let depth = 0;
    for (let i = bodyStart; i < tokens.length; i++) {
      if (tokens[i].value === '{') depth++;
      else if (tokens[i].value === '}') { depth--; if (depth === 0) return i; }
    }
    return tokens.length - 1;
  }
  let depth = 0;
  for (let i = bodyStart; i < tokens.length; i++) {
    const v = tokens[i].value;
    if (v === '(' || v === '[' || v === '{') depth++;
    else if (v === ')' || v === ']' || v === '}') { if (depth === 0) return i - 1; depth--; }
    else if (depth === 0 && (v === ',' || v === ';')) return i - 1;
  }
  return tokens.length - 1;
}

function stronglyConnectedComponents(moduleNames, edges) {
  const adjacency = new Map(moduleNames.map(name => [name, []]));
  for (const edge of edges) adjacency.get(edge.from).push(edge.to);
  let index = 0;
  const stack = [], onStack = new Set(), indexes = new Map(), low = new Map(), result = [];
  function visit(node) {
    indexes.set(node, index); low.set(node, index); index++; stack.push(node); onStack.add(node);
    for (const next of adjacency.get(node)) {
      if (!indexes.has(next)) { visit(next); low.set(node, Math.min(low.get(node), low.get(next))); }
      else if (onStack.has(next)) low.set(node, Math.min(low.get(node), indexes.get(next)));
    }
    if (low.get(node) === indexes.get(node)) {
      const component = [];
      while (stack.length) {
        const value = stack.pop(); onStack.delete(value); component.push(value);
        if (value === node) break;
      }
      if (component.length > 1) result.push(component.sort());
    }
  }
  for (const name of moduleNames) if (!indexes.has(name)) visit(name);
  return result.sort((a, b) => a[0].localeCompare(b[0]));
}

function edgeKey(edge) { return `${edge.from}->${edge.to}`; }

function buildGraph(opts = {}) {
  const srcDir = opts.srcDir || SRC;
  const manifest = readJson(path.join(srcDir, 'manifest.json'));
  const entries = manifest.modules.map((item, index) => ({
    file: typeof item === 'string' ? item : item.file,
    index,
    note: typeof item === 'string' ? '' : String(item.note || ''),
  }));
  const analyses = entries.map(entry => {
    const source = fs.readFileSync(path.join(srcDir, entry.file), 'utf8');
    const tokens = tokenize(source);
    return { ...entry, layer: moduleLayer(entry.file), tokens, ...declarationInfo(tokens) };
  });
  const providers = new Map();
  for (const analysis of analyses) {
    for (const symbol of analysis.provides) {
      if (!providers.has(symbol.name)) providers.set(symbol.name, []);
      providers.get(symbol.name).push({ file: analysis.file, kind: symbol.kind });
    }
  }
  const duplicates = [...providers.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([symbol, owners]) => ({ symbol, owners }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
  const uniqueProviders = new Map([...providers.entries()].filter(([, owners]) => owners.length === 1).map(([name, owners]) => [name, owners[0]]));
  const requirements = new Map(analyses.map(item => [item.file, new Map()]));
  for (const analysis of analyses) {
    for (let i = 0; i < analysis.tokens.length; i++) {
      const token = analysis.tokens[i];
      if (token.type !== 'id' || KEYWORDS.has(token.value) || analysis.declarationTokenIndexes.has(i)) continue;
      const owner = uniqueProviders.get(token.value);
      if (!owner || owner.file === analysis.file) continue;
      const previous = analysis.tokens[i - 1] && analysis.tokens[i - 1].value;
      const next = analysis.tokens[i + 1] && analysis.tokens[i + 1].value;
      // 117q-G1: a spread/rest target (`[a, ...B]`, `{...B}`, `fn(...B)`) also has a single '.' immediately
      // before it (see precededByRestDots() above) - without carving that out here, this loop mistook it for
      // a property read (`x.B`) and dropped the reference. This is why 06f-autonomy-grants.js's
      // `[/regex/, ...AUTOEXEC_DENYLIST]` reference to 03-bridge-guard.js never showed up as a `requires`.
      if (isMemberAccessSkip(analysis.tokens, i)) continue;
      const map = requirements.get(analysis.file);
      const key = `${owner.file}\0${token.value}`;
      const existing = map.get(key) || { provider: owner.file, symbol: token.value, kinds: new Set() };
      existing.kinds.add(next === '(' || (previous === 'new' && next === '(') ? 'call' : 'read');
      map.set(key, existing);
    }
  }
  const modules = analyses.map(analysis => ({
    file: analysis.file,
    order: analysis.index,
    layer: analysis.layer,
    note: analysis.note,
    provides: analysis.provides.map(item => item.name).sort(),
    requires: [...requirements.get(analysis.file).values()].map(item => ({
      provider: item.provider,
      symbol: item.symbol,
      kinds: [...item.kinds].sort(),
    })).sort((a, b) => a.provider.localeCompare(b.provider) || a.symbol.localeCompare(b.symbol)),
  }));
  const edgeMap = new Map();
  for (const module of modules) for (const req of module.requires) {
    const key = `${module.file}\0${req.provider}`;
    const edge = edgeMap.get(key) || { from: module.file, to: req.provider, symbols: [] };
    edge.symbols.push(req.symbol);
    edgeMap.set(key, edge);
  }
  const order = new Map(entries.map(entry => [entry.file, entry.index]));
  const edges = [...edgeMap.values()].map(edge => ({
    ...edge,
    symbols: [...new Set(edge.symbols)].sort(),
    direction: order.get(edge.to) <= order.get(edge.from) ? 'backward' : 'forward',
  })).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const sccs = stronglyConnectedComponents(entries.map(entry => entry.file), edges);
  const cyclicModules = new Set(sccs.flat());
  const cycleEdges = edges.filter(edge => cyclicModules.has(edge.from) && sccs.some(scc => scc.includes(edge.from) && scc.includes(edge.to)));
  return {
    schema: 1,
    generatedFrom: 'ruyi-workbench/app/src/manifest.json + module source',
    scanner: 'dev-harness/module-dependency-graph.js',
    summary: {
      modules: modules.length,
      providedSymbols: modules.reduce((sum, item) => sum + item.provides.length, 0),
      requiredSymbols: modules.reduce((sum, item) => sum + item.requires.length, 0),
      edges: edges.length,
      forwardEdges: edges.filter(edge => edge.direction === 'forward').length,
      duplicateProvides: duplicates.length,
      stronglyConnectedComponents: sccs.length,
    },
    modules,
    edges,
    duplicateProvides: duplicates,
    stronglyConnectedComponents: sccs,
    cycleEdgeKeys: cycleEdges.map(edgeKey).sort(),
    forwardEdgeKeys: edges.filter(edge => edge.direction === 'forward').map(edgeKey).sort(),
  };
}

function buildContract(graph) {
  return {
    schema: 1,
    note: '103b companion contract. Generated by dev-harness/module-dependency-graph.js; CI rejects source/contract drift.',
    modules: graph.modules.map(module => ({
      file: module.file,
      layer: module.layer,
      provides: module.provides,
      requires: module.requires.map(req => ({ provider: req.provider, symbol: req.symbol, kinds: req.kinds })),
    })),
  };
}

function buildPolicy(graph) {
  return {
    schema: 1,
    note: '104 reviewed rebase of the 103b debt ceiling after zero-behavior physical ownership splits. Module edges 197→239 reflect one former 07/10 owner becoming six explicit domains; forward edges 59→65, duplicate exports remain 0, SCC count remains 1. Future additions still require explicit architecture review.',
    allowedCycleEdges: graph.cycleEdgeKeys,
    allowedForwardEdges: graph.forwardEdgeKeys,
  };
}

function buildMarkdown(graph) {
  const lines = [
    '# 后端模块依赖图（第 103b／104 波）', '',
    '> 本文件由 `node dev-harness/module-dependency-graph.js --write` 从 `app/src/manifest.json` 与源码生成。请勿手改。',
    '> `provides/requires` 是构建期拼接作用域的显式契约；运行时仍执行单文件 `app/server.js`。', '',
    '## 摘要', '',
    '| 模块 | 顶层符号 | 跨模块符号引用 | 模块边 | 前向边 | 重复导出 | 强连通分量 |',
    '|---:|---:|---:|---:|---:|---:|---:|',
    `| ${graph.summary.modules} | ${graph.summary.providedSymbols} | ${graph.summary.requiredSymbols} | ${graph.summary.edges} | ${graph.summary.forwardEdges} | ${graph.summary.duplicateProvides} | ${graph.summary.stronglyConnectedComponents} |`, '',
    '“前向边”表示较早拼接的模块引用较晚模块，依赖函数提升或延迟执行；它不是自动判错，但已由债务上限锁住，禁止无评审增加。', '',
    '## 模块清单', '',
    '| # | 模块 | 层 | provides | requires | 直接依赖 |',
    '|---:|---|---|---:|---:|---:|',
  ];
  for (const module of graph.modules) {
    lines.push(`| ${module.order} | \`${module.file}\` | ${module.layer} | ${module.provides.length} | ${module.requires.length} | ${new Set(module.requires.map(req => req.provider)).size} |`);
  }
  lines.push('', '## 模块边', '', '| 调用方 | 提供方 | 方向 | 符号 |', '|---|---|---|---|');
  for (const edge of graph.edges) lines.push(`| \`${edge.from}\` | \`${edge.to}\` | ${edge.direction} | ${edge.symbols.map(s => `\`${s}\``).join(', ')} |`);
  lines.push('', '## 强连通分量', '');
  if (!graph.stronglyConnectedComponents.length) lines.push('无。');
  else graph.stronglyConnectedComponents.forEach((scc, index) => lines.push(`${index + 1}. ${scc.map(file => `\`${file}\``).join(' ↔ ')}`));
  lines.push('', '## 维护规则', '',
    '- 源码新增或删除跨模块引用时，契约与本图必须同步更新；`--check`/CI 会拒绝漂移。',
    '- 重复顶层导出名始终拒绝。循环边和前向边只能减少；若确需增加，必须显式修改 `module-dependency-policy.json` 并说明理由。',
    '- 隔离批次优先把内部符号收进命名空间，只暴露真实公共面；每批保持拼接顺序和运行语义。', '');
  return lines.join('\n');
}

function policyViolations(graph, policy) {
  const allowedCycles = new Set((policy && policy.allowedCycleEdges) || []);
  const allowedForward = new Set((policy && policy.allowedForwardEdges) || []);
  return {
    cycles: graph.cycleEdgeKeys.filter(key => !allowedCycles.has(key)),
    forward: graph.forwardEdgeKeys.filter(key => !allowedForward.has(key)),
  };
}

// The three committed artifacts as strings (contract, machine graph, human graph).
function renderArtifacts(graph) {
  return { contract: stableJson(buildContract(graph)), graph: stableJson(graph), markdown: buildMarkdown(graph) };
}

function generatedArtifacts(graph) {
  const out = renderArtifacts(graph);
  return new Map([
    [CONTRACT_PATH, out.contract],
    [GRAPH_PATH, out.graph],
    [MARKDOWN_PATH, out.markdown],
  ]);
}

function checkGraph(graph) {
  const errors = [];
  for (const [file, expected] of generatedArtifacts(graph)) {
    const actual = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (actual !== expected) errors.push(`${rel(path.relative(ROOT, file))} 与源码不一致（运行 --write）`);
  }
  if (graph.duplicateProvides.length) errors.push(`重复顶层导出: ${graph.duplicateProvides.map(item => item.symbol).join(', ')}`);
  if (!fs.existsSync(POLICY_PATH)) errors.push(`${rel(path.relative(ROOT, POLICY_PATH))} 缺失`);
  else {
    const violations = policyViolations(graph, readJson(POLICY_PATH));
    if (violations.cycles.length) errors.push(`新增循环边: ${violations.cycles.join(', ')}`);
    if (violations.forward.length) errors.push(`新增前向/越层边: ${violations.forward.join(', ')}`);
  }
  return errors;
}

function main() {
  const graph = buildGraph();
  const argv = new Set(process.argv.slice(2));
  if (argv.has('--bootstrap-policy')) {
    fs.writeFileSync(POLICY_PATH, stableJson(buildPolicy(graph)), 'utf8');
    console.log(`module dependency policy: ${rel(path.relative(ROOT, POLICY_PATH))}`);
  }
  if (argv.has('--write') || argv.has('--bootstrap-policy')) {
    fs.mkdirSync(DOCS, { recursive: true });
    for (const [file, content] of generatedArtifacts(graph)) fs.writeFileSync(file, content, 'utf8');
    console.log(`module dependency graph: ${graph.summary.modules} modules, ${graph.summary.edges} edges, ${graph.summary.stronglyConnectedComponents} SCC`);
  }
  if (argv.has('--check')) {
    const errors = checkGraph(graph);
    if (errors.length) { console.error(`module dependency graph --check: FAIL\n  - ${errors.join('\n  - ')}`); process.exit(1); }
    console.log(`module dependency graph --check: PASS (${graph.summary.modules} modules, ${graph.summary.edges} edges)`);
  }
  if (![...argv].some(arg => ['--write', '--check', '--bootstrap-policy'].includes(arg))) {
    process.stdout.write(stableJson(graph.summary));
  }
}

if (require.main === module) main();

module.exports = {
  buildGraph, buildContract, buildPolicy, buildMarkdown, renderArtifacts, policyViolations, tokenize, declarationInfo,
  precededByRestDots, isMemberAccessSkip,
};
