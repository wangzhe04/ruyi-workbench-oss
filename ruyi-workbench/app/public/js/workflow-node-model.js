'use strict';
// The model of one step in the workflow editor (js/agent-workflows.js): what it is called, with its service; what holds when none is chosen; and the
// field for it. The engine and the role of the step have fields of their own, which this one listens to.
import { state } from './state.js';
import { t } from './i18n.js';
import { chatProviders, el } from './util.js';
import { agentCliMeta } from './agent-cli-registry.js';
import { fillServiceModels, modelName, readServiceModel } from './model-catalog.js';

function engineModelOptions(eng){
  if(eng==='claude'){ const out=[],seen=new Set(); for(const raw of (state.config.extraModels||[])){ const parts=String(raw).split('|'); const v=(parts[0]||'').trim(); if(v&&!seen.has(v)){ seen.add(v); out.push({value:v,label:(parts[1]||'').trim()||v}); } } for(const id of (state.config.knownModels||[])){ const v=String(id||'').trim(); if(v&&!seen.has(v)){ seen.add(v); out.push({value:v,label:v}); } } for(const m of ((state.status&&state.status.models)||[])){ const v=String(m.id||'').trim(); if(v&&!seen.has(v)){ seen.add(v); out.push({value:v,label:m.label||v}); } } return out; }
  return [];
}
export function workflowModelName(choice) {
  if (!choice.model) return { text: '', full: '' };
  if (choice.engine === 'claude') return modelName(chatProviders(state.config), { model: choice.model, agentCliLabel: agentCliMeta('claude').label });
  if (choice.providerId) return modelName(chatProviders(state.config), choice);
  const text = t('modelMenu.followsService', { model: choice.model });
  return { text, full: text };
}

// -> { select, custom, hint, inherited, choice() }. inherited: the model of an old template whose step names neither engine nor service; it is kept.
export function nodeModelField({ node, engine, role, roleById, activeProvider }) {
  function roleModelFor(roleId,eng) {
    const role = roleById(roleId), model = role?.models?.[eng];
    return model && model !== 'inherit' ? workflowModelName({ engine: eng, model, providerId: role.providerId }).text : '';
  }
  function globalModelFor(eng) {
    if (eng !== 'openai') return state.config.model || '';
    const provider = chatProviders(state.config).find(p => p.id === state.config.subagentPreferredProvider) || activeProvider();
    return workflowModelName({ providerId: provider?.id, model: state.config.subagentPreferredModel || provider?.subagentModel || provider?.model }).text;
  }
  const inherited = !node.engine && !node.providerId ? node.model || '' : '';
  const model=document.createElement('select');
  const custom=document.createElement('input'); custom.className='wf-model-custom'; custom.placeholder=t('workflow.canvas.customModelPlaceholder'); custom.style.display='none';
  const hint=el('div','wf-model-hint');
  function currentModelChoice() {
    if (model.value === '__custom') return { model: custom.value.trim() };
    return engine.value === 'openai' ? readServiceModel(model.value) : { model: model.value };
  }
  function updateModelHint() {
    const eng = engine.value;
    if (!eng) {
      hint.textContent = inherited ? workflowModelName({ model: inherited }).text : t('workflow.canvas.engineAutoHint');
      return;
    }
    const chosen = currentModelChoice();
    if (chosen.model) {
      hint.textContent = t('workflow.canvas.currentEffect.node') + workflowModelName({ ...chosen, engine: eng }).text;
      return;
    }
    const rm = roleModelFor(role.value, eng);
    if (rm) { hint.textContent = t('workflow.canvas.currentEffect.role') + rm; return; }
    const g = globalModelFor(eng);
    hint.textContent = g ? t('workflow.canvas.currentEffect.global') + g : t('workflow.canvas.currentEffect.engine');
  }
  function rebuildModelOptions(resetForeign) {
    const eng = engine.value, saved = resetForeign ? {} : node;
    model.textContent = ''; custom.value = '';
    if (eng === 'openai') {
      fillServiceModels(model, chatProviders(state.config), saved, t('workflow.canvas.inherit'), t);
    } else {
      const inh=document.createElement('option'); inh.value=''; inh.textContent=t('workflow.canvas.inherit'); model.appendChild(inh);
      for (const m of engineModelOptions(eng)) {
        const o = document.createElement('option'); o.value = m.value; o.textContent = m.label; model.appendChild(o);
      }
    }
    const cus=document.createElement('option'); cus.value='__custom'; cus.textContent=t('common.custom'); model.appendChild(cus);
    model.disabled = false;
    if (!eng) { model.value=''; model.disabled=true; }
    else if (eng === 'claude') {
      const cur = saved.model || '';
      if ([...model.options].some(o => o.value === cur)) model.value = cur;
      else { model.value = '__custom'; custom.value = cur; }
    }
    custom.style.display = model.value === '__custom' ? '' : 'none';
    updateModelHint();
  }
  model.onchange=()=>{ custom.style.display = model.value==='__custom' ? '' : 'none'; if(model.value==='__custom') custom.focus(); updateModelHint(); };
  custom.oninput=updateModelHint;
  engine.onchange=()=>{ rebuildModelOptions(true); };   // 对抗轮 P3: 换引擎时旧引擎模型重置为继承,不再结转为"自定义"(跨引擎必非法)
  role.onchange=updateModelHint;
  rebuildModelOptions();
  return { select: model, custom, hint, inherited, choice: currentModelChoice };
}
