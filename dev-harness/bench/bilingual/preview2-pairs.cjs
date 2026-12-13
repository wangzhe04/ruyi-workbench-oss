'use strict';
// Each row is a visible header, source text, translated question, same-language
// control and related question with no supporting document in that library.
// Do not merge the libraries. Measure the evaluation set only after code freeze.
const calibration = [
  ['工作报告','产品组每周五发送工作报告。','How often does the product team send its report?','产品组多久发一次工作报告？','产品组的工作报告发给谁？'],
  ['工作报告','销售组每月发送工作报告。','How often does the sales team send its report?','销售组多久发一次工作报告？','How often does the legal team send its report?'],
  ['地铁运营','地铁末班车晚上十一点发车。','When does the last subway depart?','地铁末班车几点发车？','What time does the first subway depart?'],
  ['菜谱','巧克力蛋糕要烘烤二十五分钟。','How long should the chocolate cake bake?','巧克力蛋糕烤多久？','What temperature does the cake bake at?'],
  ['运维','集群 node-73 的快照保留三天。','How long are snapshots of node-73 kept?','node-73 的快照保留几天？','How long are snapshots of node-37 kept?'],
  ['生日','我哥哥的生日是四月九日。','When is my brother’s birthday?','哥哥的生日是哪天？','When is my sister’s birthday?'],
  ['语言班','法语课每节课收费一百元。','How much does each French lesson cost?','法语课每节多少钱？','How much does a Spanish class cost?'],
  ['自习室','自习室位于图书馆三楼。','Where is the study room?','自习室在哪里？','How many seats are in the study room?'],
  ['巡检','周报由小陈编写。','Who wrote the weekly report?','谁编写周报？','How many pages does the weekly report have?'],
  ['空调维护','每隔两个月清洗空调滤网。','How often should the air conditioner filter be cleaned?','空调滤网多久清洗一次？','How long does filter cleaning take?'],
  ['家庭','我的儿子每天骑车上学。','How does my son get to school?','儿子怎么上学？','How does my daughter travel to school?'],
  ['演出','音乐会的入场时间为下午六点半。','What time is admission to the concert?','音乐会几点入场？','How much is concert admission?'],
  ['Travel expenses','The daily meal allowance is 40 dollars.','每天的餐饮补贴是多少钱？','How much is the daily meal allowance?','交通补贴每天多少钱？'],
  ['Travel expenses','The daily lodging allowance is 150 dollars.','每天的住宿补贴是多少钱？','How much is the daily lodging allowance?','住宿补贴由谁审批？'],
  ['Alerts','The overnight alert goes to the support team.','夜间警报发给谁？','Who gets the overnight alert?','夜间警报几点发？'],
  ['Workshop','The ceramics class lasts an hour and a half.','陶艺课时长多久？','How long is the ceramics class?','陶艺课学费是多少？'],
  ['Clinic','The clinic is open every weekday from 8 am.','诊所工作日几点开门？','What time does the clinic open on weekdays?','诊所几点关门？'],
  ['Repairs','My aunt repaired the red bicycle.','谁修理了红色自行车？','Who repaired the red bicycle?','谁修的蓝色自行车？'],
  ['Study','My older sister studies biology.','我姐姐学什么专业？','What does my sister study?','我哥哥学什么专业？'],
  ['Equipment','The repair kit includes six screws and one wrench.','修理包里有几颗螺丝？','How many screws are in the kit?','修理包里有几把钳子？'],
  ['Membership','Membership renewal costs 90 euros a year.','会员续费一年多少钱？','How much does membership renewal cost?','会员续费截止日期是哪一天？'],
  ['Service','Backups of the primary server run every night.','主服务器多久备份一次？','How often do we back up the primary server?','备用服务器多久备份一次？'],
  ['Delivery','The package is in locker 52 at the station.','包裹放在哪儿了？','Where is the parcel stored?','快递员电话号码是多少？'],
  ['Software','The API timeout is 30 seconds.','接口超时是多少秒？','How many seconds is the API timeout?','接口最多重试几次？'],
];
const evaluation = [
  ['食堂','员工食堂早餐每份六元。','How much is breakfast at the staff cafeteria?','员工食堂早餐多少钱？','How much is dinner at the staff cafeteria?'],
  ['食堂','员工食堂午餐每份十八元。','How much is lunch at the staff cafeteria?','员工食堂午餐多少钱？','When does the cafeteria serve lunch?'],
  ['研讨会','学术研讨会在周三上午九点开始。','What time does the academic seminar begin?','学术研讨会几点开始？','What time does the academic seminar end?'],
  ['仓储','冷藏库温度保持在两摄氏度。','At what temperature is the cold store kept?','冷藏库温度是多少？','Who manages cold storage?'],
  ['还款','每月十号自动扣房贷。','When is the mortgage payment deducted?','每月几号扣房贷？','How much is the monthly mortgage payment?'],
  ['借用设备','每个研究小组可以借两台显微镜。','How many microscopes may a research group borrow?','研究小组可以借几台显微镜？','What brand of microscopes can we borrow?'],
  ['户外','姐姐通常在周末打网球。','What sport does my sister play on weekends?','我姐姐周末做什么运动？','What sport does my brother play on weekends?'],
  ['地图','无障碍停车位在商场西门旁。','Where is accessible parking at the shopping mall?','商场无障碍停车位在哪里？','How many accessible parking spaces are there?'],
  ['工单','工单 OPS-406 的响应时限是四个小时。','How long is the response window for OPS-406?','OPS-406 的响应时限是多少小时？','How long is the response window for OPS-460?'],
  ['出版物','城市年鉴每年更新一次。','How often is the city yearbook updated?','城市年鉴多久更新一次？','Who wrote the city yearbook?'],
  ['学习','孩子每晚阅读半小时。','How long do the children read each evening?','孩子每晚阅读多久？','How many books do the children read each evening?'],
  ['参观','展厅入口需要出示学生证。','What must I show to enter the exhibition hall?','进入展厅要出示什么？','How much is an exhibition ticket?'],
  ['Bus timetable','The airport bus arrives at 10:15 am.','机场大巴几点到站？','What time does the airport bus arrive?','机场大巴几点出发？'],
  ['Mail','The security digest is emailed every Monday.','安全简报多久发一次？','How frequently is the security digest sent?','安全简报由谁审核？'],
  ['Mail','The finance digest is emailed quarterly.','财务简报多久发一次？','How often is the finance digest sent?','人事简报多久发一次？'],
  ['Training gear','Each climbing harness weighs 450 grams.','每条攀岩安全带多重？','How heavy is each climbing harness?','攀岩安全带多少钱？'],
  ['Visitor access','The visitor badge deposit is 25 dollars.','访客胸牌押金是多少钱？','How much is the visitor badge deposit?','访客胸牌是什么颜色？'],
  ['Invoices','The original invoices are filed in the blue binder.','发票原件在哪里？','Where are original invoices filed?','发票要保存几年？'],
  ['Pets','My dog is allergic to chicken.','我的狗对什么过敏？','What is my dog allergic to?','我的猫对什么过敏？'],
  ['Printing','The printer tray holds 500 sheets of paper.','打印机纸盒能装多少张纸？','How many sheets of paper does the printer tray hold?','打印机有几个纸盒？'],
  ['Archive','Data exports expire after two weeks.','导出的数据多久失效？','How long are data exports valid?','数据导出是什么格式？'],
  ['Family','My uncle takes the tram to work.','我叔叔怎么去上班？','How does my uncle commute to work?','我阿姨怎么去上班？'],
  ['Travel','Our train journey lasts three and a half hours.','火车行程需要多久？','How long is our train journey?','火车票多少钱？'],
  ['Lighting','The studio lamp uses 60 watts.','摄影棚的灯是多少瓦？','How many watts does the studio lamp use?','摄影棚的灯是什么品牌？'],
];
const split = process.argv.includes('--evaluation') ? 'evaluation' : 'calibration';
const facts = { calibration, evaluation }[split];
const targets = facts.map(([name,description],i) => ({name,description,scope:'project',type:'reference',id:'p'+(201+i)}));
const documents = targets.map(({id,description:text}) => ({id,text}));
const language = s => /\p{Script=Han}/u.test(s) ? 'zh' : 'en';
const queries = facts.flatMap(([,source,...questions],i) => questions.map((text,n) => ({
  text, id:targets[i].id+'-'+n, group:['cross','control','near'][n],
  dir:language(text)+'-'+language(source), kind:n===2?'no-answer':'positive',relevant:n===2?[]:[targets[i].id],
})));
module.exports = {split, documents, queries, library(size) {
  if (size !== targets.length) throw Error('use the full paired library');
  return targets;
}};
