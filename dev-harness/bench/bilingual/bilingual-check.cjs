'use strict';
// Synthetic paired search regression, separate from the historical one-use holdouts.
// Each fact has one cross-language question, a same-language control and a
// near-topic question its source cannot answer. Use the same rows on both builds.
const validation = [
  ['展馆','科技馆成人门票为三十元。','How much is admission to the science museum for adults?', '科技馆成人票多少钱？','When does the science museum open?'],
  ['体育活动','游泳培训每次持续五十分钟。','How long is a swimming lesson?', '每次游泳培训多少分钟？','Who teaches the swimming lessons?'],
  ['包裹','退货包裹送到北区服务台。','Where should I take returns?', '退货包裹送到哪里？','When are returned parcels collected?'],
  ['疫苗记录','家里的猫每年接种一次疫苗。','How often is my cat vaccinated?', '猫多久打一次疫苗？','How often is my dog vaccinated?'],
  ['报名','合唱团报名在周五截止。','What day is the deadline to join the choir?', '合唱团报名周几截止？','How many people can join the choir?'],
  ['样品','实验样品要在四摄氏度冷藏。','At what temperature are lab samples stored?', '实验样品冷藏温度是多少？','How long are laboratory samples kept?'],
  ['修理','新打印机的维修由厂商负责。','Who handles repairs for the new printer?', '新打印机谁负责维修？','What model is the new printer?'],
  ['集会','社区志愿者每月第二个周六在广场集合。','Where do community volunteers gather?', '社区志愿者在哪集合？','Who coordinates community volunteers?'],
  ['家庭习惯','我母亲早餐只喝豆浆。','What does my mother drink for breakfast?', '我母亲早餐喝什么？','What does my father drink for breakfast?'],
  ['维护','测试环境的缓存每隔四小时清理一次。','How often is the test environment cache cleared?', '测试环境多久清理一次缓存？','How often is the production cache cleared?'],
  ['露营','每顶帐篷可以住四个人。','How many people fit in a tent?', '每顶帐篷能住几个人？','How much is tent rental?'],
  ['财务','报销单应在七个工作日内提交。','How many working days do I have to submit expense claims?', '报销要在几个工作日内提交？','Where do I submit expense claims?'],
  ['Orange juice','A bottle of fresh orange juice costs five euros.','一瓶鲜橙汁多少钱？','How much does fresh orange juice cost?', '每瓶橙汁多少毫升？'],
  ['Hotel schedule','Hotel checkout is at noon.','酒店退房时间是几点？','What time is hotel checkout?', '酒店几点可以入住？'],
  ['Family trip','My sister travels to school by subway.','我妹妹怎么去学校？','How does my sister get to school?', '我弟弟怎么去学校？'],
  ['Classroom','The language lab has twenty computers.','语言实验室有几台电脑？','How many computers are in the language lab?', '语言实验室电脑什么牌子？'],
  ['Documentation','We publish release notes on the company intranet.','版本说明发布在哪里？','Where do we publish release notes?', '谁编写版本说明？'],
  ['Battery','The watch battery lasts six months.','手表电池能用多久？','How long does the watch battery last?', '手表电池容量是多少？'],
  ['Office','The spare keys are in the top drawer of my desk.','备用钥匙放在哪里？','Where are the spare keys?', '备用钥匙有几把？'],
  ['Training','Staff safety training is repeated every three months.','员工安全培训多久一次？','How often do staff repeat safety training?', '安全培训在哪里举行？'],
  ['Garden','We planted twelve apple trees in the garden.','花园里种了多少棵苹果树？','How many apple trees did we plant in the garden?', '苹果树什么时候种的？'],
  ['Access','Visitor passes expire after 48 hours.','访客通行证有效期是多少小时？','How many hours are visitor passes valid?', '访客通行证去哪办理？'],
  ['Transport','The airport shuttle leaves at 7:30 AM.','机场班车几点发车？','What time does the airport shuttle depart?', '机场班车几点到达？'],
  ['Team policy','For urgent incidents call the duty engineer.','遇到紧急事故应该联系谁？','Who should I contact for an urgent incident?', '值班工程师的手机号码是多少？'],
];
const development = [
  ['雨天通勤','下雨时我坐公交车上班，平时骑自行车。','How do I get to work when it rains?', '下雨时怎么通勤？','How much does my bus ticket cost?'],
  ['质保服务','这台投影仪的保修期为两年。','How long is the projector warranty?', '投影仪能保修多久？','What brand is the projector?'],
  ['借阅须知','每位读者最多借阅六本书。','How many books can each reader borrow?', '每人最多能借几本书？','How long can readers keep borrowed books?'],
  ['行李寄存','车站的行李寄存柜在东门旁边。','Where can I store luggage at the station?', '车站哪里能寄存行李？','How much is luggage storage at the station?'],
  ['试用账户','试用账号开通后十四天自动失效。','How many days does a trial account last?', '试用账户能用多少天？','How much does a paid account cost?'],
  ['服务器巡检','每周三上午检查生产服务器的磁盘余量。','When is disk space checked on production servers?', '什么时候检查生产服务器磁盘空间？','When is disk space checked on test servers?'],
  ['退票手续费','演出退票的手续费为每张十五元。','How much does it cost to cancel a concert ticket?', '退票手续费是多少钱？','How much does it cost to cancel a flight?'],
  ['焊接作业','焊接时必须佩戴护目镜和手套。','What protective gear is required when welding?', '焊接要戴哪些防护用品？','Who supplies the welding goggles?'],
  ['果园养护','幼苗每隔三天浇一次水。','How often should we water the seedlings?', '幼苗隔几天浇水？','How often do we fertilize the seedlings?'],
  ['日志归档','审计日志保留九十天，之后自动清除。','How many days are audit logs retained?', '审计日志留存多少天？','How long do we retain database backups?'],
  ['会议安排','设计评审会议在周二下午三点举行。','What time is the design review meeting?', '设计评审几点开始？','Where is the design review meeting held?'],
  ['库存盘点','仓库盘点需要两名工作人员共同签字。','How many people sign off on the inventory count?', '盘点需要几人签字？','Who manages warehouse inventory?'],
  ['Music course','Each beginner piano lesson lasts 45 minutes.','钢琴入门课每节多少分钟？','How long is a beginner piano lesson?', '钢琴入门课每节多少钱？'],
  ['Shipping policy','Orders ship by express courier within two business days.','订单几天内发货？','How soon are orders shipped?', '订单的免邮门槛是多少钱？'],
  ['Support rotation','The weekend support roster is on the team wiki.','周末客服值班表在哪里？','Where is the weekend support roster?', '客服值班电话是多少？'],
  ['Deployment','Roll back the release if payment failures exceed five percent.','什么情况下要回滚发布？','When do we roll back a release?', '谁批准发布回滚？'],
  ['Staff entrance','Access cards are collected at the front desk.','门禁卡在哪里领取？','Where do I pick up my access card?', '门禁卡丢了补办多少钱？'],
  ['Recovery plan','The database is backed up every night at midnight.','数据库备份在几点执行？','What time does the database backup run?', '笔记本电脑什么时候备份？'],
  ['Server room','The network cabinet holds 12 switches.','网络机柜里有几台交换机？','How many switches are in the network cabinet?', '机柜里的交换机是什么品牌？'],
  ['Safety inspection','Fire extinguishers are inspected every six months.','灭火器多久检查一次？','How often are fire extinguishers inspected?', '灭火器有多少个？'],
  ['Game settings','Saved games are kept in the local documents folder.','游戏存档放在哪儿？','Where are saved games stored?', '游戏存档用什么格式？'],
  ['Workshop','The woodworking class is limited to eight students.','木工课最多有几名学生？','How many students can join the woodworking class?', '木工课什么时候结束？'],
  ['Breakfast','My brother is allergic to eggs.','我哥哥对什么食物过敏？','What is my brother allergic to?', '我姐姐对什么食物过敏？'],
  ['Commuter pass','The monthly train pass costs 80 dollars.','火车月票多少钱？','How much is the monthly train pass?', '公交月票多少钱？'],
];
// Additional domains for a final transfer check, after the policy was fixed.
const transfer = [
  ['排练室','每周四晚上七点开始乐队排练。','What time does band practice start?', '乐队几点开始排练？','Where does the band practice?'],
  ['停车','园区停车每天收费二十元。','How much does parking at the campus cost per day?', '园区每天停车多少钱？','How many parking spaces are available on campus?'],
  ['通道','贵宾休息室位于出发大厅二楼。','Where is the VIP lounge?', '贵宾休息室在哪里？','When does the VIP lounge close?'],
  ['快充','电动自行车充满电需要五个小时。','How long does it take to charge the electric bike?', '电动自行车充满要多久？','What is the capacity of the electric bike battery?'],
  ['家人','爸爸每周日都会去爬山。','What does my father do on Sundays?', '爸爸周日做什么？','What does my mother do on Sundays?'],
  ['营地','每组最多分配三顶帐篷。','How many tents can a group get?', '每组最多分几顶帐篷？','What color are the tents?'],
  ['种子','播种前用温水浸泡种子十二小时。','How many hours should the seeds soak before sowing?', '播种前种子要泡几小时？','How hot should the water be for soaking seeds?'],
  ['诊所','眼科门诊每周一和周四开放。','Which days is the eye clinic open?', '眼科门诊周几开放？','What is the phone number of the eye clinic?'],
  ['工作站','工作站装有三十二GB内存。','How much memory is installed in the workstation?', '工作站内存容量是多少？','What brand of memory is in the workstation?'],
  ['出版','杂志每个月发行一期。','How often is the magazine published?', '杂志多久发行一次？','Who edits the magazine?'],
  ['档案室','纸质合同保留五年。','How many years are paper contracts kept?', '纸质合同保留几年？','Where are paper contracts kept?'],
  ['宠物','我的狗喜欢在沙发下面睡觉。','Where does my dog like to sleep?', '我的狗喜欢睡在哪里？','Where does my cat sleep?'],
  ['Delivery','We deliver groceries on Tuesdays and Fridays.','生鲜食品周几送货？','When are groceries delivered?', '生鲜配送费是多少钱？'],
  ['Expense limit','The hotel allowance is 120 dollars per night.','住宿补贴每晚多少钱？','How much is the hotel allowance per night?', '住宿补贴要找谁审批？'],
  ['Workshop tools','I keep the folding ladder behind the garage door.','折叠梯放在哪里？','Where is the folding ladder?', '折叠梯有多高？'],
  ['Sailing','The ferry crossing takes 35 minutes.','渡轮航程需要多少分钟？','How long is the ferry crossing?', '渡轮几点出发？'],
  ['Conference','The hall seats 250 people.','大厅能容纳多少人？','How many people fit in the hall?', '大厅有多少扇窗户？'],
  ['Family recipes','My daughter makes pancakes for breakfast.','我女儿早餐做什么？','What does my daughter make for breakfast?', '我儿子早餐做什么？'],
  ['Lab gear','The safety helmets are yellow.','安全头盔是什么颜色？','What color are the safety helmets?', '安全头盔是什么材质？'],
  ['Events','The charity auction starts at 6 pm.','慈善拍卖几点开始？','When does the charity auction start?', '慈善拍卖几点结束？'],
  ['Newsletter','A new issue is sent every two weeks.','简报多久发一次？','How often is a new issue sent?', '简报是谁写的？'],
  ['Library','Researchers may reserve the reading room for two hours.','阅览室可以预约多久？','How long can researchers reserve the reading room?', '阅览室预约费是多少？'],
  ['Cleanup','Production logs are purged after 30 days.','生产环境日志多少天后删除？','How many days until production logs are deleted?', '测试环境日志多少天后删除？'],
  ['Gallery','The digital exhibit is hosted on the museum website.','数字展览在哪里看？','Where is the digital exhibit hosted?', '数字展览什么时候开始？'],
];
const split = process.argv.includes('--transfer') ? 'transfer' : process.argv.includes('--validation') ? 'validation' : 'development';
const facts = {development, validation, transfer}[split];
const targets = facts.map(([name,description],i) => ({name,description,scope:'project',type:'reference',id:'m'+(101+i)}));
const documents = targets.map(({ id, description }) => ({ id, text:description }));
const queries = facts.flatMap(([,text,cross,control,near],i) => {
  const zh = /\p{Script=Han}/u.test(text);
  return [cross,control,near].map((text,n) => ({
    text, id:documents[i].id+'-'+n, group:['cross','control','near'][n],
    dir:(/\p{Script=Han}/u.test(text)?'zh':'en')+'-'+(zh?'zh':'en'),
    kind:n===2?'no-answer':'positive',relevant:n===2?[]:[documents[i].id],
  }));
});
module.exports = { split, documents, queries, targets, library(size) {
  if (size !== targets.length) throw Error('use the complete bilingual check');
  return targets;
} };
