// What of a message is the person's own, for the names of works (04jbn). Many works are asked for with a button
// of the page. It writes a sentence of the workbench into the message box, in the language of the page, and the person adds his
// part. Only that part names a work, and the sentence itself says which work was meant. The texts are those of the language
// files (hl.ask.draft and others): dev-harness/unit/page-sentences.test.js turns red when one of them is changed there.
const PageSentences=(()=>{
  const ref='(rlink:[a-f0-9]{32}:\\d{1,3})', every=(...parts)=>new RegExp(parts.join('|').replace(/REF/g,ref),'g');
  const change=every('请修改 HyperLink (?:动作|作品) REF(?:[^\\n]*?我想改的是：|(?:（[^\\n]*?）)?：)','Change HyperLink (?:motion|work) REF(?:[^\\n]*?What I want to change: ?|(?: \\([^\\n]*?\\))?: ?)');
  const kept=every('其余部分保持不变，另存为新版本。','Keep the rest as it is and save a new version\\.');
  const again=every('请把没做成的「([^\\n]*?)」再做一次。(?:我当时说的是：([^\\n]*?))?（上次的作业：([\\w.-]{1,64})）','Please try again to make “([^\\n]*?)”, which did not work\\.(?: What I said then: ([^\\n]*?))? \\(Last job: ([\\w.-]{1,64})\\)');
  const make=every('请在当前文件夹做一段角色动作：','Make a character motion in this folder: ?','请使用 HyperLink 文件 REF：','Use HyperLink file REF: ?');
  const beside=every('\\s*时长约 [\\d.]+ 秒。','\\s*About [\\d.]+ seconds long\\.','\\s*可以参考已有的 HyperLink 动作 REF。','\\s*The existing HyperLink motion REF can serve as a reference\\.');
  // All other sentences of the page speak of the tools, of references or of jobs.
  const machine=/rlink:[a-f0-9]{32}:\d|hyperlink|\b(?:kimodo|motion|file|media)_[a-z]|作业 \S+ 没有做成|没有做成（作业 |」未完成，作业 [\w.-]+。|续查作业 |标为声音同步点|\bjob \S+ did not work|did not work \(job |" did not finish, job [\w.-]+\.|follow job \S|as a sync cue/i;
  // {own: his words, from: the work that a change is about, changes, wish: he wrote himself what is to be different (otherwise
  // the page wrote which fault is to go), redo: {name, job} of the one that is tried again, foreign: a sentence of the workbench
  // that has no part of his}
  function meant(text) {
    const all=typeof text==='string'?text:'', works=new Set(), take=rule=>{ const before=own; own=own.replace(rule,''); return own!==before; };
    let own=all, redo=null, wish=false;
    own=own.replace(change,(line,a,b)=>{ works.add(a||b); wish=wish || /我想改的是|What I want/.test(line); return ''; });
    if (works.size) own=own.replace(kept,' ');
    own=own.replace(again,(_,name,said,job,name2,said2,job2)=>{ redo={name:name||name2,job:job||job2}; return said||said2||''; });
    if (take(make)) take(beside);
    const ours=own!==all;
    return {own:ours?own.replace(/ {2,}/g,' ').trim():own,from:works.size===1?[...works][0]:'',changes:works.size>0,wish,redo,foreign:!ours && machine.test(all)};
  }
  return Object.freeze({meant});
})();
