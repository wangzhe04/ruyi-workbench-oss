# What leaves this computer

Made by `node dev-harness/egress-inventory.js` from the source and from `dev-harness/lib/egress-places.js`, where a person has written who is at the other end, what they get and when. Do not edit it here. `privacy-egress-inventory.static.e2e.js` is red when a new connection is not described.

After each line: the file, the function and the call. A number in brackets says how many such calls the function has.

What this list cannot see: the connections of programs that Ruyi starts (Claude Code, MCP servers over stdio, commands that a model runs, the browser), and a page that a person opens. A name that leads to a connection by a detour can be missed: this is a tripwire, not a proof.

## It leaves this computer

### The model service chosen for the conversation

Its address is in Settings. It can also be a program on this computer (Ollama and others); then nothing leaves. With protection on, `PrivacyGateway.beforeModelRequest` replaces what is protected right before every send.

- **The conversation: messages, instructions, memory notes, results of tools, pictures.** Every turn of a conversation, of the steward and of an agent.
  `04h-provider-http.js` providerFetch → fetch (2), `04h-provider-http.js` postPreparedBody → providerFetch, `04h-provider-http.js` providerPostJsonOnce → providerModelPostOnce, `07-autonomy.js` openAiStreamOnce → providerModelPostOnce, `08-agent-runs.js` runSubAgentCoreBody → openAiStreamOnce, `12d-turn-send.js` streamWithFailover → openAiStreamOnce
- **The conversation so far, to be made shorter.** When it gets too long for the model, or when a person asks for it.
  `10-context-governance.js` singleSummaryCall → providerModelPostOnce, `10-context-governance.js` rememberCall → singleSummaryCall, `10-context-governance.js` prefixSummaryCall → singleSummaryCall, `10-context-governance.js` providerSummaryCallCore → singleSummaryCall (3), `10-context-governance.js` runAgentExternalCompact → providerSummaryCall, `10-context-governance.js` runAutoCompaction → providerSummaryCall, `10-context-governance.js` runForcedOverflowCompaction → providerSummaryCall, `10-context-governance.js` runProviderCompact → providerSummaryCall
- **Parts of a conversation for a small question: a summary of a thread, a memory note, a playbook, a check by the steward, a repair of JSON.** In the background while the feature is on, or when a person asks for it.
  `06-provider-engine.js` providerRawCompletion → providerPostJsonOnce, `06-provider-engine.js` draftPlaybookBound → providerRawCompletion, `06-provider-engine.js` repairNodeJsonViaProvider → providerRawCompletion, `06-provider-engine.js` threadBriefOnce → providerRawCompletion, `06d-memory-domain.js` draftMemoryFromSessionBound → providerRawCompletion, `06d-memory-domain.js` proposeMemoryFromSessionUnlocked → providerRawCompletion, `13p1-steward-checks.js` stewardCheckCall → providerRawCompletion
- **Words that were spoken, with the sentence or the list of names beside them.** To correct the end of a sentence, or to learn from a correction. Never while protection is on.
  `05-claude-engine.js` once → providerPostJsonOnce, `13b-api-domain-routes.js` handleAudioCorrect → providerFixCompletion, `13b-api-domain-routes.js` handleAudioLexiconObserve → providerFixCompletion
- **One sentence that was heard, with the titles of the open conversations, what they do and what they said last.** Live talk is on and it is not clear who the sentence is for. Never while protection is on. With "Only when called by name" in Settings, a sentence without the name only within fifteen seconds after a call.
  `13ce-live-talk.js` ask → providerFixCompletion
- **No conversation: a request for the list of models, a test message, the name of a model.** When Settings, the choice of a model or a check of the service need it.
  `07-autonomy.js` fetchOpenAiModels → providerFetch (3), `07-autonomy.js` probeProviderCompletion → providerModelPostOnce, `08-agent-runs.js` resolveAgentTeamRoute → fetchOpenAiModels, `10-context-governance.js` providerSummaryCallCore → fetchOpenAiModels, `10-context-governance.js` refreshLocalContextProbe → fetchOpenAiModels, `13-http-router.js` handleApi → fetchOpenAiModels, `13-http-router.js` fetchProxyModels → providerFetch, `13bv-provider-check.js` test → fetchOpenAiModels
- **A whole video file, kept there for an hour at most.** A conversation has a video and the service takes files. Never while protection is on. It is deleted there when the turn ends.
  `04h-provider-http.js` providerUploadVideo → fetch, `04h-provider-http.js` release → fetch, `04i-provider-wire.js` responsesNativeMedia → providerUploadVideo

### The fast answer service of live talk (Qwen or Doubao)

Off until a person chooses the service in Settings. One WebSocket, open only during a talk.

- **The voice itself (16 kHz), the last twelve things that were said, the name by which Ruyi is called, and, when it asks how things are going, the titles, the states and the last words of up to eight conversations.** The sound of a whole sentence, whoever says it, if it is one of these: the microphone is held; it begins with the name; it comes within fifteen seconds after the name was called; Ruyi is in front and somebody has used it within the last two minutes, or talked to it within the last one; a talk that began by name from another program goes on, with no more than a minute after the last sentence. With "Only when called by name" in Settings the last two do not count. This is decided by the first words, as soon as they are known: when they turn out to have been something else (如意算盘, "stop", an echo), the sentence is taken back there, but its sound until then has gone out. With the microphone held and no recognizer on this computer the sound goes out from the first moment. Before every piece of sound Settings are read again: protection switched on, another service or key, or live talk switched off closes the line at once.
  `13cf-talk-line.js` openLine → WebSocket

### The speech recognition chosen in Settings

With protection on, a recording goes only to a component on this computer that says it sends nothing on, and it is asked who it is right before. Listening all the time (live talk) uses such a component only, with protection on or off.

- **The recording, with the list of names that helps recognition.** While a person dictates or talks.
  `04h-provider-http.js` sendRecording → providerFetch (2), `05-claude-engine.js` transcribeAudioViaProvider → sendRecording, `13b-api-domain-routes.js` audioStreamUpstream → sendRecording
- **No content: a stream of speech is taken back.** When dictation ends or is given up.
  `13b-api-domain-routes.js` audioStreamUpstream → fetch

### The service that makes pictures, video, sound or speech

- **The description of what to make, the text to speak, the number of a job.** A model or a person asks for it. Not while protection is on.
  `11e-media-generation.js` request → fetch
- **No content: the finished file is fetched from the address that the service gave.** When the job is done.
  `11e-media-generation.js` towerJob → fetch, `12-tool-dispatch.js` media_generate → httpGetGuarded
- **The same for Tower, from its own window where a person has signed in.** Tower is chosen as the service.
  `tower-transport.js` towerTransport → fetch (2)

### Websites, search services and the DNS

What a model writes into an address, a search or a request goes out as it is. With protection on, a call that holds the code of something protected is refused; a code is never turned back for it. Addresses on this computer and in the local network are refused; only http_request can ask for one (`internal`), never for the server of Ruyi.

- **Search words, with the key of the search service; the address of a page or a file; for http_request also headers and a body. With DeepSeek as the search service, DeepSeek gets the address of the page too and fetches it.** A model uses web_search, web_fetch, http_download or http_request, or a workflow waits for an address.
  `08-agent-runs.js` evalWaitCondition → httpGetGuarded, `11-native-tools.js` createConnection → connect, `11-native-tools.js` deepseekWebRequest → httpRequest, `11-native-tools.js` dnsResolvesToPrivate → lookup, `11-native-tools.js` fetchPage → httpRequest, `11-native-tools.js` onErr → httpGetGuarded, `11-native-tools.js` open → openHttpRequest, `11-native-tools.js` openHttpRequest → request (3), `11-native-tools.js` proxyConnectTunnel → request, `11-native-tools.js` viaJson → httpRequest, `11-native-tools.js` visit → openHttpRequest, `11-native-tools.js` webFetch → httpGetGuarded, `12-tool-dispatch.js` httpRequestAddresses → lookup, `12-tool-dispatch.js` http_download → httpGetGuarded, `12-tool-dispatch.js` http_request → httpRequest
- **The address of a page, from the desktop control component.** A model uses its fetch tool.
  `web_fetch.py` _check_url → getaddrinfo, `web_fetch.py` _fetch_once → opener.open, `web_fetch.py` _pinned_connect → create_connection, `web_fetch.py` _pinned_connect → getaddrinfo
- **No content: a HEAD request to the model service, to www.baidu.com and to cn.bing.com, to see whether there is a network.** When Ruyi wants to know it and the last answer is old. An address in Settings (`capabilityProbeUrl`) takes the place of all three.
  `06-provider-engine.js` probeNetwork → fetch

### MCP servers with an address

Servers that a person has added, and those that Claude Code, Codex and Kimi Code have on this computer: Ruyi takes them over at its start unless that is switched off (`autoImportClaudeCodeMcp`). An address on this computer stays here.

- **What a model hands to a tool of the server, and the key of the server.** A model uses such a tool, and when the list of tools is read.
  `04-permission-runtime.js` _request → request, `04-permission-runtime.js` _openSseStream → request

### GitHub, Hugging Face, Python and Node, while Ruyi itself is built

Scripts for developers. An installed Ruyi does not run them.

- **No content: files are fetched.** A developer starts the script.
  `install.cjs` install → fetch, `fetch-gemma2-profile.cjs` download → fetch, `prepare-node-license-materials.ps1` Invoke-WebRequest, `build_offline_package.py` _download_verified → urlretrieve

## It stays on this computer

### The page and its own server

- **Everything the page shows and does.**
  `app.js` fetch, `app.js` attachmentImageUrl → fetch, `i18n.js` loadCatalog → fetch, `net.js` apiRaw → fetch, `net.js` initToken → fetch, `steward-conversation.js` runSend → fetch

### Another process of Ruyi: the server, the desktop window, the relay for an MCP client

- **Questions of a tool to the server; who owns the data folder; that the window lives.**
  `01g-server-ownership.js` answers → connect, `01g-server-ownership.js` word → connect, `12-tool-dispatch.js` agentToolLoopback → httpRequest, `12-tool-dispatch.js` mission_update → httpRequest, `12-tool-dispatch.js` permission_prompt → httpRequest, `12-tool-dispatch.js` request_user_input → httpRequest, `12-tool-dispatch.js` todo_write → httpRequest, `12-tool-dispatch.js` workbenchMemoryReadLoopback → httpRequest, `13ac-mcp-consumer.js` lease → request, `13ac-mcp-consumer.js` post → request, `13ac-mcp-consumer.js` verifyInternal → request, `13af-internal-mcp-relay.js` forward → request, `13ax-desktop-lifetime.js` connect → createConnection

### Components on this computer (speech and others), at 127.0.0.1 only

What a component does with it is its own matter: it says in its registration whether it sends anything on.

- **Whether it is there and how it is; that it may unload; recordings on their way to recognition.**
  `04f-toolbox-services.js` confirm → toolboxSend, `04f-toolbox-services.js` send → toolboxSend, `04f-toolbox-services.js` toolboxAsk → toolboxSend, `04f-toolbox-services.js` toolboxHealthForProvider → toolboxSend, `04f-toolbox-services.js` toolboxSend → request, `04f-toolbox-services.js` toolboxUnloadForProvider → toolboxSend

### The editor of Unreal on this computer, at 127.0.0.1 only

The desktop control component talks to it instead of moving the mouse.

- **What a model does in the project: questions, changes, trying the game. Also whether a port is free: nothing is sent for that.** A model uses the tools for Unreal.
  `editors.py` _free → socket.socket, `link.py` _post → HTTPConnection
