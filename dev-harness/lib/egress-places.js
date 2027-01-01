'use strict';
// Who is at the other end of every connection that Ruyi opens, what they get and when. Written by hand, read by dev-harness/egress-inventory.js,
// which finds the calls in the source. A call that is missing here makes privacy-egress-inventory.static.e2e.js red.
//
//   who      the other end                       leaves   does it leave this computer?
//   what     what they get                       when     on which occasion, and what stops it
//   places   file -> ['function#call', …], as `node dev-harness/egress-inventory.js` names them
//
// New call: read it, then put it where it belongs. Say what really goes out, also when that is not nice to read.
const under = base => places => Object.fromEntries(Object.entries(places).map(([file, names]) => [base + file, names]));
const src = under('ruyi-workbench/app/src/'), page = under('ruyi-workbench/app/public/'), control = under('mcp/ai-computer-control/');

const RECEIVERS = [
  { id: 'model', leaves: true, who: 'The model service chosen for the conversation',
    note: 'Its address is in Settings. It can also be a program on this computer (Ollama and others); then nothing leaves. With protection on, `PrivacyGateway.beforeModelRequest` replaces what is protected right before every send.',
    sends: [
      { what: 'The conversation: messages, instructions, memory notes, results of tools, pictures.', when: 'Every turn of a conversation, of the steward and of an agent.',
        places: src({ '04h-provider-http.js': ['providerFetch#fetch', 'postPreparedBody#providerFetch', 'providerPostJsonOnce#providerModelPostOnce'], '07-autonomy.js': ['openAiStreamOnce#providerModelPostOnce'],
          '08-agent-runs.js': ['runSubAgentCoreBody#openAiStreamOnce'], '12d-turn-send.js': ['streamWithFailover#openAiStreamOnce'] }) },
      { what: 'The conversation so far, to be made shorter.', when: 'When it gets too long for the model, or when a person asks for it.',
        places: src({ '10-context-governance.js': ['singleSummaryCall#providerModelPostOnce', 'rememberCall#singleSummaryCall', 'prefixSummaryCall#singleSummaryCall', 'providerSummaryCallCore#singleSummaryCall',
          'runAgentExternalCompact#providerSummaryCall', 'runAutoCompaction#providerSummaryCall', 'runForcedOverflowCompaction#providerSummaryCall', 'runProviderCompact#providerSummaryCall'] }) },
      { what: 'Parts of a conversation for a small question: a summary of a thread, a memory note, a playbook, a check by the steward, a repair of JSON.', when: 'In the background while the feature is on, or when a person asks for it.',
        places: src({ '06-provider-engine.js': ['providerRawCompletion#providerPostJsonOnce', 'draftPlaybookBound#providerRawCompletion', 'repairNodeJsonViaProvider#providerRawCompletion', 'threadBriefOnce#providerRawCompletion'],
          '06d-memory-domain.js': ['draftMemoryFromSessionBound#providerRawCompletion', 'proposeMemoryFromSessionUnlocked#providerRawCompletion'], '13p1-steward-checks.js': ['stewardCheckCall#providerRawCompletion'] }) },
      { what: 'Words that were spoken, with the sentence or the list of names beside them.', when: 'To correct the end of a sentence, or to learn from a correction. Never while protection is on.',
        places: src({ '05-claude-engine.js': ['once#providerPostJsonOnce'], '13b-api-domain-routes.js': ['handleAudioCorrect#providerFixCompletion', 'handleAudioLexiconObserve#providerFixCompletion'] }) },
      { what: 'One sentence that was heard, with the titles of the open conversations, what they do and what they said last.', when: 'Live talk is on and it is not clear who the sentence is for. Never while protection is on. With "Only when called by name" in Settings, a sentence without the name only within fifteen seconds after a call.',
        places: src({ '13ce-live-talk.js': ['ask#providerFixCompletion'] }) },
      { what: 'No conversation: a request for the list of models, a test message, the name of a model.', when: 'When Settings, the choice of a model or a check of the service need it.',
        places: src({ '07-autonomy.js': ['fetchOpenAiModels#providerFetch', 'probeProviderCompletion#providerModelPostOnce'], '08-agent-runs.js': ['resolveAgentTeamRoute#fetchOpenAiModels'],
          '10-context-governance.js': ['providerSummaryCallCore#fetchOpenAiModels', 'refreshLocalContextProbe#fetchOpenAiModels'], '13-http-router.js': ['handleApi#fetchOpenAiModels', 'fetchProxyModels#providerFetch'],
          '13bv-provider-check.js': ['test#fetchOpenAiModels'] }) },
      { what: 'A whole video file, kept there for an hour at most.', when: 'A conversation has a video and the service takes files. Never while protection is on. It is deleted there when the turn ends.',
        places: src({ '04h-provider-http.js': ['providerUploadVideo#fetch', 'release#fetch'], '04i-provider-wire.js': ['responsesNativeMedia#providerUploadVideo'] }) },
    ] },
  { id: 'fast-answer', leaves: true, who: 'The fast answer service of live talk (Qwen or Doubao)',
    note: 'Off until a person chooses the service in Settings. One WebSocket, open only during a talk.',
    sends: [
      { what: 'The voice itself (16 kHz), the last twelve things that were said, the name by which Ruyi is called, and, when it asks how things are going, the titles, the states and the last words of up to eight conversations.',
        when: 'The sound of a whole sentence, whoever says it, if it is one of these: the microphone is held; it begins with the name; it comes within fifteen seconds after the name was called; Ruyi is in front and somebody has used it within the last two minutes, or talked to it within the last one; a talk that began by name from another program goes on, with no more than a minute after the last sentence. With "Only when called by name" in Settings the last two do not count. This is decided by the first words, as soon as they are known: when they turn out to have been something else (如意算盘, "stop", an echo), the sentence is taken back there, but its sound until then has gone out. With the microphone held and no recognizer on this computer the sound goes out from the first moment. Before every piece of sound Settings are read again: protection switched on, another service or key, or live talk switched off closes the line at once.',
        places: src({ '13cf-talk-line.js': ['openLine#WebSocket'] }) },
    ] },
  { id: 'recognizer', leaves: true, who: 'The speech recognition chosen in Settings',
    note: 'With protection on, a recording goes only to a component on this computer that says it sends nothing on, and it is asked who it is right before. Listening all the time (live talk) uses such a component only, with protection on or off.',
    sends: [
      { what: 'The recording, with the list of names that helps recognition.', when: 'While a person dictates or talks.',
        places: src({ '04h-provider-http.js': ['sendRecording#providerFetch'], '05-claude-engine.js': ['transcribeAudioViaProvider#sendRecording'], '13b-api-domain-routes.js': ['audioStreamUpstream#sendRecording'] }) },
      { what: 'No content: a stream of speech is taken back.', when: 'When dictation ends or is given up.', places: src({ '13b-api-domain-routes.js': ['audioStreamUpstream#fetch'] }) },
    ] },
  { id: 'media', leaves: true, who: 'The service that makes pictures, video, sound or speech',
    sends: [
      { what: 'The description of what to make, the text to speak, the number of a job.', when: 'A model or a person asks for it. Not while protection is on.', places: src({ '11e-media-generation.js': ['request#fetch'] }) },
      { what: 'No content: the finished file is fetched from the address that the service gave.', when: 'When the job is done.', places: src({ '11e-media-generation.js': ['towerJob#fetch'], '12-tool-dispatch.js': ['media_generate#httpGetGuarded'] }) },
      { what: 'The same for Tower, from its own window where a person has signed in.', when: 'Tower is chosen as the service.', places: { 'ruyi-workbench/desktop/tower-transport.js': ['towerTransport#fetch'] } },
    ] },
  { id: 'web', leaves: true, who: 'Websites, search services and the DNS',
    note: 'What a model writes into an address, a search or a request goes out as it is. With protection on, a call that holds the code of something protected is refused; a code is never turned back for it. Addresses on this computer and in the local network are refused; only http_request can ask for one (`internal`), never for the server of Ruyi.',
    sends: [
      { what: 'Search words, with the key of the search service; the address of a page or a file; for http_request also headers and a body. With DeepSeek as the search service, DeepSeek gets the address of the page too and fetches it.', when: 'A model uses web_search, web_fetch, http_download or http_request, or a workflow waits for an address.',
        places: src({ '08-agent-runs.js': ['evalWaitCondition#httpGetGuarded'],
          '11-native-tools.js': ['createConnection#connect', 'deepseekWebRequest#httpRequest', 'dnsResolvesToPrivate#lookup', 'fetchPage#httpRequest', 'onErr#httpGetGuarded', 'open#openHttpRequest', 'openHttpRequest#request',
            'proxyConnectTunnel#request', 'viaJson#httpRequest', 'visit#openHttpRequest', 'webFetch#httpGetGuarded'],
          '12-tool-dispatch.js': ['httpRequestAddresses#lookup', 'http_download#httpGetGuarded', 'http_request#httpRequest'] }) },
      { what: 'The address of a page, from the desktop control component.', when: 'A model uses its fetch tool.', places: control({ 'src/ai_computer_control/tools/web_fetch.py': ['_check_url#getaddrinfo', '_fetch_once#opener.open', '_pinned_connect#create_connection', '_pinned_connect#getaddrinfo'] }) },
      { what: 'No content: a HEAD request to the model service, to www.baidu.com and to cn.bing.com, to see whether there is a network.', when: 'When Ruyi wants to know it and the last answer is old. An address in Settings (`capabilityProbeUrl`) takes the place of all three.', places: src({ '06-provider-engine.js': ['probeNetwork#fetch'] }) },
    ] },
  { id: 'mcp', leaves: true, who: 'MCP servers with an address', note: 'Servers that a person has added, and those that Claude Code, Codex and Kimi Code have on this computer: Ruyi takes them over at its start unless that is switched off (`autoImportClaudeCodeMcp`). An address on this computer stays here.',
    sends: [{ what: 'What a model hands to a tool of the server, and the key of the server.', when: 'A model uses such a tool, and when the list of tools is read.', places: src({ '04-permission-runtime.js': ['_request#request', '_openSseStream#request'] }) }] },
  { id: 'making-ruyi', leaves: true, who: 'GitHub, Hugging Face, Python and Node, while Ruyi itself is built', note: 'Scripts for developers. An installed Ruyi does not run them.',
    sends: [{ what: 'No content: files are fetched.', when: 'A developer starts the script.', places: { 'ruyi-workbench/semantic-runtime/install.cjs': ['install#fetch'], 'ruyi-workbench/tools/fetch-gemma2-profile.cjs': ['download#fetch'],
      'ruyi-workbench/tools/prepare-node-license-materials.ps1': ['#Invoke-WebRequest'], ...control({ 'installer/build_offline_package.py': ['_download_verified#urlretrieve'] }) } }] },

  { id: 'page', leaves: false, who: 'The page and its own server',
    sends: [{ what: 'Everything the page shows and does.', places: page({ 'app.js': ['#fetch', 'attachmentImageUrl#fetch'], 'js/i18n.js': ['loadCatalog#fetch'], 'js/net.js': ['apiRaw#fetch', 'initToken#fetch'], 'js/steward-conversation.js': ['runSend#fetch'] }) }] },
  { id: 'own-processes', leaves: false, who: 'Another process of Ruyi: the server, the desktop window, the relay for an MCP client',
    sends: [{ what: 'Questions of a tool to the server; who owns the data folder; that the window lives.', places: src({ '01g-server-ownership.js': ['answers#connect', 'word#connect'],
      '12-tool-dispatch.js': ['agentToolLoopback#httpRequest', 'mission_update#httpRequest', 'permission_prompt#httpRequest', 'request_user_input#httpRequest', 'todo_write#httpRequest', 'workbenchMemoryReadLoopback#httpRequest'],
      '13ac-mcp-consumer.js': ['lease#request', 'post#request', 'verifyInternal#request'], '13af-internal-mcp-relay.js': ['forward#request'], '13ax-desktop-lifetime.js': ['connect#createConnection'] }) }] },
  { id: 'components', leaves: false, who: 'Components on this computer (speech and others), at 127.0.0.1 only', note: 'What a component does with it is its own matter: it says in its registration whether it sends anything on.',
    sends: [{ what: 'Whether it is there and how it is; that it may unload; recordings on their way to recognition.', places: src({ '04f-toolbox-services.js': ['confirm#toolboxSend', 'send#toolboxSend', 'toolboxAsk#toolboxSend', 'toolboxHealthForProvider#toolboxSend', 'toolboxSend#request', 'toolboxUnloadForProvider#toolboxSend'] }) }] },
  { id: 'unreal-editor', leaves: false, who: 'The editor of Unreal on this computer, at 127.0.0.1 only', note: 'The desktop control component talks to it instead of moving the mouse.',
    sends: [{ what: 'What a model does in the project: questions, changes, trying the game. Also whether a port is free: nothing is sent for that.', when: 'A model uses the tools for Unreal.', places: control({ 'src/ai_computer_control/unreal/editors.py': ['_free#socket.socket'], 'src/ai_computer_control/unreal/link.py': ['_post#HTTPConnection'] }) }] },
];

module.exports = { RECEIVERS };
