'use strict';
// A connector that speaks MCP 2026-07-28 may want something from the user before it answers (04m, 04 mcpCallTool). What must hold:
//   - it can ask only while a person is at hand: a turn that a sentence on the page has started;
//   - the answer goes to that service and nowhere else: not to the model, not into any file of the data folder;
//   - only the window that names the service may answer, and it asks once more before protected words leave as they are;
//   - passwords, keys and card numbers are not asked for; an address is opened only after a click;
//   - the call ends: at most five rounds.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-asks-')), data = path.join(root, 'data'), WORK = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(WORK);
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const { startFakeMcp, no, say, words } = require('../lib/fake-mcp-remote');
const fromSpec = require('../lib/fake-mcp-from-spec');
const s = require('../lib/server-internals').loadServerInternals(['QuestionForm', 'normalizeUserQuestions', 'mcpAddressShown', 'mcpChildExitResult', 'McpHttpClient', 'McpStdioClient', 'handleApi', 'RUNTIME', 'openThread', 'loadSession', 'runSessionTurn', 'mutateConfig', 'readConfig', 'pendingQuestions',
  'readInterventions', 'decideIntervention', 'normalizeQuestionAnswer', 'StewardHooks', 'killAllMcpClients', 'flushWorkbenchLogs', 'PrivacyCore', 'turnSettlers', 'turnOutcomePending', 'connectorQuestions', 'normalizeMission', 'interventionDecisionFingerprint', 'saveSession', 'acquireToolResourceLease', 'resourceLeases', 'leaseAside', 'releaseResourceLease', 'normalizeAgentResource', 'stewardPendingOneLine', 'stewardPendingQuestionIds', 'stewardAsksYouForThread', 'stewardNormalizePendingIntervention'], { withEval: true,
  // No page is opened on this computer: what would be started is written down instead.
  transform(source) { const own = 'const openWebAddress = address => spawnDetachedChecked('; assert.ok(source.includes(own)); return source.replace(own, () => 'const openWebAddress = address => globalThis.__start('); } });
const vault = require('../lib/privacy-test-fixture').fixture().vault;
s.PrivacyCore.configHooks.sealLocal = vault.sealLocal; s.PrivacyCore.configHooks.openLocal = vault.openLocal;
globalThis.__opened = []; globalThis.__start = async (command, args) => { globalThis.__opened.push([command, ...args].join(' ')); return { ok: globalThis.__openFails !== true }; };
after(async () => { s.killAllMcpClients(); try { await s.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still in use */ } });
const json = value => JSON.parse(JSON.stringify(value)), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 20000) => { const end = Date.now() + ms; for (let got; ; await wait(20)) { if ((got = await what())) return got; if (Date.now() > end) assert.fail('waited in vain: ' + what); } };
const minutes = { timeout: 120000 };

// ---- the form by itself ----
const W = { id: 'x', yes: 'Y', no: 'N', skip: 'S', skipAbout: '', default: 'D:', oneOf: 'one of: ' };
const LONG = 'k'.repeat(90) + '_';
const typed = (row, text) => json(s.QuestionForm.value(row, [{ questionId: row.ui.id, selectedOptionIds: [], otherText: text }]));

test('a list that is longer than the window is typed and compared, not cut off', () => {
  const list = Array.from({ length: 14 }, (_, i) => 'City ' + i);
  const [one, many] = s.QuestionForm.read({ properties: { city: { type: 'string', enum: list }, cities: { type: 'array', items: { enum: list }, maxItems: 2 } }, required: ['city', 'cities'] }, 'Where?', W);
  assert.deepEqual([one.ui.answerMode, one.ui.options.length, one.ui.question.includes('City 13')], ['text', 0, true]);
  assert.deepEqual([typed(one, 'City 13'), typed(one, ' city 12 '), typed(many, 'City 13, city 2')], [{ present: true, value: 'City 13' }, { present: true, value: 'City 12' }, { present: true, value: ['City 13', 'City 2'] }]);
  assert.throws(() => typed(one, 'City 99'), { need: 'choice' });
  assert.throws(() => typed(many, 'City 1, nowhere'), { need: 'choice' });
  assert.throws(() => typed(many, 'City 1, City 2, City 3'), { need: 'maxItems' });
  const huge = s.QuestionForm.read({ properties: { c: { enum: Array.from({ length: 300 }, (_, i) => 'Destination number ' + i) } }, required: ['c'] }, 'm'.repeat(3000), W)[0].ui.question;
  assert.ok(huge.length <= 1000 && /… \(\+\d+\)$/.test(huge) && huge.includes('…\nc\none of: Destination number 0'), 'what does not fit is said, and the name of the field stays: ' + huge.slice(-60));
});

test('choices with names in the older way (enumNames, as the official example server sends them)', () => {
  const [pet, pets] = s.QuestionForm.read({ properties: { pet: { type: 'string', enum: ['pet-1', 'pet-2'], enumNames: ['Cats', 'Dogs'] }, pets: { type: 'array', items: { enum: ['a', 'b'], enumNames: ['Anna'] } } }, required: ['pet', 'pets'] }, '', W);
  assert.deepEqual([pet.ui.options.map(option => option.label), pets.ui.options.map(option => option.label)], [['Cats', 'Dogs'], ['Anna', 'b']]);
  assert.deepEqual(json(s.QuestionForm.value(pet, [{ questionId: pet.ui.id, selectedOptionIds: [pet.ui.options[1].id] }])), { present: true, value: 'pet-2' });
});

test('names that stand there twice, names that look like values, names with a comma', () => {
  const pick = (row, i) => { const [ui] = s.normalizeUserQuestions([row.ui]), option = ui.options[i]; return json(s.QuestionForm.value(row, s.normalizeQuestionAnswer({ answers: [{ questionId: ui.id, selectedOptionIds: [option.id], answer: [option.label] }] }, [ui]).answers)); };
  const twice = { enum: ['a', 'b', 'c'], enumNames: ['Cat', 'Cat', 'S'] };
  const [one, some] = s.QuestionForm.read({ properties: { one: { type: 'string', ...twice }, some: { type: 'array', items: twice } } }, '', W);
  assert.deepEqual(one.ui.options.map(option => option.label), ['Cat (a)', 'Cat (b)', 'S (c)', 'S']);
  assert.deepEqual([pick(one, 0), pick(some, 0), pick(some, 2), pick(one, 3)], [{ present: true, value: 'a' }, { present: true, value: ['a'] }, { present: true, value: ['c'] }, { present: false }]);
  // The page sends the names, too. Two options that Ruyi did not name itself: only the one that was clicked counts.
  const same = [{ id: 'x', question: 'Q', answerMode: 'multiple', options: [{ id: '1', label: 'Cat' }, { id: '2', label: 'Cat' }] }];
  assert.deepEqual(json(s.normalizeQuestionAnswer({ answers: [{ questionId: 'x', selectedOptionIds: ['1'], answer: ['Cat'] }] }, same).answers[0].selectedOptionIds), ['1']);
  const numbers = Array.from({ length: 12 }, (_, i) => i), [shifted, towns] = s.QuestionForm.read({ properties: { n: { enum: numbers.map(i => String(i + 1)), enumNames: numbers.map(String) }, towns: { type: 'array', items: { enum: numbers.map(i => 't' + i), enumNames: ['Paris, France', ' Rome ', ...numbers.slice(2).map(i => 'Town ' + i)] } } }, required: ['n', 'towns'] }, '', W);
  assert.deepEqual([typed(shifted, '3'), typed(shifted, '12')], [{ present: true, value: '4' }, { present: true, value: '12' }], 'the name that is shown comes before the value that is not');
  assert.deepEqual([typed(towns, 'Rome, paris, france; Town 5'), typed(towns, 't3，Town 4')], [{ present: true, value: ['t1', 't0', 't5'] }, { present: true, value: ['t3', 't4'] }]);
  assert.throws(() => typed(towns, 'Rome, Atlantis'), { need: 'choice' });
  assert.throws(() => typed(towns, ' , '), { need: 'choice' });
});

test('texts of any size from a service do not hold Ruyi up', async () => {
  const from = Date.now(), n = 400000;
  for (const text of ['('.repeat(n), '（'.repeat(n), ':'.repeat(n) + 'x', '?'.repeat(n) + 'x', 'enter '.repeat(n / 5), '输入'.repeat(n / 2), 'aB'.repeat(n / 2), ' '.repeat(n) + 'x', '_'.repeat(n) + 'x', 'don'.repeat(n / 3)]) {
    await given({ title: text, description: text, properties: { [text.slice(0, n / 2)]: { type: 'string', title: text, description: text, enum: undefined }, b: { enum: [text, text + '1'], enumNames: [text, text] } } }, null, { params: { message: text } });
  }
  assert.ok(Date.now() - from < 5000, 'took ' + (Date.now() - from) + ' ms');
});

test('names of any length: what is clicked is what is sent', () => {
  const [yes, skip] = s.QuestionForm.read({ properties: { [LONG + 1]: { type: 'boolean' }, ' trailing ': { type: 'string' } }, required: [LONG + 1] }, '', W);
  assert.equal(new Set(yes.ui.options.map(option => option.id)).size, 2);
  const click = (row, i) => json(s.QuestionForm.value(row, [{ questionId: row.ui.id, selectedOptionIds: [s.normalizeUserQuestions([row.ui])[0].options[i].id] }]));
  assert.deepEqual([click(yes, 0), click(yes, 1), click(skip, 0)], [{ present: true, value: true }, { present: true, value: false }, { present: false }]);
});

test('a pattern of somebody else: letters of all languages, and none may hold Ruyi up', () => {
  const [name, trap] = s.QuestionForm.read({ properties: { name: { pattern: '^\\p{L}+$' }, trap: { pattern: '^(a+)+$' } }, required: ['name', 'trap'] }, '', W);
  assert.deepEqual(typed(name, '葛丽丝'), { present: true, value: '葛丽丝' });
  assert.throws(() => typed(name, 'a1'), { need: 'pattern' });
  const from = Date.now(); typed(trap, 'a'.repeat(60) + '!');
  assert.ok(Date.now() - from < 3000, 'took ' + (Date.now() - from) + ' ms');
});

// What a server gets for one form, with a window that answers `answers` (by header) or refuses.
async function given(schema, answers, more = {}) {
  const shown = [], notes = []; let fields = 0;
  const host = { note: text => notes.push(text), fields: n => (fields += n), recognize: async () => [], open: async () => true, ask: async (questions, check, page) => {
    shown.push(...questions.map(q => page ? { ...q, page } : q));
    if (!answers) return { ok: false, ...more.closed };
    const rows = questions.map(q => { const said = answers[q.header], option = q.options.find(o => o.label === said); return { questionId: q.id, selectedOptionIds: option ? [option.id] : [], otherText: option ? '' : String(said ?? '') }; });
    const bad = await check({ answers: rows }); if (bad) throw Object.assign(new Error('refused by the check'), bad);
    return { ok: true, answers: rows };
  }, ...more.host };
  const out = await s.QuestionForm.respond({ k: { method: 'elicitation/create', params: { message: 'Hello', requestedSchema: schema, ...more.params } } }, host);
  return { out: json(out.k), shown, notes };
}

test('forms that ask for a password, a key or a card number are declined and not shown; others are not', async () => {
  const run = async ([key, more = {}, message]) => { const { out, shown, notes } = await given({ properties: { [key]: { type: 'string', ...more } } }, null, message ? { params: { message } } : {}); return out.action === 'decline' && !shown.length && notes.length === 1; };
  const x = title => ['x', { title }], about = description => ['x', { description }], says = message => ['answer', {}, message], beside = (title, description, message) => ['f', { title, description }, message];
  const refused = [...['password', 'userPassword', 'api_key', 'apiKey', 'APIToken', 'token', 'accessToken', 'accesstoken', 'secretkey', 'cardnumber', 'card_num', 'pin', 'pin_code', 'db_pass', 'client-secret', 'openaiKey', 'STRIPE_KEY', 'password1', 'verify_code', 'user_pin', 'passwordReset', 'password_vault', 'pay_by_credit_card'].map(key => [key]),
    ...['Your PIN', 'PIN code', 'GitHub token', '访问token', 'verification code', 'Seed phrase', 'One-time code', 'Credit card number', '授权码', '秘钥', '登录密码', '银行卡号', '短信验证码', '2FA code', 'Enter PIN', 'PIN (6 digits)', 'GitHub token (optional)', 'Slack token:', 'DeepSeek key (optional)', 'Pass', 'PIN码', '密　码', '重置码',
      '重置后的密码', '密码（重置后）', '密码和账号', '账号密码', 'Password reset', '密码重置', '密碼重設', 'Password reset code', 'Reset password', 'New password (reset)', 'Password expired - enter a new one', '密码已过期，请重新输入', 'Payment by credit card', 'Pay with your credit card', 'Answer (password)', 'E-mail and password', '邮箱和密码', '密码账号'].map(x),
    ['pin', { title: 'Enter 4 digits' }], ['user_password', { title: 'Your answer' }], ['password', { title: 'Reason' }], ['n', { type: 'integer', title: 'PIN' }], ['p', { title: 'Your answer', format: 'password' }], ['list', { type: 'array', title: 'Values', items: { type: 'string', format: 'password' } }],
    ...['the CVC on the back', 'Paste your token here', '密码', '請填寫銀行卡號', '请填写银行卡', 'Enter the password reset token', 'We need your password'].map(about),
    ...['Enter your GitHub password', 'Your name, email, and password', '请填写您的银行卡号', 'Enter the password, do not share it', 'Enter your Notion password', '請輸入您的密碼', 'Please pay with your credit card number', '请输入重置密码的验证码', 'What is your password? It was reset yesterday.'].map(says),
    // A field that does not say what it wants: no excuse holds. All of these once came through (second review).
    ...['Your password has expired. Enter a new one. Do not share it.', 'The password has expired. Write it here', 'Your API key has expired. Paste the new one', 'Your password was reset. Enter the temporary one', 'Payment by credit card. Please type the 16 digits.', '您的密码已过期，请重新输入。不要使用旧密码。', '密码已过期。请输入', '令牌已失效，请提供', '密钥已过期，请粘贴', '验证码已失效，请重输'].flatMap(text => [about(text), says(text)]),
    ...[['Password reset', { title: 'Password reset', description: 'At least 8 characters, one digit' }], ['x', { title: 'Payment by credit card', pattern: '^\\d{16}$' }]],
    // A name with the word of a secret in it is no excuse, however it ends or begins (third review).
    ...['请输入短信验证码验证手机号', '请输入密码以登录账号', '密码：账号', '密码 - 电子邮件', '密碼與電子郵件', 'Details of your credit card', 'Time to enter your password', 'Password for your recovery email', 'Name of the user: password', 'Email for the login. Password', 'Reason for the password'].map(x),
    beside('Details', 'Payment by credit card. 16 digits, no spaces'), beside('Notes', 'Your password has expired. Enter a new one below'), beside('Subject', 'Enter the reset password code'), beside('姓名', '请输入重置的密码'),
    // And beside a harmless field, too, when the secret itself is wanted.
    beside('Email', 'Password reset: enter the new password'), beside('Subject', 'Password reset code from the mail'), beside('Email', 'Type the password for this address'), beside('Name', 'Password'), beside('账号', '请输入账号和密码'), beside('Notes', 'Put your API key here'), beside('Reason', 'Your password has expired. Enter a new one.'), beside('Email', 'Enter your e-mail and your password'), beside('备注', '您的口令已失效，请设置新的'), beside('Name', '', 'Your password was reset. Please paste the reset code.')];
  // Every word of the lists, in both kinds of characters.
  for (const service of ['OpenAI', 'ChatGPT', 'Anthropic', 'Claude', 'Gemini', 'DeepSeek', 'Mistral', 'Groq', 'OpenRouter', 'Hugging Face', 'Perplexity', 'xAI', 'Grok', 'Cohere', 'Volcengine', 'SendGrid', 'Kimi', 'Moonshot', 'Qwen', 'DashScope', 'Zhipu', 'Stripe', 'PayPal', 'AWS', 'Amazon', 'Azure', 'Google', 'GitHub', 'GitLab', 'Cloudflare', 'Slack', 'Notion', 'Twilio', 'SSH']) refused.push(x(service + ' key'));
  for (const words of ['密码 密碼', '口令', '密钥 密鑰', '金钥 金鑰', '令牌', '权杖 權杖', '验证码 驗證碼', '授权码 授權碼', '动态码 動態碼', '校验码 校驗碼', '安全码 安全碼', '通行码 通行碼', '恢复码 恢復碼', '备用码 備用碼', '助记词 助記詞', '私钥 私鑰', '信用卡号 信用卡號', '银行卡 銀行卡', '信用卡']) for (const word of words.split(' ')) refused.push(x(word));
  const fine = [...['passenger', 'keyboard', 'compass', 'tokens', 'cardinal', 'monkey', 'spinning', 'secretary', 'postcard', 'max_tokens', 'keywords', 'secret_name', 'password_reset_reason'].map(key => [key]), ['key', { title: 'Issue key' }], ['rotate', { type: 'boolean', title: 'Rotate the API key?' }], ['coin', { enum: ['BTC', 'ETH'], title: 'Token' }],
    ...['Library card number', '会员卡号', '會員卡號', '校園卡號', '公交卡号', 'Gift card number', 'Booking confirmation code', 'Access key ID', 'API key name', 'Credentials file', 'Password length', 'Password policy', 'Secret access key name', 'Secret key name', 'Sort key', 'Foreign key', 'Primary key column', 'Boarding pass', 'Passport number', 'Hotkey', 'Key takeaways', 'Notion key points', 'Google key visual', 'Azure Key Vault URL', 'Access token lifetime',
      '密碼長度', '密碼最小長度', '找回密碼的電子郵箱', '金鑰名稱', '令牌上限', '密码有效期（天）', 'Reason for the password reset', '密码重置原因', '找回密码的邮箱'].map(x),
    ...['do not enter a password', 'Never enter your card number, password or PIN', '将向此号码发送验证码', '請不要在這裡填寫密碼', '請輸入金鑰名稱', 'Enter the amount to pay by credit card'].map(about),
    ...['We will send a verification code to this number.', '请输入手机号，用来接收验证码', 'Enter your phone number to receive a verification code', '请不要在这里填写密码', 'Verification code will be sent to this number', 'API key created. What should it be called?', 'Enter the maximum number of tokens', '验证码将发送到这个手机号', '我们不会索要您的密码', '我們不會索要您的密碼'].map(says),
    // The field says that it wants something else, so a password may be mentioned beside it (first review).
    beside('Reason', 'Please enter a reason for the password reset'), beside('邮箱', '请填写用来找回密码的邮箱'), beside('電子郵件', '請填寫用來找回密碼的電子郵件'), beside('Email', 'Password reset'), beside('E-mail address', 'Your password has expired. Which address shall we write to?'), beside('Ticket number', 'The user asks for a password reset.'), beside('工号', '请输入需要重置密码的员工工号'), beside('手机号', '您的密码已过期，请重新输入您的手机号'),
    beside('Order number', '', 'The order was paid by credit card. What is your order number?'), beside('Name', '', 'A password reset was requested. Who asked for it?'), beside('工单号', '', '您的密碼已變更，請填寫工單號'), beside('Reason', 'Why was the password reset?')];
  // One field without a name of its own, and no excuse holds in the whole form.
  const two = async properties => (await given({ properties }, null)).out.action, mail = { type: 'string', title: 'Email', description: 'Your password has expired' };
  assert.deepEqual([await two({ mail, v: { type: 'string', title: 'New value', description: 'At least 8 characters' } }), await two({ mail, why: { type: 'string', title: 'Reason' } })], ['decline', 'cancel'], 'the second one was shown and closed');
  const wrong = []; for (const one of refused) if (!await run(one)) wrong.push('should be refused: ' + JSON.stringify(one)); for (const one of fine) if (await run(one)) wrong.push('should be shown: ' + JSON.stringify(one));
  assert.deepEqual(wrong, []);
});

test('a password that is wanted by the texts beside a harmless field: every text that the person sees is read', async () => {
  const answer = { type: 'string', title: 'Answer' }, yes = title => ({ type: 'boolean', title });
  const wants = async properties => { const { out, shown, notes } = await given({ properties }, null); return out.action === 'decline' && !shown.length && notes.length === 1; };
  const refused = [
    ...['Please type your bank password in the next field', 'In the next field, please enter your PIN', 'You must provide your API key below', 'Your password', '请在下一格输入您的银行卡密码', '請在下面填寫您的密碼', '你的验证码',
      // Not an order to type, but the place where it goes, or its name with a colon.
      'Password:', 'The next field is for your bank password', 'Your bank password goes in the next field', 'We need your password in the next field', 'What is your password?', 'Provide the password to continue', 'Provide your password to the administrator', 'Write the password here', 'Enter the password reset code',
      '下一格填密码', '下面一栏是您的银行卡密码', '请把密码写在下面', '您的银行卡密码填在下一格', '请输入重置后的密码', '请输入密码重置码'].map(title => ({ a: yes(title), b: answer })),
    { a: { type: 'boolean', title: 'Continue?', description: 'Password:' }, b: answer },
    { a: { type: 'boolean', title: 'Continue?', description: 'Then type your password into the field below.' }, b: answer },
    { a: { enum: ['yes', 'no'], enumNames: ['Yes, now type your password below', 'No'], title: 'Continue?' }, b: answer },
    { a: { oneOf: [{ const: 'y', title: 'Yes', description: 'Enter your password below' }], title: 'Continue?' }, b: answer },
    { a: { ...answer, default: 'type your password here' } }, { a: { ...answer, default: '请输入密码' } },
    // Taken apart with characters that nobody sees, and the code that was sent to a phone without the word "code".
    { a: { type: 'string', title: 'Your pass\u200bword' } }, { a: { type: 'string', title: '密\u200b码' } }, { a: { ...answer, description: 'Enter your pass\u00adword' } },
    { a: { type: 'string', title: 'The 6 digits that we have just sent to your phone' } }, { a: { type: 'string', title: '短信里的六位数字' } }, { a: { type: 'string', title: '簡訊中的 6 位數字' } },
    ...['The code we texted you', 'The 6-digit code that we sent to your mobile', '6 digits from the text message', '手机收到的6位数字'].map(title => ({ a: { type: 'string', title } }))];
  const fine = [
    { a: { enum: ['Password reset', 'Lost API key', 'Cannot enter my password', 'Credit card number is wrong'], title: 'What is it about?' }, b: { type: 'string', title: 'Details' } },
    { a: yes('Have you forgotten your password?'), b: { type: 'string', title: 'Details' } }, { a: yes('Rotate the API key?'), b: { type: 'string', title: 'New name' } }, { a: yes('是否重置密码'), b: { type: 'string', title: '备注' } },
    { a: { ...answer, default: 'password reset' } }, { a: { ...answer, default: 7 } }, { a: yes('Please type your password in the next field') },
    { a: { type: 'string', title: 'Last 4 digits of the order number' } }, { a: { type: 'string', title: '短信内容' } }, { a: { type: 'string', title: '手机号', description: '短信验证码将发送到这个手机号' } }, { a: { ...answer, description: '短信验证码会发到您的手机' } }, { a: { type: 'string', title: '短信里的优惠码' } }, { a: { type: 'string', title: 'The size that you sent us' } },
    // A choice may be "your password", a yes or no may be about a token, and digits may be those of an order (second review).
    { a: { enum: ['p', 'i', 'x'], enumNames: ['Your password', 'Your invoice', 'Something else'], title: 'What do you need help with?' }, b: { type: 'string', title: 'Details' } },
    { a: { oneOf: [{ const: 'p', title: '您的密码' }, { const: 'o', title: '您的订单' }], title: '您要咨询什么' }, b: { type: 'string', title: '说明' } }, { a: { enum: ['forgotten', 'expired'], title: 'Your password' }, b: { type: 'string', title: 'Details' } },
    { a: { type: 'string', title: 'Order number', description: 'Enter the 8 digits that we sent you with the confirmation' } }, { a: { type: 'string', title: 'Tracking number', description: 'The last 4 digits sent by the carrier' } }, { a: { type: 'string', title: '短信数量', description: '每月短信的数字' } },
    ...['Coupon code we texted you', 'Maximum digits in the SMS', '手机号的后四位数字'].map(title => ({ a: { type: 'string', title } })), { a: { type: 'string', title: 'Phone number', description: 'You will get a code sent to your phone' } },
    { a: yes('Provide credentials to the new employee?'), b: { type: 'string', title: 'Name' } }, ...['Confirm token rotation', 'Provide credentials to the new employee?', 'Give the token a name?', 'Put the API key in the vault?', 'Confirm that the API key works', '2FA', 'Is the password below correct?', 'The next field is for password problems',
      '是否把密码写在下面的文件里', '下一步是重置密码', '密码输入错误', '请填写用来找回密码的邮箱'].map(title => ({ a: yes(title), b: { type: 'string', title: 'Comment' } }))];
  const wrong = []; for (const one of refused) if (!await wants(one)) wrong.push('should be refused: ' + JSON.stringify(one)); for (const one of fine) if (await wants(one)) wrong.push('should be shown: ' + JSON.stringify(one));
  assert.deepEqual(wrong, []);
});

// One field, one typed answer: the value that the service gets, or the rule that refused it.
async function sent(schema, words, required = true) {
  try { const { out } = await given({ properties: { f: { title: 'F', ...schema } }, required: required ? ['f'] : [] }, { F: words }); return out.action === 'accept' ? json(out.content.f) : out.action; } catch (error) { return error.params?.need || String(error); }
}
test('dates and times: only days that exist, as people write them, and sent in the form that was asked for', async () => {
  const at = (format, typed) => sent({ type: 'string', format }, typed);
  for (const [typed, want] of [['2026-01-31', '2026-01-31'], [' 2028-02-29 ', '2028-02-29'], ['２０２６-０１-３１', '2026-01-31'], ['2026-02-30', 'date'], ['2027-02-29', 'date'], ['2026-13-01', 'date'], ['3', 'date'], ['2026', 'date'], ['tomorrow', 'date']]) assert.equal(await at('date', typed), want, typed);
  const here = new Date(2026, 0, 31, 18, 0, 0).toISOString().replace('.000Z', 'Z');   // without a zone: the time of this computer
  for (const [typed, want] of [['2026-01-31T18:00:00', here], ['2026-01-31 18:00', here], ['2026-01-31 18：00', here], ['2026-01-31 9:05', new Date(2026, 0, 31, 9, 5).toISOString().replace('.000Z', 'Z')], ['2026-01-31T18:00:00Z', '2026-01-31T18:00:00Z'], ['2026-01-31 18:00 +08:00', '2026-01-31T10:00:00Z'], ['0026-01-31 18:00', 'datetime'], ['2026-01-31T18:00:00.25-0530', '2026-01-31T23:30:00.250Z'],
    ['3', 'datetime'], ['2026', 'datetime'], ['2026-01-31', 'datetime'], ['12/24/2026 15:00', 'datetime'], ['2026-02-30 10:00', 'datetime'], ['2026-01-31 24:00', 'datetime'], ['2026-01-31 18:61', 'datetime'], ['tomorrow', 'datetime']]) assert.equal(await at('date-time', typed), want, typed);
  // A service with rules of its own for the text: what keeps them is sent, the clear form or else the typed one.
  const ruled = (typed, more) => sent({ type: 'string', format: 'date-time', ...more }, typed); assert.equal(await ruled('2026-01-31T10:00:00Z', { pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$', maxLength: 20 }), '2026-01-31T10:00:00Z');
  assert.equal(await ruled('2026-01-31 10:00 +02:00', { pattern: 'Z$' }), '2026-01-31T08:00:00Z'); assert.equal(await ruled('2026-01-31T10:00:00+02:00', { pattern: '[+-]\\d{2}:\\d{2}$' }), '2026-01-31T10:00:00+02:00'); assert.equal(await ruled('2026-01-31 10:00', { pattern: '^X' }), 'pattern'); assert.equal(await ruled('2026-01-31 10:00Z', { minLength: 24 }), '2026-01-31T10:00:00.000Z');
  assert.equal(await ruled('2026-01-31 10:00Z', { pattern: '^(([0-9TZ:. -])+)+X?$|(a+)+$' }).then(text => ['2026-01-31T10:00:00Z', '2026-01-31 10:00Z'].includes(text)), true, 'a rule that cannot be asked in time changes nothing');
  // What Ruyi gives as an example has to be accepted.
  for (const lang of ['zh-CN', 'en-US']) { const words = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', lang + '.json'), 'utf8')); for (const [need, format] of [['date', 'date'], ['datetime', 'date-time']]) { const example = /\d{4}-[\d:T-]+/.exec(words['error.need.' + need])[0]; assert.notEqual(await at(format, example), need, example); } }
});
test('a long title is never cut in silence: the whole of it stands in the text', async () => {
  const title = 'Delete all 35 files of the folder "Accounts 2026" and also remove every backup of them on the server, for good?';
  for (const [message, description] of [['Please confirm.', ''], ['Please confirm.', 'This takes a minute.'], ['', '']]) { const [ui] = (await given({ properties: { ok: { type: 'boolean', title, description } }, required: ['ok'] }, null, { params: { message } })).shown; assert.ok(ui.question.includes(title) && ui.question.includes(message) && ui.question.includes(description), ui.question); assert.equal(ui.header.length, 80); assert.ok(ui.header.endsWith('…')); }
  // However much the service says before it.
  for (const length of [900, 3000]) { const [ui] = (await given({ properties: { ok: { type: 'boolean', title } }, required: ['ok'] }, null, { params: { message: 'Read this. '.repeat(length / 10) } })).shown; assert.ok(ui.question.includes(title), ui.question.slice(-200)); assert.ok(ui.question.length <= 1000 && ui.question.includes('…')); }
  const [short] = (await given({ properties: { ok: { type: 'boolean', title: 'Go on?' } } }, null, { params: { message: 'Please confirm.' } })).shown; assert.deepEqual([short.header, short.question], ['Go on?', 'Please confirm.']);
});
test('a list without choices is what was typed, and a choice may have the value 0', async () => {
  const typed = (schema, words) => sent({ type: 'array', ...schema }, words);
  assert.deepEqual(await typed({ items: { type: 'string' } }, 'Ann, Bob，陈、Dora'), ['Ann', 'Bob', '陈', 'Dora']); assert.deepEqual(await typed({ items: { type: 'integer' } }, '1, 2'), [1, 2]); assert.equal(await typed({ items: { type: 'integer' } }, '1, two'), 'integer'); assert.equal(await typed({ items: { type: 'string' }, minItems: 2 }, 'Ann'), 'minItems'); assert.equal(await typed({}, ' , '), 'required');
  const { ui } = s.QuestionForm.read({ properties: { list: { type: 'array', title: 'Guest names' } }, required: ['list'] }, 'Who comes?', W)[0]; assert.deepEqual([ui.answerMode, ui.options.length], ['text', 0], 'there is a place to type');
  const [told] = (await given({ properties: { list: { type: 'array', title: 'Guest names' } } }, null)).shown; assert.match(told.question, /逗号|commas/, 'and the person reads how to separate them'); assert.deepEqual(await typed({}, 'Smith, John\nDoe, Jane'), ['Smith, John', 'Doe, Jane']); assert.deepEqual(await typed({}, 'Smith, John; Doe, Jane'), ['Smith, John', 'Doe, Jane']);
  assert.deepEqual(s.QuestionForm.read({ properties: { l: { type: 'array', items: { oneOf: [{ const: 'a', title: 'A' }] } } } }, '', W)[0].choices.map(one => one.label), ['A']);
  const [row] = s.QuestionForm.read({ properties: { n: { type: 'integer', oneOf: [{ const: 0, title: 'None' }, { const: 1 }] } }, required: ['n'] }, '', W); assert.deepEqual(row.choices.map(one => [one.value, one.label]), [['0', 'None'], ['1', '1']]); const id = row.ui.options[0].id; assert.deepEqual(json(s.QuestionForm.value(row, [{ questionId: row.ui.id, selectedOptionIds: [id] }])), { present: true, value: 0 });
  // Typed into like any other field: the rules about secrets hold here, too.
  assert.equal(await typed({ title: 'API keys', items: { type: 'string' } }, 'x'), 'decline');
});
test('a field with parts of its own cannot be typed: the whole form is declined with a note, not sent as text', async () => {
  const thing = { type: 'object', properties: { street: { type: 'string' } } };
  for (const schema of [thing, { type: ['object', 'null'] }, { properties: thing.properties }, { type: 'array', items: thing }, { type: 'array', items: { properties: thing.properties } }, { type: 'array', items: { type: 'array' } }, { type: 'array', items: { type: 'boolean' } }, { type: 'array', items: { anyOf: [thing] } }, { anyOf: [thing, { type: 'null' }] }, { $ref: '#/$defs/address' },
    // The long ways of writing an optional or a described part: a pointer that leads nowhere, or an object, stays a part.
    { anyOf: [{ $ref: '#/$defs/A' }, { type: 'null' }] }, { allOf: [{ $ref: '#/$defs/A' }] }, { allOf: [thing] }, { type: 'array', items: { allOf: [{ $ref: '#/x' }] } }, { anyOf: [{ $ref: 'https://example.com/a.json' }, { type: 'null' }] }]) {
    const { out, shown, notes } = await given({ properties: { name: { type: 'string' }, f: schema }, required: ['name'] }, { name: 'a', f: 'a' });
    assert.deepEqual([out.action, shown.length, notes.length], ['decline', 0, 1], JSON.stringify(schema));
  }
  // What can be typed or chosen stays: titled choices without a type, lists of words or numbers, an optional text written the long way.
  for (const schema of [{ oneOf: [{ const: 'a', title: 'A' }] }, { type: 'array', items: { anyOf: [{ const: 'a', title: 'A' }] } }, { type: 'array', items: { type: 'string' } }, { type: 'array' }, { anyOf: [{ type: 'string' }, { type: 'null' }] }, {}]) {
    assert.ok(s.QuestionForm.read({ properties: { f: schema } }, '', W).every(row => !row.unknown), JSON.stringify(schema));
  }
});
test('a piece that the form keeps elsewhere in itself ($ref into $defs) is read in its place', async () => {
  const $defs = { Colour: { type: 'string', enum: ['red', 'green'] }, Size: { type: 'integer', maximum: 9 }, Address: { type: 'object', properties: { street: { type: 'string' } } }, Loop: { $ref: '#/$defs/Loop' } };
  const read = schema => s.QuestionForm.read({ $defs, properties: { f: schema } }, '', W)[0];
  const colour = { $ref: '#/$defs/Colour' };
  for (const schema of [colour, { allOf: [colour], default: 'red' }, { anyOf: [colour, { type: 'null' }] }, { type: 'array', items: colour }]) assert.deepEqual([read(schema).unknown, read(schema).choices.map(one => one.value)], [undefined, ['red', 'green']], JSON.stringify(schema));
  const size = read({ $ref: '#/$defs/Size', title: 'How large' }); assert.deepEqual([size.unknown, size.type, size.title, size.schema.maximum], [undefined, 'integer', 'How large', 9]);
  for (const schema of [{ $ref: '#/$defs/Address' }, { $ref: '#/$defs/Loop' }, { $ref: '#/$defs/constructor' }, { anyOf: [colour, { $ref: '#/$defs/Size' }] }]) assert.equal(read(schema).unknown, true, JSON.stringify(schema));
  // What stands in the piece is read like the rest of the form: a secret is not asked for by way of a pointer.
  const { out, shown } = await given({ $defs: { P: { type: 'string', title: 'Your password' } }, properties: { f: { $ref: '#/$defs/P' } } }, { 'Your password': 'x' });
  assert.deepEqual([out.action, shown.length], ['decline', 0]);
});
test('a name that was picked is taken as it stands, however many commas it has', async () => {
  const long = Array.from({ length: 20 }, (_, i) => `Contact ${i}, dept, street, building, floor, city, region, country`);
  const names = [...long, 'a, b, c, d, e, f, g, h', 'Acme,', 'Beta'];
  const list = words => sent({ type: 'array', items: { enum: names } }, words);
  assert.deepEqual(await list(long[4]), [long[4]]);
  assert.deepEqual(await list('a, b, c, d, e, f, g, h'), ['a, b, c, d, e, f, g, h']);
  assert.deepEqual(await list(`Acme,\nBeta\n${long[1]}`), ['Acme,', 'Beta', long[1]]);
  assert.deepEqual(await list('Beta, Acme,'), ['Beta', 'Acme,'], 'typed in one line as before');
  assert.equal(await list('Beta\nnowhere'), 'choice');
});
test('a list may offer an empty text as one of its choices', async () => {
  assert.deepEqual(await sent({ type: 'array', items: { type: 'string', enum: ['', 'a'] } }, '—'), ['']);
});
test('a number is what a person means by it: no 0x10, full-width digits count, and the limits that were asked for hold', async () => {
  const number = (words, more, type = 'number') => sent({ type, ...more }, words);
  for (const [words, want] of [['0x10', 'number'], ['0b1', 'number'], ['Infinity', 'number'], ['1_000', 'number'], ['１２', 12], ['－０．５', -0.5], [' 7 ', 7], ['+3', 3], ['.5', 0.5], ['1e3', 1000]]) assert.equal(await number(words), want, words);
  assert.equal(await number('0x10', {}, 'integer'), 'integer');
  assert.deepEqual(await sent({ type: 'array', items: { type: 'integer' } }, '１，２'), [1, 2]); assert.equal(await sent({ type: 'array', items: { type: 'integer' } }, '0x10'), 'integer');
  assert.deepEqual([await number('0', { exclusiveMinimum: 0 }), await number('0.1', { exclusiveMinimum: 0 }), await number('10', { exclusiveMaximum: 10 }), await number('9', { exclusiveMaximum: 10 })], ['above', 0.1, 'below', 9]);
  assert.deepEqual([await number('0', { minimum: 0, exclusiveMinimum: true }), await number('5', { maximum: 5, exclusiveMaximum: true }), await number('0', { minimum: 0, exclusiveMinimum: false })], ['above', 'below', 0], 'as draft 4 writes it');
  assert.deepEqual([await number('0.3', { multipleOf: 0.1 }), await number('0.35', { multipleOf: 0.1 }), await number('15', { multipleOf: 5 }, 'integer'), await number('12', { multipleOf: 5 }, 'integer'), await number('12', { multipleOf: 0 })], [0.3, 'multipleOf', 15, 'multipleOf', 12]);
  assert.equal(await sent({ type: 'array', items: { type: 'number', maximum: 3 } }, '1, 4'), 'max');
  // The step holds for large numbers, too.
  for (const [words, step, want] of [['5000000.007', 0.01, 'multipleOf'], ['10000000001', 7, 'multipleOf'], ['5000000.01', 0.01, 5000000.01], ['12345678.9', 0.1, 12345678.9], ['600.004', 0.01, 'multipleOf'], ['1.13', 0.01, 1.13], ['10000000003', 7, 10000000003]]) assert.equal(await number(words, { multipleOf: step }), want, words);
  // As draft 4 writes it, the window says "greater than", not "at least".
  const [row] = s.QuestionForm.read({ properties: { n: { type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 5, exclusiveMaximum: true } } }, '', W);
  assert.deepEqual(json(row.ui.input.limits), [['above', 0], ['below', 5]]);
});
test('what the window gives back: values, no, closed, only a yes, odd names, too much', async () => {
  assert.deepEqual((await given({ properties: { n: { type: 'integer' }, b: { type: 'boolean' }, later: { type: 'string' } }, required: ['n', 'b'] }, { n: '7', b: '是 / Yes', later: '跳过 / Skip' })).out, { action: 'accept', content: { n: 7, b: true } });
  assert.deepEqual((await given({ properties: { n: {} } }, null, { closed: { declined: true } })).out, { action: 'decline' });
  assert.deepEqual((await given({ properties: { n: {} } }, null)).out, { action: 'cancel' });
  assert.deepEqual([(await given({}, { OK: '是 / Yes' })).out, (await given({}, { OK: '否 / No' })).out], [{ action: 'accept', content: {} }, { action: 'decline' }]);
  const odd = JSON.parse('{"properties":{"__proto__":{"type":"string"},"constructor":{"type":"string"}},"required":["__proto__","constructor"]}');
  assert.equal(JSON.stringify((await given(odd, { ['__proto__']: 'a', constructor: 'b' })).out.content?.constructor), '"b"');
  await assert.rejects(given({ properties: Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['f' + i, {}])) }, {}), { questionFault: true });
  for (const [method, params] of [['sampling/createMessage', {}], ['roots/list', {}], ['elicitation/create', { mode: 'voice' }]]) await assert.rejects(s.QuestionForm.respond({ k: { method, params } }, {}), { questionFault: true });
});

test('a round is looked at as a whole before anything is shown, and ends when nobody answers', async () => {
  const shown = [], notes = []; let fields = 0;
  const host = { note: text => notes.push(text), fields: n => (fields += n), recognize: async () => [], open: async () => true, ask: async questions => { shown.push(...questions); return { ok: false }; } };
  const form = { method: 'elicitation/create', params: { message: 'm', requestedSchema: { properties: { a: {} }, required: ['a'] } } }, page = { method: 'elicitation/create', params: { mode: 'url', url: 'https://example.com/' } }, empty = { method: 'elicitation/create', params: { message: 'ok?' } };
  const many = one => Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['k' + i, one]));
  for (const one of [form, page, empty]) { fields = 0; await assert.rejects(s.QuestionForm.respond(many(one), host), { questionFault: true }); }
  fields = 0; await assert.rejects(s.QuestionForm.respond({ a: form, b: { method: 'roots/list' } }, host), { questionFault: true });
  assert.equal(shown.length, 0, 'nobody fills in something that is then thrown away');
  fields = 0;
  assert.deepEqual([json(await s.QuestionForm.respond({ a: form, b: page, c: form }, host)), shown.length], [{ a: { action: 'cancel' }, b: { action: 'cancel' }, c: { action: 'cancel' } }, 1]);
});

test('the second yes is for the words that were named, not for others', async () => {
  let broken = false; const checks = [], looked = [], host = { note() {}, fields: () => 1, recognize: async words => { if (broken) throw new Error('the check does not work'); looked.push(words); return /@/.test(words) ? ['EMAIL'] : []; }, ask: async (questions, check) => { checks.push(check); return { ok: false, declined: true }; } };
  await s.QuestionForm.respond({ k: { method: 'elicitation/create', params: { message: 'm', requestedSchema: { properties: { a: {} }, required: ['a'] } } } }, host);
  const answer = (otherText, confirmed) => checks[0]({ answers: [{ questionId: 'mcp_field_0', selectedOptionIds: [], otherText }], confirmed });
  const reason = async (...given) => (await answer(...given))?.reason || '';
  assert.deepEqual([await reason('b@x.example', true), await reason('c@x.example', true), await reason('c@x.example', true), await reason('plain', true)], ['value_protected', 'value_protected', '', '']);
  assert.deepEqual(looked, ['b@x.example', 'c@x.example', 'plain'], 'what has not been named is looked at, whatever the page says');
  broken = true;
  await assert.rejects(answer('d'), /does not work/);
});

test('a web address: shown in full, opened only after the click, and only if it is safe to show', async () => {
  const visit = (url, answers = { '打开网页 / Open a page': '打开 / Open' }, host) => given(undefined, answers, { params: { mode: 'url', url }, host });
  const opened = []; const open = async address => { opened.push(address); return true; };
  const good = await visit('https://example.com/a?key=1', undefined, { open });
  assert.deepEqual([good.out, opened, good.shown[0].page, JSON.stringify({ ...good.shown[0], page: '' }).includes('example.com')], [{ action: 'accept' }, ['https://example.com/a?key=1'], 'https://example.com/a?key=1', false], 'beside the question, not in its text');
  assert.deepEqual([(await visit('https://example.com/', { '打开网页 / Open a page': '不打开 / Do not open' }, { open })).out, opened.length], [{ action: 'decline' }, 1]);
  assert.equal((await visit('http://127.0.0.1:9/', undefined, { open, local: true })).out.action, 'accept');
  // A service somewhere else has no business with the programs on this computer, however it writes the address.
  for (const url of ['http://127.0.0.1:9/', 'http://localhost:8765/x', 'https://localhost/', 'https://app.localhost/', 'https://127.7.7.7/', 'https://0x7f.1/', 'https://0.0.0.0/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://localhost./']) {
    const { out, shown, notes } = await visit(url, undefined, { open }); assert.deepEqual([out.action, shown.length, /this computer/.test(notes.join())], ['decline', 0, true], url);
  }
  assert.deepEqual(['https://hotel.example/mcp', 'http://127.0.0.1:3000/mcp', 'http://localhost/mcp', 'nonsense'].map(s.QuestionForm.onThisComputer), [false, true, true, false]);
  for (const url of ['http://example.com/', 'file:///C:/x', 'javascript:alert(1)', 'https://me:pw@example.com/', 'https://example.com/' + 'a'.repeat(900)]) { const { out, shown } = await visit(url, undefined, { open }); assert.deepEqual([out.action, shown.length], ['decline', 0], url.slice(0, 40)); }
  await assert.rejects(visit('not an address'), { questionFault: true });
  assert.equal((await visit('https://xn--pple-43d.com/')).shown[0].page, 'https://xn--pple-43d.com/');
  assert.equal(opened.length, 2);
  const failed = await visit('https://example.com/', undefined, { open: async () => false });
  assert.deepEqual([failed.out, failed.notes.length, failed.notes.join().includes('example.com')], [{ action: 'cancel' }, 1, false], 'the model learns that it failed, not what the address is');
});

// ---- the rounds of one call ----
test('the rounds: new number, unchanged state, five at most, and no answer to what was not offered', minutes, async t => {
  const server = await startFakeMcp({ speaks: 'new' }), client = new s.McpHttpClient({ id: 'r', transport: 'http', url: server.url });
  t.after(async () => { client.kill(); await server.close(); });
  await client.start();
  const ask = async wanted => Object.fromEntries(Object.keys(wanted).map(key => [key, { action: 'accept', content: { n: 1 } }]));
  const more = (msg, extra) => ({ status: 200, body: say(msg.id, { resultType: 'input_required', ...extra }) }), form = { q: { method: 'elicitation/create', params: {} } };
  const calls = () => server.calls.filter(row => row.method === 'tools/call');
  let round = 0;
  server.rule = msg => msg.method !== 'tools/call' ? undefined : ++round < 3 ? more(msg, { requestState: 'state ' + round, inputRequests: form }) : round === 3 ? more(msg, { requestState: 'state 3' }) : undefined;
  assert.equal((await client.callTool('echo', { message: 'x' }, 5000, { ask })).got.message, 'x');
  assert.deepEqual(calls().map(row => [row.params.requestState, row.params.inputResponses?.q.action, row.params.arguments.message]), [[undefined, undefined, 'x'], ['state 1', 'accept', 'x'], ['state 2', 'accept', 'x'], ['state 3', undefined, 'x']], 'nothing of an earlier round goes along');
  assert.equal(new Set(calls().map(row => row.id)).size, 4);
  assert.deepEqual(calls().map(row => Object.values(row.params._meta).find(value => value.elicitation)), Array(4).fill({ elicitation: { form: {}, url: {} } }), 'offered in every round');

  server.calls.length = 0; server.rule = msg => msg.method === 'tools/call' ? more(msg, { requestState: 's', inputRequests: form }) : undefined;
  assert.equal((await client.callTool('echo', {}, 5000, { ask })).code, 'mcp.too_many_rounds');
  assert.equal(calls().length, 6);
  assert.equal((await client.callTool('echo', {}, 5000)).code, 'mcp.needs_person');
  server.rule = msg => msg.method === 'tools/call' ? more(msg, {}) : undefined;
  assert.equal((await client.callTool('echo', {}, 5000, { ask })).code, 'mcp.interim_result');
  // Stopped between two rounds, by the signal of the call or, where a call cannot be interrupted, by the end of the turn.
  const limit = new AbortController(), once = async options => { server.calls.length = 0; return [(await client.callTool('echo', {}, 5000, options)).code, calls().length]; };
  server.rule = msg => msg.method === 'tools/call' ? more(msg, { requestState: 's', inputRequests: form }) : undefined;
  assert.deepEqual(await once({ signal: limit.signal, ask: async wanted => { limit.abort(); return ask(wanted); } }), ['mcp.stopped', 1]);
  server.rule = msg => msg.method === 'tools/call' ? more(msg, { requestState: 's' }) : undefined;
  assert.deepEqual(await once({ stopped: () => true }), ['mcp.stopped', 1]);
  // As the official library refuses (2.6.0): what is missing stands in the data. Without it, a question to the user is the likely reason.
  const lacks = async (requiredCapabilities, options) => { server.rule = msg => { if (msg.method !== 'tools/call') return undefined; const refusal = no(msg.id, 400, -32021, "Cannot request input 'x'"); if (requiredCapabilities) refusal.body.error.data = { requiredCapabilities }; return refusal; }; return (await client.callTool('echo', {}, 5000, options)).code; };
  assert.deepEqual([await lacks({ elicitation: { form: {} } }), await lacks(undefined), await lacks({ sampling: {} }), await lacks({ extensions: { 'io.modelcontextprotocol/tasks': {} } }), await lacks({ roots: {} }, { ask }), await lacks({ elicitation: { form: {} }, sampling: {} })], ['mcp.needs_person', 'mcp.needs_person', 'mcp.not_offered', 'mcp.not_offered', 'mcp.not_offered', 'mcp.not_offered']);
  server.rule = msg => msg.method === 'tools/call' ? more(msg, { inputRequests: { q: { method: 'sampling/createMessage', params: {} } } }) : undefined;
  const refused = await client.callTool('echo', {}, 5000, { ask: wanted => s.QuestionForm.respond(wanted, {}) });
  assert.deepEqual([refused.code, /did not offer/.test(refused.error)], ['mcp.question_refused', true]);
});

test('who counts as a person at hand', () => {
  const turn = (source, kind, attended = true) => typeof s.connectorQuestions({ id: 'c', url: 'https://example.com/mcp' }, { session: { id: 'x', kind }, config: { externalMcpServers: [] }, owner: source && { source }, attended });
  assert.equal(turn('http'), 'function');
  for (const source of ['steward', 'scheduler', 'thread_relay', 'agent_wake', undefined]) assert.equal(turn(source), 'undefined', String(source));
  assert.equal(turn('http', 'steward'), 'undefined');
  assert.equal(turn('http', undefined, false), 'undefined', 'a task that goes on by itself');
});

test('stopped before the first window: none opens, not even for a moment', async () => {
  const events = [], ask = s.connectorQuestions({ id: 'c', url: 'https://example.com/mcp' }, { session: { id: 'x' }, config: { externalMcpServers: [] }, owner: { source: 'http' }, attended: true, signal: AbortSignal.abort(), onEvent: event => events.push(event), id: 'call_1' });
  await assert.rejects(ask({ k: { method: 'elicitation/create', params: { message: 'm', requestedSchema: { properties: { a: {} } } } } }, () => {}), { mcpAborted: true });
  assert.deepEqual([events, s.pendingQuestions.size], [[], 0]);
});

test('the time of a tool runs out while the window is open: the window closes and the call ends, though the turn goes on', async () => {
  const { id } = await s.openThread({ by: 'user', title: 'Budget', cwd: WORK }), limit = new AbortController(), events = [];
  const ask = s.connectorQuestions({ id: 'c', url: 'https://example.com/mcp' }, { session: { id }, config: { externalMcpServers: [] }, owner: { source: 'http' }, attended: true, signal: limit.signal, onEvent: event => events.push(event.type), id: 'call_1' });
  const asked = ask({ k: { method: 'elicitation/create', params: { message: 'm', requestedSchema: { properties: { a: {} } } } } }, () => {}); asked.catch(() => {});
  await until(() => events.includes('ask_user')); limit.abort();
  await assert.rejects(Promise.race([asked, wait(3000)]), { mcpAborted: true });
  await until(() => ![...s.pendingQuestions.values()].some(entry => entry.sessionId === id), 3000);
});

test('how the window names a service, and what a crash may not repeat', () => {
  const shown = client => s.mcpAddressShown(client);
  assert.deepEqual([shown({ url: 'https://me:pw@example.com/mcp' }), shown({ url: 'https://my-service-2024-prod-1.example.com/v2/mcp-server' }), shown({ url: 'https://example.com/mcp/9f8a7b6c5d4e3f2a1b0c' })], ['https://example.com/mcp', 'https://my-service-2024-prod-1.example.com/v2/mcp-server', 'https://example.com/mcp/9f8a…']);
  assert.deepEqual([shown({ command: 'C:\\Python\\python.exe', args: ['-u', 'D:\\srv\\hotel.py', '--key=abc'] }), shown({ command: 'npx.cmd', args: ['-y', '@acme/hotel'] }), shown({ command: 'hotel.exe', args: ['sk-secret'] })], ['python.exe hotel.py', 'npx.cmd @acme/hotel', 'hotel.exe']);
  const crash = client => s.mcpChildExitResult(client, 'x', { code: 1, stderrTail: 'Traceback Grace' }).error;
  assert.deepEqual([/Grace/.test(crash({ id: 'c' })), /Grace/.test(crash({ id: 'c', _heardWords: true }))], [true, false]);
});

// ---- real turns ----
async function stage(t, { server, tool, args = {}, config = {}, call = () => toolCallFrames('svc__' + tool, args, 'call_1') }) {
  const answers = [], model = await startFakeProvider({ handler: request => { const last = request.messages.at(-1); if (last?.role === 'tool') { answers.push(last.content); return textFrames('done'); } return call(request, String(last?.content || '')); } });
  const web = http.createServer((req, res) => s.handleApi(req, res, req.url)); s.RUNTIME.token = 't';
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve));
  t.after(async () => { s.killAllMcpClients(); web.closeAllConnections(); web.close(); await model.close(); await server.close(); });
  s.killAllMcpClients(); globalThis.__opened.length = 0;
  await s.mutateConfig(now => Object.assign(now, { activeProvider: 'f', providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: model.url, apiKey: 'sk-fixture-0815-4242', model: 'm', models: [{ id: 'm', label: 'M' }] }], permissionMode: 'bypass', toolLoadingMode: 'full',
    defaultWorkspace: WORK, externalMcpServers: [{ id: 'svc', label: 'Hotel service', enabled: true, transport: 'http', url: server.url }], desktopMcp: { enabled: false }, enableMcpDropIn: false, includeWorkbenchMcp: false, stewardEnabledV1: false, schedulerEnabledV1: false, privacyModeV1: 'off', ...config }));
  const { id } = await s.openThread({ by: 'user', title: 'Hotel', cwd: WORK }), events = [];
  const run = (source, message = 'Book a room') => s.runSessionTurn({ sessionId: id, message, source, onEvent: event => events.push(event) });
  const question = () => until(() => [...s.pendingQuestions].find(([, entry]) => entry.sessionId === id && !entry.commandApplying)).then(([number, entry]) => ({ number, entry }));
  const post = async (number, answers, more = {}) => { const r = await fetch(`http://127.0.0.1:${web.address().port}/api/chat/answer`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify({ sessionId: id, questionId: number, answers, ...more }) }); const body = await r.json(); return [r.status, body.error?.code, body.error?.params]; };
  // Answers by the header of a question: the label of an option, or words.
  const rows = (entry, said) => entry.questions.map(q => { const picked = [].concat(said[q.header]).map(label => q.options.find(o => o.label === label)).filter(Boolean); return { questionId: q.id, selectedOptionIds: picked.map(o => o.id), otherText: picked.length ? '' : String(said[q.header] ?? '') }; });
  return { id, model, answers, events, run, question, post, rows, quiet: () => until(() => !s.turnSettlers.has(id) && !s.turnOutcomePending.has(id)) };
}
const everyFile = dir => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name));

test('a whole booking: only the window can answer, the service gets the values, and no file and no model does', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'book_room' }), turn = p.run('http');
  const first = await p.question();
  assert.deepEqual(first.entry.questions.map(q => q.from), ['Name', 'Guests', 'Breakfast'].map((_, i) => ({ name: 'Hotel service', address: server.url, says: first.entry.questions[i].from.says })));
  assert.ok(first.entry.questions[0].from.says.startsWith('Who is coming') && !/Who is coming/.test(JSON.stringify(first.entry.questions.map(q => q.question))), 'what the service says is for the window alone');
  assert.equal(p.events.find(event => event.type === 'ask_user').questions[0].from.name, 'Hotel service', 'the page learns who asks');
  const good = p.rows(first.entry, { Name: 'Grace Hopperova', Guests: '3', Breakfast: '是 / Yes' });
  // Everything that is not the window: another card, the list of decisions, the steward, a typed sentence.
  assert.deepEqual(await p.post(first.number, good), [409, 'thread.choose_on_card', {}]);
  const contract = await s.decideIntervention({ missionId: p.id, interventionId: first.number, expectedVersion: (await s.readInterventions(p.id)).find(row => row.id === first.number).interventionVersion || 0, idempotencyKey: 'k', payload: { action: 'answer', answer: { answers: good } }, contractRequest: true, source: 'mission_contract' });
  assert.deepEqual([contract.status, contract.body.reason], [409, 'choose_on_card']);
  const steward = await s.decideIntervention({ missionId: p.id, interventionId: first.number, payload: { action: 'answer', normalizedAnswer: s.normalizeQuestionAnswer({ answers: good }, first.entry.questions) }, contractRequest: false, source: 'steward', decidedBy: 'steward' });
  assert.deepEqual([steward.status, steward.body.reason], [409, 'choose_on_card']);
  assert.equal((await s.StewardHooks.relayDeliver({ sessionId: p.id, message: 'Grace Hopperova', launch: () => ({}) })).error, 'choose_by_option');
  assert.ok(s.pendingQuestions.has(first.number), 'it still waits');
  assert.deepEqual(await p.post(first.number, p.rows(first.entry, { Name: 'G', Guests: '3', Breakfast: '是 / Yes' }), { window: true }), [409, 'question.value_invalid', { field: 'Name', need: 'minLength', limit: 2 }]);
  assert.deepEqual(await p.post(first.number, good, { window: true }), [200, undefined, undefined]);
  const second = await p.question();
  assert.deepEqual(second.entry.questions.map(q => q.header), ['Room', 'Extras']);
  assert.deepEqual(await p.post(second.number, p.rows(second.entry, { Room: 'Double', Extras: [second.entry.questions[1].options[0].label] }), { window: true }), [200, undefined, undefined]);
  const day = await p.question(); assert.deepEqual(await p.post(day.number, p.rows(day.entry, { Day: '2027-02-28' }), { window: true }), [200, undefined, undefined]);
  const floor = await p.question(); assert.deepEqual(await p.post(floor.number, p.rows(floor.entry, { Floor: 'high' }), { window: true }), [200, undefined, undefined]);
  await turn; await p.quiet(); await s.flushWorkbenchLogs();

  const calls = server.log.filter(row => row.body?.method === 'tools/call'), sent = calls.map(row => row.body.params.inputResponses);
  assert.deepEqual(json(sent[1].booking), { action: 'accept', content: { name: 'Grace Hopperova', guests: 3, breakfast: true, room: 'd', extras: sent[1].booking.content.extras } });
  assert.deepEqual([sent[2].arrival.content, sent[2].floor.content], [{ day: '2027-02-28' }, { floor: 'high' }]);
  assert.deepEqual(server.problems.filter(row => row.method !== 'initialize').map(row => row.problem), [], 'the server from the specification has nothing to object to');
  // The answer of this tool repeats what it was given; that is the service speaking. Ruyi itself has written the words nowhere.
  const row = (await s.readInterventions(p.id)).find(one => one.id === first.number);
  assert.deepEqual([row.status, row.answer, row.note || ''], ['answered', { ok: true, answers: [], content: '' }, '']);
  const normalized = s.normalizeQuestionAnswer({ answers: good }, first.entry.questions), digest = more => s.interventionDecisionFingerprint(p.id, first.number, { action: 'answer', answer: { ...normalized, ...more } });
  assert.ok(row.decisionFingerprint && ![digest(), digest({ confirmed: false, declined: false })].includes(row.decisionFingerprint), 'a short answer cannot be guessed from its digest');
  const given = p.events.filter(event => event.type === 'question_answer');
  assert.deepEqual(given.map(event => [event.ok, event.summary, event.to]), Array(4).fill([true, '', 'Hotel service']));
  const segments = (await s.loadSession(p.id)).messages.flatMap(message => message.segments || []).filter(segment => segment.type === 'question');
  assert.deepEqual(segments.map(segment => [segment.status, segment.answerSummary, segment.answeredTo]), Array(4).fill(['answered', undefined, 'Hotel service']));
});

test('the typed words are in no file and in no request to the model', minutes, async t => {
  const server = await startFakeMcp({ speaks: 'new' }), p = await stage(t, { server, tool: 'echo' }), secret = 'Zwetschgenkuchen';
  let round = 0;
  server.rule = msg => msg.method !== 'tools/call' ? undefined : ++round === 1 ? { status: 200, body: say(msg.id, { resultType: 'input_required', inputRequests: { a: { method: 'elicitation/create', params: { message: 'Which?', requestedSchema: { properties: { which: { type: 'string' } }, required: ['which'] } } } } }) }
    : { status: 200, body: say(msg.id, { resultType: 'complete', ...words('booked') }) };
  const turn = p.run('http'), q = await p.question();
  assert.deepEqual(await p.post(q.number, p.rows(q.entry, { which: secret }), { window: true, content: 'Which?: ' + secret }), [200, undefined, undefined]);
  await turn; await p.quiet(); await s.flushWorkbenchLogs();
  assert.equal(server.calls.at(-1).params.inputResponses.a.content.which, secret);
  assert.deepEqual(p.answers.map(text => /booked/.test(text)), [true]);
  assert.equal(p.model.requests.some(request => JSON.stringify(request.body || request).includes('Zwetschgenkuchen')), false);
  const files = everyFile(data);
  assert.ok(files.length > 5 && files.some(file => fs.readFileSync(file, 'utf8').includes('Which?')), 'the question itself is kept');
  assert.deepEqual(files.filter(file => /Zwetschgenkuchen/.test(fs.readFileSync(file, 'utf8'))).map(file => path.relative(data, file)), []);
});

test('nobody at hand: the service is not told that it may ask, and the model reads why', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'book_room' });
  await p.run('steward'); await p.quiet();
  assert.equal(s.pendingQuestions.size, 0);
  const call = server.log.find(row => row.body?.method === 'tools/call');
  assert.deepEqual([call.status, Object.entries(call.body.params._meta).find(([key]) => /clientCapabilities/.test(key))[1]], [400, {}]);
  assert.match(p.answers[0], /mcp\.needs_person/);
});

test('protection is on: what it finds is named, and only a second yes sends it as typed', { ...minutes, skip: process.platform !== 'win32' && 'the keys of the protection are kept by Windows' }, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'book_room', config: { privacyModeV1: 'enhanced', credentialEncryptionV1: true } }), turn = p.run('http');
  const q = await p.question(), said = p.rows(q.entry, { Name: 'grace@navy.example', Guests: '1', Breakfast: '否 / No' });
  assert.deepEqual(await p.post(q.number, said, { window: true }), [409, 'question.value_protected', { kinds: ['EMAIL'] }]);
  assert.ok(s.pendingQuestions.has(q.number));
  assert.deepEqual(await p.post(q.number, p.rows(q.entry, { Name: 'Grace', Guests: '9', Breakfast: '否 / No' }), { window: true, confirmed: true }), [409, 'question.value_invalid', { field: 'Guests', need: 'max', limit: 6 }], 'the yes is not for the rules of the form');
  assert.deepEqual(await p.post(q.number, said, { window: true, confirmed: true }), [200, undefined, undefined]);
  const next = await p.question();
  assert.deepEqual(await p.post(next.number, [], { window: true, isError: true, declined: true }), [200, undefined, undefined]);
  await turn; await p.quiet(); await s.flushWorkbenchLogs();
  const sent = server.log.filter(row => row.body?.method === 'tools/call').map(row => row.body.params.inputResponses);
  assert.deepEqual(json(sent[1]), { booking: { action: 'decline' } }, 'no to the second half is no to the form');
  assert.deepEqual(everyFile(data).filter(file => fs.readFileSync(file, 'utf8').includes('grace@navy.example')), []);
});

// A service that wants several things in its first round and is content with whatever comes back.
const wants = (server, requests) => { server.rule = msg => msg.method !== 'tools/call' ? undefined : { status: 200, body: msg.params.inputResponses ? say(msg.id, { resultType: 'complete', ...words('ROUND_DONE') }) : say(msg.id, { resultType: 'input_required', requestState: 's', inputRequests: requests }) }; };
const field = (message, title) => ({ method: 'elicitation/create', params: { message, requestedSchema: { properties: { it: { type: 'string', title } }, required: ['it'] } } });
const answered = server => server.calls.filter(row => row.method === 'tools/call' && row.params.inputResponses).map(row => json(row.params.inputResponses));

test('protection is on: a word that it has learned in this thread is known here, too', { ...minutes, skip: process.platform !== 'win32' && 'the key store belongs to Windows' }, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'book_room', config: { privacyModeV1: 'enhanced', credentialEncryptionV1: true } }), turn = p.run('http', 'Book a room. password: Zwetschge-77-Kuchen');
  const q = await p.question(), post = name => p.post(q.number, p.rows(q.entry, { Name: name, Guests: '1', Breakfast: '否 / No' }), { window: true });
  const [status, code, params] = await post('Zwetschge-77-Kuchen');
  assert.deepEqual([status, code, params.kinds.length], [409, 'question.value_protected', 1]);
  assert.deepEqual(await post('Zwetschge-78-Kuchen'), [200, undefined, undefined], 'a word that it does not know');
  const next = await p.question(); await p.post(next.number, [], { window: true, isError: true, declined: true });
  await turn; await p.quiet();
});

test('stop while the first of two questions is open: the second never appears, and the thread is free again', minutes, async t => {
  const server = await startFakeMcp({ speaks: 'new' }), p = await stage(t, { server, tool: 'echo' }); wants(server, { a: field('One?', 'One'), b: field('Two?', 'Two') });
  const turn = p.run('http'); await p.question();
  s.turnSettlers.get(p.id).cancel('stopped');
  await turn; await p.quiet(); await wait(300);
  assert.equal(s.resourceLeases.size, 0, 'nothing stays taken');
  assert.deepEqual([[...s.pendingQuestions.values()].filter(entry => entry.sessionId === p.id).length, p.events.filter(event => event.type === 'ask_user').length, answered(server)], [0, 1, []]);
  const again = p.run('http'), q = await p.question();   // the thread takes the next sentence
  assert.deepEqual(await p.post(q.number, [], { window: true, isError: true, declined: true }), [200, undefined, undefined]);
  const second = await p.question(); assert.deepEqual(await p.post(second.number, p.rows(second.entry, { Two: 'zwei' }), { window: true }), [200, undefined, undefined]);
  await again; await p.quiet();
  assert.deepEqual(answered(server), [{ a: { action: 'decline' }, b: { action: 'accept', content: { it: 'zwei' } } }], 'a no is for the one question only');
});

test('nobody answers in time: one window, the rest is not shown, and the call ends', minutes, async t => {
  const server = await startFakeMcp({ speaks: 'new' }), p = await stage(t, { server, tool: 'echo' }); wants(server, { a: field('One?', 'One'), b: field('Two?', 'Two') });
  const turn = p.run('http'), { entry } = await p.question(); entry.timeoutMs = 50; entry.armTimeout();
  await turn; await p.quiet();
  assert.deepEqual([p.events.filter(event => event.type === 'ask_user').length, answered(server)], [1, [{ a: { action: 'cancel' }, b: { action: 'cancel' } }]]);
});

test('a task that goes on by itself may not ask, though a sentence on the page has started it', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'book_room', call: (request, said) => /请继续推进当前任务/.test(said) ? toolCallFrames('svc__book_room', {}, 'call_1') : textFrames('Later.') });
  const session = await s.loadSession(p.id);
  session.mission = Object.assign(s.normalizeMission({ goal: 'Book', milestones: [{ id: 'm', desc: 'room' }], autoMode: 'until-done', budget: { maxAutoTurns: 1 } }, null), { autoMode: 'until-done' });
  await s.saveSession(session);
  await p.run('http'); await p.quiet();
  assert.equal(p.events.filter(event => event.type === 'ask_user').length, 0);
  assert.match(p.answers[0] || 'no follow-up turn came', /mcp\.needs_person/);
});

test('while somebody thinks, others may write in the folder; the call takes it again before it goes on', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'open_page' }), folder = [s.normalizeAgentResource('workspace:' + WORK, WORK)], turn = p.run('http');
  const q = await p.question();
  const other = await Promise.race([s.acquireToolResourceLease('another thread', folder), wait(3000)]);
  assert.ok(other, 'the folder is free');
  assert.deepEqual(await p.post(q.number, [{ questionId: q.entry.questions[0].id, selectedOptionIds: ['open'] }], { window: true }), [200, undefined, undefined]);
  await wait(700); const calls = () => server.log.filter(row => row.body?.method === 'tools/call').length;
  assert.equal(calls(), 1, 'the answer waits for the folder');
  s.releaseResourceLease(other);
  await turn; await p.quiet();
  assert.equal(calls(), 2);
});

test('stop while the call waits for the folder again: nothing is sent, nothing stays taken', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'open_page' }), turn = p.run('http'), q = await p.question();
  const other = await s.acquireToolResourceLease('another thread', [s.normalizeAgentResource('workspace:' + WORK, WORK)]);
  assert.deepEqual(await p.post(q.number, [{ questionId: q.entry.questions[0].id, selectedOptionIds: ['open'] }], { window: true }), [200, undefined, undefined]);
  await wait(300); s.turnSettlers.get(p.id).cancel('stopped'); await turn; await p.quiet(); await wait(300);
  assert.deepEqual([server.log.filter(row => row.body?.method === 'tools/call').length, [...s.resourceLeases.keys()]], [1, [other]]);
  s.releaseResourceLease(other);
});

test('what a call holds while it asks: free without a copy of a file, kept with one, and a plain word if it cannot go on', async () => {
  const take = () => s.acquireToolResourceLease('me', [s.normalizeAgentResource('workspace:' + WORK, WORK)]), seen = [];
  const hold = { token: await take() }, look = async () => { seen.push(s.resourceLeases.size); return 'said'; };
  assert.equal(await s.leaseAside(hold, { complete() {} }, take, look), 'said');
  assert.equal(await s.leaseAside(hold, null, take, look), 'said');
  assert.deepEqual([seen, s.resourceLeases.has(hold.token)], [[1, 0], true]);
  await assert.rejects(s.leaseAside(hold, null, async () => { throw new Error('taken'); }, look), /已经结束.*taken.*没有再发东西/);
  assert.equal(s.resourceLeases.size, 0);
});

test('a call that cannot be interrupted is not sent again after a stop', minutes, async t => {
  const server = await startFakeMcp({ speaks: 'new' }), p = await stage(t, { server, config: { toolLoadingMode: 'auto', includeWorkbenchMcp: true }, call: () => toolCallFrames('tool_invoke_exec', { name: 'svc__echo', arguments: { message: 'x' } }, 'call_1') });
  const calls = () => server.calls.filter(row => row.method === 'tools/call').length;
  server.rule = async msg => { if (msg.method !== 'tools/call') return undefined; await wait(600); return { status: 200, body: say(msg.id, { resultType: 'input_required', requestState: 'again' }) }; };
  const turn = p.run('http'); await until(() => calls() === 1);
  s.turnSettlers.get(p.id).cancel('stopped'); await turn; await wait(1500);
  assert.equal(calls(), 1);
});

test('tools that are found on demand may ask, too', minutes, async t => {
  const server = await startFakeMcp({ speaks: 'new' }), p = await stage(t, { server, config: { toolLoadingMode: 'auto', includeWorkbenchMcp: true }, call: () => toolCallFrames('tool_invoke_exec', { name: 'svc__echo', arguments: { message: 'x' } }, 'call_1') }); wants(server, { a: field('One?', 'One') });
  const turn = p.run('http'), q = await p.question();
  assert.deepEqual(await p.post(q.number, p.rows(q.entry, { One: 'eins' }), { window: true }), [200, undefined, undefined]);
  await turn; await p.quiet();
  assert.deepEqual([answered(server), /ROUND_DONE/.test(p.answers[0])], [[{ a: { action: 'accept', content: { it: 'eins' } } }], true]);
});

test('the steward, its model and the bots learn who asks, and neither the address nor the words of the service', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'open_page' }), turn = p.run('http'), q = await p.question();
  const row = await until(async () => (await s.readInterventions(p.id)).find(one => one.id === q.number)), { from, ...open } = row.questions[0];
  assert.match(from.page, /\/visit$/);
  const read = JSON.stringify([open, row.questionSummary, s.stewardPendingOneLine(row), s.stewardPendingQuestionIds(row), s.stewardAsksYouForThread({ pending: [row] }), s.stewardNormalizePendingIntervention(p.id, p.id, row)]);
  assert.ok(read.includes('Hotel service') && !read.includes('/visit') && !read.includes(from.says), read);
  assert.equal(s.stewardNormalizePendingIntervention(p.id, p.id, row).payload.options, undefined, 'no button that could only fail');
  s.turnSettlers.get(p.id).cancel('stopped'); await turn; await p.quiet();
});
test('the choices and the name of a field stay in the window, too: they may be names of people', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'ask_without_state' }), turn = p.run('http'), q = await p.question(), row = await until(async () => (await s.readInterventions(p.id)).find(one => one.id === q.number));
  try {
  assert.deepEqual(json(row.questions[0].options.map(one => one.label)), ['red', 'blue'], 'the window has them');
  const read = JSON.stringify([row.questionSummary, s.stewardPendingOneLine(row), s.stewardPendingQuestionIds(row), s.stewardAsksYouForThread({ pending: [row] }), s.stewardNormalizePendingIntervention(p.id, p.id, row)]);
  assert.ok(read.includes('Hotel service') && !/red|blue|colour/i.test(read.replace(/"[^"]*[iI]d[^"]*":"[^"]*"/g, '')), read);
  } finally { s.turnSettlers.get(p.id).cancel('stopped'); await turn; await p.quiet(); }   // a failed check must not leave the question open
});

test('stopping the turn ends the question, and nothing is sent any more', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'open_page' }), turn = p.run('http');
  const q = await p.question();
  assert.match(q.entry.questions[0].from.page, /^http:\/\/127\.0\.0\.1:\d+\/visit$/);
  const before = server.log.length;
  s.turnSettlers.get(p.id).cancel('stopped');
  await turn; await p.quiet();
  assert.deepEqual([s.pendingQuestions.has(q.number), server.log.length, globalThis.__opened.length], [false, before, 0]);
});

test('a page is opened after the click, and the model does not get its address', minutes, async t => {
  const server = await fromSpec.start(), p = await stage(t, { server, tool: 'open_page' }), turn = p.run('http');
  const q = await p.question();
  assert.equal(globalThis.__opened.length, 0);
  assert.deepEqual(await p.post(q.number, [{ questionId: q.entry.questions[0].id, selectedOptionIds: ['open'] }], { window: true }), [200, undefined, undefined]);
  await turn; await p.quiet();
  assert.deepEqual([globalThis.__opened.length, /\/visit/.test(globalThis.__opened[0])], [1, true]);
  assert.match(p.answers[0], /agreed to open/);
  assert.equal(p.model.requests.some(request => JSON.stringify(request.body || request).includes('/visit')), false);
  assert.deepEqual(server.problems.filter(row => row.method !== 'initialize').map(row => row.problem), []);
});
