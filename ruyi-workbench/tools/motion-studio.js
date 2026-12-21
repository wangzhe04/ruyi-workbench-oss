'use strict';
// Local, interactive only. No HTTP endpoint or model-supplied command line.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { join, resolve } = path;
const toolbox = process.env.RUYI_TOOLBOX_HOME || join(os.homedir(), '.ruyi-toolbox');
const registry = join(toolbox,'components');
// Ruyi may run from any of these: environment, restored root (00-boot), default, legacy.
function roots() {
  const home=os.homedir(), restored=join(home,'.ruyi','boot-root-v1.json');
  const list=[process.env.RUYI_HOME,process.env.WIN_CLAUDE_WORKBENCH_HOME,join(home,'.ruyi-workbench'),join(home,'.win-claude-workbench')];
  if (exists(restored)) {
    let base; try { base=read(restored).base; } catch {}
    check(typeof base==='string'&&path.isAbsolute(base),'无法确认如意的数据目录，请检查 '+restored);
    list.push(base);
  }
  return [...new Set(list.filter(Boolean).map(dir=>resolve(dir)))];
}
const record = id => join(registry,id+'.json');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const json = value => JSON.stringify(value,null,2)+'\n';
const exists = fs.existsSync;
function check(ok,message) { if (!ok) throw Error(message); }
function plain(file,dir=false) {
  const stat=fs.lstatSync(file);
  check(dir?stat.isDirectory():stat.isFile()&&stat.nlink===1,'请检查文件或链接 '+file);
  return file;
}
function hash(file) {
  const h=createHash('sha256'),buf=Buffer.alloc(256*1024);
  const fd=fs.openSync(plain(file),'r');
  try { for (let n; (n=fs.readSync(fd,buf))>0;) h.update(buf.subarray(0,n)); }
  finally { fs.closeSync(fd); }
  return h.digest('hex');
}
function python(root,args,input,interactive=false) {
  const exe=plain(join(root,'runtime','python.exe'));
  const result=spawnSync(exe,['-I','-X','utf8',...args],{cwd:root,encoding:'utf8',windowsHide:true,
    maxBuffer:8*1024*1024,stdio:['pipe',interactive?'inherit':'pipe','inherit'],input});
  check(result.status===0,result.error?.message||'引擎检查或执行失败');
  return result.stdout?.trim();
}
// runtime.json stays after exit, so Windows may have given its pid to a later process.
function reused(row) {
  if (process.platform!=='win32'||!/^\d{15,20}$/.test(row.processStartFileTime)) return false;
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const out=spawnSync(exe,['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${row.pid} -ErrorAction Stop).StartTime.ToFileTimeUtc()`],
    {encoding:'utf8',timeout:15000,windowsHide:true}).stdout?.trim();
  return /^\d{15,20}$/.test(out)&&BigInt(out)>BigInt(row.processStartFileTime);
}
function idle() {
  for (const dir of roots()) {
    const file=join(dir,'runtime.json');
    let row;
    try { row=read(file); } catch (e) { if (e.code==='ENOENT') continue; }
    check(Number.isSafeInteger(row?.pid)&&row.pid>0,'无法确认如意是否已退出，请检查 '+file);
    try { process.kill(row.pid,0); } catch (e) { if (e.code==='ESRCH') continue; } // EPERM is a live process
    check(reused(row),'请先完全退出如意，再进行切换。数据目录 '+dir);
  }
}
function plan(source,target) {
  const old=plain(join(source,'studio'),true),dest=plain(join(target,'studio'),true);
  check(![old,dest].some((dir,i)=>!path.relative(dir,[dest,old][i]).startsWith('..'+path.sep) &&
    !path.isAbsolute(path.relative(dir,[dest,old][i]))),'需要两个独立的引擎目录');
  const files=[],dirs=[];
  function visit(a,b) {
    plain(a,true);
    if (exists(b)) plain(b,true); else dirs.push(b);
    for (const name of fs.readdirSync(a)) {
      const from=join(a,name),to=join(b,name);
      if (fs.lstatSync(from).isDirectory()) { visit(from,to); continue; }
      plain(from);
      if (name==='status.json') check(['done','failed','partial','cancelled','canceled'].includes(read(from).state),'请先结束作业 '+from);
      const sha=hash(from);
      if (exists(to)) check(sha===hash(to),'同名文件内容不同，已停止 '+to);
      else files.push({from,to,sha});
    }
  }
  visit(old,dest);
  return {files,dirs};
}
// Old studio is retained in place. Existing target files are immutable.
function switchComponents(entries,migration,verify) {
  idle();
  const backup=fs.mkdtempSync(join(toolbox,'before-motion-'));
  const changed=[],created=[],dirs=[];
  console.log('登记备份',backup);
  const records=entries.map(item=>{
    check(['kimodo','motion-reference'].includes(item.id),'未知组件');
    const file=record(item.id),copy=join(backup,path.basename(file));
    if (exists(file)) fs.copyFileSync(plain(file),copy,fs.constants.COPYFILE_EXCL);
    return {file,copy,body:json(item)};
  });
  try {
    for (const dir of migration.dirs) { fs.mkdirSync(dir); dirs.push(dir); }
    for (const f of migration.files) {
      fs.copyFileSync(f.from,f.to,fs.constants.COPYFILE_EXCL); created.push(f);
      check(hash(f.to)===f.sha,'复制校验失败 '+f.to);
    }
    idle();
    for (const r of records) {
      check(exists(r.copy)?exists(r.file)&&hash(r.file)===hash(r.copy):!exists(r.file),'组件登记已改变');
      const tmp=r.file+'.'+randomUUID();
      fs.writeFileSync(tmp,r.body,{flag:'wx'});
      fs.renameSync(tmp,r.file); changed.push(r);
      check(json(read(r.file))===r.body,'登记校验失败');
    }
    verify();
    console.log('切换完成。请重启如意并检查 kimodo_info。原引擎目录及工程授权保留在原处。');
  } catch (e) {
    for (const r of changed.reverse()) {
      if (fs.readFileSync(r.file,'utf8')!==r.body) continue;
      if (exists(r.copy)) fs.copyFileSync(r.copy,r.file); else fs.unlinkSync(r.file);
    }
    for (const f of created.reverse()) if(exists(f.to)&&hash(f.to)===f.sha) fs.unlinkSync(f.to);
    for (const d of dirs.reverse()) { try {fs.rmdirSync(d);} catch {} }
    throw e;
  }
}
function audit(root) {
  let remaining=3000, hits=0;
  function visit(dir,depth) {
    if (!exists(dir)||!fs.lstatSync(dir).isDirectory()||depth>8) return;
    for (const name of fs.readdirSync(dir)) {
      if (--remaining<0) return;
      const file=join(dir,name),st=fs.lstatSync(file);
      if (st.isDirectory()) visit(file,depth+1);
      if (!st.isFile()||st.size>1024*1024||!/\.(md|json|cmd|py|ps1|js|txt)$/i.test(file)) continue;
      const body=fs.readFileSync(file,'utf8').replaceAll('\\\\','/').replaceAll('\\','/').toLowerCase();
      if (body.includes(root.replaceAll('\\','/').toLowerCase())) {console.log(file); hits++;}
    }
  }
  for (const d of [registry,...roots().flatMap(dir=>['skills','memory','scripts'].map(n=>join(dir,n)))]) visit(d,0);
  console.log('引用当前引擎路径的文件',hits,remaining<0?'已到扫描上限':'');
}
async function main(ask) {
  const engine=read(plain(record('kimodo'))), root=plain(resolve(engine.run.cwd),true);
  check(engine.id==='kimodo'&&resolve(engine.run.command).toLowerCase()===join(root,'runtime','python.exe').toLowerCase(),'需要官方便携引擎');
  const worker=exists(record('motion-reference'))?read(record('motion-reference')):null;
  console.log('Motion',engine.version,root,'\n参考组件',worker?.version||'—',worker?.run?.command||'');
  console.log('1 检查并切换至内置参考组件   2 并排升级引擎并迁移 studio\n3 授权本地工程（只读）       4 视频转读数并可选跟随\n5 旧路径检查                 6 从项目测量值生成车门关键帧请求');
  const op=await ask('选择操作，直接回车退出 > ');
  if (!op) return;
  if (op==='5') return audit(root);
  if (op==='6') {
    const file=plain(await ask('项目测量 JSON 完整路径 > '));
    const draft=adapt(read(join(root,'guide','examples','enter-driver-seat-car.json')).request,read(file));
    fs.writeFileSync(file+'.draft.json',json(draft),{flag:'wx'});
    console.log('已生成待复核的草稿',file+'.draft.json'); return;
  }
  check(['1','2','3','4'].includes(op),'未知操作');
  const target=op==='2'?plain(fs.realpathSync(await ask('已解压的 Motion 2 引擎目录 > ')),true):root;
  console.log('即将执行该安装目录中的 Python 和引擎程序。请仅使用可信的本地安装。',target);
  if (await ask('输入 YES 确认运行 > ')!=='YES') return;
  if (op==='3') {
    const alias=await ask('工程别名 > '),kind=await ask('编辑器 ue / godot / blender > ');
    check(/^[a-z][a-z0-9_-]{0,31}$/.test(alias)&&!exists(join(root,'editor-projects','project-'+alias+'.json')),'别名无效或已使用');
    const marker=fs.realpathSync(await ask('工程文件完整路径 > '));
    const grant=['motion_editor.py','grant',alias,kind,marker];
    if (kind==='ue') {
      const version=read(marker).EngineAssociation;
      console.log('UE',typeof version==='string'?version:'未声明版本');
      const mesh=await ask('工程中现有角色网格的资源路径，如 /Game/Hero/SK_Hero（不含 .uasset）> ');
      check(/^\/Game\/(?:[A-Za-z0-9_]+\/)*[A-Za-z0-9_]+$/.test(mesh),'请使用 /Game/ 开头、不含扩展名的资源路径');
      plain(join(path.dirname(marker),'Content',mesh.slice(6)+'.uasset'));
      grant.push('--mesh',mesh);
    }
    console.log(python(root,grant)); return;
  }
  if (op==='4') {
    const video=plain(fs.realpathSync(await ask('视频完整路径 > ')));
    const source='inbox/video-'+randomUUID()+'.npz',studio=plain(join(root,'studio'),true);
    if (!exists(join(studio,'inbox'))) fs.mkdirSync(join(studio,'inbox'));
    plain(join(studio,'inbox'),true);
    const file=join(studio,source);
    python(root,['-m','ruyi_motion_reference','read',video,file],undefined,true);
    const request={source,expectedSources:{[source]:hash(file)}};
    console.log('motion_follow',json(request),'15 点预览无法验收手型。');
    if (await ask('输入 FOLLOW 提交本地跟随作业，回车仅保留读数 > ')==='FOLLOW') {
      const job=JSON.parse(python(root,['plugin.py','cli','motion_follow'],json(request)));
      console.log('请回到工作台使用 kimodo_status 查询作业',job.id||job);
    }
    return;
  }
  idle();
  if (op==='2') python(target,['install.py','check'],undefined,true);
  else python(target,['-m','ruyi_motion_reference','selfcheck'],undefined,true);
  const entries=JSON.parse(python(target,['-c',
    'import sys,json,os;sys.path.insert(0,os.getcwd());import install;print(json.dumps([v for _,v in install.entries()]))']));
  check(entries[0].id==='kimodo'&&/^2\./.test(entries[0].version)&&entries[1].id==='motion-reference','需要 Motion 2 官方安装');
  const version=python(target,['-c','from importlib.metadata import version;print(version("ruyi-motion-reference"))']);
  check(entries[1].version===version,'内置参考组件版本不符');
  if (op==='2'&&!exists(join(target,'studio'))) fs.mkdirSync(join(target,'studio'));
  const migration=op==='2'?plan(root,target):{dirs:[],files:[]};
  const changes=op==='2'?entries:[entries[1]];
  console.log('待复制文件数',migration.files.length,'待登记',changes.map(v=>v.id+' '+v.version).join(', '));
  if (await ask('确认两个引擎和工作台均已退出。输入 SWITCH 备份登记并切换 > ')!=='SWITCH') return;
  switchComponents(changes,migration,()=>{
    if(op==='2') check(JSON.parse(python(target,['plugin.py','cli','kimodo_info'],'{}')).version===entries[0].version,'引擎版本检查失败');
    python(target,['-m','ruyi_motion_reference','selfcheck'],undefined,true);
  });
}
if (require.main===module) {
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
  main(async q=>(await rl.question(q)).trim().replace(/^"(.*)"$/,'$1')).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>rl.close());
}
module.exports={idle,main,plan,switchComponents,adapt};
function adapt(request,profile) {
  const factor={m:1,cm:.01,mm:.001}[profile.unit];
  check(typeof factor==='number' && profile.axes==='motion-y-up' && profile.skeleton &&
    Number.isFinite(profile.characterScale)&&profile.characterScale>0,'需要骨架、角色比例和 Motion Y 向上坐标系下的 m/cm/mm 实测值');
  function vector(v) {
    check(Array.isArray(v)&&v.length===3&&v.every(Number.isFinite),'需要三个有限坐标值');
    return v.map(n=>n*factor);
  }
  for (const name of ['seat','sill','door-leaf']) {
    const item=request.obstacles.find(o=>o.name===name);
    const box=profile[name==='door-leaf'?'door':name];
    item.boxMin=vector(box?.min); item.boxMax=vector(box?.max);
    check(item.boxMin.every((n,i)=>n<item.boxMax[i]),'包围盒上下界错误 '+name);
  }
  request.objects.find(o=>o.name==='door').origin=vector(profile.hinge);
  const points=Object.entries(profile.handles||{});
  check(points.length>0,'请提供门把手目标帧和坐标');
  for(const [frame,pos] of points) {
    const hand=request.poses.find(p=>String(p.frame)===frame)?.leftHand;
    check(hand?.space==='door','请使用模板内门局部空间的左手目标帧 '+frame);
    hand.position=vector(pos);
  }
  return {reviewRequired:true,projectAdapter:{skeleton:profile.skeleton,characterScale:profile.characterScale,
    notify:profile.notify,rootMotion:profile.rootMotion,animationTemplate:profile.animationTemplate},
    note:'仅替换座椅、门槛、车门包围盒、铰链和指定把手目标。其余姿态与障碍物来自示例，需按真实角色调整并复验。',request};
}
