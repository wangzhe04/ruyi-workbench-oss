// key: [zh, en]
const w={
'title.make':['做新动作','New motion'],'title.edit':['修改动作','Edit a motion'],'title.view':['查看动作','View a motion'],'title.import':['导入动作','Import a motion'],'title.export':['导出动作','Export a motion'],
'title.project':['写入工程','Add to a project'],'title.stop':['停止任务','Stop a job'],'title.engine':['动作引擎','Motion engine'],
'make.one':['做 {{count}} 版新动作{{about}}，每版 {{seconds}} 秒','Make {{count}} version of a new {{about}}motion, {{seconds}} sec'],
'make.other':['做 {{count}} 版新动作{{about}}，每版 {{seconds}} 秒','Make {{count}} versions of a new {{about}}motion, {{seconds}} sec each'],
'makeOpen':['做新动作{{about}}，每版 {{seconds}} 秒，做几版由动作引擎定','Make a new {{about}}motion, {{seconds}} sec per version. The motion engine decides how many'],
'about':['「{{name}}」','“{{name}}” '],'parts':['，由 {{n}} 段接成',', in {{n}} parts'],
'several':['做 {{count}} 段不同的新动作，各 1 版，共 {{seconds}} 秒','Make {{count}} different motions, 1 version each, {{seconds}} sec in total'],
'redo.one':['重做第 {{start}}–{{end}} 秒{{part}}，其余不变，另存为 {{count}} 版新动作。来源：{{from}}','Redo seconds {{start}}–{{end}}{{part}}, keep the rest, and save {{count}} new version. Source: {{from}}'],
'redo.other':['重做第 {{start}}–{{end}} 秒{{part}}，其余不变，另存为 {{count}} 版新动作。来源：{{from}}','Redo seconds {{start}}–{{end}}{{part}}, keep the rest, and save {{count}} new versions. Source: {{from}}'],
'part':['（{{name}}）',' ({{name}})'],
'edit':['修改{{from}}，另存为新动作','Edit {{from}} and save it as a new motion'],'repair':['修正{{from}}没通过检查的地方，另存为新动作','Fix what failed the checks in {{from}} and save it as a new motion'],
'speed':['只调{{from}}的快慢，另存为新动作','Change only the speed of {{from}} and save it as a new motion'],'join':['把 {{count}} 个片段接成一段新动作','Join {{count}} clips into a new motion'],
'loop':['把{{from}}做成循环，另存为新动作','Turn {{from}} into a loop and save it as a new motion'],'export':['重新导出{{from}}，动作不变','Export {{from}} again. The motion does not change'],
'poses.one':['按 {{count}} 个关键姿势做一段新动作','Make a new motion from {{count}} key pose'],'poses.other':['按 {{count}} 个关键姿势做一段新动作','Make a new motion from {{count}} key poses'],
'change.one':['按 {{count}} 个关键姿势修改{{from}}，另存为新动作','Change {{from}} with {{count}} key pose and save it as a new motion'],'change.other':['按 {{count}} 个关键姿势修改{{from}}，另存为新动作','Change {{from}} with {{count}} key poses and save it as a new motion'],
'continue':['接着{{from}}往下做一段新动作','Make a new motion that continues {{from}}'],
'scene.one':['做一场 {{count}} 人的动作，每人一段','Make a scene with {{count}} person'],'scene.other':['做一场 {{count}} 人的动作，每人一段','Make a scene with {{count}} people, one motion each'],
'fit.one':['让{{from}}适配 {{count}} 样东西（{{which}}），做一段新动作，可能不合适','Fit {{from}} to {{count}} thing ({{which}}), one new motion. It may not fit'],
'fit.other':['让{{from}}适配 {{count}} 样东西（{{which}}），各做一段新动作，有的可能不合适','Fit {{from}} to {{count}} things ({{which}}), one new motion each. Some may not fit'],
'thing.car':['车','car'],'thing.door':['门','door'],'thing.chair':['椅子','chair'],'thing.ladder':['梯子','ladder'],'thing.cupboard':['柜子','cupboard'],'thing.other':['自定的东西','custom'],
'perform':['调整{{from}}的{{changes}}，另存为新动作','Adjust {{changes}} in {{from}} and save it as a new motion'],
'change.style':['风格','style'],'change.alive':['小动作','small movements'],'change.accents':['重点','accents'],'change.tempo':['节奏（长度会变）','rhythm (this changes the length)'],'change.chains':['头发和布料','hair and cloth'],'change.face':['表情','face'],'change.speech':['口型','lips'],
'follow':['照从视频读出的动作{{from}}做一段新动作','Make a motion from the video readings {{from}}'],
'film':['生成{{from}}的预览{{span}}，动作不变','Make a preview of {{from}}{{span}}. The motion does not change'],'span':['（第 {{start}}–{{end}} 秒）',' (seconds {{start}}–{{end}})'],
'pictures':['给{{from}}截几张图，动作不变','Take a few pictures of {{from}}. The motion does not change'],'view':['准备{{from}}的 3D 预览，动作不变','Prepare a 3D view of {{from}}. The motion does not change'],
'video':['从视频{{from}}读出一段粗略的动作，并生成预览','Read a rough motion from the video {{from}} and make a preview'],
'check.one':['检查 {{count}} 段动作，只出报告','Check {{count}} motion. Report only'],'check.other':['检查 {{count}} 段动作，只出报告','Check {{count}} motions. Report only'],'checkOne':['检查{{from}}，只出报告','Check {{from}}. Report only'],
'compare.one':['看 {{count}} 段动作符不符合这句话，只出报告','Check how well {{count}} motion fits this sentence. Report only'],'compare.other':['看 {{count}} 段动作里哪段最符合这句话，只出报告','Check which of {{count}} motions fits this sentence best. Report only'],
'inspect':['看看{{from}}里有什么，只出报告','See what is in {{from}}. Report only'],'listen':['找出{{from}}的节拍，只出报告','Find the beats in {{from}}. Report only'],
'import':['导入{{from}}，转成可以编辑的动作','Import {{from}} as a motion you can edit'],'convert':['把{{from}}另存为 {{to}} 文件','Save a {{to}} copy of {{from}}'],'convertMany':['把 {{count}} 段动作存进一个 {{to}} 文件','Save {{count}} motions in one {{to}} file'],
'project':['查看工程「{{name}}」的状态，不改动','Look at the project “{{name}}”. Nothing is changed'],'projects':['查看已授权的工程，不改动','Look at the projects you have granted. Nothing is changed'],
'unreal':['在后台启动 Unreal，从工程里取出一段动画，工程里的资源不变','Start Unreal in the background and take an animation out of the project. Its assets do not change'],
'add':['往 {{program}}工程「{{name}}」写入一段新动画，不覆盖已有的。来源：{{from}}','Add a new animation to the {{program}}project “{{name}}”. Nothing is overwritten. Source: {{from}}'],
'addBlender':['在 {{program}}工程「{{name}}」旁边存一份带新动画的副本。来源：{{from}}','Save a copy with the new animation next to the {{program}}project “{{name}}”. Source: {{from}}'],
'verify':['核对上次写入工程「{{name}}」的动画，这次不写入','Check the animation added to “{{name}}” earlier. Nothing is written'],
'set':['往 {{program}}工程「{{name}}」写入一组新动画，共 {{count}} 个，不覆盖已有的','Add a set of {{count}} animations to the {{program}}project “{{name}}”. Nothing is overwritten'],
'state':['查看动作引擎的状态，不做动作','Check the state of the motion engine. No motion is made'],'advice':['查看做动作的建议，不做动作','Look up advice on making motions. No motion is made'],
'stop':['停止动作引擎的一个任务，没做完的部分不保留','Stop a job of the motion engine. Unfinished work is lost'],'unknown':['如意不认识动作引擎的这一步「{{name}}」，不知道它会做什么','Ruyi does not know this step of the motion engine, “{{name}}”, and cannot say what it does'],
'seconds':['，{{seconds}} 秒',', {{seconds}} sec'],'total':['，共 {{seconds}} 秒',', {{seconds}} sec in total'],'end':['。','.'],'and':['、',', '],'quote':['「{{name}}」','“{{name}}”'],'today':['今天 {{time}}','{{time}} today'],
'from.take':['{{when}} 的动作{{take}}','the motion from {{when}}{{take}}'],'from.number':['（候选 {{n}}）',' (take {{n}})'],'from.who':['（{{who}}）',' ({{who}})'],
'from.example':['自带动作「{{name}}」','the built-in motion “{{name}}”'],'from.poses':['新写的关键姿势','new key poses'],'from.unknown':['一段没有记录的动作','a motion without a record'],
'passing':['只留通过检查的，可能一版都没有。',' Only versions that pass the checks are kept, perhaps none.'],'passingAll':['全部通过检查才保留。',' Kept only if every version passes the checks.'],'againAll':['全部通过检查才保留，没通过就重做，最多做 {{most}} 版。',' Kept only if every version passes the checks. Otherwise all are made again, {{most}} at most.'],'eachPerson':['，每人一段',', one for each person'],'starts':['会在后台启动 {{program}}。',' Starts {{program}} in the background.'],'again':['没通过检查的会重做，最多做 {{most}} 版，可能不够数。',' Versions that fail the checks are made again, {{most}} at most. There may be fewer in the end.'],
'draft':['只出草稿，不检查。',' A draft only, not checked.'],'open':['做好才知道多长。',' The length is only known when it is done.'],
'gpu':['会占用显卡','Uses the graphics card'],'gpuMaybe':['可能占用显卡','May use the graphics card'],'big':['量很大，会比平时久很多','Large job, takes much longer than usual'],'unchanged':['已有的动作不变','Existing motions stay unchanged'],
'strange':['有如意不认识的设置，见技术详情。','Has settings Ruyi does not know, see Technical details.'],
'words':['英文动作说明','Motion description'],'sent':['真正发出去的内容','What is really sent'],
'lasting':['几版、多长都不再问。','This covers any number of versions and any length.'],
};
const extra={'hyperlink.step.changed':['内容刚刚变了，这一步没有开始','The details have just changed. This step was not started'],'hyperlink.step.expired':['这一步已经失效，没有开始','This step is no longer valid. Nothing was started']};
module.exports=Object.fromEntries([...Object.entries(w).map(([k,v])=>['permission.motion.'+k,v]),...Object.entries(extra)]);
if(require.main===module){
 const fs=require('fs'),path=require('path'),root=process.argv[2];
 for(const [file,i] of [['zh-CN',0],['en-US',1]])for(const dir of ['ruyi-workbench/app/public/locales','docs/i18n/locales']){
  const p=path.join(root,dir,file+'.json');let s=fs.readFileSync(p,'utf8');const nl=s.includes('\r\n')?'\r\n':'\n';s=s.split(/\r?\n/).filter(l=>!/^\s*,?"(?:permission\.motion\.|hyperlink\.step\.)/.test(l)).join(nl);
  const at=s.indexOf('  "permission.plain.voiceStop"');if(at<0)throw Error('anchor '+p);
  const lines=Object.entries(module.exports).map(([k,v])=>'  '+JSON.stringify(k)+': '+JSON.stringify(v[i])+','+nl).join('');s=s.slice(0,at)+lines+s.slice(at);JSON.parse(s);fs.writeFileSync(p,s);}
 console.log(Object.keys(module.exports).length+' words');}
