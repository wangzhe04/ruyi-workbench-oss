'use strict';
// This file runs as a local, one-shot helper in Preview40/files/. It never
// accepts an HTTP request, an arbitrary server address, or a key on argv.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');

function importsFrom(raw, join) {
  const keep = [], ids = new Set();
  // Protected slots belong to the source installation. A copied reference or
  // a masked value from the Settings page cannot authorize the preview.
  const refs = [...(raw.credentialRefsV1?.slots || []), ...(raw.credentialWithheldRefsV1 || [])];
  if (refs.some(r => /^\/(?:providers|providerConnections)\//.test(r?.pointer))) throw new Error('protected');
  const nonChat = model => Array.isArray(model?.caps) && model.caps.some(c => c === 'asr' || c === 'asr-stream' || c === 'embedding');
  for (const row of join({providers: raw.providers, providerConnections: raw.providerConnections})) {
    if (!row || row.type !== 'openai-compat' || row.enabled === false || !row.id || ids.has(row.id)
        || row.id === 'claude-cli' || row.id.startsWith('toolbox-') || !row.baseUrl) continue;
    if (row.apiStyle && !['chat', 'responses', 'anthropic'].includes(row.apiStyle)) continue;
    const models = Array.isArray(row.models) ? row.models : [];
    if (models.length && models.every(nonChat)) continue;
    const selected = models.find(m => m?.id === row.model);
    const model = row.model && !nonChat(selected) ? row.model : models.find(m => m?.id && !nonChat(m))?.id;
    if (!model) continue;
    if (JSON.stringify([row.apiKey, row.baseUrl, row.extraHeaders, row.extraBaseUrls, row.connection]).includes('••••')) throw new Error('protected');
    // User-authored prompts, tool settings, project paths and any new unknown
    // provider fields are intentionally outside this import.
    const fields = ['id', 'type', 'label', 'baseUrl', 'extraBaseUrls', 'apiKey', 'extraHeaders', 'connection', 'apiStyle',
      'models', 'model', 'anthropicAuth', 'anthropicThinking', 'anthropicFallbacks', 'contextWindow', 'reasoning', 'reasoningEffort',
      'serverWebSearch', 'temperature', 'vision', 'subagentModel', 'hiddenModels', 'pricing'];
    keep.push({ ...Object.fromEntries(fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]])), model });
    ids.add(row.id);
  }
  if (!keep.length) return null;
  if (keep.length > 20) throw new Error('limit');
  const isKnown = id => typeof id === 'string' && ids.has(id);
  const first = keep[0], active = isKnown(raw.activeProvider) ? raw.activeProvider : first.id;
  const steward = isKnown(raw.stewardProviderId) ? raw.stewardProviderId : (keep.find(p=>p.apiStyle==='responses')?.id || active);
  const choice = s => {
    if (!isKnown(s?.providerId)) return null;
    const model = typeof s.model === 'string' ? s.model.trim() : '';
    const service = keep.find(p=>p.id === s.providerId);
    if (model && Array.isArray(service.models) && nonChat(service.models.find(m=>m?.id === model))) return null;
    return { providerId:s.providerId, model };
  };
  const patch = {requireEmptyProviders:true, providers:keep, activeProvider:active, stewardEnabledV1:true,
    stewardProviderId:steward, stewardModel:raw.stewardProviderId === steward ? choice({ providerId:steward, model:raw.stewardModel })?.model || '' : ''};
  const tiers = {};
  for (const tier of ['strong','fast']) {
    const entry = choice(raw.stewardThreadModels?.[tier]);
    if (entry) tiers[tier] = entry;
  }
  if (Object.keys(tiers).length) patch.stewardThreadModels = tiers;
  if (Array.isArray(raw.stewardFallbacksV1)) {
    const selected = raw.stewardFallbacksV1.slice(0,8).map(choice).filter(Boolean);
    if (selected.length) patch.stewardFallbacksV1 = selected;
  }
  return patch;
}
function readJson(file) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 16777216) throw new Error('source');
  return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}
const canonical = file => fs.realpathSync.native(file).replaceAll('\\','/').toLowerCase();
async function main(args) {
  const apply = args[0] === '--apply';
  if ((!apply && args[0] !== '--check') || args.length > 2) throw new Error('usage');
  const data=path.join(__dirname,'data'), app=path.join(__dirname,'workbench','app');
  if (!fs.existsSync(path.join(app,'server.js')) || !fs.existsSync(path.join(data,'runtime.json'))) throw new Error('preview');
  const source=path.resolve(args[1] || path.join(os.homedir(),'.ruyi-workbench','config.json'));
  if (source.startsWith('\\\\') || !/\.json(?:\.prev)?$/i.test(source) || !fs.existsSync(source) || canonical(source).startsWith(canonical(data)+'/')) throw new Error('source');
  const raw=readJson(source);
  if (!raw || typeof raw!=='object' || Array.isArray(raw) || !Number.isInteger(raw.configSchema) && !Array.isArray(raw.providers)) throw new Error('source');
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = data;
  const profile=path.resolve(__dirname,'../profile');
  Object.assign(process.env,{HOME:profile,USERPROFILE:profile,APPDATA:path.join(profile,'AppData','Roaming'),LOCALAPPDATA:path.join(profile,'AppData','Local'),
    RUYI_TOOLBOX_HOME:path.join(__dirname,'toolbox'),CLAUDE_CONFIG_DIR:path.join(profile,'.claude'),CODEX_HOME:path.join(profile,'.codex')});
  const {providerConnectionTestHooks:{ProviderConnection}}=require(path.join(app,'server.js'));
  const patch=importsFrom(raw,ProviderConnection.join);
  if (!patch) { console.log('没有找到对话服务商。语音、向量模型和工具箱组件已跳过。未写入任何设置。');return; }
  const count=style=>patch.providers.filter(p=>(p.apiStyle || 'chat')===style).length;
  console.log('找到 '+patch.providers.length+' 个对话服务商（Responses '+count('responses')+'、Messages '+count('anthropic')+'、Chat '+count('chat')+'）。');
  const rt=readJson(path.join(data,'runtime.json'));
  if (rt.port!==18440 || !rt.token) throw new Error('preview');
  const base='http://127.0.0.1:18440';
  const request=async (route,method='GET',payload)=>{
    const res=await fetch(base+route,{method,redirect:'error',signal:AbortSignal.timeout(10000),
      headers:route==='/api/bootstrap'?{}:{'x-wcw-token':rt.token,'content-type':'application/json'},
      body:payload===undefined?undefined:JSON.stringify(payload)});
    if(res.status===409)throw new Error('exists');
    if(!res.ok)throw new Error('refused');
    return res.json();
  };
  if((await request('/api/bootstrap','POST')).token!==rt.token)throw new Error('preview');
  const view=await request('/api/status');
  if(view.previewChannel!=='4.0' || !view.dataRoot || canonical(view.dataRoot)!==canonical(data) || !Array.isArray(view.config?.providers))throw new Error('preview');
  // Speech components put themselves into the same list (04f, toolbox-...). They are no service of the user's, and
  // a saved list keeps them (06k) while there is room for them: a list ends after 20 (01-config). The server's own check counts them, so it is asked only for a list without any.
  if(view.config.providers.some(p=>!String(p?.id || '').startsWith('toolbox-')))throw new Error('exists');
  if(patch.providers.length+view.config.providers.length>20)throw new Error('limit');
  if(view.config.providers.length)delete patch.requireEmptyProviders;
  if(!apply){console.log('检查完成。没有写入设置，也没有调用模型。');return;}
  await request('/api/config','POST',patch);
  const saved=(await request('/api/status')).config;
  if(!patch.providers.every(p=>saved.providers.some(q=>q.id===p.id && q.model===p.model))
      || saved.stewardProviderId!==patch.stewardProviderId || !saved.stewardEnabledV1)throw new Error('verify');
  console.log('已将对话连接和模型分工导入本机预览。请刷新预览页，在设置中核对服务商和管家首选。正式版保持原样。');
}
if (require.main===module) main(process.argv.slice(2)).catch(e=>{
  const notes={
    preview:'请先启动 4.0 预览版，再运行此程序。',
    protected:'此文件含受保护的凭据引用或显示用的掩码，无法单独复用。请在预览版「设置 → 服务商」配置对话连接。未写入设置。',
    exists:'预览版已有服务商，未覆盖。请在预览版设置中管理已有连接。',
    source:'找不到可读取的如意配置。请把正式版的 config.json 文件拖到启动脚本上。',
    limit:'服务商（加上语音组件）超过 20 家，已停止，避免丢失配置。',
    verify:'未能核对保存结果，请到预览版检查服务商和管家模型。',
    usage:'参数为 --check 或 --apply，后面可选填本机如意 config.json 的路径。',
  };
  console.error(Object.hasOwn(notes,e.message)?notes[e.message]:'未能完成导入，请核对预览版是否正在运行，并检查来源配置。');process.exitCode=1;
});
module.exports={importsFrom};
