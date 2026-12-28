'use strict';
require('./lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');

const t = createRunner('PROVIDER MODEL SWITCH');
const claude = 'vendor/Claude-sonnet-4-6',
  gpt = 'responses-fixture',
  chatModel = 'chat-fixture';
const missing = 'Claude-unconfigured',
  thought = 'ANTHROPIC_PRIVATE_THOUGHT_713',
  signature = 'PRIVATE_SIGNATURE_713';
const fixtureApiKey = (providerId) => 'fixture-' + providerId;
const visible = 'The old Messages tool returned fixture evidence.';
const wireError = {
  status: 400,
  json: { error: { message: 'A foreign provider reasoning field cannot be replayed here.' } },
};

async function waitFor(read, label) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await delay(60);
  }
  throw Error('timed out: ' + label);
}
async function main() {
  let fx, messages, responses, chat;
  const responseBodies = [];
  try {
    messages = await startFakeAnthropic({
      handler: (req) => {
        const body = JSON.stringify(req.messages);
        if (!req.stream) return messageEvents({ text: 'Fixture summary' });
        if (body.includes('RETURN_TO_MESSAGES')) return messageEvents({ text: 'Returned to Messages' });
        if (body.includes('tool_result')) return messageEvents({ text: visible });
        return messageEvents({
          thinking: thought,
          signature,
          text: 'Reading the fixture.',
          toolUses: [{ id: 'toolu_switch', name: 'file_read', input: { path: path.join(fx.work, 'switch.txt') } }],
        });
      },
    });
    chat = await startFakeProvider({
      handler: (req) => {
        if (JSON.stringify(req.body).includes(thought) || JSON.stringify(req.body).includes(signature))
          return wireError;
        return textFrames('Chat follow-up received');
      },
    });
    responses = await startFakeProvider({
      fallback: async (req, res) => {
        if (req.url !== '/responses' || req.method !== 'POST') {
          res.writeHead(404);
          res.end();
          return;
        }
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        responseBodies.push({ body, authorization: req.headers.authorization });
        if (raw.includes(thought) || raw.includes(signature)) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify(wireError.json));
          return;
        }
        if (!body.stream) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ status: 'completed', output_text: 'Fixture summary' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        if (!body.input.some(item => item.type === 'function_call_output' && item.call_id === 'call_resp_switch')) {
          const item = { type:'function_call', id:'fc_switch', call_id:'call_resp_switch', name:'file_read', arguments:'' };
          const args = JSON.stringify({path:'reverse-switch.txt'});
          const output = {...item, arguments:args};
          for (const event of [
            {type:'response.output_item.added',output_index:0,item},
            {type:'response.function_call_arguments.delta',output_index:0,item_id:item.id,delta:args},
            {type:'response.output_item.done',output_index:0,item:output},
            {type:'response.completed',response:{id:'resp_call',status:'completed',output:[output]}},
          ]) res.write('data: '+JSON.stringify(event)+'\n\n');
          res.end();
          return;
        }
        const text = 'Responses follow-up received';
        for (const event of [
          { type: 'response.created', response: { id: 'resp_switch', status: 'in_progress', output: [] } },
          { type: 'response.output_text.delta', output_index: 0, delta: text },
          { type: 'response.completed', response: { id: 'resp_switch', status: 'completed', output: [] } },
        ])
          res.write('data: ' + JSON.stringify(event) + '\n\n');
        res.end();
      },
    });
    const providers = [
      {
        id: 'response-peer',
        apiStyle: 'responses',
        baseUrl: responses.url,
        model: gpt,
        models: [gpt, claude, missing],
      },
      {
        id: 'message-peer',
        apiStyle: 'anthropic',
        baseUrl: messages.url,
        model: claude,
        models: [claude, gpt, chatModel],
      },
      { id: 'chat-peer', apiStyle: 'chat', baseUrl: chat.url, model: chatModel, models: [chatModel] },
      { id: 'misconfigured-chat', apiStyle: 'chat', baseUrl: chat.url, model: claude, models: [claude] },
    ].map((p) => ({
      ...p,
      type: 'openai-compat',
      label: p.id,
      apiKey: fixtureApiKey(p.id),
      models: p.models.map((id) => ({ id, label: id })),
    }));
    let id;
    fx = await startBrowserFixture({
      ok: t.ok,
      prefix: 'ruyi-model-switch-',
      config: {
        providers,
        activeProvider: 'response-peer',
        useClaudeCode: true, // the last step goes to Claude Code
        permissionMode: 'bypass',
        semanticRetrievalV1: false,
        stewardEnabledV1: false,
        stewardThreadBriefV1: false,
      },
      prepare: async (fixture) => {
        fs.writeFileSync(path.join(fixture.work, 'switch.txt'), 'SYNTHETIC_TOOL_OUTPUT_713');
        fs.writeFileSync(path.join(fixture.work, 'reverse-switch.txt'), 'SYNTHETIC_REVERSE_OUTPUT_713');
        const create = await fixture.request('POST', '/api/sessions', {
          title: 'Protocol switch',
          cwd: fixture.work,
        });
        assert.equal(create.json?.ok, true);
        id = create.json.session.id;
      },
    });
    await fx.setLens('classic');
    await waitFor(
      () => fx.evaluate('document.querySelector("#threadChips [data-chip=model]")?.disabled === false'),
      'thread model picker',
    );
    const pick = async (model) => {
      await waitFor(() => fx.evaluate('document.querySelector("#threadChips [data-chip=model]")?.disabled === false'), 'the model picker is drawn');
      return fx.evaluate(`(() => {
      const host = document.getElementById('threadChips');
      host.querySelector('[data-chip="model"]').click();
      const row = [...host.querySelectorAll('[data-model-id]')].find(row => row.dataset.modelId === ${JSON.stringify(model)});
      if (!row) throw Error('Model unavailable in thread picker');
      row.click();
      return true;
    })()`);
    };
    const select = async (model, providerId) => {
      await pick(model);
      const route = await waitFor(async () => {
        const session = (await fx.request('GET', '/api/sessions/' + id)).json.session;
        return session.engineRoute?.model === model && session.engineRoute;
      }, 'model selection ' + model);
      assert.deepEqual([route.engine, route.providerId, route.model], ['openai', providerId, model]);
      const head = await fx.request('GET', '/api/sessions/' + id);
      assert.deepEqual(head.json.session.engineRoute, route);
    };
    const turn = async (message, expected) => {
      const reply = await fx.request('POST', '/api/chat/stream', { sessionId: id, message, cwd: fx.work }, 30000);
      assert.equal(reply?.status, 200);
      const events = reply.text
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.ok(
        events.some((e) => e.type === 'assistant_delta' && String(e.text).includes(expected)),
        'answer from selected endpoint: ' + expected,
      );
    };
    await select(claude, 'message-peer');
    await turn('START_MESSAGES', visible);
    const file = path.join(fx.home, 'sessions', id + '.provider.ndjson');
    const stored = () =>
      fs
        .readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
    const signed = await waitFor(
      () => stored().find((r) => r.providerBlocks?.protocol === 'anthropic'),
      'signed old history',
    );
    assert.equal(signed.reasoning_content, thought);
    t.ok(true, 'model picker selected Messages, ran a real tool, and persisted signed history');
    await select(gpt, 'response-peer');
    await turn('SWITCH_RESPONSES', 'Responses follow-up received');
    const response = responseBodies.find(
      (r) => r.body.stream && JSON.stringify(r.body).includes('SWITCH_RESPONSES'),
    );
    assert.equal(response.authorization, `Bearer ${fixtureApiKey('response-peer')}`);
    assert.equal(response.body.model, gpt);
    assert.ok(response.body.input.some((r) => r.call_id === 'toolu_switch' && r.type === 'function_call'));
    assert.ok(
      response.body.input.some(
        (r) =>
          r.call_id === 'toolu_switch' &&
          r.type === 'function_call_output' &&
          r.output.includes('SYNTHETIC_TOOL_OUTPUT_713'),
      ),
    );
    assert.ok(JSON.stringify(response.body.input).includes(visible));
    t.ok(true, 'Responses accepts the same session and retains old visible text and matched tool call/output');
    await select(chatModel, 'chat-peer');
    await turn('SWITCH_CHAT', 'Chat follow-up received');
    const req = chat.requests.find((r) => r.stream && JSON.stringify(r.body).includes('SWITCH_CHAT'));
    assert.equal(req.headers.authorization, `Bearer ${fixtureApiKey('chat-peer')}`);
    assert.equal(req.body.model, chatModel);
    assert.ok(req.messages.some((m) => m.tool_calls?.some((tc) => tc.id === 'toolu_switch')));
    assert.ok(
      req.messages.some(
        (m) => m.tool_call_id === 'toolu_switch' && m.content.includes('SYNTHETIC_TOOL_OUTPUT_713'),
      ),
    );
    t.ok(true, 'Chat accepts the same Messages history with both halves of the original tool interaction');
    await select(claude, 'message-peer');
    await turn('RETURN_TO_MESSAGES', 'Returned to Messages');
    const back = messages.requests.find(
      (r) => r.stream && JSON.stringify(r.messages).includes('RETURN_TO_MESSAGES'),
    );
    const reverse = JSON.stringify(back.messages);
    const blocks = back.messages.flatMap(row => Array.isArray(row.content) ? row.content : []);
    const use = blocks.find(b => b.type === 'tool_use' && b.id === 'call_resp_switch');
    // rc.13: a tool that is not loaded (directory mode) is called, and kept in the history, through the tool_call envelope
    // {name, arguments}; a loaded one keeps its own name. Both are the same call to the provider.
    const call = use.name === 'tool_call' ? { name: use.input.name, input: use.input.arguments } : { name: use.name, input: use.input };
    assert.equal(call.name, 'file_read');
    assert.deepEqual(call.input, {path:'reverse-switch.txt'});
    const output = blocks.find(b => b.type === 'tool_result' && b.tool_use_id === use.id);
    assert.ok(JSON.stringify(output.content).includes('SYNTHETIC_REVERSE_OUTPUT_713'));
    assert.equal(back.headers['x-api-key'], fixtureApiKey('message-peer'));
    assert.equal(back.body.model, claude);
    assert.ok(
      reverse.includes('Responses follow-up received') &&
        reverse.includes('Chat follow-up received'),
    );
    // 回到同一家、同一个模型、前缀没变:它自己的思考块照原样回到自己那条消息里(前缀变了就一块也不带);别处不许出现这个签名。
    const thoughts = blocks.filter((b) => JSON.stringify(b).includes(signature));
    assert.ok(thoughts.length <= 1 && thoughts.every((b) => { const { cache_control, ...block } = b; return signed.providerBlocks.blocks.some((one) => JSON.stringify(one) === JSON.stringify(block)); }));
    assert.deepEqual(
      // 前缀变了的思考块不再回放,只多一个 retired 记号;原文一字不动。
      (({ providerBlocks: { retired, ...blocks }, ...row }) => ({ ...row, providerBlocks: blocks }))(stored().find((r) => r.providerBlocks?.protocol === 'anthropic')),
      signed,
    );
    t.ok(true, 'returning to Messages preserves prior visible replies and leaves the original signed row intact');
    await pick(missing);
    const note = await waitFor(
      () =>
        fx.evaluate(
          `[...document.querySelectorAll('#toastTray > *')].map(r=>r.textContent).find(text=>text.includes(${JSON.stringify(missing)}))`,
        ),
      'missing protocol notice',
    );
    assert.ok(note.includes(missing) && note.includes('Anthropic Messages'));
    assert.equal(
      (await fx.request('GET', '/api/sessions/' + id)).json.session.engineRoute.providerId,
      'message-peer',
    );
    t.ok(true, 'missing compatible model gives configuration guidance and keeps the prior session route');
    await fx.evaluate(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key:'k', ctrlKey:true}));
      const matches = [...document.querySelectorAll('#paletteList .palette-item')].filter(item => item.textContent.includes(${JSON.stringify(gpt)}));
      if (matches.length !== 1 || !matches[0].textContent.includes('response-peer')) throw Error('Incorrect provider in command palette');
      matches[0].click();
      return true;
    })()`);
    await waitFor(
      async () =>
        (await fx.request('GET', '/api/sessions/' + id)).json.session.engineRoute.providerId === 'response-peer',
      'palette chose Responses',
    );
    t.ok(true, 'the command palette exposes the configured provider matching the selected model');
    // The page closes a menu that still shows the old choice. So it has to know the new one first.
    await waitFor(() => fx.evaluate(`window.state.currentSession.engineRoute?.providerId === 'response-peer'`), 'the page knows the choice');
    await fx.evaluate(`(() => {
      const host = document.getElementById('threadChips');
      host.querySelector('[data-chip="engine"]').click();
      host.querySelector('[data-engine-key="openai:misconfigured-chat"]').click();
      return true;
    })()`);
    await waitFor(() => fx.evaluate(`[...document.querySelectorAll('#toastTray > *')].some(node =>
      node.textContent.includes('misconfigured-chat') && node.textContent.includes('Anthropic Messages'))`), 'explicit endpoint mismatch');
    assert.equal((await fx.request('GET','/api/sessions/'+id)).json.session.engineRoute.providerId,'response-peer');
    t.ok(true, 'explicit endpoint selection with a conflicting default explains the mismatch and preserves the route');
    await fx.evaluate(`(() => {
      const host = document.getElementById('threadChips');
      host.querySelector('[data-engine-key="agent:claude"]').click();
      return true;
    })()`);
    const cli = await waitFor(async () => {
      const route = (await fx.request('GET', '/api/sessions/' + id)).json.session.engineRoute;
      return route.engine === 'agent' && route;
    }, 'explicit CLI selection');
    assert.equal(cli.agentCliType, 'claude');
    t.ok(true, 'explicitly selecting the Claude CLI keeps the separate CLI engine');
  } finally {
    if (fx) await fx.close();
    for (const server of [messages, responses, chat]) if (server) await server.close();
  }
}
main()
  .catch((e) => t.fail(e.stack))
  .finally(() => t.done());
