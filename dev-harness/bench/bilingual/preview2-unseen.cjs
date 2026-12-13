'use strict';
// Written after freezing product server a41755cb. This is a one-time evaluation,
// then a regression fixture. No release decision should count a rerun as new data.
const pairs = [
  ['天文台','天文台每月第一个周日接待公众。','When can the public visit the observatory?','天文台什么时候对公众开放？','How much does an observatory visit cost?'],
  ['租赁','单人皮划艇每小时租金为四十元。','How much does it cost to rent a solo kayak for an hour?','单人皮划艇租一小时多少钱？','Where can I rent a solo kayak?'],
  ['租赁','双人皮划艇每小时租金为七十元。','How much does it cost to rent a tandem kayak for an hour?','双人皮划艇每小时租金是多少？','How many tandem kayaks are available?'],
  ['排班','值班护士在早上八点交班。','What time do the duty nurses hand over?','值班护士几点交班？','Which nurse is on duty on Friday?'],
  ['制作','天然染料需要在布料上停留四十五分钟。','How long should natural dye stay on the fabric?','天然染料需要停留多久？','What color is the natural dye?'],
  ['收藏','每一册集邮册可以放一百二十张邮票。','How many stamps fit in each album?','每册可以放多少张邮票？','How many stamp albums do I own?'],
  ['项目周期','项目 NX-617 的验收期限为十个工作日。','How many business days are allowed for acceptance of NX-617?','NX-617 要在多少个工作日内验收？','How many days are allowed for acceptance of NX-716?'],
  ['戏剧','剧本由林老师编写。','Who wrote the play script?','剧本是谁编写的？','Who directed the play?'],
  ['球赛','男子决赛在周六下午两点开赛。','When is the men’s final scheduled to start?','男子决赛几点开始？','When is the women’s final scheduled to start?'],
  ['配件','备用电源可持续供电半小时。','How long does the emergency power supply last?','备用电源能供电多久？','How much does the emergency power supply weigh?'],
  ['烘焙','烘焙课程安排在社区中心二楼。','Where are baking lessons held?','烘焙课程在哪里上？','How often are baking classes offered?'],
  ['水质','实验室每季度出具一次水质报告。','How frequently is a water quality report issued?','实验室多久出一次水质报告？','Who signed the water quality report?'],
  ['Craft fair','The morning pottery session begins at 9 am.','上午的陶艺活动几点开始？','What time does the morning pottery session start?','上午陶艺活动几点结束？'],
  ['Craft fair','The afternoon pottery session begins at 2 pm.','下午的陶艺活动几点开始？','When does the afternoon pottery session start?','下午的陶艺活动需要多少费用？'],
  ['File policy','Raw recordings are deleted after 90 days.','原始录音会保存多少天？','How many days are raw recordings retained?','录音每隔多久做一次备份？'],
  ['Archive policy','Edited recordings are retained for two years.','剪辑后的录音保存几年？','How many years are edited recordings kept?','剪辑后的录音用什么格式存储？'],
  ['Rehearsal','Our choir rehearses on Wednesdays.','合唱团每周几排练？','What day does the choir rehearse?','合唱团在哪里排练？'],
  ['Fruit box','Each box contains eight pears and four peaches.','每箱有多少个梨？','How many pears are in a box?','每箱有多少个苹果？'],
  ['Tech support','The replacement docking station costs 65 dollars.','更换扩展坞要多少钱？','How much does a replacement docking station cost?','扩展坞的保修期有多久？'],
  ['Student services','Collect graduation gowns at the student center reception desk.','毕业礼服去哪里领取？','Where should I collect graduation gowns?','毕业礼服的押金是多少？'],
  ['Sewing','My grandmother stitched the curtains.','谁缝的窗帘？','Who stitched the curtains?','窗帘是什么材质做的？'],
  ['Wildlife','The sanctuary feeds the birds every morning.','保护区什么时候喂鸟？','When does the sanctuary feed the birds?','保护区谁负责喂鸟？'],
  ['Back office','The nightly reconciliation job takes an hour and a half.','夜间对账任务需要多长时间？','How long does nightly reconciliation take?','对账任务每天几点运行？'],
  ['Office plants','The plants in the west wing get watered every ten days.','西楼的植物多久浇一次水？','How often are the plants in the west wing watered?','东楼的植物多久浇一次水？'],
];
const targets = pairs.map(([name,description],i) => ({name,description,scope:'project',type:'reference',id:'u'+(301+i)}));
const documents = targets.map(({id,description:text}) => ({id,text}));
const language = text => /\p{Script=Han}/u.test(text) ? 'zh' : 'en';
const queries = pairs.flatMap(([,source,...questions],i) => questions.map((text,n) => ({
  text, id:targets[i].id+'-'+n, group:['cross','control','near'][n],
  dir:language(text)+'-'+language(source), kind:n===2?'no-answer':'positive',relevant:n===2?[]:[targets[i].id],
})));
module.exports = {split:'unseen', documents, queries, library(size) {
  if (size !== targets.length) throw Error('use the full unseen library');
  return targets;
}};
