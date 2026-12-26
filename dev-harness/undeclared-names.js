'use strict';
// node --expose-internals dev-harness/undeclared-names.js <file or folder> [more names]
// Names that a file uses and nobody declares: such a line passes `node --check` and breaks when it runs. A scope analysis with the parser inside of
// Node, so nothing has to be installed. Names behind `typeof` are asked for on purpose and are no fault. Reason: a card with a conclusion under it
// once took a whole thread off the page, because a function outside of its module's factory used a helper of the factory.
const fs=require('fs'),path=require('path'),acorn=require('internal/deps/acorn/acorn/dist/acorn');
const G=new Set([...Object.getOwnPropertyNames(globalThis),...'window document navigator location history localStorage sessionStorage Node Element HTMLElement HTMLInputElement HTMLSelectElement HTMLTextAreaElement HTMLButtonElement HTMLDetailsElement HTMLAnchorElement HTMLImageElement HTMLCanvasElement HTMLVideoElement SVGElement Event CustomEvent KeyboardEvent MouseEvent PointerEvent InputEvent ClipboardEvent DragEvent MutationObserver ResizeObserver IntersectionObserver requestAnimationFrame cancelAnimationFrame getComputedStyle matchMedia alert confirm prompt Image Audio AudioContext OfflineAudioContext MediaRecorder MediaStream FileReader File Option DOMParser XMLSerializer NodeFilter Range Selection getSelection EventSource WebSocket Worker CSS customElements ShadowRoot DocumentFragment Text innerWidth innerHeight devicePixelRatio scrollTo open close focus self top parent screen speechSynthesis SpeechSynthesisUtterance AudioWorkletNode AudioWorkletProcessor registerProcessor sampleRate currentTime createImageBitmap ImageData OffscreenCanvas WebGL2RenderingContext WebGLRenderingContext indexedDB caches visualViewport CSSStyleSheet requestIdleCallback cancelIdleCallback DOMMatrix DOMPoint DOMRect Path2D XMLHttpRequest FontFace importScripts postMessage arguments undefined onmessage Notification ClipboardItem webkitAudioContext CSSMediaRule HTMLFormElement HTMLLabelElement HTMLDialogElement HTMLElement HTMLDivElement HTMLSpanElement HTMLPreElement HTMLTableElement HTMLOptionElement HTMLIFrameElement'.split(' ')]);
const at=process.argv[2]; let bad=0; process.argv.slice(3).forEach(n=>G.add(n));
const files=fs.statSync(at).isDirectory()?fs.readdirSync(at,{recursive:true}).filter(f=>/\.m?js$/.test(f)&&!/vendor|\.min\./.test(f)).map(f=>path.join(at,f)):[at];
for(const file of files){
  const f=path.basename(file),src=fs.readFileSync(file,'utf8'); let ast; try{ast=acorn.parse(src,{ecmaVersion:'latest',sourceType:'module',locations:true,allowHashBang:true});}catch(e){console.log('PARSE',f,e.message);continue;}
  const uses=[]; const mk=(p,fn)=>({p,fn,n:new Set()});
  const pat=(n,s)=>{if(!n)return;switch(n.type){case'Identifier':s.n.add(n.name);break;case'ObjectPattern':n.properties.forEach(q=>pat(q.type==='RestElement'?q.argument:q.value,s));break;case'ArrayPattern':n.elements.forEach(q=>pat(q,s));break;case'AssignmentPattern':pat(n.left,s);break;case'RestElement':pat(n.argument,s);}};
  const fnScope=s=>{while(!s.fn)s=s.p;return s;};
  const hoist=(body,s)=>{for(const n of body){const d=/^Export(Named|Default)/.test(n.type)?n.declaration:n;if(!d)continue;if(d.type==='FunctionDeclaration'||d.type==='ClassDeclaration'){if(d.id)s.n.add(d.id.name);}else if(d.type==='VariableDeclaration'&&d.kind!=='var')d.declarations.forEach(q=>pat(q.id,s));else if(d.type==='ImportDeclaration')d.specifiers.forEach(q=>s.n.add(q.local.name));}};
  const vars=(n,s)=>{if(!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(q=>vars(q,s));return;}if(/Function/.test(n.type||''))return;if(n.type==='VariableDeclaration'&&n.kind==='var')n.declarations.forEach(q=>pat(q.id,s));for(const k in n)if(k!=='loc'&&n[k]&&typeof n[k]==='object')vars(n[k],s);};
  const walk=(n,s)=>{if(!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(q=>walk(q,s));return;}
    switch(n.type){
    case'Identifier':uses.push([n.name,s,n.loc.start.line]);return;
    case'MemberExpression':walk(n.object,s);if(n.computed)walk(n.property,s);return;
    case'Property':if(n.computed)walk(n.key,s);walk(n.value,s);return;
    case'PropertyDefinition':case'MethodDefinition':if(n.computed)walk(n.key,s);walk(n.value,s);return;
    case'LabeledStatement':walk(n.body,s);return;case'BreakStatement':case'ContinueStatement':return;
    case'ImportDeclaration':case'ExportAllDeclaration':case'MetaProperty':return;
    case'ExportNamedDeclaration':if(n.declaration)walk(n.declaration,s);else if(!n.source)n.specifiers.forEach(q=>walk(q.local,s));return;
    case'FunctionDeclaration':case'FunctionExpression':case'ArrowFunctionExpression':{const i=mk(s,true);if(n.type==='FunctionExpression'&&n.id)i.n.add(n.id.name);if(n.type!=='ArrowFunctionExpression')i.n.add('arguments');n.params.forEach(q=>pat(q,i));n.params.forEach(q=>walk(q,i));if(n.body.type==='BlockStatement'){vars(n.body,i);hoist(n.body.body,i);walk(n.body.body,i);}else walk(n.body,i);return;}
    case'ClassExpression':case'ClassDeclaration':{const i=mk(s,false);if(n.id)i.n.add(n.id.name);walk(n.superClass,s);walk(n.body.body,i);return;}
    case'BlockStatement':case'StaticBlock':{const i=mk(s,false);hoist(n.body,i);walk(n.body,i);return;}
    case'SwitchStatement':{walk(n.discriminant,s);const i=mk(s,false);n.cases.forEach(c=>hoist(c.consequent,i));n.cases.forEach(c=>{walk(c.test,i);walk(c.consequent,i);});return;}
    case'ForStatement':case'ForInStatement':case'ForOfStatement':{const i=mk(s,false);const h=n.init||n.left;if(h&&h.type==='VariableDeclaration'&&h.kind!=='var')h.declarations.forEach(q=>pat(q.id,i));for(const k of['init','left','right','test','update','body'])walk(n[k],i);return;}
    case'CatchClause':{const i=mk(s,false);pat(n.param,i);walk(n.param,i);walk(n.body,i);return;}
    default:for(const k in n)if(k!=='loc'&&k!=='type'&&n[k]&&typeof n[k]==='object')walk(n[k],s);}
  };
  const top=mk(null,true);vars(ast.body,top);hoist(ast.body,top);walk(ast.body,top);
  const seen=new Set();for(const[name,s,line]of uses){let q=s,ok=false;while(q){if(q.n.has(name)){ok=true;break;}q=q.p;}if(!ok&&!G.has(name)&&!seen.has(name)){seen.add(name);if(new RegExp('typeof '+name.replace(/\$/g,'\\$')+'\\b').test(src))continue;bad++;console.log(`${f}:${line} ${name} | ${src.split('\n')[line-1].trim().slice(0,140)}`);}}
}
console.log('undeclared:',bad); if(bad)process.exitCode=1;
