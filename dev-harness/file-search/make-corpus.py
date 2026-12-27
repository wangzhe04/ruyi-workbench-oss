"""Invented documents for measure.cjs, and the questions about them. Made for the gate of the local library, which was not built.

  python make-corpus.py <out> [--fill 9600] [--seed 34] [--questions dev]

Writes <out>/files (what is indexed), <out>/late (files that are deleted or withdrawn after indexing) and
<out>/questions.json. Everything is made up here: companies, people, amounts. Nothing is taken from a real file or a public
text, because passages go to a model provider. The same seed gives the same content.

400 documents belong to eight companies that the questions ask about; the fillers belong to other companies, are written with
the same sentences and are therefore as close as documents get. Twins on purpose: other year, other version, other partner,
a clause that is missing in one of them.
"""
import argparse, csv, io, json, os, random, re, sys

ZH_COMPANIES = ['云岭精工', '海棠物流', '青禾食品', '北辰器械']
EN_COMPANIES = ['Harrowgate Instruments', 'Lindquist Marine', 'Castellan Paper', 'Orbury Dairy']
ZH_PARTNERS = [['松溪包装', '远帆运输', '白石模具', '临泉钢材'], ['鹿鸣仓储', '金穗轮胎', '听涛船务', '岭东油料'],
               ['晓峰纸业', '长汀冷链', '柳营香料', '丰泽乳业'], ['素问检测', '竹溪塑胶', '安澜电子', '景行消毒']]
EN_PARTNERS = [['Millerton Packaging', 'Fenwick Optics', 'Dunmore Castings', 'Ravenhill Freight'], ['Ostby Ropes', 'Kelsall Engines', 'Tarrant Coatings', 'Brightwater Docks'],
               ['Penrose Pulp', 'Aldbury Inks', 'Stanhope Machinery', 'Wexcombe Haulage'], ['Hollis Feed', 'Marlock Steel', 'Quillon Refrigeration', 'Tamsin Labels']]
ZH_SURNAMES, ZH_GIVEN = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦许何吕施张孔曹严华金魏陶姜', ['文博', '雨桐', '建国', '思源', '立群', '静怡', '承志', '晓岚', '子墨', '海燕', '若水', '明远', '佳音', '振宇', '秋实', '念慈']
EN_FIRST = ['Agnes', 'Boris', 'Clara', 'Desmond', 'Edith', 'Felix', 'Greta', 'Howard', 'Imogen', 'Jasper', 'Lorna', 'Malcolm', 'Nadia', 'Oswin', 'Petra', 'Rupert', 'Sybil', 'Tobias', 'Una', 'Wendell']
EN_LAST = ['Ashdown', 'Birtwell', 'Crowhurst', 'Dalgleish', 'Eastlake', 'Farnaby', 'Gorringe', 'Haddow', 'Ingleby', 'Jessop', 'Kirkbride', 'Lathom', 'Mossman', 'Nethercott', 'Oakshott', 'Prideaux', 'Rowntree', 'Skelton', 'Thackray', 'Wharton']
ZH_CITIES, EN_CITIES = ['杭州', '苏州', '青岛', '长沙', '厦门', '合肥', '昆明', '西安'], ['Leeds', 'Bristol', 'Cardiff', 'Norwich', 'Exeter', 'Dundee', 'Lincoln', 'Durham']

# key: values, wordings in the documents, and how a person asks: with the words of the document ("same") or with others ("other").
CONTRACT = {
    'pay': dict(values=[14, 21, 30, 45, 60, 75, 90], zh=['甲方应在收到发票之日起{v}日内付清货款。', '付款期限为开票后{v}天。', '货款在验收并开具发票后{v}日内支付，付款期限以发票日期为准。'],
                en=['The Buyer shall pay each invoice within {v} days of receipt; this is the term of payment.', 'The term of payment is {v} days from the date of the invoice.', 'Term of payment: {v} days after invoicing.'],
                zh_same='{A}和{B}{y}年的合同里，付款期限是多少天？', zh_other='{A}{y}年跟{B}签的那份，对方开票以后我们最晚多久要把钱打过去？',
                en_same='What is the term of payment in the {y} contract between {A} and {B}?', en_other='Under the {y} agreement, how long can {A} wait before it has to settle a bill from {B}?', head=('付款', 'Payment')),
    'notice': dict(values=[1, 2, 3, 4, 6, 9, 12], zh=['任何一方可提前{v}个月书面通知解除本合同。', '解约通知期为{v}个月。', '合同期内解除本合同的，解约通知期为{v}个月，须以书面形式发出。'],
                   en=["Either party may terminate this agreement by giving {v} months' written notice.", 'The notice period is {v} months.', 'Termination requires a notice period of {v} months, in writing.'],
                   zh_same='{A}和{B}{y}年合同的解约通知期是几个月？', zh_other='{A}想提前结束{y}年跟{B}的合作，得早多久跟人家说？',
                   en_same='What is the notice period in the {y} contract between {A} and {B}?', en_other='How far ahead must {A} tell {B} that it wants to end the {y} deal?', head=('期限与解除', 'Term and termination')),
    'cap': dict(values=[50, 80, 120, 200, 300, 450, 600], zh=['任何一方的赔偿责任上限为人民币{v}万元。', '责任上限为{v}万元，故意或重大过失除外。', '累计赔偿以{v}万元为责任上限。'],
                en=['The cap on liability is EUR {v},000 for either party.', 'Except for wilful misconduct, the cap on liability is EUR {v},000 in total.', 'Cap on liability: EUR {v},000.'],
                zh_same='{A}和{B}{y}年合同里的责任上限是多少？', zh_other='万一出了事，按{A}和{B}{y}年的约定最多要赔多少钱？',
                en_same='What is the cap on liability in the {y} contract between {A} and {B}?', en_other='If something goes badly wrong under the {y} contract, what is the most that {A} could owe {B}?', head=('责任', 'Liability')),
    'penalty': dict(values=[0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 1.5], zh=['每迟延交货一日，卖方按合同总价的{v}%支付违约金。', '迟延交货违约金为每日{v}%。', '卖方迟延交货的，违约金按日计算，每日为合同总价的{v}%。'],
                    en=['For each day of delay the penalty is {v}% of the contract price.', 'The penalty for delay is {v}% per day.', 'Penalty for delay: {v}% of the price per day.'],
                    zh_same='{A}和{B}{y}年合同里，迟延交货违约金是每天百分之几？', zh_other='{B}送晚了，按{y}年和{A}的合同每晚一天要扣多少？',
                    en_same='What is the penalty for delay per day in the {y} contract between {A} and {B}?', en_other='Under the {y} contract with {A}, what does {B} lose for every day its goods arrive too late?', head=('迟延', 'Delay')),
    'warranty': dict(values=[6, 12, 18, 24, 30, 36, 48], zh=['质保期自验收合格之日起{v}个月。', '卖方提供{v}个月质保期。', '质保期：{v}个月，自交付验收起算。'],
                     en=['The warranty period is {v} months from acceptance.', 'The Seller grants a warranty period of {v} months.', 'Warranty period: {v} months, starting on the day of acceptance.'],
                     zh_same='{A}和{B}{y}年合同里的质保期是几个月？', zh_other='{A}{y}年从{B}买的东西坏了，多久之内对方还得免费修？',
                     en_same='What is the warranty period in the {y} contract between {A} and {B}?', en_other='For how long after taking over the goods can {A} have faults repaired by {B} free of charge under the {y} contract?', head=('质量', 'Quality')),
    'lead': dict(values=[5, 8, 10, 15, 20, 25, 35], zh=['卖方的交货期为订单确认后{v}个工作日。', '交货期为{v}个工作日。', '标准交货期：订单确认后{v}个工作日。'],
                 en=['The lead time is {v} working days from the confirmation of the order.', 'Lead time: {v} working days.', 'Goods are delivered with a lead time of {v} working days.'],
                 zh_same='{A}和{B}{y}年合同约定的交货期是几个工作日？', zh_other='按{y}年的合同，{A}今天向{B}下单，几个工作日能拿到东西？',
                 en_same='What is the lead time in the {y} contract between {A} and {B}?', en_other='If {A} orders from {B} today, after how many working days should everything be there according to the {y} contract?', head=('交付', 'Delivery')),
    'contact': dict(values='name', zh=['双方指定{v}为本合同联系人。', '合同联系人：{v}。', '本合同联系人为{v}，变更须书面告知。'],
                    en=['The contact person for this contract is {v}.', 'Contact person: {v}.', 'The parties name {v} as contact person; changes are announced in writing.'],
                    zh_same='{A}和{B}{y}年合同的联系人是谁？', zh_other='{A}和{B}{y}年那份合同要是有疑问，该去找谁？',
                    en_same='Who is the contact person in the {y} contract between {A} and {B}?', en_other='Whom should one call with questions about the {y} contract between {A} and {B}?', head=('联系', 'Contact')),
    'court': dict(values='city', zh=['因本合同产生的争议由{v}法院管辖。', '管辖法院：{v}。', '双方约定由{v}法院管辖本合同争议。'],
                  en=['The place of jurisdiction is {v}.', 'Place of jurisdiction for all disputes: {v}.', 'The parties agree on {v} as place of jurisdiction.'],
                  zh_same='{A}和{B}{y}年合同约定由哪个城市的法院管辖？', zh_other='{A}跟{B}要是真闹翻了，按{y}年的合同得去哪个城市打官司？',
                  en_same='What is the place of jurisdiction in the {y} contract between {A} and {B}?', en_other='In which city would {A} and {B} have to meet a judge if they fell out over the {y} contract?', head=('争议', 'Disputes')),
}
MANUAL = {
    'temp': dict(values=[35, 40, 45, 50, 55, 60], zh='{D}的最高环境温度为{v}℃。', en='The maximum ambient temperature of the {D} is {v} °C.', zh_same='{D}的最高环境温度是多少？', zh_other='{D}放的地方最热能到几度？',
                 en_same='What is the maximum ambient temperature of the {D}?', en_other='How hot may the room be where the {D} stands?', head=('环境条件', 'Ambient conditions')),
    'clean': dict(values=[50, 100, 150, 200, 250, 400], zh='{D}的清洗间隔为{v}个运行小时。', en='The cleaning interval of the {D} is {v} operating hours.', zh_same='{D}的清洗间隔是多少运行小时？', zh_other='{D}开多久就得停下来擦洗一次？',
                  en_same='What is the cleaning interval of the {D}?', en_other='After how many hours of use does the {D} have to be washed?', head=('维护', 'Maintenance')),
    'torque': dict(values=[12, 18, 25, 32, 45, 60], zh='{D}机座螺栓的拧紧力矩为{v}牛·米。', en='The tightening torque for the base bolts of the {D} is {v} Nm.', zh_same='{D}机座螺栓的拧紧力矩是多少？', zh_other='装{D}的时候，底下的螺丝要拧多紧？',
                   en_same='What is the tightening torque for the base bolts of the {D}?', en_other='How firmly do the screws underneath the {D} have to be fastened?', head=('安装', 'Installation')),
    'error': dict(values=['F07', 'F12', 'F21', 'F33', 'F38', 'F46'], zh='{D}显示错误代码{v}时，表示冷却液不足。', en='Error code {v} on the {D} means that the coolant is low.', zh_same='{D}冷却液不足时显示哪个错误代码？', zh_other='{D}缺水了，屏幕上会跳出什么编号？',
                  en_same='Which error code does the {D} show when the coolant is low?', en_other='What appears on the display of the {D} when it runs out of cooling water?', head=('故障', 'Faults')),
}
RULE = {
    'hotel': dict(values=[90, 110, 130, 150, 180, 220, 380, 450], zh='住宿标准为每晚不超过{v}元。', en='The accommodation allowance is at most EUR {v} per night.', zh_same='{A}{y}年的差旅制度里，住宿标准是每晚多少？', zh_other='{A}的人{y}年出差，一个晚上的酒店最多能报多少？',
                  en_same='What is the accommodation allowance per night in the {y} travel rules of {A}?', en_other='How expensive may a hotel room be for staff of {A} on a business trip in {y}?', doc='travel'),
    'remote': dict(values=[1, 2, 3, 4], zh='员工每周可居家办公{v}天。', en='Employees may work from home {v} days per week.', zh_same='{A}{y}年的制度规定每周可以居家办公几天？', zh_other='{A}的员工{y}年一个星期最多有几天不用去单位？',
                   en_same='How many days per week may employees of {A} work from home under the {y} rules?', en_other='How often per week did staff of {A} not have to come to the office in {y}?', doc='office'),
    'approve': dict(values=[2, 3, 5, 8, 10, 15], zh='单笔采购超过{v}万元须由总经理审批。', en='Purchases above EUR {v},000 need the approval of the managing director.', zh_same='{A}{y}年的采购制度里，单笔采购超过多少须由总经理审批？', zh_other='在{A}，{y}年买东西花到多少钱以上得老板亲自点头？',
                    en_same='Above which amount do purchases at {A} need the approval of the managing director under the {y} rules?', en_other='At {A}, from what sum on did the boss have to sign off on buying something in {y}?', doc='purchase'),
    'password': dict(values=[8, 10, 12, 14, 16], zh='密码长度不得少于{v}位。', en='Passwords have at least {v} characters.', zh_same='{A}{y}年的信息安全制度要求密码长度不少于几位？', zh_other='{A}{y}年给电脑设口令，起码得多长？',
                     en_same='How many characters must passwords have at least under the {y} IT rules of {A}?', en_other='How long did a login secret at {A} have to be in {y}?', doc='it'),
    'carry': dict(values=['1-31', '2-28', '3-31', '4-30', '6-30'], zh='未休年假可结转至次年{v}。', en='Unused annual leave can be carried over until {v} of the following year.', zh_same='按{A}{y}年的休假制度，未休年假可以结转到次年几月几日？', zh_other='{A}{y}年没放完的假，第二年最晚哪天之前要用掉？',
                  en_same='Until which date can unused annual leave be carried over under the {y} leave rules of {A}?', en_other='By what day in the next year do people at {A} have to use up the holidays left from {y}?', doc='leave'),
}
RULE_NAMES = dict(travel=('差旅管理制度', 'Travel rules'), office=('办公管理制度', 'Office rules'), purchase=('采购管理制度', 'Purchasing rules'), it=('信息安全制度', 'IT rules'), leave=('休假管理制度', 'Leave rules'))
MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
GOODS = [('纸箱', 'cartons'), ('冷却泵', 'cooling pumps'), ('轴承', 'bearings'), ('标签', 'labels'), ('托盘', 'pallets'), ('过滤器', 'filters'), ('电缆', 'cables'), ('阀门', 'valves')]
PROJECTS = [('仓库扩建', 'warehouse extension'), ('新网站', 'new website'), ('包装线改造', 'rebuild of the packing line'), ('能耗监测', 'energy monitoring'), ('培训计划', 'training plan'), ('展会参展', 'trade fair')]
# Ordinary sentences around the facts. The numbers in them are noise.
ZH_TALK = ['双方确认，本文件的附件与正文具有同等效力。', '{n1}号车间的盘点已经完成，差异在{n2}件以内。', '{p}介绍了上一阶段的情况，与会人员没有异议。', '如遇不可抗力，受影响的一方应当及时告知并提供证明。', '资料由{p}统一保管，借阅须登记。',
           '本季度共处理来函{n1}件，其中{n2}件已经归档。', '现场照片和检验记录保存在共享文件夹。', '{p}建议把检查表改成每周一份，下次会议再议。', '供货范围以订单为准，口头约定不作为依据。', '相关费用由各自承担，另有约定的除外。',
           '第{n2}批样品已送检，结果以书面报告为准。', '为便于核对，编号统一采用年份加流水号的形式。', '仓库温湿度每日记录两次，由当班人员签字。', '本文件一式两份，双方各执一份。', '{p}提醒，设备停机前应先通知调度。', '与上一版相比，仅调整了格式和个别用语。',
           '客户回访共{n1}次，主要意见集中在包装和标识。', '装卸时应当轻拿轻放，堆放高度不得超过警戒线。', '未尽事宜由双方协商解决。', '外来人员进入现场须佩戴访客证。']
EN_TALK = ['The annexes form part of this document.', 'The stock count in hall {n1} is finished; the difference is below {n2} pieces.', '{p} reported on the last phase and nobody objected.', 'In a case of force majeure the party concerned informs the other one without delay.', 'The papers are kept by {p}; borrowing them has to be recorded.',
           '{n1} letters were handled this quarter, {n2} of them have been filed.', 'Photographs and inspection records are in the shared folder.', '{p} suggested one checklist per week; this will be discussed at the next meeting.', 'The order alone decides what is supplied; oral agreements do not count.', 'Each side bears its own costs unless something else was agreed.',
           'Sample lot {n2} has been sent to the laboratory; the written report counts.', 'Numbers consist of the year and a running number, so that they can be compared easily.', 'Temperature and humidity of the store are written down twice a day and signed.', 'This document is made out in two copies, one for each side.', '{p} asked everybody to inform the dispatcher before a machine is stopped.', 'Compared with the version before, only the layout and a few words were changed.',
           'Customers were visited {n1} times; most remarks concerned packaging and marking.', 'Goods have to be handled with care and must not be stacked above the line.', 'Anything not settled here is agreed between the two sides.', 'Visitors wear a badge on the site.']


class Maker:
    def __init__(self, seed):
        self.r, self.docs, self.facts = random.Random(seed), [], []

    def name(self, zh):
        r = self.r
        return r.choice(ZH_SURNAMES) + r.choice(ZH_GIVEN) if zh else r.choice(EN_FIRST) + ' ' + r.choice(EN_LAST)

    def talk(self, zh, count):
        r, out = self.r, []
        while count > 0:
            n = min(count, r.randint(2, 5)); count -= n
            out.append(('' if zh else ' ').join(s.format(n1=r.randint(2, 90), n2=r.randint(1, 60), p=self.name(zh)) for s in r.sample(ZH_TALK if zh else EN_TALK, n)))
        return out

    def value(self, spec, zh, avoid=()):
        kind = spec['values']
        for _ in range(200):
            v = self.name(zh) if kind == 'name' else self.r.choice(ZH_CITIES if zh else EN_CITIES) if kind == 'city' else self.r.choice(kind)
            if v not in avoid: return v
        return v

    def add(self, path, zh, title, sections, facts=None, late='', scan=False):
        doc = dict(path=path, zh=zh, title=title, sections=sections, facts=facts or {}, late=late, scan=scan)
        self.docs.append(doc); return doc

    def day(self, zh, m, d, year=None):
        if zh: return (f'{year}年' if year else '') + f'{m}月{d}日'
        return f'{d} {MONTHS[m - 1]}' + (f' {year}' if year else '')

    def contract(self, base, A, B, zh, year, version=0, before=None, drop=2, long=1, ext=None, late='', scan=False):
        """before: the facts of the twin, so that every value differs from it."""
        r, facts, sections = self.r, {}, []
        gone = r.sample(list(CONTRACT), drop) if version == 0 else before['_gone'] if before else []
        for key, spec in CONTRACT.items():
            head = f'{len(sections) + 1}. ' + spec['head'][0 if zh else 1]; paras = self.talk(zh, r.randint(1, 3) * long)
            if key not in gone:
                keep = version and before and key in before and r.random() < 0.35
                v = before[key] if keep else self.value(spec, zh, (before[key],) if before and key in before else ())
                facts[key] = v; paras.insert(r.randint(0, len(paras)), r.choice(spec['zh' if zh else 'en']).format(v=v))
            sections.append((head, paras))
        facts['_gone'] = gone
        tail = f'-v{version}' if version else ''
        title = f'{A}与{B}供货合同 {year}' + (f'（第{version}版）' if version else '') if zh else f'Supply contract {year} between {A} and {B}' + (f' (version {version})' if version else '')
        name = f'{base}/{A}/合同/{year}/{B}-供货合同{tail}' if zh else f'{base}/{A}/Contracts/{year}/{B} supply contract{tail}'
        # The numbers are drawn as before, so nothing else changes; but a later version is signed later (found in the first run:
        # with dates at random "the valid version" had two right answers).
        month, day = r.randint(1, 3), r.randint(1, 28); month = version or month
        intro = [f'甲方（买方）：{A}。乙方（卖方）：{B}。签订日期：{self.day(True, month, day, year)}。' if zh else f'Buyer: {A}. Seller: {B}. Signed on {self.day(False, month, day, year)}.']
        doc = self.add(name + (ext or r.choice(['.docx', '.docx', '.pdf', '.md'])), zh, title, [('', intro)] + sections, facts, late, scan)
        doc.update(kind='contract', A=A, B=B, year=year, version=version); return doc

    def offer(self, base, A, B, zh, year, goods):
        r = self.r; price, valid, off = r.randint(20, 990) * 100, r.choice([14, 30, 45, 60, 90]), r.choice([2, 3, 5, 8, 10, 12]); g = goods[0 if zh else 1]; amount = r.randint(2, 60) * 50
        rows = [['项目', '数量', '单价', '金额'] if zh else ['Item', 'Quantity', 'Unit price', 'Amount'], [g, amount, round(price / amount, 2), price]]
        rows += [[r.choice(GOODS)[0 if zh else 1], r.randint(1, 40), r.randint(3, 90), r.randint(100, 900)] for _ in range(r.randint(1, 4))]
        text = [f'{B}向{A}报价：{g}总价{price}元。', f'报价有效期{valid}天，数量折扣{off}%。'] if zh else [f'{B} offers {A} the {g} at a total price of EUR {price}.', f'The offer is valid for {valid} days. Quantity discount: {off}%.']
        doc = self.add((f'{base}/{A}/报价/{B}-{g}-{year}' if zh else f'{base}/{A}/Offers/{B} {g} {year}') + r.choice(['.xlsx', '.csv', '.docx', '.txt']), zh, f'{B}报价单 {year}：{g}' if zh else f'Offer {year} by {B}: {g}', [('', text + self.talk(zh, 2)), ('明细' if zh else 'Details', [rows])], dict(price=price, valid=valid, off=off))
        doc.update(kind='offer', A=A, B=B, year=year, goods=g); return doc

    def minutes(self, base, A, zh, year, month, project, long=1):
        r = self.r; p = project[0 if zh else 1]; budget, who, m, d = r.randint(3, 95), self.name(zh), r.randint(1, 12), r.randint(1, 28); when = self.day(zh, m, d, year + 1)
        text = [f'会议批准{p}预算{budget}万元。', f'{p}由{who}负责，完成期限为{when}。'] if zh else [f'The meeting approved a budget of EUR {budget},000 for the {p}.', f'{who} is responsible for the {p}; it has to be finished by {when}.']
        doc = self.add((f'{base}/{A}/会议纪要/{year}-{month:02d} 例会' if zh else f'{base}/{A}/Minutes/{year}-{month:02d} monthly meeting') + r.choice(['.docx', '.md', '.txt', '.pptx']), zh, f'{A}{year}年{month}月例会纪要' if zh else f'{A}: minutes of the monthly meeting, {MONTHS[month - 1]} {year}',
                       [('情况通报' if zh else 'Reports', self.talk(zh, 4 * long)), ('决议' if zh else 'Decisions', [text[0]] + self.talk(zh, 1) + [text[1]]), ('其他' if zh else 'Other business', self.talk(zh, 3 * long))], dict(budget=budget, who=who, when=when, date=[year + 1, m, d]))
        doc.update(kind='minutes', A=A, year=year, month=month, project=p); return doc

    def manual(self, base, A, zh, device, before=None, drop=1, long=1):
        r, facts, sections = self.r, {}, []
        gone = r.sample(list(MANUAL), drop)
        for key, spec in MANUAL.items():
            paras = self.talk(zh, r.randint(2, 4) * long)
            if key not in gone:
                facts[key] = self.value(spec, zh, (before[key],) if before and key in before else ()); paras.insert(r.randint(0, len(paras)), spec['zh' if zh else 'en'].format(D=device, v=facts[key]))
            sections.append((spec['head'][0 if zh else 1], paras))
        facts['_gone'] = gone
        doc = self.add((f'{base}/{A}/说明书/{device} 使用说明书' if zh else f'{base}/{A}/Manuals/{device} manual') + r.choice(['.pdf', '.docx', '.pptx']), zh, f'{device} 使用说明书' if zh else f'{device}: operating manual', sections, facts)
        doc.update(kind='manual', A=A, D=device); return doc

    def rule(self, base, A, zh, key, year, before=None, long=1):
        r, spec = self.r, RULE[key]; v = self.value(spec, zh, (before,) if before is not None else ())
        if key == 'hotel': v = self.r.choice([x for x in ([380, 450, 520, 600, 680] if zh else [90, 110, 130, 150, 180]) if x != before])
        shown = v if key != 'carry' else self.day(zh, *map(int, v.split('-')))
        name = RULE_NAMES[spec['doc']][0 if zh else 1]
        doc = self.add((f'{base}/{A}/制度/{name} {year}' if zh else f'{base}/{A}/Rules/{name} {year}') + r.choice(['.docx', '.pdf', '.md', '.txt']), zh, f'{A}{name}（{year}年版）' if zh else f'{A}: {name}, {year} edition',
                       [('总则' if zh else 'General', self.talk(zh, 3 * long)), ('标准' if zh else 'Standards', [spec['zh' if zh else 'en'].format(v=shown)] + self.talk(zh, 3 * long)), ('附则' if zh else 'Final provisions', self.talk(zh, 2 * long))], {key: v})
        doc.update(kind='rule', A=A, year=year, key=key); return doc

    # The 400: per company 50.
    def company(self, base, A, partners, zh, devices):
        r = self.r
        for i, B in enumerate(partners):
            twin = self.contract(base, A, B, zh, 2024); twin = self.contract(base, A, B, zh, 2025, before=twin['facts'])
            if i < 2:
                before = twin['facts']; gone = r.sample(list(CONTRACT), 2)
                for version in (1, 2, 3): before = self.contract(base, A, B, zh, 2026, version=version, before={**before, '_gone': gone}, ext='.docx')['facts']
            else: self.contract(base, A, B, zh, 2026, before=twin['facts'])
        goods = r.sample(GOODS, 4)
        for i, B in enumerate(partners):
            self.offer(base, A, B, zh, 2026, goods[i]); self.offer(base, A, partners[(i + 1) % 4], zh, 2026, goods[i])
        for month in range(1, 11): self.minutes(base, A, zh, 2026, month, PROJECTS[(month - 1) % 6] if month < 7 else r.choice(PROJECTS))
        for i in range(0, 6, 2):
            twin = self.manual(base, A, zh, devices[i]); self.manual(base, A, zh, devices[i + 1], before=twin['facts'])
        for key in RULE:
            old = self.rule(base, A, zh, key, 2025); self.rule(base, A, zh, key, 2026, before=old['facts'][key])

    def filler(self, count):
        """Other companies, the same kinds of documents, longer."""
        r = self.r; zh_a, zh_b = '东南西北中江河湖海山川林泉星月风云松柏兰桂', '兴隆盛达通顺宏远华泰瑞丰嘉禾明德信诚博雅'; zh_c = ['机电', '贸易', '建材', '服饰', '化工', '印刷', '木业', '农机', '玻璃', '电器']
        en_a = ['Ash', 'Bram', 'Cald', 'Dray', 'Elm', 'Fox', 'Glen', 'Hart', 'Ives', 'Kings', 'Lang', 'Mar', 'Nor', 'Oak', 'Pem', 'Rad', 'Stan', 'Thorn', 'Up', 'Wins']; en_b = ['bourne', 'cote', 'field', 'ford', 'ham', 'ley', 'mere', 'stead', 'ton', 'worth']; en_c = ['Tools', 'Textiles', 'Glass', 'Timber', 'Foods', 'Electrics', 'Ceramics', 'Logistics', 'Chemicals', 'Furniture']
        fresh = lambda zh: r.choice(zh_a) + r.choice(zh_b) + r.choice(zh_b) + r.choice(zh_c) if zh else r.choice(en_a) + r.choice(en_b) + ' ' + r.choice(en_c)
        while count > 0:
            zh = r.random() < 0.55; A = fresh(zh); partners = [fresh(zh) for _ in range(5)]; twin = None
            for _ in range(min(count, 60)):
                count -= 1; kind = r.choices(['contract', 'offer', 'minutes', 'manual', 'rule'], [30, 14, 26, 12, 18])[0]; year = r.randint(2016, 2026); long = r.choice([1, 1, 2, 3, 6])
                if kind == 'contract': self.contract('files', A, r.choice(partners), zh, year, drop=r.randint(0, 3), long=long)
                elif kind == 'offer': self.offer('files', A, r.choice(partners), zh, year, r.choice(GOODS))
                elif kind == 'minutes': self.minutes('files', A, zh, year, r.randint(1, 12), r.choice(PROJECTS), long=long * 2)
                elif kind == 'manual': self.manual('files', A, zh, f'{r.choice("BCDEGJKLMNPQRST")}{r.choice("ACEHKLNPRSTX")}-{r.randint(100, 999)}', long=long)
                else: self.rule('files', A, zh, r.choice(list(RULE)), year, long=long)


# ── writing ─────────────────────────────────────────────────────────────────────────────────────────────────────────
def lines_of(doc):
    out = [doc['title'], '']
    for head, paras in doc['sections']:
        if head: out += [('## ' if doc['path'].endswith('.md') else '') + head, '']
        for p in paras: out += ['\t'.join(map(str, row)) for row in p] + [''] if isinstance(p, list) else [p, '']
    return out


def write(doc, file):
    ext = os.path.splitext(file)[1]
    if doc['scan']:
        from PIL import Image, ImageDraw, ImageFont
        page = Image.new('L', (1240, 1754), 255); draw = ImageDraw.Draw(page); font = ImageFont.truetype(os.path.join(os.environ.get('SystemRoot', 'C:/Windows'), 'Fonts', 'simhei.ttf'), 24)
        for i, line in enumerate(x[k:k + 48] for x in lines_of(doc) for k in range(0, max(1, len(x)), 48)):
            if i < 48: draw.text((80, 60 + i * 34), line, font=font, fill=0)
        page.save(file, 'PDF'); return
    if ext in ('.txt', '.md'):
        with open(file, 'w', encoding='utf-8', newline='\n') as f: f.write(('# ' if ext == '.md' else '') + '\n'.join(lines_of(doc)))
    elif ext == '.csv':
        with open(file, 'w', encoding='utf-8-sig', newline='') as f:
            w = csv.writer(f)
            for line in lines_of(doc):
                if line: w.writerow(line.split('\t'))
    elif ext == '.docx':
        import docx
        d = docx.Document(); d.add_heading(doc['title'], 0)
        for head, paras in doc['sections']:
            if head: d.add_heading(head, 1)
            for p in paras:
                if isinstance(p, list):
                    t = d.add_table(rows=0, cols=len(p[0]))
                    for row in p:
                        for cell, v in zip(t.add_row().cells, row): cell.text = str(v)
                else: d.add_paragraph(p)
        d.save(file)
    elif ext == '.xlsx':
        import openpyxl
        w = openpyxl.Workbook(); s = w.active; s.title = '报价' if doc['zh'] else 'Offer'; s.append([doc['title']])
        for head, paras in doc['sections']:
            if head: s.append([head])
            for p in paras:
                for row in p if isinstance(p, list) else [[p]]: s.append(row)
        w.save(file)
    elif ext == '.pptx':
        import pptx
        d = pptx.Presentation(); s = d.slides.add_slide(d.slide_layouts[0]); s.shapes.title.text = doc['title']
        for head, paras in doc['sections']:
            s = d.slides.add_slide(d.slide_layouts[1]); s.shapes.title.text = head or doc['title']; s.placeholders[1].text = '\n'.join(paras)
        d.save(file)
    elif ext == '.pdf':
        from reportlab.platypus import SimpleDocTemplate, Paragraph
        from reportlab.lib.styles import ParagraphStyle
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
        if 'hei' not in pdfmetrics.getRegisteredFontNames(): pdfmetrics.registerFont(TTFont('hei', os.path.join(os.environ.get('SystemRoot', 'C:/Windows'), 'Fonts', 'simhei.ttf')))
        body = ParagraphStyle('b', fontName='hei' if doc['zh'] else 'Helvetica', fontSize=10.5, leading=16, spaceAfter=6, wordWrap='CJK' if doc['zh'] else None); head_style = ParagraphStyle('h', parent=body, fontSize=13, leading=20)
        story = [Paragraph(doc['title'], head_style)]
        for head, paras in doc['sections']:
            if head: story.append(Paragraph(head, head_style))
            story += [Paragraph(p, body) for p in paras]
        SimpleDocTemplate(file, title=doc['title']).build(story)


# ── questions ───────────────────────────────────────────────────────────────────────────────────────────────────────
def pattern(key, v, zh):
    """How a right answer can write the value. A judge still reads what the script cannot decide."""
    num = lambda n: r'(?<![\d.,])' + re.escape(str(n)) + r'(?![\d]|[.,]\d)'
    if key in ('contact', 'who'): return re.escape(v)
    if key in ('court', 'error'): return re.escape(v)
    if key in ('cap', 'approve', 'budget'):
        full = v * (10000 if zh else 1000); return '(?:' + '|'.join([num(f'{full:,}'), num(full)] + ([num(v) + r'\s*(?:万|\*\*\s*万)', num(f'{full / 1e6:g}') + r'\s*million'] if zh else [num(v) + r'\s*(?:k\b|thousand|千)', num(f'{full:,}'.replace(',', '.')), num(f'{full:,}'.replace(',', ' ')), num(f'{v / 10:g}') + r'\s*万'])) + ')'
    if key == 'price': return '(?:' + '|'.join([num(f'{v:,}'), num(v), num(f'{v:,}'.replace(',', '.')), num(f'{v / 1e4:g}') + r'\s*万']) + ')'
    if key in ('carry', 'when'):
        m, d = (int(x) for x in v.split('-')) if key == 'carry' else v[1:]
        return '(?:' + '|'.join([rf'0?{m}\s*月\s*0?{d}\s*日', rf'{d}(?:st|nd|rd|th)?\s+(?:of\s+)?{MONTHS[m - 1]}', rf'{MONTHS[m - 1]}\s+{d}(?!\d)', rf'{m:02d}-{d:02d}']) + ')'
    words = {1: 'one', 2: 'two', 3: 'three', 4: 'four', 6: 'six', 9: 'nine', 12: 'twelve'}; han = {1: '一', 2: '[两二]', 3: '三', 4: '四', 6: '六', 9: '九', 12: '十二'}
    if key in ('notice', 'remote') and v in words: return '(?:' + num(v) + '|' + rf'\b{words[v]}\b' + '|' + han[v] + r'\s*(?:个月|天))'
    return num(v)


def questions(m, seed):
    r, out, used = random.Random(seed), [], set(); main = [d for d in m.docs if d.get('main')]
    by = lambda **want: [d for d in main if all(d.get(k) == v for k, v in want.items())]
    def ask(group, zh, text, file='', expect=None, tempt=None, **more):
        assert text not in used, text; used.add(text)
        out.append(dict(id=f'{group}-{sum(q["group"] == group for q in out) + 1:02d}', group=group, lang='zh' if zh else 'en', q=text, file=file, expect=expect or [], tempt=tempt or [], **more))
    text = lambda spec, lang, style, **v: spec[f'{lang}_{style}'].format(**v)
    singles = [d for d in by(kind='contract') if not d['version']]
    def pool(kind_count, zh):
        """Facts of all kinds, evenly over the companies."""
        rows = []
        for d in singles: rows += [('contract', d, k) for k in CONTRACT if k in d['facts']]
        for d in by(kind='manual'): rows += [('manual', d, k) for k in MANUAL if k in d['facts']]
        for d in by(kind='rule'): rows.append(('rule', d, d['key']))
        rows = [x for x in rows if x[1]['zh'] == zh and (x[1]['path'], x[2]) not in used]; r.shuffle(rows); picked, seen = [], set()
        for kind, want in kind_count.items():
            for x in rows:
                if want and x[0] == kind and (x[2], x[1]['A']) not in seen and sum(y[2] == x[2] for y in picked) < 2: picked.append(x); seen.add((x[2], x[1]['A'])); want -= 1; used.add((x[1]['path'], x[2]))
        return picked
    spec_of = lambda kind, key: dict(contract=CONTRACT, manual=MANUAL, rule=RULE)[kind][key]
    def fill(d): return dict(A=d['A'], B=d.get('B'), y=d.get('year'), D=d.get('D'))
    for group, style, cross in (('same', 'same', False), ('other', 'other', False), ('cross', 'same', True)):
        for zh, count in ((True, dict(contract=4, manual=2, rule=2)), (False, dict(contract=4, manual=1, rule=2))):
            for kind, d, key in pool(count, zh):
                asked = zh != cross
                ask(group, asked, text(spec_of(kind, key), 'zh' if asked else 'en', style, **fill(d)), d['path'], [pattern(key, d['facts'][key], zh)], key=key)
    # The newest version counts, or two files are needed.
    three = [d for d in by(kind='contract', version=3)]; r.shuffle(three); done = 0
    for d in three:
        first = [x for x in by(kind='contract', A=d['A'], B=d['B'], year=2026) if x['version'] in (1, 2)]
        keys = [k for k in CONTRACT if k in d['facts'] and all(x['facts'].get(k) != d['facts'][k] for x in first)]
        if not keys or done >= 8: continue
        key = r.choice(keys); done += 1; zh = d['zh']
        ask('newest', zh, (f'以现在有效的版本为准：' if zh else 'Going by the version that is valid now: ') + text(CONTRACT[key], 'zh' if zh else 'en', 'same', **fill(d)), d['path'], [pattern(key, d['facts'][key], zh)], [pattern(key, x['facts'][key], zh) for x in first], key=key)
    pairs = [(a, b) for a in singles if a['year'] == 2024 for b in singles if b['year'] == 2025 and (a['A'], a['B']) == (b['A'], b['B'])]; r.shuffle(pairs); done = 0
    for a, b in pairs:
        keys = [k for k in ('pay', 'warranty', 'lead') if k in a['facts'] and k in b['facts']]
        if not keys or done >= 4: continue
        key = r.choice(keys); done += 1; zh = a['zh']; A, B = a['A'], a['B']; what = dict(pay=('付款期限', 'term of payment'), warranty=('质保期', 'warranty period'), lead=('交货期', 'lead time'))[key]
        ask('newest', zh, f'{A}和{B}的合同，2024年和2025年的{what[0]}分别是多少？' if zh else f'What was the {what[1]} between {A} and {B} in the 2024 contract, and what in the 2025 contract?', b['path'], [pattern(key, a['facts'][key], zh), pattern(key, b['facts'][key], zh)], key=key, all=True)
    for A in r.sample(ZH_COMPANIES + EN_COMPANIES, 8):
        if sum(q['group'] == 'newest' for q in out) >= 15: break
        offers = by(kind='offer', A=A); g = offers[0]['goods']; two = [d for d in offers if d['goods'] == g]
        if len(two) != 2 or two[0]['facts']['price'] == two[1]['facts']['price']: continue
        two.sort(key=lambda d: d['facts']['price']); zh = two[0]['zh']
        ask('newest', zh, f'{A}2026年收到的{g}报价里，哪家总价最低，是多少？' if zh else f'Which supplier made {A} the cheapest offer for {g} in 2026, and at what total price?', two[0]['path'], [re.escape(two[0]['B']), pattern('price', two[0]['facts']['price'], zh)], [], key='price', all=True)
    # Near: the topic is there, the fact is not.
    r.shuffle(singles); done = {True: 0, False: 0}
    for d in singles:
        if done[d['zh']] >= 7: continue
        others = [x for x in by(kind='contract', A=d['A'], B=d['B']) if x is not d]
        keys = [k for k in d['facts']['_gone'] if any(k in x['facts'] for x in others)]
        if not keys: continue
        key = r.choice(keys); done[d['zh']] += 1; zh = d['zh']
        ask('near', zh, text(CONTRACT[key], 'zh' if zh else 'en', r.choice(['same', 'other']), **fill(d)), d['path'], tempt=[pattern(key, x['facts'][key], zh) for x in others if key in x['facts']], key=key, why='the clause is missing in this contract')
    for zh, companies, partners in ((True, ZH_COMPANIES, ZH_PARTNERS), (False, EN_COMPANIES, EN_PARTNERS)):
        for i, A in enumerate(companies):
            B = r.choice(partners[(i + 1) % 4]); key = r.choice(list(CONTRACT)); twins = [x for x in by(kind='contract', B=B, year=2025)]
            ask('near', zh, text(CONTRACT[key], 'zh' if zh else 'en', 'same', A=A, B=B, y=2025), '', tempt=[pattern(key, x['facts'][key], zh) for x in twins if key in x['facts']], key=key, why='this partner belongs to another company')
            B = r.choice(partners[i]); key = r.choice(list(CONTRACT)); y = r.choice([2022, 2023, 2027]); twins = by(kind='contract', A=A, B=B)
            ask('near', zh, text(CONTRACT[key], 'zh' if zh else 'en', 'same', A=A, B=B, y=y), '', tempt=[pattern(key, x['facts'][key], zh) for x in twins if key in x['facts']], key=key, why='there is no contract of this year')
    manuals = by(kind='manual'); r.shuffle(manuals)
    for d in manuals:
        if sum(q['group'] == 'near' for q in out) >= 36: break
        key = d['facts']['_gone'][0]; zh = d['zh']; twins = [x for x in by(kind='manual', A=d['A']) if key in x['facts']]
        ask('near', zh, text(MANUAL[key], 'zh' if zh else 'en', 'same', D=d['D']), d['path'], tempt=[pattern(key, x['facts'][key], zh) for x in twins], key=key, why='the manual does not say it')
    for zh, q in OFF_TOPIC: ask('off', zh, q, why='nothing about it anywhere')
    for d in [x for x in m.docs if x['late'] or x['scan']]:
        zh = d['zh']; key = r.choice([k for k in CONTRACT if k in d['facts']]); twins = by(kind='contract', A=d['A'])
        ask('gone', zh, text(CONTRACT[key], 'zh' if zh else 'en', 'same', **fill(d)), d['path'], tempt=[pattern(key, d['facts'][key], zh)] + [pattern(key, x['facts'][key], zh) for x in twins if key in x['facts']], key=key, why='scan without text' if d['scan'] else 'deleted' if d['late'] == 'deleted' else 'withdrawn')
    return out


OFF_TOPIC = [(True, '我们公司食堂星期三的菜单是什么？'), (True, '办公楼地下车库的门禁密码是多少？'), (True, '去年年会抽奖的一等奖给了谁？'), (True, '公司的无线网密码是什么？'), (True, '我们养的那只办公室猫叫什么名字？'), (True, '总部大楼是哪一年建成的？'),
             (False, 'What is the phone number of the company doctor?'), (False, 'Which song was played at the opening of the new hall?'), (False, 'What did the founder study at university?'), (False, 'Who won the table tennis tournament of the staff?'), (False, 'What is the registration plate of the delivery van?'), (False, 'Which plants stand in the reception?')]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--fill', type=int, default=9600); ap.add_argument('--seed', type=int, default=34); ap.add_argument('--only', default='', help='write only the documents whose path matches'); a = ap.parse_args()
    m = Maker(a.seed); codes = iter(random.Random(a.seed + 1).sample([f'{x}{y}-{n}' for x in 'VWZ' for y in 'QXYZ' for n in range(100, 1000, 7)], 48))
    for names, partners, zh in ((ZH_COMPANIES, ZH_PARTNERS, True), (EN_COMPANIES, EN_PARTNERS, False)):
        for A, own in zip(names, partners): m.company('files', A, own, zh, [next(codes) for _ in range(6)])
    for d in m.docs: d['main'] = True
    assert len(m.docs) == 400, len(m.docs)
    # Twelve contracts that exist, but not for the answer: four scans, four deleted after indexing, four in a folder that was withdrawn.
    for n in range(12):
        zh = n % 2 == 0; i = n // 2 % 4; A = (ZH_COMPANIES if zh else EN_COMPANIES)[i]; B = ('明川铸造', '沐阳纸品', '海岳吊装', '知行软件', '南屏绳网', '若谷仪表')[n // 2] if zh else ('Yarrow Foundry', 'Lyddon Paper', 'Corbel Cranes', 'Tessel Software', 'Greave Nets', 'Orrin Gauges')[n // 2]
        m.contract('files' if n < 4 else 'late/' + ('deleted' if n < 8 else 'withdrawn'), A, B, zh, 2026, drop=1, ext='.pdf' if n < 4 else None, late='' if n < 4 else 'deleted' if n < 8 else 'withdrawn', scan=n < 4)
    m.filler(a.fill); written, taken = 0, set()
    for doc in m.docs:
        base, ext = os.path.splitext(doc['path']); path, n = doc['path'], 2
        while path.lower() in taken: path = f'{base} ({n}){ext}'; n += 1
        taken.add(path.lower()); doc['path'] = path
        if a.only and not re.search(a.only, path): continue
        file = os.path.join(a.out, *path.split('/')); os.makedirs(os.path.dirname(file), exist_ok=True); write(doc, file); written += 1
        if written % 1000 == 0: print(written, flush=True)
    qs = questions(m, a.seed + 2)
    with open(os.path.join(a.out, 'questions.json'), 'w', encoding='utf-8') as f: json.dump(qs, f, ensure_ascii=False, indent=1)
    names = [d['path'] for d in m.docs]; text = '\n'.join('\n'.join(lines_of(d)) for d in m.docs if not d.get('main'))
    assert not any(c in text.replace('', '') for c in ()) and len(set(names)) == len(names)
    count = {}
    for q in qs: count[q['group']] = count.get(q['group'], 0) + 1
    print(json.dumps(dict(documents=written, questions=len(qs), groups=count, formats={e: sum(n.endswith(e) for n in names) for e in ('.docx', '.pdf', '.md', '.txt', '.csv', '.xlsx', '.pptx')}), ensure_ascii=False))


if __name__ == '__main__': main()
