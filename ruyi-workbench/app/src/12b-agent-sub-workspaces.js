// 子工作区：同一会话里要跑命令的助手各用一份自己的项目文件夹，做完由程序把改动合回项目。
// 设计与取舍见 docs/architecture/agent-sub-workspaces.md。
//
// 接线：08 / 09 / 13d 只经 00-boot 的 SubWorkspaceHooks 调进来，本模块零入边，不进依赖环。
// 两条底线：
//   · auto 模式只在有把握时才开，其余一律留在项目文件夹里照旧排队，并记下原因码；
//   · 用户的提交、暂存区、分支、stash 一概不碰。快照用临时索引，合并在 git 对象库里算完，再把结果写成普通文件。
const SUBWS_LIMITS = {
  git: [2, 38],                                   // merge-tree --write-tree
  files: 20000, bytes: 1024 ** 3, changedBytes: 200 * 1024 ** 2, freeBytes: 2 * 1024 ** 3,
  ignoredFiles: 3000, ignoredBytes: 200 * 1024 ** 2, broughtBytes: 400 * 1024 ** 2, seenFiles: 50000, seenDirs: 20000,
  folders: 40, keepMs: 7 * 24 * 3600 * 1000, conflictRounds: 2, restarts: 3, listed: 200, noted: 1000, editBytes: 64 * 1024 * 1024,
};
const SUBWS_LINKED_DIRS = new Set(['node_modules', 'bower_components']);
const SUBWS_MODULE_CACHES = new Set(['.cache', '.vite', '.vite-temp', '.vitest', '.parcel-cache', '.tmp', '.temp']);
// 只有工具自己会读、也会自己重建的目录：不带过去，也不带回来。tmp、logs、coverage 不算：里面常有给助手的材料，或者它交的东西。
const SUBWS_CACHE_DIRS = new Set(['__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.turbo', '.parcel-cache', '.nyc_output', '.vs', '.gradle']);
// 能重新生成的产物：两边都生成过时留项目里的那份，提示重新构建，不算没合进去；助手清掉的旧产物，项目里也跟着清。文档和表格不算产物，哪怕放在 out/ 里。
const SUBWS_OUTPUT_DIR = /(^|\/)(dist|build|out|bin|obj|target|coverage|\.?cache|\.next|\.nuxt|\.svelte-kit|\.output)\//i;
const SUBWS_OUTPUT_FILE = /\.(log|tsbuildinfo|map)$|(^|\/)\.(coverage|testmondata|eslintcache)[^/]*$/i;
const SUBWS_DOCUMENT = /\.(md|csv|tsv|xlsx?|docx?|pptx?|pdf|ipynb|sql)$/i;
const subwsRebuilt = rel => SUBWS_OUTPUT_FILE.test(rel) || SUBWS_OUTPUT_DIR.test(rel) && !SUBWS_DOCUMENT.test(rel);
// 数据库：正开着它的程序把新内容放在旁边的 -wal 里，主文件看着没动。把助手那份换上去，用户的数据就坏了。
const SUBWS_DATABASE = /\.(?:db\d?|sqlite\w*|s3db|sl3|mdb|accdb)$/i, SUBWS_DATABASE_SIDE = /-(?:wal|shm|journal)$/i;
const SUBWS_DATABASE_WORK = /\b(?:migrat\w*|seed(?:s|ed|ing|er)?|database|sqlite\w*|alembic|prisma)\b|\bdb[:-]\w|\.(?:db|sqlite\w*|mdb)\b|数据库|数据表|建表|入库|写库|迁移/i;
const SUBWS_DATABASE_COMMAND = /\b(?:prisma|alembic|knex|sequelize(?:-cli)?|typeorm|drizzle-kit|sqlite3|flyway|liquibase)\b|\bmanage\.py\s+(?:migrate|loaddata|flush|createsuperuser)\b|\b(?:rails|rake|artisan|mix)\s+\S*(?:db|migrat|seed)|\b(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?\S*(?:migrat|seed|\bdb[:-])/i;
// 只认项目这一份的命令：容器和虚拟机按文件夹起名，换个文件夹会另起一套，或者把用户正开着的那套改绑过去；发版本要的是项目的提交和标签。
const SUBWS_PLACE_COMMAND = /\bdocker(?:\.exe)?(?:\s+|-)compose\b|\bvagrant\b|\bdevcontainer\b|\bnpm(?:\.cmd)?\s+(?:version|publish)\b|\bgh(?:\.exe)?\s+(?:pr|release|repo|workflow)\b/i;
// 构建与依赖清单：里面指向仓库外面的引用，换个地方就断了。
const SUBWS_MANIFEST = /(^|\/)(?:package\.json|[jt]sconfig[^/]*\.json|go\.(?:mod|work)|cargo\.toml|pyproject\.toml|setup\.cfg|requirements[^/]*\.txt|pipfile|tox\.ini|cmakelists\.txt|pom\.xml|(?:build|settings)\.gradle(?:\.kts)?|composer\.json|pubspec\.yaml|makefile|justfile|(?:docker-)?compose[^/]*\.ya?ml|[^/]+\.(?:cs|fs|vb|vcx)proj|directory\.build\.(?:props|targets)|[^/]+\.slnx?|[^/]+\.config\.[cm]?[jt]s)$/i;
const SUBWS_COMMAND_TOOLS = new Set(['powershell_run', 'script_run', 'shell_start', 'shell_send', 'git_commit', 'run_command']);
// 只有一次性命令才值得开一份文件夹。shell_* 起的东西活得比助手长，git_commit 要的就是项目里的提交。
const SUBWS_OPENING_TOOLS = new Set(['powershell_run', 'script_run', 'run_command']);
// 替用户打开东西的工具：打开的得是项目里那份，助手的文件夹做完就没了。
const SUBWS_SHOWING_TOOLS = new Set(['office_open', 'browser_open']);
// 第一条命令就动仓库历史或还原文件的，留在项目里做；只看不改的 git 命令不必为它开一份。
const SUBWS_GIT_WORK = /\bgit(?:\.exe)?["']?\s[^;&|\r\n]*?\b(?:add|rm|mv|apply|am|commit|push|pull|merge|rebase|cherry-pick|revert|reset|restore|clean|checkout|switch|stash|worktree|submodule|config|clone|init)\b/i;
const SUBWS_GIT_LOOK = /^\s*(?:git(?:\.exe)?\s+(?:--no-pager\s+)?(?:status|diff|log|show|blame|shortlog|describe|rev-parse|ls-files|ls-tree|grep)\b[^>]*|(?:echo|write-(?:output|host))\b[^>]*)?$/i;
// 这些工具按文件夹认「是哪个项目」(记忆、技能、剧本、状态)，不在里面干活：始终按项目算，否则换了文件夹就找不到项目的记忆和技能。
const SUBWS_PROJECT_TOOLS = /^(?:workbench_|skill_|playbook_|observation_|checkpoint_list$|todo_|mission_|threads?_|scratchpad_|mcp_|list_tools$|tool_(?:search|load)$)/;
const SUBWS_INSTALL = /\b(?:npm|pnpm|yarn|bun)(?:\.cmd|\.exe)?\s+(?:i|install|ci|add|remove|rm|uninstall|un|update|up|upgrade|link|dedupe|prune|rebuild)\b|\b(?:yarn|pnpm)(?:\.cmd)?\s*(?:$|[;&|\r\n])|\bpip3?(?:\.exe)?\s+install\b|\bpython3?(?:\.exe)?\s+-m\s+(?:pip\s+install|venv)\b|\bvirtualenv\b|\b(?:poetry|bundle|composer|pipenv)\s+(?:install|add|update|require)\b|\buv\s+(?:sync|add|pip)\b/im;
const SUBWS_EDITABLE = /\bpip3?(?:\.exe)?\s+install\b[^;&|\r\n]*\s(?:-e|--editable)\b|\bsetup\.py\s+develop\b|\b(?:npm|yarn|pnpm|bun)(?:\.cmd)?\s+link\b/i;
const SUBWS_TREE_DELETE = /\b(?:rm|del|erase|rd|rmdir|ri|remove-item|rimraf)\b|\brobocopy\b[^\r\n]*\/(?:mir|purge)\b|\bgit(?:\.exe)?\b[^;&|\r\n]*\bclean\b/i;
// 任务里提到这些，说明助手要动的是仓库历史，或者要留下一个活得比它长的进程：都得在项目文件夹里做。
const SUBWS_NEEDS_PROJECT = /\bcommit(?:s|ted|ting)?\b|\bpush (?:to (?:origin|remote|github|gitlab|main|master)|(?:the |your |all |my )?(?:changes|branch|code|tags?)|origin|upstream)\b|\b(?:rebase|cherry-?pick|pull request|git\s+(?:add|push|pull|stash|tag|branch|checkout|switch|merge|reset|restore|clean|revert|worktree|clone|init))\b|\bclone\b[^.;\r\n]{0,60}(?:\brepo|https?:|git@|\.git\b)|克隆[^。；;，,\r\n]{0,20}(?:仓库|项目|https?:|git)|\b(?:discard|undo|revert|throw away)\b[^.;\r\n]{0,24}\bchanges\b|(?:撤销|还原|回退|丢弃|放弃)[^。；;，,\r\n]{0,12}(?:改动|修改|更改|变更)|\bdocker(?:\s+|-)compose\b|\bvagrant\b|\bdevcontainer\b|提交(?:代码|改动|更改|修改|变更|到|一次|一个|$|[。；;，,\r\n])|(?:git|并|再|然后|最后|帮我|请)\s*提交|推送|(?:新建|创建|切换|合并|删除).{0,6}分支|打标签|变基|\b(?:dev server|keep (?:it |them )?running|leave (?:it |them )?running|in the background|start (?:the |a )?(?:server|service|app))\b|启动(?:开发)?(?:服务|项目|应用)|常驻|后台运行|保持运行/i;
const SUBWS_NEGATED = /(?:\b(?:do not|don't|never|without|no)\b|不要|不得|请勿|勿|禁止|无需|不用|别|不)\s*[^.。;；,，\r\n]{0,16}?(?:commit\w*|push\w*|提交|推送|分支|stash)[^.。;；\r\n]*/gi;
const SUBWS_SETTLED = new Set(['succeeded', 'failed', 'rejected', 'skipped', 'stopped', 'interrupted', 'cancelled', 'blocked']);

const subwsRepoChains = new Map();                 // 仓库 → 串行的开夹与合并
const subwsInUse = new Set();                      // 正被某个助手使用的文件夹（清扫时跳过）
const subwsActing = new Set();                     // 「运行\n助手」：早停了，是卡片或主会话正在合并、丢弃它(多半在等项目文件夹空出来)
let subwsGitVersion = null, subwsSwept = null;

const subwsLatest = new Map();                     // 文件夹 → 它现在的状态。运行记录是整份写的，别处可能拿着旧的一份存回去；起点以这里为准
const subwsSaveChains = new Map();                 // 运行 → 串行的「重新读记录、只改一个助手、存回去」
// 合并可能等上几分钟，期间同一次运行的别的卡片、别的动作也会改这条记录：存之前重新读一遍，只换这一个助手的那部分。
async function subwsSaveNode(sessionId, runId, nodeId, change) {
  return runKeyedChain(subwsSaveChains, runId, async () => {
    const run = activeAgentRuns.get(runId)?.run || await readAgentRunSnapshot(sessionId, runId).catch(error => { if (error.code === 'ENOENT') return null; throw error; }), node = run?.nodes?.find(row => row.id === nodeId);
    if (!node) return;   // 记录这期间被删掉了：不再写一份出来
    change(node);
    await saveAgentRun(run);
  });
}
const subwsFail = (code, message, extra) => Object.assign(new Error(message || code), { subws: code }, extra);
const subwsKey = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const subwsSlash = value => String(value).split(path.sep).join('/');
const subwsJoin = (root, rel) => path.join(root, ...String(rel).split('/'));
const subwsRandom = () => crypto.randomBytes(5).toString('hex');
const subwsMetaFile = folder => folder + '.json';
// 恢复或转换数据时,这份副本里有文件没读到(13bn、转换工具写)。少了的文件合并时会被当成助手删掉的,所以不合。
const subwsGapFile = folder => folder + '.incomplete';

// ── 副本的 .git ───────────────────────────────────────────────────────────────────────────────────────
// 副本里的 .git 是一个文件，写着 git 的数据在哪里。把它改指别处，我们自己的 git 就会照那里的配置跑过滤器。文件工具不写它(03 AUTOEXEC_DENYLIST)，
// 命令写得到；这里是第二道。开的时候记下它的内容(iso.git，在运行记录里)。之后每次调用先核对，再把数据的位置直接交给 git，它不再去读这个文件。
const subwsCopies = new Map();                     // 文件夹 → { file: .git 的内容, dir: git 数据的位置, project: 项目 }；没有记录、也认不出来的，一次 git 也不跑
const subwsSmall = async file => { const stat = await fsp.lstat(file).catch(() => null); return stat?.isFile() && stat.size < 32768 ? fsp.readFile(file, 'utf8').catch(() => '') : ''; };
const subwsCommon = at => path.resolve(at.dir, '..', '..');
async function subwsGitFile(folder) {
  const file = await subwsSmall(path.join(folder, '.git')), named = /^gitdir: ([^\r\n]+)\s*$/.exec(file);
  return named ? { file, dir: path.resolve(folder, named[1]) } : null;
}
// ''：还是原来那样，commondir(说配置从哪里来)也是。redirected：被改过。unreachable：.git 没变，它指的地方现在读不到(项目改了名、挪了位置，盘没连上)，
// 项目回来就能接着合，别说成有人改过。后两种都不跑 git。
async function subwsGitState(folder, at) {
  const now = await subwsGitFile(folder);
  if (!now || at?.file && now.file !== at.file) return 'redirected';
  if (!at?.file) return await subwsExists(now.dir) ? 'redirected' : 'unreachable';
  const common = (await subwsSmall(path.join(at.dir, 'commondir'))).trim();
  return !common ? 'unreachable' : subwsKey(path.resolve(at.dir, common)) === subwsKey(subwsCommon(at)) ? '' : 'redirected';
}
const subwsGitStateError = (folder, state) => subwsFail(state, state === 'unreachable'
  ? `The Git data of the project cannot be reached from this copy (${folder}). The project may have been moved or renamed, or its drive is not connected. Nothing was taken over from the copy; its files are still there. Try again when the project is back in its place.`
  : `The .git file of this copy (${folder}) is not the one the program made: Git would take its data and settings from another place. So nothing was taken over from the copy. Its files are still there.`);
// 用户配的过滤器可以是项目里的一个脚本(node tools/strip.js)，git 在副本里跑它，用的就是助手改得动的那一份。
// 让它们从项目文件夹里起：内容照样从管道进出，跑的是项目自己的脚本。
// git 给过滤器的 GIT_WORK_TREE 是「.」，所以脚本自己问仓库在哪，得到的也是项目。git-lfs 不从当前文件夹找程序，照原样。
// git 自己决定什么时候跑过滤器：write-tree、read-tree 遇到和索引一样新的文件会重读一遍，merge.renormalize 打开时 merge-tree 也跑。
// 所以只列肯定不跑的，没列的都换成项目的脚本。
const SUBWS_UNFILTERED = /^(?:config|rev-parse|diff-tree|ls-files|commit-tree|update-ref|stash list|cat-file (?:blob|--batch|--batch-check))(?: |$)/;
async function subwsProjectFilters(folder, project, signal) {
  const rows = await subwsList(folder, ['config', '-z', '--get-regexp', '^(filter\\..*\\.(clean|smudge|process)|lfs\\.extension\\..*)$'], { ok: [0, 1], signal });
  const extended = rows.some(row => /^lfs\./i.test(row)), said = new Map();
  for (const row of rows) { const at = row.indexOf('\n'); if (at > 0 && !/^lfs\./i.test(row)) said.set(row.slice(0, at), row.slice(at + 1)); }
  const from = `cd '${subwsSlash(path.resolve(project)).replace(/'/g, "'\\''")}' || exit 1; `;
  return [...said].filter(([, run]) => run.trim() && (extended || !/^\s*git[- ]lfs(?:\.exe)?(?:\s[^;&|<>`$()\r\n]*)?$/.test(run)))
    .map(([key, run]) => [key, (key.endsWith('.process') ? from : from.replace(/%/g, '%%')) + run]);   // clean、smudge 里 git 把 %% 读成 %，process 照原样
}

// ── git ─────────────────────────────────────────────────────────────────────────────────────────────
// 钩子、签名、文件监视、自动回收都关掉：这些是如意自己的调用，不受仓库配置牵连，也不替用户触发任何东西。
// 钩子到“正在运行的程序”里面去找：那是一个文件，谁也放不进东西。空文件夹不行，agent-worktrees 是文件工具写得进去的地方(同 11 GIT_READ_ONLY_FLAGS)。
async function subwsGit(cwd, args, { index, input, ok = [0], signal, timeout = 300000 } = {}) {
  const key = subwsKey(cwd), copy = subwsCopies.get(key);
  const state = copy || pathWithinRoot(key, subwsKey(paths.agentWorktrees)) ? await subwsGitState(cwd, copy) : '';
  if (state) throw subwsGitStateError(cwd, state);
  const filters = copy && !SUBWS_UNFILTERED.test(args.join(' ')) ? await subwsProjectFilters(cwd, copy.project, signal) : [];
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('stopped'), { name: 'AbortError' }));
    const env = { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true',
      GIT_AUTHOR_NAME: 'Ruyi Agent', GIT_AUTHOR_EMAIL: 'agent@ruyi.local', GIT_COMMITTER_NAME: 'Ruyi Agent', GIT_COMMITTER_EMAIL: 'agent@ruyi.local' };
    for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX']) delete env[key];
    if (copy) Object.assign(env, { GIT_DIR: copy.dir, GIT_COMMON_DIR: subwsCommon(copy), GIT_WORK_TREE: path.resolve(cwd) });
    // 经环境变量给，不用 -c：过滤器的名字里可以有等号。
    const given = Number(env.GIT_CONFIG_COUNT) || 0;
    filters.forEach(([key, run], i) => Object.assign(env, { ['GIT_CONFIG_KEY_' + (given + i)]: key, ['GIT_CONFIG_VALUE_' + (given + i)]: run, GIT_CONFIG_COUNT: String(given + i + 1) }));
    if (index) env.GIT_INDEX_FILE = index;
    // 只取了一部分内容的克隆：核对时缺什么就当不知道，不去连用户的服务器。检出和合并真要用到的照取。
    if (!args.includes('worktree') && !args.includes('merge-tree')) env.GIT_NO_LAZY_FETCH = '1';
    const child = cp.spawn(programToStart('git', { cwd }), ['-C', cwd, '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false',
      '-c', 'core.hooksPath=' + process.execPath, '-c', 'commit.gpgsign=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
      '-c', 'core.safecrlf=false', '-c', 'advice.detachedHead=false', ...args], { windowsHide: true, env });
    const out = [], err = [];
    let failure = null;
    const stop = error => { failure ||= error; killChildTree(child.pid); };
    const timer = setTimeout(stop, timeout, subwsFail('error', 'git ' + args[0] + ' timed out'));
    const abort = () => stop(Object.assign(new Error('stopped'), { name: 'AbortError' }));
    signal?.addEventListener('abort', abort, { once: true });
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => { if (err.length < 200) err.push(chunk); });
    child.on('error', error => { done(); reject(failure || error); });
    child.on('close', code => {
      done();
      const stderr = Buffer.concat(err).toString('utf8').trim();
      if (failure) return reject(failure);
      if (!ok.includes(code)) return reject(Object.assign(new Error(`git ${args[0]}: ${stderr.slice(0, 500) || 'exit ' + code}`), { gitStderr: stderr, exitCode: code }));
      resolve({ code, out: Buffer.concat(out), stderr });
    });
    child.stdin.on('error', () => { /* git 先退出时管道已断，结果看退出码 */ });
    child.stdin.end(input == null ? '' : input);
  });
}
const subwsText = async (cwd, args, options) => (await subwsGit(cwd, args, options)).out.toString('utf8').trim();
const subwsList = async (cwd, args, options) => (await subwsGit(cwd, args, options)).out.toString('utf8').split('\0').filter(Boolean);
const subwsPathInput = names => names.map(name => name + '\0').join('');

async function subwsVersion() {
  subwsGitVersion ||= subwsText(os.tmpdir(), ['--version'], { timeout: 20000 }).then(text => (/(\d+)\.(\d+)/.exec(text) || []).slice(1, 3).map(Number), () => []);
  const version = await subwsGitVersion;
  if (!version.length) subwsGitVersion = null;       // 装好 git 之后不用重启
  return version;
}
// 逐项 raw 差异；renames 关掉，改名就是一删一增。
async function subwsDiff(cwd, from, to) {
  const parts = (await subwsGit(cwd, ['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-abbrev', from, to])).out.toString('utf8').split('\0');
  const rows = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [oldMode, mode, oldOid, oid, status] = parts[i].replace(/^:/, '').split(' ');
    rows.push({ path: parts[i + 1], oldMode, mode, oldOid, oid, status: status[0] });
  }
  return rows;
}

// ── 能不能开 ────────────────────────────────────────────────────────────────────────────────────────
const subwsExists = target => fsp.lstat(target).then(() => true, () => false);
async function subwsMidMerge(gitDir) {
  for (const mark of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'BISECT_LOG']) if (await subwsExists(path.join(gitDir, mark))) return true;
  return false;
}
async function subwsInspect(cwd, signal) {
  const version = await subwsVersion();
  if (!version.length) throw subwsFail('no_git', 'Git was not found');
  if (version[0] < SUBWS_LIMITS.git[0] || (version[0] === SUBWS_LIMITS.git[0] && version[1] < SUBWS_LIMITS.git[1])) throw subwsFail('git_old', 'Git is older than ' + SUBWS_LIMITS.git.join('.'));
  let facts;
  try { facts = (await subwsText(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--show-prefix'], { signal })).split(/\r?\n/); }
  catch (error) { if (error.name === 'AbortError') throw error; throw subwsFail('no_repository', 'The folder is not a Git repository'); }
  const root = path.resolve(facts[0]), gitDir = path.resolve(facts[1]), prefix = String(facts[2] || '').replace(/\/$/, '');
  const real = await realpathForContainment(root);
  const store = await realpathForContainment(paths.agentWorktrees);
  if (pathWithinRoot(store, real) || pathWithinRoot(real, store)) throw subwsFail('data_root_inside', 'The project contains the data folder of the workbench');
  const [head, headTree, name] = (await subwsText(root, ['rev-parse', 'HEAD^{commit}', 'HEAD^{tree}', '--abbrev-ref', 'HEAD'], { signal }).catch(() => '')).split(/\r?\n/);
  if (!head) throw subwsFail('no_commit', 'The repository has no commit yet');
  if (prefix && (await subwsGit(root, ['check-ignore', '-q', '--', prefix], { ok: [0, 1], signal })).code === 0) throw subwsFail('no_repository', 'The repository ignores this folder');
  if (await subwsMidMerge(gitDir)) throw subwsFail('mid_merge', 'A merge or rebase is not finished');
  if (await subwsText(root, ['config', '--bool', '--get', 'core.sparseCheckout'], { ok: [0, 1], signal }) === 'true') throw subwsFail('sparse', 'Sparse checkout');
  // 工作目录是联接或映射盘时，git 给的是真实位置，而助手看到、写进命令里的是用户给的那个写法。
  let given = path.resolve(cwd);
  for (let depth = prefix ? prefix.split('/').length : 0; depth > 0; depth--) given = path.dirname(given);
  return { root, real, gitDir, prefix, head, headTree, branch: name === 'HEAD' ? '' : name, given: subwsKey(given) === subwsKey(root) ? '' : given };
}
// Unreal 与 Unity 工程：复制一份要重新编译和导入，而且编辑器开着的是原来那份。
async function subwsEditorProject(dirs) {
  for (const dir of new Set(dirs)) {
    if ((await fsp.readdir(dir).catch(() => [])).some(name => /\.uproject$/i.test(name)) || await subwsExists(path.join(dir, 'ProjectSettings', 'ProjectVersion.txt'))) return true;
  }
  return false;
}
// 换个地方就不再是原来那回事的项目：清单指着仓库外面的文件；Python 包用不留痕迹的方式(可编辑安装)装在别处，测试跑的会是项目里那份。
async function subwsCheckManifests(repo, names, signal) {
  for (const name of names.filter(file => SUBWS_MANIFEST.test(file)).slice(0, 1000)) {
    signal?.throwIfAborted();
    const full = subwsJoin(repo.root, name), text = await fsp.readFile(full, 'utf8').catch(() => '');
    if (/(^|\/)pyproject\.toml$/i.test(name) && /^\s*\[(?:build-system|tool\.poetry)\]/m.test(text) && !/setuptools/i.test(text)) throw subwsFail('python_env', name);
    for (const [ref] of text.matchAll(/(?:\.\.[\\/]+)+[^\s"'`;,<>|*?(){}[\]$]*/g)) {
      const target = path.resolve(path.dirname(full), ref);
      if (!pathWithinRoot(target, repo.root) && !pathWithinRoot(repo.root, target) && await subwsExists(target)) throw subwsFail('outside', name + ' -> ' + ref);
    }
  }
}
async function subwsCheckContent(repo, auto, signal) {
  if ((await subwsList(repo.root, ['ls-files', '-z', '--unmerged'], { signal })).length) throw subwsFail('mid_merge', 'Unmerged files');
  if (!auto) return [];   // 明说要 worktree 的：慢一点、少一点东西都照开，和从前一样
  if (await subwsExists(path.join(repo.root, '.gitmodules'))) throw subwsFail('submodules', 'The repository has submodules');
  const names = [...new Set(await subwsList(repo.root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { signal }))];
  if (names.length > SUBWS_LIMITS.files) throw subwsFail('too_many_files', names.length + ' files');
  // 如意的数据目录往往比项目的路径长。原来放得下、到了那边超过 260 个字符的，很多工具打不开。
  const longest = names.reduce((max, name) => Math.max(max, name.length), 0) + 1;
  if (process.platform === 'win32' && paths.agentWorktrees.length + 11 + longest > 259 && repo.root.length + longest <= 259) throw subwsFail('long_paths', longest + ' characters');
  const python = names.find(name => /(^|\/)(pyvenv\.cfg$|conda-meta\/|[^/]+\.egg-info\/)/i.test(name));
  if (python) throw subwsFail('python_env', python);
  await subwsCheckManifests(repo, names, signal);
  // 过滤器（LFS 之类）在另一份文件夹里要跑外部程序、取大文件，说不准会怎样。
  for (const file of await subwsFiltered(repo.root, names, signal)) throw subwsFail('filters', file);
  let bytes = 0;
  for (const row of await subwsList(repo.root, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=dirty'], { signal })) {
    bytes += (await fsp.lstat(subwsJoin(repo.root, row.slice(3))).catch(() => null))?.size || 0;
    if (bytes > SUBWS_LIMITS.changedBytes) throw subwsFail('too_large', 'Too much uncommitted content');
  }
  return names;
}
// 忽略清单里的内容分四种：依赖目录（联接过去）、工具的缓存（不管）、普通文件（复制）、换个地方就不可信或太大的。
// 最后一种：auto 抛出原因，整个不开；明说要开的(asked)和看助手文件夹时(look)逐条记在 left 里，其余照旧。
async function subwsIgnored(dir, { signal, mode = 'auto' } = {}) {
  const out = { links: [], files: [], bytes: 0, left: [] };
  let part;
  const problem = (code, rel) => { if (mode === 'auto') throw subwsFail(code, rel); part.left.push({ path: rel, reason: code }); };
  const visit = async rel => {
    const name = path.posix.basename(rel), full = subwsJoin(dir, rel);
    const stat = await fsp.lstat(full).catch(() => null);
    if (!stat) return;
    if (stat.isSymbolicLink()) return problem('links', rel);
    if (stat.isDirectory()) {
      if (SUBWS_LINKED_DIRS.has(name)) { part.links.push(rel); return; }
      if (SUBWS_CACHE_DIRS.has(name.toLowerCase())) return;
      if (name === '.git') return problem('submodules', rel);
      if (name === 'conda-meta' || /\.egg-info$/i.test(name)) return problem('python_env', rel);
      // Rust 的 target 太大，不复制；没有它就得从头编译，慢到命令超时。
      if (name === 'target' && await subwsExists(path.join(path.dirname(full), 'Cargo.toml'))) return mode === 'look' ? undefined : problem('build_tree', rel);
      signal?.throwIfAborted();
      const children = await fsp.readdir(full);
      if (children.includes('pyvenv.cfg')) return problem('python_env', rel);
      if (children.includes('CMakeCache.txt')) return problem('build_tree', rel);
      for (const child of children) await visit(rel + '/' + child);
      return;
    }
    if (!stat.isFile()) return;
    if (name === 'pyvenv.cfg') return problem('python_env', rel);
    if (name === 'CMakeCache.txt') return problem('build_tree', rel);
    part.files.push({ path: rel, size: stat.size, mtimeMs: Math.round(stat.mtimeMs) });
    part.bytes += stat.size;
    const count = out.files.length + part.files.length;
    if (mode === 'look' ? count > SUBWS_LIMITS.seenFiles : count > SUBWS_LIMITS.ignoredFiles || out.bytes + part.bytes > SUBWS_LIMITS.ignoredBytes) throw subwsFail('large_ignored', rel);
  };
  for (const entry of await subwsList(dir, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], { signal })) {
    const rel = entry.replace(/\/$/, '');
    part = { links: [], files: [], bytes: 0, left: [] };
    try { await visit(rel); }
    catch (error) {
      if (mode === 'auto' || error.subws !== 'large_ignored') throw error;
      part = { links: [], files: [], bytes: 0, left: [{ path: rel, reason: 'large_ignored' }] };   // 装不下的整项留下，别的照带
    }
    for (const key of ['links', 'files', 'left']) for (const row of part[key]) out[key].push(row);
    out.bytes += part.bytes;
  }
  return out;
}
// git 记不住空文件夹，命令却常常要它在(往 output/ 里写)。links：没被忽略的目录联接。
async function subwsScanDirs(dir, skip = []) {
  const empty = [], links = [], left = new Set(skip);
  let budget = SUBWS_LIMITS.seenDirs;
  const visit = async rel => {
    if (--budget < 0) return;
    const entries = await fsp.readdir(subwsJoin(dir, rel), { withFileTypes: true }).catch(() => null);
    if (!entries || rel && entries.some(entry => entry.name === '.git')) return;
    if (!entries.length && rel) empty.push(rel);
    for (const entry of entries) {
      const child = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink() && !SUBWS_LINKED_DIRS.has(entry.name) && !left.has(child) && await fsp.stat(subwsJoin(dir, child)).then(stat => stat.isDirectory(), () => false)) links.push(child);
      if (entry.isDirectory() && entry.name !== '.git' && !SUBWS_LINKED_DIRS.has(entry.name) && !SUBWS_CACHE_DIRS.has(entry.name.toLowerCase()) && !left.has(child)) await visit(child);
    }
  };
  await visit('');
  return { empty, links };
}
async function subwsHash(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex').slice(0, 32);
}

// ── 快照 ────────────────────────────────────────────────────────────────────────────────────────────
// 工作文件此刻的样子变成一个不挂在任何分支上的提交。用户的索引只被复制，不被改。
async function subwsWithIndex(work) {
  const index = path.join(paths.agentWorktrees, '.index-' + subwsRandom());
  try { return await work(index); }
  finally {
    await fsp.rm(index, { force: true }).catch(() => {});
    await fsp.rm(index + '.lock', { force: true }).catch(() => {});
  }
}
// 把文件夹现在的样子放进索引。返回读不了的(别的程序独占着、还没有提交的内嵌仓库)：跳过它们，别的照放。
async function subwsAddAll(dir, { index, links = [], signal }) {
  // git add 会顺着联接进到别处的文件夹里去：忽略规则挡不住的（助手改过规则），由我们排除。
  // 登记过的内嵌仓库(子模块)也排除：git add 会在里面另起一个 git status，照那里的配置跑过滤器，而那里的 .git 同样改得了。
  // 要的只是它现在在哪个提交，update-index 只读这个。
  const nested = (await subwsList(dir, ['ls-files', '-s', '-z'], { index, signal })).filter(row => row.startsWith('160000 ')).map(row => row.slice(row.indexOf('\t') + 1));
  const ignored = new Set(links.length ? await subwsList(dir, ['check-ignore', '-z', '--stdin'], { index, signal, ok: [0, 1], input: subwsPathInput(links) }) : []);
  const done = await subwsGit(dir, ['add', '-A', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'],
    { index, signal, ok: [0, 1], input: subwsPathInput(['.', ...links.filter(rel => !ignored.has(rel)).concat(nested).map(rel => ':(top,exclude,literal)' + rel)]) });
  if (nested.length) await subwsGit(dir, ['update-index', '--add', '--remove', '-z', '--stdin'], { index, signal, input: subwsPathInput(nested) });
  const out = [];
  // Windows 上名叫 nul、con 的文件是命令里写错了重定向留下的，谁也打不开它：不算成果。
  const junk = rel => process.platform === 'win32' && /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(path.posix.basename(rel));
  for (const [, file, inner] of done.code ? done.stderr.matchAll(/^error: (?:unable to index file '(.+)'|'(.+)\/' does not have a commit checked out)$/gm) : []) {
    const rel = (file || inner).replace(/\/$/, '');
    if (!junk(rel) && !out.some(row => row.path === rel) && await subwsExists(subwsJoin(dir, rel))) out.push({ path: rel, reason: inner || /\/$/.test(file) ? 'nested_repo' : 'in_use' });
  }
  if (done.code && !out.length && !/^error: (?:unable to index file|open\()/m.test(done.stderr)) throw Object.assign(new Error('git add: ' + done.stderr.slice(0, 500)), { gitStderr: done.stderr });
  return out;
}
// git 拿索引文件自己的修改时间判断哪些条目不能只看时间和大小(racy git)：和索引同一瞬间写下、大小又没变的文件要重新读内容。
// 副本的时间一新，这些改动就被当成没改，漏掉用户或助手的内容。Windows 复制文件本来就保留时间，Linux 不保留，所以自己带过去；
// 舍到整毫秒：只会多读几个文件，不会少读。
async function subwsCopyIndex(from, to) {
  for (let left = 3; ; left--) {
    let before;
    try { before = await fsp.stat(from); await fsp.copyFile(from, to); }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    const after = await fsp.stat(from).catch(() => null);
    const at = Math.floor(before.mtimeMs) / 1000;
    await fsp.utimes(to, at, at);
    // 复制的当口别的 git 换了索引：重来一次，免得旧时间配新内容。旧时间只会让 git 多读，最后一次就这样用。
    if (!left || after && after.mtimeMs === before.mtimeMs && after.size === before.size) return true;
  }
}
async function subwsSnapshot(dir, { parent, base, links = [], signal, message, staged = false }, use) {
  return subwsWithIndex(async index => {
    const gitDir = path.resolve(await subwsText(dir, ['rev-parse', '--absolute-git-dir'], { signal }));
    const own = await subwsCopyIndex(path.join(gitDir, 'index'), index);
    // 用户暂存成什么样，助手那份的索引也照着来(见 subwsShowState)。noted：只登记过(git add -N)的新文件，写不进树里。
    const noted = staged && own ? await subwsList(dir, ['diff-files', '--name-only', '--diff-filter=A', '--ignore-submodules=dirty', '-z'], { index, signal }) : [];
    const stagedTree = !staged ? '' : own ? await subwsText(dir, ['write-tree'], { index, signal }) : await subwsText(dir, ['rev-parse', 'HEAD^{tree}'], { signal });
    // 标了 assume-unchanged / skip-worktree 的文件 git add 会跳过，换一份干净索引才拍得到它们现在的内容。
    if (!own || (await subwsList(dir, ['ls-files', '-v', '-z'], { index, signal })).some(row => /^[a-zS] /.test(row))) {
      await fsp.rm(index, { force: true });
      await subwsGit(dir, ['read-tree', 'HEAD'], { index, signal });
    }
    const unread = await subwsAddAll(dir, { index, links, signal });
    if (unread.length && base) {
      // 读不了就不知道变没变：照起点的样子放着，由调用的人把它们点出来。
      const known = (await subwsList(dir, ['ls-tree', '-r', '-z', base], { signal })).filter(row => { const file = row.slice(row.indexOf('\t') + 1); return unread.some(({ path: left }) => file === left || file.startsWith(left + '/')); });
      if (known.length) await subwsGit(dir, ['update-index', '--add', '-z', '--index-info'], { index, signal, input: subwsPathInput(known) });
    }
    let tree = await subwsText(dir, ['write-tree'], { index, signal });
    // 还在磁盘上、只是后来被忽略规则挡住的文件，不是删掉了。
    const hidden = [];
    if (base) for (const row of await subwsDiff(dir, base, tree)) if (row.status === 'D' && (await fsp.lstat(subwsJoin(dir, row.path)).catch(() => null))?.isFile()) hidden.push(row.path);
    if (hidden.length) {
      await subwsGit(dir, ['--literal-pathspecs', 'add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'], { index, signal, input: subwsPathInput(hidden) });
      tree = await subwsText(dir, ['write-tree'], { index, signal });
    }
    const commit = await subwsText(dir, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message || 'Ruyi: snapshot'], { index, signal });
    return use({ tree, commit, index, noted, unread, staged: stagedTree });
  });
}
// 从项目里逐字节拿文件(换行、过滤器去掉的内容都照项目里的)。拍完快照之后用户可能又存过：拿到的不是快照里那份，就改用快照里的，
// 否则他刚写的会被当成助手的改动。files：[{ path, oid, eol }]。
async function subwsCopyExact(iso, files, commit, signal) {
  const taken = [], bad = [];
  for (const file of files) {
    const target = subwsJoin(iso.path, file.path);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(subwsJoin(iso.repoRoot, file.path), target).then(() => taken.push(file), () => bad.push(file));
  }
  if (taken.length) {
    const now = (await subwsText(iso.path, ['hash-object', '--stdin-paths'], { signal, input: taken.map(file => file.path + '\n').join('') })).split('\n');
    taken.forEach((file, i) => { if (now[i] !== file.oid) bad.push(file); });
  }
  for (const file of bad) {
    const bytes = await subwsBlob(iso.path, commit, file.path), live = await fsp.readFile(subwsJoin(iso.repoRoot, file.path)).catch(() => null);
    await fsp.writeFile(subwsJoin(iso.path, file.path), file.eol === 'lf' ? Buffer.from(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1') : live ? subwsSameEol(live, bytes) : bytes);
  }
}
// 这些文件里哪些有过滤器(密码、笔记本输出、LFS)：存进 Git 的和磁盘上的不是一回事。
async function subwsFiltered(root, names, signal) {
  const attrs = names.length ? await subwsList(root, ['check-attr', '-z', '--stdin', 'filter'], { input: subwsPathInput(names), signal }) : [], out = new Set();
  for (let i = 2; i < attrs.length; i += 3) if (!['unspecified', 'unset'].includes(attrs[i])) out.add(attrs[i - 2]);
  return out;
}
// 从一份快照里去掉几处改动(换回起点的样子)，得到一个新的提交。
async function subwsWithout(iso, tree, rows, message) {
  return subwsWithIndex(async index => {
    await subwsGit(iso.path, ['read-tree', tree], { index });
    if (rows.length) await subwsGit(iso.path, ['update-index', '-z', '--index-info'], { index, input: rows.map(row => `${row.status === 'A' ? 0 : row.oldMode} ${row.oldOid}\t${row.path}\0`).join('') });
    const next = await subwsText(iso.path, ['write-tree'], { index });
    return { tree: next, commit: await subwsText(iso.path, ['commit-tree', next, '-p', iso.base, '-m', message], { index }) };
  });
}
// 起点的快照不在任何分支上：用一条【只属于这个工作树】的引用（refs/worktree/）连同它的 reflog 保住它，平常的清理不会清掉；文件夹删掉，引用自然没了。
// 不放在共用的引用里：那样用户 git push --mirror 会把他没提交的内容一起推出去。
const subwsRef = iso => 'refs/worktree/ruyi-' + path.basename(iso.path);
async function subwsKeep(iso, commit) {
  subwsLatest.set(subwsKey(iso.path), iso);
  // 起点要换了：有意改的仍是有意改的，别的不再有说法。
  if (iso.edited) {
    const before = await subwsUncommitted(iso), edits = await subwsEdits(iso, [...before.keys()], before), meant = new Set([...edits].filter(([, edit]) => edit === 'meant').map(([file]) => subwsFold(file)));
    for (const rel of Object.keys(iso.edited)) if (meant.has(rel)) iso.edited[rel].from = ['kept']; else delete iso.edited[rel];
  }
  await subwsGit(iso.path, ['update-ref', '--create-reflog', subwsRef(iso), commit]);
  const [now, committed] = (await subwsText(iso.path, ['rev-parse', commit + '^{tree}', iso.head + '^{tree}'])).split(/\s+/);
  Object.assign(iso, { base: commit, dirty: now !== committed || !!iso.staged && now !== iso.staged });
  iso.traces = Object.fromEntries(await subwsTraces(iso, await subwsUncommitted(iso)));
}
// 起点里哪些路径有还没提交的内容：和上一次提交比、和暂存的样子比，有一处不同就算。每次现算，中途带进来的、重试时带进来的都在内。
// 值是三处各自的内容(git 的编号)，那里没有这个文件就是 ''。
async function subwsUncommitted(iso) {
  const out = new Map(), id = oid => /^0+$/.test(oid) ? '' : oid;
  for (const [key, from] of [['head', iso.head], ['staged', iso.staged]]) {
    if (from) for (const row of await subwsDiff(iso.path, from, iso.base)) {
      const base = id(row.oid), at = out.get(row.path) || { head: base, staged: base, base };
      at[key] = id(row.oldOid); out.set(row.path, at);
    }
  }
  // 助手自己中途合进去的，不是用户的：它可以再改回来。用户后来又改过的话，内容就对不上了。
  for (const [file, oid] of Object.entries(iso.own || {})) if (out.get(file)?.base === oid) out.delete(file);
  return out;
}
// 副本的索引里留着的还原痕迹：我们放进去的条目，和磁盘上内容不同的都没有时间戳。有了时间戳，或者换成了上一次提交的内容，
// 说明 git 把它写回过(checkout、restore、reset --hard、stash)，哪怕之后又被改写。index：条目后来被 git add 换过，看不出来了。
async function subwsTraces(iso, uncommitted) {
  const out = new Map();
  if (!uncommitted.size) return out;
  const text = (await subwsGit(iso.path, ['ls-files', '-s', '--debug', '-z'])).out.toString('utf8');
  for (const [, oid, file, mtime, size] of text.matchAll(/\d{6} ([0-9a-f]+) \d\t([^\0]*)\0  ctime: [^\n]*\n  mtime: (\d+:\d+)\n[^\n]*\n[^\n]*\n  size: (\d+)/g)) {
    const was = uncommitted.get(file);
    if (!was) continue;
    if (oid !== was.base && mtime !== '0:0' && (oid === was.staged || oid === was.head)) out.set(file, `git ${mtime} ${size}`);
    else if (oid !== was.staged) out.set(file, 'index ' + oid);
  }
  return out;
}
// 助手用 git 看到的要和项目里一样：HEAD 是用户的提交，索引是用户暂存的样子，没提交的改动照样显示成没提交。
async function subwsShowState(iso, head, { staged, noted }, commit) {
  // 暂存的样子(一棵树)也要保住：合并时要拿它比。
  const refs = [iso.head !== head && `update HEAD ${head}\n`, iso.staged !== staged && `update ${subwsRef(iso)}-staged ${staged}\n`, commit && `update ${subwsRef(iso)} ${commit}\n`].filter(Boolean).join('');
  if (refs) await subwsGit(iso.path, ['update-ref', '--no-deref', '--create-reflog', '--stdin'], { input: refs });
  // 先照磁盘上的样子记一遍(换行不同、刚写进来的文件，时间戳都对上)，再换成用户的索引：没改过的文件不会显示成改过。
  await subwsAddAll(iso.path, { links: [...(iso.links || []), ...(iso.detached || [])] });
  await subwsGit(iso.path, ['read-tree', '-m', '-i', staged]);   // -m：内容一样的条目留着时间戳，之后不必整份重读；-i：只换索引，不管磁盘上的文件
  if (noted.length) await subwsGit(iso.path, ['--literal-pathspecs', 'add', '-N', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: subwsPathInput(noted), ok: [0, 1, 128] });
  Object.assign(iso, { head, staged });
}

// ── 打开 ────────────────────────────────────────────────────────────────────────────────────────────
// 依赖目录逐项联接而不是整个联接：工具写在里面的缓存留在各自文件夹里，指回项目内部的包（工作区式仓库）改指助手自己那份。
async function subwsLinkModules(from, to, repo, folder, nested = false) {
  await fsp.mkdir(to, { recursive: true });
  for (const entry of await fsp.readdir(from, { withFileTypes: true })) {
    if (SUBWS_MODULE_CACHES.has(entry.name)) continue;
    const source = path.join(from, entry.name), target = path.join(to, entry.name);
    if (!nested && entry.name.startsWith('@') && entry.isDirectory()) { await subwsLinkModules(source, target, repo, folder, true); continue; }
    if (entry.isFile()) { await fsp.copyFile(source, target); continue; }
    let real = source;
    if (entry.isSymbolicLink()) {
      real = await fsp.realpath(source).catch(() => '');
      if (!real) continue;
      if (!(await fsp.stat(real)).isDirectory()) { await fsp.copyFile(real, target); continue; }
      const inside = path.relative(repo.real, real);
      if (pathWithinRoot(real, repo.real) && !inside.split(path.sep).some(part => SUBWS_LINKED_DIRS.has(part))) real = path.join(folder, inside);
    }
    await fsp.symlink(real, target, 'junction');
  }
}
async function subwsDetachLinks(iso) {
  for (const rel of iso.links || []) {
    const dir = subwsJoin(iso.path, rel);
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });   // 联接本身没了，指向的内容不动
    await fsp.mkdir(dir, { recursive: true });
  }
  iso.detached = [...new Set([...(iso.detached || []), ...(iso.links || [])])];
  iso.links = [];
}
async function subwsOpen({ cwd, auto, sessionId, runId, nodeId, signal, intent = '' }) {
  await fsp.mkdir(paths.agentWorktrees, { recursive: true });
  await subwsSweep().catch(() => {});
  const repo = await subwsInspect(cwd, signal);
  if (auto && await subwsEditorProject([repo.root, path.resolve(cwd)])) throw subwsFail('editor_project', 'An Unreal or Unity project');
  return runKeyedChain(subwsRepoChains, subwsKey(repo.real), async () => {
    signal?.throwIfAborted();
    const names = await subwsCheckContent(repo, auto, signal);
    const kept = (await fsp.readdir(paths.agentWorktrees)).filter(name => name.endsWith('.json')).length;
    if (kept >= SUBWS_LIMITS.folders) throw subwsFail('too_many_folders', kept + ' folders');
    // 明说要 worktree 的照旧给开：带不过去的写进给助手的说明，别的照带。
    const ignored = await subwsIgnored(repo.root, { signal, mode: auto ? 'auto' : 'asked' });
    // 改数据库的活要在项目里做：副本里的数据库不会带回来。
    // git 会顺着没被忽略的联接把别处的文件夹整个收进来，写进去的又合不回去：默认留在项目里，明说要开的不带它。
    const { empty, links: found } = await subwsScanDirs(repo.root, ignored.left.map(row => row.path)), outer = [];
    for (const rel of found) {   // 真的符号链接 git 只记一个链接，不进去；目录联接它会进去
      const seen = await subwsList(repo.root, ['--literal-pathspecs', 'ls-files', '-co', '--exclude-standard', '-z', '--', rel], { signal });
      if (seen.length !== 1 || seen[0] !== rel) outer.push(rel);
    }
    if (outer.length && auto) throw subwsFail('links', outer[0]);
    for (const rel of outer) ignored.left.push({ path: rel, reason: 'links' });
    const databases = ignored.files.some(file => SUBWS_DATABASE.test(file.path)) || names.some(file => SUBWS_DATABASE.test(file));
    if (auto && databases && SUBWS_DATABASE_WORK.test(intent)) throw subwsFail('needs_project', 'Work on a database in the project');
    const name = subwsRandom(), folder = path.join(paths.agentWorktrees, name);
    const iso = { mode: 'worktree', v: 2, auto, status: 'running', path: folder, repoRoot: repo.root, prefix: repo.prefix, base: '', head: '', branch: repo.branch, createdAt: nowIso(), links: [], left: ignored.left.slice(0, SUBWS_LIMITS.listed), ...(outer.length ? { outer } : {}), ...(databases ? { databases } : {}), ...(repo.given ? { given: repo.given } : {}) };
    let staged = null;
    try {
      await subwsSnapshot(repo.root, { parent: repo.head, links: outer, signal, message: 'Ruyi: project as the helper found it', staged: true }, async snap => {
        if (auto && snap.unread.length) throw subwsFail('error', 'Cannot read ' + snap.unread[0].path);
        for (const row of snap.unread) iso.left.push(row);
        const tree = (await subwsList(repo.root, ['ls-tree', '-r', '-l', '-z', snap.tree], { signal })).map(row => /^(\d+) \S+ (\S+) +(\S+)\t([^]*)$/.exec(row)).filter(Boolean);
        if (auto && tree.some(row => row[1] === '160000')) throw subwsFail('submodules', 'A repository inside the project');
        const bytes = tree.reduce((sum, row) => sum + (Number(row[3]) || 0), 0);
        if (auto && bytes > SUBWS_LIMITS.bytes) throw subwsFail('too_large', bytes + ' bytes');
        const disk = await fsp.statfs(paths.agentWorktrees);
        if (disk.bavail * disk.bsize < Math.max(SUBWS_LIMITS.freeBytes, 3 * (bytes + ignored.bytes))) throw subwsFail('disk', 'Not enough free disk space');
        iso.base = snap.commit; iso.dirty = snap.tree !== repo.headTree || snap.tree !== snap.staged; staged = snap;
        await fsp.writeFile(subwsMetaFile(folder), JSON.stringify({ v: 1, auto, sessionId, runId, nodeId, repoRoot: repo.root, createdAt: iso.createdAt }));
        await subwsGit(repo.root, ['worktree', 'add', '--detach', folder, snap.commit], { signal });
        iso.git = await subwsGitFile(folder);
        subwsCopies.set(subwsKey(folder), { ...iso.git, project: repo.root });
        // 检出会按仓库设置转换换行；项目里那份不是这个样子的，逐字节换成项目里的。
        const eol = async (dir, index) => new Map((await subwsList(dir, ['ls-files', '--eol', '-z'], { index, signal })).map(row => [row.slice(row.indexOf('\t') + 1), /w\/(\S*)/.exec(row)?.[1]]));
        const mine = await eol(folder), theirs = await eol(repo.root, snap.index), files = tree.filter(row => row[1].startsWith('100'));
        const filtered = auto ? new Set() : await subwsFiltered(repo.root, files.map(row => row[4]), signal);
        await subwsCopyExact(iso, files.filter(([, , , , file]) => mine.has(file) && (filtered.has(file) || theirs.get(file) && mine.get(file) !== theirs.get(file))).map(([, , oid, , file]) => ({ path: file, oid, eol: theirs.get(file) })), snap.commit, signal);
        for (const file of [...filtered].slice(0, 500)) { const hash = await subwsHash(subwsJoin(folder, file)).catch(() => ''); if (hash) (iso.hidden ||= {})[file] = hash; }
      });
      await subwsShowState(iso, repo.head, staged, iso.base);
      // 记下内容的指纹：带回来之前要知道项目里那份在这期间动没动过，只看大小和时间不够。
      const copies = {};
      let failure = null;
      await mapPool(ignored.files, 8, async file => {
        if (failure || signal?.aborted) return;
        const from = subwsJoin(repo.root, file.path), to = subwsJoin(folder, file.path);
        try {
          await fsp.mkdir(path.dirname(to), { recursive: true });
          await fsp.copyFile(from, to);
          await fsp.utimes(to, new Date(file.mtimeMs), new Date(file.mtimeMs));
          copies[file.path] = [file.size, file.mtimeMs, await subwsHash(to)];
        } catch (error) {
          if (error.code === 'ENOENT' && !await subwsExists(from)) return;   // 临时文件，刚刚没了
          if (auto) { failure = error; return; }
          await fsp.rm(to, { force: true }).catch(() => {});
          iso.left.push({ path: file.path, reason: 'in_use' });
        }
      });
      signal?.throwIfAborted();
      if (failure) throw failure;
      for (const rel of empty) await fsp.mkdir(subwsJoin(folder, rel), { recursive: true });
      for (const rel of ignored.links) {
        signal?.throwIfAborted();
        iso.links.push(rel);
        await subwsLinkModules(subwsJoin(repo.root, rel), subwsJoin(folder, rel), repo, folder);
      }
      if (repo.prefix) await fsp.mkdir(subwsJoin(folder, repo.prefix), { recursive: true });
      await fsp.writeFile(subwsMetaFile(folder), JSON.stringify({ v: 1, auto, sessionId, runId, nodeId, repoRoot: repo.root, createdAt: iso.createdAt, copies, empty }));
      return iso;
    } catch (error) {
      await subwsRemove(iso);
      throw error;
    }
  });
}

// ── 删除 ────────────────────────────────────────────────────────────────────────────────────────────
async function subwsRemove(iso) {
  if (!iso?.path) return true;
  const folder = path.resolve(iso.path);
  if (!(await agentWorktreePathOwned(folder)) || subwsKey(folder) === subwsKey(paths.agentWorktrees)) return false;
  try {
    await removeAgentWorktree(iso.repoRoot, folder);
    await fsp.rm(subwsMetaFile(folder), { force: true });
    await fsp.rm(subwsGapFile(folder), { force: true });
    subwsLatest.delete(subwsKey(folder));
    subwsCopies.delete(subwsKey(folder));
    iso.path = '';
    return true;
  } catch {
    // 还有程序占着里面的文件：记一笔，下次打开或启动时再删。
    const meta = safeJsonParse(await fsp.readFile(subwsMetaFile(folder), 'utf8').catch(() => ''), null);
    if (meta && await fsp.writeFile(subwsMetaFile(folder), JSON.stringify({ ...meta, remove: true })).then(() => true, () => false)) iso.path = '';
    return false;
  }
}
// 又用过一次：保留期从现在重新算。保留到哪天，卡片和说明里都写着。
async function subwsUsed(iso) {
  if (!iso.path) { delete iso.keptUntil; return; }
  const file = subwsMetaFile(iso.path), meta = safeJsonParse(await fsp.readFile(file, 'utf8').catch(() => ''), null);
  if (!meta) return;
  await fsp.writeFile(file, JSON.stringify({ ...meta, usedAt: nowIso() })).catch(() => {});
  if (iso.auto) iso.keptUntil = new Date(Date.now() + SUBWS_LIMITS.keepMs).toISOString();
}
// 只碰有记录的文件夹。等用户决定的（显式 worktree）不算遗留，不会自己消失；所属的运行记录(或整条会话)删掉之后就没人能处理它了，一起清掉。
async function subwsSweep(force = false) {
  if (subwsSwept && !force) return subwsSwept;
  const work = async () => {
    for (const name of await fsp.readdir(paths.agentWorktrees).catch(() => [])) {
      if (name.startsWith('.index-')) {   // 崩溃时留下的临时索引
        const file = path.join(paths.agentWorktrees, name), stat = await fsp.stat(file).catch(() => null);
        if (stat && Date.now() - stat.mtimeMs > 24 * 3600 * 1000) await fsp.rm(file, { force: true }).catch(() => {});
        continue;
      }
      if (!/^[0-9a-f]{10}\.json$/.test(name)) continue;
      const folder = path.join(paths.agentWorktrees, name.slice(0, -5));
      const meta = safeJsonParse(await fsp.readFile(subwsMetaFile(folder), 'utf8').catch(() => ''), null);
      if (!meta || subwsInUse.has(subwsKey(folder))) continue;
      const live = activeAgentRuns.get(meta.runId)?.run?.nodes?.some(node => node.isolation?.path && subwsKey(node.isolation.path) === subwsKey(folder));
      const old = meta.auto && Date.now() - Math.max(Date.parse(meta.createdAt), Date.parse(meta.usedAt) || 0) > SUBWS_LIMITS.keepMs;
      const gone = !(await subwsExists(folder));
      const orphan = Date.now() - Date.parse(meta.createdAt) > 3600 * 1000 && !(await subwsExists(agentRunFile(meta.sessionId, meta.runId)));
      if (live || !(old || meta.remove || gone || orphan)) continue;
      if (!(await subwsRemove({ path: folder, repoRoot: meta.repoRoot })) || !old) continue;
      await subwsSaveNode(meta.sessionId, meta.runId, meta.nodeId, node => {
        if (node.isolation?.path && subwsKey(node.isolation.path) === subwsKey(folder)) Object.assign(node.isolation, { path: '', status: 'expired' });
      }).catch(() => {});
    }
  };
  subwsSwept = work();
  try { return await subwsSwept; } finally { setTimeout(() => { subwsSwept = null; }, 3600 * 1000).unref?.(); }
}

// ── 路径与命令 ──────────────────────────────────────────────────────────────────────────────────────
const SUBWS_TEXT_KEYS = new Set(['content', 'text', 'command', 'cmd', 'script', 'code', 'input', 'message', 'query', 'old_string', 'new_string', 'oldText', 'newText', 'replacement', 'body', 'prompt', 'task']);
const SUBWS_PATH_KEYS = /path|file|dir|folder|cwd|root|src|source|dest|target|^(?:from|to)$/i;
// 从自己的文件夹往外指的相对路径（..\旁边的仓库）照项目所在的位置算。
function subwsOutward(raw, iso, from = '') {
  if (path.isAbsolute(raw) || !/^\.\.(?:[\\/]|$)/.test(path.normalize(raw))) return null;
  const at = root => path.resolve(subwsJoin(root, iso.prefix || ''), from, raw);
  return pathWithinRoot(at(iso.path), iso.path) ? null : at(iso.given || iso.repoRoot);
}
async function subwsMapPath(raw, iso, key = 'path') {
  const at = await subwsPlaceOf(raw, iso, key);
  return !at ? null : at.to || (at.own ? null : path.join(iso.path, at.rel) + (/[\\/]$/.test(raw) ? path.sep : ''));
}
// 一个路径参数指的是项目里的哪一处(rel)；own：本来就写成自己那份里的；to：指到项目外面。都不是就 null。
async function subwsPlaceOf(raw, iso, key = 'path') {
  if (!raw || raw.length > 4096 || /[\r\n\0]/.test(raw)) return null;
  const isPath = SUBWS_PATH_KEYS.test(key), outward = isPath ? subwsOutward(raw, iso) : null;
  if (outward) return await subwsPlaceOf(outward, iso) || { to: outward };
  if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/|~(?:$|[\\/])|%[A-Za-z]+%)/.test(raw)) return isPath && !path.isAbsolute(raw) && !/[*?<>|"]/.test(raw) ? { own: true, rel: path.join(iso.prefix || '', raw) } : null;
  const abs = await resolveFileToolPath(raw, { workingDir: subwsJoin(iso.path, iso.prefix || '') }).catch(() => '');
  if (!abs) return null;
  if (pathWithinRoot(abs, iso.path)) return { own: true, rel: path.relative(iso.path, abs) };
  let rel = pathWithinRoot(abs, iso.repoRoot) ? path.relative(iso.repoRoot, abs) : null;
  if (rel === null) {
    const [real, root] = await Promise.all([realpathForContainment(abs), realpathForContainment(iso.repoRoot)]);
    if (pathWithinRoot(real, root)) rel = path.relative(root, real);
  }
  return rel === null ? null : { rel };
}
// only：自己那份里没有、项目里有的(没带过来的，或者开了之后才有的)。reads(key) 为真的参数直接用项目那份，别的只说明。
async function subwsMapArgs(value, iso, moved, key = '', only = [], reads = () => false) {
  if (typeof value === 'string') {
    const at = SUBWS_TEXT_KEYS.has(key) ? null : await subwsPlaceOf(value, iso, key);
    if (!at) return value;
    if (!at.to && at.rel && !await subwsExists(path.join(iso.path, at.rel))) {
      const there = path.join(iso.given || iso.repoRoot, at.rel);
      if (await subwsExists(there)) { only.push(there); if (reads(key)) return there; }
    }
    if (at.own) return value;
    const mapped = at.to || path.join(iso.path, at.rel) + (/[\\/]$/.test(value) ? path.sep : '');
    moved.push([value, mapped]);
    return mapped;
  }
  if (Array.isArray(value)) return Promise.all(value.map(item => subwsMapArgs(item, iso, moved, key, only, reads)));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [name, item] of Object.entries(value)) out[name] = await subwsMapArgs(item, iso, moved, name, only, reads);
  return out;
}
const subwsEscape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SUBWS_SEP = '[\\\\/]+';
function subwsRootPatterns(root) {
  const build = value => {
    const parts = value.split(/[\\/]+/).filter(Boolean).map(subwsEscape);
    if (/^[A-Za-z]:/.test(value)) {
      const drive = value[0];
      // 项目就是一个盘(映射盘 P:\)：盘符后面跟着分隔符才算。
      if (parts.length === 1) return [`(?<![A-Za-z0-9])${drive}:(?=[\\\\/])`, `(?<![\\w.:\\\\/])/(?:mnt/|cygdrive/)?${drive}(?=/)`];
      return [`(?<![A-Za-z0-9])${drive}:${SUBWS_SEP}${parts.slice(1).join(SUBWS_SEP)}`, `(?<![\\w.:\\\\/])/(?:mnt/|cygdrive/)?${drive}/+${parts.slice(1).join('/+')}`];
    }
    return [`(?<![\\w.~-])${SUBWS_SEP}${parts.join(SUBWS_SEP)}`];
  };
  const out = build(root), home = os.homedir();
  if (home && pathWithinRoot(root, home) && subwsKey(root) !== subwsKey(home)) {
    const rest = path.relative(home, root).split(path.sep).map(subwsEscape).join(SUBWS_SEP);
    out.push(`(?:(?<![\\w~])~|\\$HOME|\\$\\{HOME\\}|\\$env:(?:USERPROFILE|HOME)|\\$\\{env:(?:USERPROFILE|HOME)\\}|%USERPROFILE%|%HOMEDRIVE%%HOMEPATH%)${SUBWS_SEP}${rest}`);
  }
  return out;
}
// 文件夹后面跟着的是哪个文件。有引号按引号；没有就看哪一段真的存在(名字里可以有空格和括号)，从长的试起；都不存在按第一个空格切。
function subwsNamed(rest, quote, exists) {
  const clean = text => text.split(/[\\/]+/).filter(Boolean).join('/').replace(/[.:,]+$/, '');
  const end = /["'`]/.test(quote || '') ? rest.indexOf(quote) : -1;
  if (end >= 0) return clean(rest.slice(0, end));
  const line = /^[^\r\n"'`<>|*?]*/.exec(rest)[0].slice(0, 400), cuts = [...line.matchAll(/[\s;&(),]/g)].map(hit => hit.index).slice(0, 24);
  for (const cut of [line.length, ...cuts.slice().reverse()]) { const rel = clean(line.slice(0, cut)); if (rel && exists(rel)) return rel; }
  return clean(line.slice(0, cuts[0] ?? line.length));
}
// 命令里写了项目文件夹的路径就换成助手自己那份。C:\proj-old、C:\proj 2 这类同名开头的文件夹不算。
// keep(rel)：这一处不换；hit(rel)：换了哪一处；short:false：不管 8.3 短名(要逐个问文件系统，长文本里不做)。
function subwsRewrite(text, iso, { keep, hit, short = true } = {}) {
  const flags = process.platform === 'win32' ? 'gi' : 'g';
  let real = iso.repoRoot;
  try { real = fs.realpathSync.native(iso.repoRoot); } catch { /* 只按给的写法认 */ }
  const roots = [iso.repoRoot, real, iso.given].filter((root, i, all) => root && all.findIndex(other => other && subwsKey(other) === subwsKey(root)) === i);
  const styled = (match, folder) => {
    const unix = /^\/(mnt\/|cygdrive\/)?([A-Za-z])\//.exec(match);
    if (unix && /^[A-Za-z]:/.test(folder)) return '/' + (unix[1] || '') + folder[0].toLowerCase() + folder.slice(2).replace(/\\/g, '/');
    const slashes = /\\+/.exec(match)?.[0] || '';
    if (slashes.length > 1) return folder.replace(/\\/g, () => slashes);   // 转义过一次或几次的(JSON、源码里的字符串)
    return match.includes('/') && !match.includes('\\') ? folder.replace(/\\/g, '/') : folder;
  };
  let out = String(text);
  for (const root of roots) {
    let siblings = [];
    try { siblings = fs.readdirSync(path.dirname(root)).filter(name => name.toLowerCase().startsWith(path.basename(root).toLowerCase() + ' ')); } catch { /* 读不到上级就没有同名开头的可比 */ }
    const replace = (match, offset, whole) => {
      const rest = whole.slice(offset + match.length), after = rest.toLowerCase(), quote = whole[offset - 1];
      if (siblings.some(name => after.startsWith(name.slice(path.basename(root).length).toLowerCase()))) return match;
      if (keep || hit) {
        const rel = subwsNamed(rest, quote, rel => fs.existsSync(subwsJoin(root, rel)) || fs.existsSync(subwsJoin(iso.path, rel)));
        if (keep?.(rel)) return match;
        hit?.(rel);
      }
      return styled(match, iso.path);
    };
    for (const source of subwsRootPatterns(root))
      out = out.replace(new RegExp(source + '(?=$|[\\\\/\\s"\'`;|&<>()\\[\\]{},:*?!]|\\.(?:\\s|$))', flags), (...args) => replace(args[0], args[args.length - 2], args[args.length - 1]));
  }
  // 8.3 短名看不出是谁，只能问文件系统。
  if (short && process.platform === 'win32') out = out.replace(/[A-Za-z]:[\\/][^\s"'`;|&<>*?]*~\d[^\s"'`;|&<>*?]*/g, token => {
    for (let head = path.resolve(token), tail = []; ; tail.unshift(path.basename(head)), head = path.dirname(head)) {
      try {
        const file = path.join(fs.realpathSync.native(head), ...tail);
        return pathWithinRoot(file, real) ? styled(token, path.join(iso.path, path.relative(real, file))) : token;
      } catch { if (path.dirname(head) === head) return token; }
    }
  });
  return out;
}
// 命令里往外指的相对路径：只换真的指到了东西的；命令自己换过目录的看不准，不管。
function subwsRewriteOutward(text, iso, cwd) {
  if (/(?<![\w-])(?:cd|chdir|pushd|sl|set-location|push-location)(?![\w-])/i.test(text)) return text;
  return text.replace(/(["'])((?:\.\.[\\/]+)+[^"'\r\n]*)\1|(?<![\w.\\/~$%"'-])(?:\.\.[\\/]+)+[^\s"'`;,|&<>()]*/g, (whole, quote, quoted) => {
    const token = quoted || whole, target = subwsOutward(token, iso, cwd);
    if (!target || !fs.existsSync(target)) return whole;
    const full = subwsRewrite(target, iso), styled = token.includes('\\') ? full : full.replace(/\\/g, '/');
    return quote || /\s/.test(styled) ? (quote || '"') + styled + (quote || '"') : styled;
  });
}
function subwsWords(text) { return (text.match(/"[^"]*"|'[^']*'|[^\s"']+/g) || []).map(word => word.replace(/^["']|["']$/g, '')); }
// 分支、标签、stash、推送是整个仓库共用的，在助手自己的文件夹里动它们也会动到用户那边。
function subwsGitCalls(text, iso) {
  const out = [];
  for (const part of String(text).split(/[;|&\r\n(){}]+/)) {
    const at = /(?:^|[\s"'\\/])git(?:\.exe)?["']?\s+(.+)$/i.exec(part);
    if (!at) continue;
    const words = subwsWords(at[1]);
    let i = 0, elsewhere = false;
    for (; i < words.length && words[i].startsWith('-'); i++) {
      if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(words[i])) { i++; if (words[i - 1] === '-C' && path.isAbsolute(words[i] || '') && !pathWithinRoot(path.resolve(words[i]), iso.path)) elsewhere = true; }
    }
    if (!elsewhere) out.push([(words[i] || '').toLowerCase(), ...words.slice(i + 1)]);
  }
  return out;
}
function subwsGitRefusal(text, iso) {
  for (const [verb, ...rest] of subwsGitCalls(text, iso)) {
    const plain = rest.filter(word => !word.startsWith('-')), has = (...flags) => rest.some(word => flags.some(flag => word === flag || word.startsWith(flag + '=')));
    const refused = verb === 'push' || verb === 'update-ref' || verb === 'switch'
      || verb === 'stash' && !['list', 'show'].includes(rest[0])
      || verb === 'worktree' && rest[0] !== 'list'
      || verb === 'symbolic-ref' && plain.length > 1
      || verb === 'branch' && (has('-d', '-D', '-m', '-M', '-c', '-C', '-f', '-u', '--delete', '--move', '--copy', '--force', '--set-upstream-to', '--unset-upstream', '--edit-description')
        || plain.length > 0 && !has('--list', '-l', '-a', '-r', '--all', '--remotes', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--sort', '--format'))
      || verb === 'tag' && (has('-d', '--delete', '-f', '--force') || plain.length > 0 && !has('-l', '--list', '-n', '-v', '--verify', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--sort', '--format'))
      || verb === 'checkout' && !rest.includes('--') && (has('-b', '-B', '--orphan', '-t', '--track', '--detach')
        || plain.length > 0 && !['HEAD', '.'].includes(plain[0]) && !fs.existsSync(path.resolve(subwsJoin(iso.path, iso.prefix || ''), plain[0])));
    if (refused) return verb;
  }
  return '';
}
function subwsCommandTexts(input) {
  const out = [];
  for (const key of ['command', 'cmd', 'script', 'code', 'input', 'args']) {
    const value = input?.[key];
    if (typeof value === 'string') out.push([key, value]);
    else if (Array.isArray(value)) out.push([key, value.map(String).join(' ')]);
  }
  return out;
}
// 项目里有用户没提交的内容时，还原类的 git 命令连它们一起冲掉。''：可以跑。
// 这里只是早点提醒，认不全；真正的保障在合并时(subwsUserWork)，那里只看结果。
function subwsGitRestore(text, iso) {
  const tip = word => /^(?:HEAD|@)(?:[~^]0)*$/i.test(word) || word === iso.branch || word.length > 3 && !!iso.head?.startsWith(word);
  for (const [verb, ...rest] of subwsGitCalls(text, iso)) {
    const flags = rest.filter(word => word.startsWith('-') && word !== '--'), has = (...names) => flags.some(flag => names.some(name => flag === name || flag.startsWith(name + '=')));
    const cut = rest.indexOf('--'), named = (cut < 0 ? rest : rest.slice(0, cut)).filter(word => !word.startsWith('-'));
    if (verb === 'clean' && !has('-n', '--dry-run') && !flags.some(flag => /^-\w*X/.test(flag))) return verb;
    if (verb === 'reset' && has('--hard', '--merge', '--keep')) return verb + ' ' + flags.find(flag => /^--(?:hard|merge|keep)$/.test(flag));
    if (verb === 'restore') {
      const at = rest.findIndex(word => /^(?:-s|--source)(?:=|$)/.test(word)), source = at < 0 ? '' : rest[at].includes('=') ? rest[at].slice(rest[at].indexOf('=') + 1) : rest[at + 1] || '';
      if ((!source || tip(source)) && (!has('--staged', '-S') || has('--worktree', '-W'))) return verb;
    }
    if (verb === 'checkout' && !named[0]?.startsWith('refs/worktree/ruyi-') && (cut < 0 || !named.length || tip(named[0]))) return verb;
    if (verb === 'checkout-index' && (has('--force') || flags.some(flag => /^-\w*f/.test(flag)))) return verb;
    if (verb === 'read-tree' && has('-u', '--reset')) return verb;
    if (verb === 'apply' && has('-R', '--reverse')) return verb + ' -R';
  }
  return '';
}
function subwsCommandRefusal(iso, input) {
  // 没带过来的、开了之后项目里才有的，只有项目那份：照原样用。
  const keep = rel => !!rel && !fs.existsSync(subwsJoin(iso.path, rel)) && fs.existsSync(subwsJoin(iso.repoRoot, rel));
  for (const [key, text] of subwsCommandTexts(input)) {
    const named = subwsRewrite(text, iso, { keep }), rewritten = ['command', 'cmd'].includes(key) ? subwsRewriteOutward(named, iso, String(input.cwd || '')) : named;
    if (rewritten !== text) return { ok: false, code: 'own_workspace_path',
      error: `Not run: you work in your own copy of the project (${iso.path}), and this ${named !== text ? 'names the project folder itself. Run it with the path replaced, or with relative paths; commands already start in your copy.' : 'has a relative path that leads out of the project. From your copy it leads somewhere else; run it with the full path.'}`,
      ['use_' + key]: rewritten.length > 8000 ? rewritten.slice(0, 8000) + ' [...]' : rewritten };
    const verb = subwsGitRefusal(text, iso);
    if (verb) return { ok: false, code: 'own_workspace_git',
      error: `Not run: git ${verb} would change branches, tags, stashes or the remote of the user's repository. You work in your own copy; leave your changes uncommitted, they are merged into the project when you finish. To see or restore a file use git show, git diff or git checkout -- <file>.` };
    const back = iso.dirty ? subwsGitRestore(text, iso) : '';
    if (back) return { ok: false, code: 'own_workspace_git',
      error: `Not run: the project had uncommitted work when you started, and your copy holds it too. git ${back} would throw it away together with your own changes. To take back your own change to a file run git restore --source=${subwsRef(iso)} -- <file>; delete files you created by name. If the task really is to return to the last commit, say so in your answer: the main conversation does that in the project.` };
    if (SUBWS_EDITABLE.test(text)) return { ok: false, code: 'own_workspace_install',
      error: 'Not run: this would register your temporary copy of the project as an installed package. Set PYTHONPATH or call the tool from the source folder instead.' };
  }
  return null;
}

// ── 合回项目 ────────────────────────────────────────────────────────────────────────────────────────
const subwsStamp = target => fsp.stat(target, { bigint: true }).then(stat => stat.isFile() ? [stat.size, stat.mtimeNs, stat.ino].join(':') : 'folder', error => error.code === 'ENOENT' || error.code === 'ENOTDIR' ? '' : 'unreadable:' + error.code);
const subwsBlob = async (dir, commit, file) => (await subwsGit(dir, ['cat-file', '--filters', `${commit}:${file}`])).out;
const subwsMergeFlags = async dir => {
  // 用户配的合并驱动是外部程序：换成一定失败的，走冲突，不替用户跑。
  const names = (await subwsText(dir, ['config', '--name-only', '--get-regexp', '^merge\\..*\\.driver$'], { ok: [0, 1] })).split(/\r?\n/).filter(Boolean);
  return ['-c', 'merge.directoryRenames=false', '-c', 'merge.conflictStyle=merge', ...names.flatMap(name => ['-c', name + '=false'])];
};
async function subwsMergeTree(dir, ours, theirs, signal) {
  const res = await subwsGit(dir, [...await subwsMergeFlags(dir), 'merge-tree', '--write-tree', '-z', '--no-messages', ours, theirs], { ok: [0, 1], signal });
  const [tree, ...rows] = res.out.toString('utf8').split('\0');
  // 文件和同名文件夹相撞时，git 给的名字后面带着「~提交号」：去掉，说真的有的那个。
  const conflicts = [...new Set(rows.filter(row => row.includes('\t')).map(row => row.slice(row.indexOf('\t') + 1).replace(/~[0-9a-f]{40,64}$/, '')))];
  return { tree, conflicts: res.code === 0 ? [] : conflicts, clean: res.code === 0 };
}
// 开文件夹和合并只占几秒：不标 lifetime，别人等一下就好，不会被告知「要占到整个任务结束」。
function subwsWriteSpecs(root) {
  const spec = normalizeAgentResource('workspace:' + root, root);
  return spec ? [spec] : [];
}
async function subwsRefusedTarget(target, ctx, realRoot) {
  if (invalidFileName(target)) return 'protected';
  const real = await realpathForContainment(target);
  if (!pathWithinRoot(real, realRoot)) return 'link';
  // The second folder is asked about with the thread's real own folder: the merge takes the top of the repository for it (fullSession), which can be that folder itself.
  if (SecondFolderHooks.refuses?.(normalizeGuardPath(real), ctx.session, ctx.config)) return 'protected';
  const guard = await guardFileToolPath(target, { session: ctx.fullSession, config: ctx.config, signal: ctx.signal }, { tool: 'agent_merge', write: true, owner: ctx.session });
  return guard.ok ? '' : 'protected';
}
// 一次写一批：先全部备好并核对项目没变，再逐个写；中途写不下去就把已写的退回去。
// 每个文件都是整份换上去，换不了就算被占用，绝不往别的程序正开着的文件里写。
// ops 里标了 ignored 的(日志、本地数据)常被用户正在跑的程序占着：写不进去就跳过这一个，别的照合。
async function subwsWriteOps(all, ctx) {
  const journalSession = ctx.session.id, turnSeq = await journalResolveTurnSeq(journalSession, ctx.session.turnSeq);
  const targets = all.map(op => op.target), skipped = [];
  const skip = (op, reason) => { if (op.ignored) skipped.push({ path: op.path, reason, op }); return !!op.ignored; };
  const busy = error => ['EBUSY', 'EPERM', 'EACCES'].includes(error.code);
  const put = (target, bytes, check) => FileTextIo.writeFileAtomic(target, bytes, { io: privacyLocalIo, cleanup: privacyLocalCleanup, inPlace: false, check });
  return withFileToolWriteLock(targets, async () => {
    const release = reserveWorkspaceJournalFiles(targets);
    if (!release) return { blocked: { path: '', reason: 'busy' } };
    const done = [];
    const sure = [];
    let ops = all, recorded = [], at = null, sureWarn = '';
    try {
      for (const op of ops) {
        if (await subwsStamp(op.target) !== (op.over ? 'folder' : op.stamp)) { if (skip(op, 'both_changed')) continue; return { changed: true }; }
        if (!op.stamp) continue;
        const handle = await fsp.open(op.target, 'r+').catch(error => error);
        if (handle instanceof Error) {
          const reason = handle.code === 'EBUSY' ? 'in_use' : 'read_only';
          if (skip(op, reason)) continue;
          return { blocked: { path: op.path, reason } };
        }
        await handle.close();
      }
      ops = ops.filter(op => !skipped.some(row => row.op === op));
      const record = list => journalRecordMany(journalSession, turnSeq, list.map(op => ({ tool: 'agent_merge', filePath: op.target, op: op.op,
        beforeContent: op.before, afterImage: op.bytes ? journalBytesImage(op.bytes) : undefined })));
      const early = await record(ops.filter(op => !op.over));   // 要先腾空一个文件夹的，腾空之后再记，不然撤销认不出它
      recorded = ops.map(op => op.over ? null : early.shift());
      // 记不下旧内容的删除不做，与 file_delete 同一条规矩。
      at = ops.find((op, i) => op.op === 'delete' && !recorded[i]?.ok) || null;
      if (at) throw subwsFail('write_failed', 'no checkpoint');
      for (const [i, op] of ops.entries()) {
        ctx.signal?.throwIfAborted();
        const unchanged = async () => { if (await subwsStamp(op.target) !== op.stamp) throw subwsFail('project_changed'); };
        try {
          if (op.over) {   // 里面删掉的先确认记好：文件夹没了、变成文件之后就认不出它们了
            const inside = recorded.filter((row, j) => ops[j].op === 'delete' && ops[j].path.startsWith(op.path + '/'));
            sure.push(...inside); sureWarn ||= await confirmFileCheckpoints(inside);
          }
          if (op.over) await journalRemoveFolders(journalSession, [op.target], () => subwsRemoveEmpty(op.target)).catch(() => { throw subwsFail('project_changed'); });   // 里面的文件上面已经删了；还有东西就是用户刚放进去的
          await unchanged();
          if (op.over) [recorded[i]] = await record([op]);
          done.push(op); at = op;
          if (op.op === 'delete') { await fsp.unlink(op.target); continue; }
          await fsp.mkdir(path.dirname(op.target), { recursive: true });
          if (op.renamedFrom) await fsp.rename(op.renamedFrom, op.target);
          await put(op.target, op.bytes, unchanged);
          op.after = await subwsStamp(op.target);
          if (op.executable && process.platform !== 'win32') await fsp.chmod(op.target, 0o755).catch(() => {});
        } catch (error) {
          if (!busy(error) && error.subws !== 'project_changed' || !skip(op, busy(error) ? 'in_use' : 'both_changed')) throw error;
          if (done.at(-1) === op) done.pop();
        }
      }
      const unused = ops.flatMap((op, i) => skipped.some(row => row.op === op) && Number.isFinite(recorded[i]?.entrySeq) ? [recorded[i].entrySeq] : []);
      if (unused.length) await journalDropEntries(journalSession, turnSeq, 'agent_merge', targets, unused).catch(() => {});
    } catch (error) {
      const left = [];
      for (const op of done.reverse()) {
        try {
          const now = await subwsStamp(op.target);
          if (op.op === 'delete') await fsp.mkdir(path.dirname(op.target), { recursive: true });
          if (op.op === 'delete' && now === 'folder') await subwsRemoveEmpty(op.target);   // 原来是文件，我们刚在这里建了文件夹；里面有东西就不动
          if (!op.renamedFrom && now === op.stamp) continue;   // 没写成，原样在
          if (op.after && now !== op.after) left.push(op.path);   // 我们写完之后用户又存过：那是他的，不动
          else if (op.before === null) await fsp.rm(op.target, { force: true });
          else if (op.renamedFrom && Buffer.isBuffer(op.before)) { await fsp.rename(op.target, op.renamedFrom).catch(() => {}); await put(op.renamedFrom, op.before); }
          else if (Buffer.isBuffer(op.before)) await put(op.target, op.before);
          else left.push(op.path);
        } catch { left.push(op.path); }
      }
      const seqs = recorded.map((row, i) => left.includes(ops[i].path) ? null : row?.entrySeq).filter(Number.isFinite);
      if (seqs.length) await journalDropEntries(journalSession, turnSeq, 'agent_merge', targets, seqs).catch(() => {});
      if (error.name === 'AbortError') throw error;
      if (error.subws === 'project_changed' && !left.length) return { changed: true };
      return { blocked: { path: at?.path || '', reason: busy(error) ? 'in_use' : 'write_failed' }, left };
    } finally { release(); }
    ops = ops.filter(op => !skipped.some(row => row.op === op));
    for (const op of ops) ctx.files?.observe?.({ ok: true, op: op.op }, [await realpathForContainment(op.target)], ctx.scope);
    const warn = recorded.map(journalCheckpointWarn).find(Boolean) || sureWarn || await confirmFileCheckpoints(recorded.filter(row => !sure.includes(row)));
    return { ok: true, ops, skipped: skipped.map(({ path: file, reason }) => ({ path: file, reason })), ...(warn ? { warn } : {}) };
  });
}
// 助手的命令把自己所在的位置写进了文件(配置、清单)：那个文件夹合完就没了，换成项目的位置，和直接在项目里跑出来的一样。
// 只动文本文件，编码原样写回；换不干净的(别的写法、转义过的中文)记下来告诉主会话。
function subwsOwnPaths(bytes, iso) {
  const id = path.basename(iso.path);
  if (!Buffer.isBuffer(bytes) || !bytes.includes(id) && !bytes.includes(Buffer.from(id, 'utf16le'))) return { bytes };
  const read = FileTextIo.decodeBuffer(bytes, 'auto');
  if (read.hasNul || read.lossy) return { bytes };
  const encode = text => { try { return FileTextIo.encodeText(text, read.encoding, read.bom); } catch { return null; } };
  if (!encode(read.text)?.equals(bytes)) return { bytes, left: true };
  const project = iso.given || iso.repoRoot, uri = folder => encodeURI(folder.replace(/\\/g, '/'));
  let text = subwsRewrite(read.text, { repoRoot: iso.path, path: project }, { short: false });
  if (uri(iso.path) !== iso.path.replace(/\\/g, '/')) text = text.replace(new RegExp(subwsEscape(uri(iso.path)), 'gi'), () => uri(project));
  const out = encode(text);
  return out && !out.equals(bytes) ? { bytes: out, fixed: true, left: text.includes(id) } : { bytes, left: true };
}
// 助手删空的文件夹跟着删，它没动过的空文件夹留着。
async function subwsDropEmptyParents(op, iso) {
  for (let rel = path.posix.dirname(op.path); rel !== '.' && rel; rel = path.posix.dirname(rel)) {
    if (await subwsExists(subwsJoin(iso.path, rel))) return;
    if (!await fsp.rmdir(subwsJoin(iso.repoRoot, rel)).then(() => true, () => false)) return;
  }
}
// 合并出来的内容按仓库设置换行；项目里那份不是这个样子的(LF 文件遇上 autocrlf=true，CRLF 文件遇上 input)，照项目里的来。
function subwsSameEol(before, bytes) {
  const was = before.toString('latin1'), text = bytes.toString('latin1');
  if (!was.includes('\r\n')) return was.includes('\n') && text.includes('\r\n') ? Buffer.from(text.replace(/\r\n/g, '\n'), 'latin1') : bytes;
  return !/(?<!\r)\n/.test(was) && !text.includes('\r\n') ? Buffer.from(text.replace(/\n/g, '\r\n'), 'latin1') : bytes;
}
// 两份的换行整个不同，而 Git 存的时候不分换行(autocrlf、eol 属性)：那是哪次检出换的，不是谁改的。
async function subwsGitEol(iso, row, before, bytes) {
  if (row.ignored || before.includes('\r\n') === bytes.includes('\r\n')) return false;
  const [root, oid] = before.includes('\r\n') ? [iso.repoRoot, row.oldOid] : [iso.path, row.oid];   // 带 CRLF 的那一份，存进去还带不带
  return !(await subwsGit(root, ['cat-file', 'blob', oid], { ok: [0, 128] })).out.includes('\r\n');
}
// 文件夹里的全部文件(连被忽略的)。null：有链接、读不了，或者太多。
async function subwsFilesIn(dir, rel, out = []) {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [null])) {
    if (!entry || out.length > 2000 || !entry.isDirectory() && !entry.isFile()) return null;
    if (entry.isFile()) out.push(rel + '/' + entry.name);
    else if (!await subwsFilesIn(path.join(dir, entry.name), rel + '/' + entry.name, out)) return null;
  }
  return out;
}
const subwsRemoveEmpty = async dir => { for (const entry of await fsp.readdir(dir, { withFileTypes: true })) if (entry.isDirectory()) await subwsRemoveEmpty(path.join(dir, entry.name)); await fsp.rmdir(dir); };
// 文件夹换成了同名文件，或者反过来：是一件事，要么全做，要么一样也不动。返回 { over: 要先腾空的, held: 不做的 → 原因 }。
async function subwsSwaps(rows, iso) {
  const gone = new Set(rows.filter(row => row.status === 'D').map(row => subwsFold(row.path))), over = new Set(), held = new Map(), files = new Map();
  const isFile = async rel => { if (!files.has(rel)) files.set(rel, !!(await fsp.lstat(subwsJoin(iso.repoRoot, rel)).catch(() => null))?.isFile()); return files.get(rel); };
  for (const row of rows) {
    if (row.status === 'D') continue;
    for (let up = path.posix.dirname(row.path); up !== '.'; up = path.posix.dirname(up)) if (await isFile(up) && !gone.has(subwsFold(up))) { held.set(row, 'exists'); break; }
    if (held.has(row) || !(await fsp.lstat(subwsJoin(iso.repoRoot, row.path)).catch(() => null))?.isDirectory()) continue;
    const inside = await subwsFilesIn(subwsJoin(iso.repoRoot, row.path), row.path);
    if (inside?.every(file => gone.has(subwsFold(file)))) { over.add(row); continue; }
    for (const other of rows) if (other === row || other.status === 'D' && subwsFold(other.path).startsWith(subwsFold(row.path) + '/')) held.set(other, 'folder_there');
  }
  return { over, held };
}
// 占着同一个名字的文件和文件夹是一起换的：哪一个没做成(out)，同组别的也不做。挪去的新位置被拒时，同内容的旧位置也不能只删不合(同一份删了几处就全留)。返回要跟着扣下的那些。
function subwsTogether(rows, out) {
  const gone = new Map(rows.map(row => [row.path, row.status === 'D'])), roots = new Set(), bad = new Set();
  const ups = function* (file) { for (let up = file; up !== '.'; up = path.posix.dirname(up)) yield up; };
  for (const row of rows) for (const up of ups(path.posix.dirname(row.path))) if (gone.has(up) && gone.get(up) !== gone.get(row.path)) roots.add(up);
  const group = row => [...ups(row.path)].filter(up => roots.has(up)).pop(), moved = new Set(rows.filter(row => row.status === 'A' && row.oid && out.has(row.path)).map(row => row.oid));
  for (const row of rows) if (out.has(row.path) && group(row)) bad.add(group(row));
  return rows.filter(row => !out.has(row.path) && (bad.has(group(row)) || row.status === 'D' && moved.has(row.oldOid)));
}
async function subwsPrepareOps(rows, iso, ctx, content, uncommitted) {
  const ops = [], refused = [], realRoot = await realpathForContainment(iso.repoRoot), swaps = await subwsSwaps(rows, iso);
  const folded = process.platform === 'win32' ? new Map(rows.filter(row => row.status === 'D').map(row => [row.path.toLowerCase(), row])) : new Map();
  const paired = new Set();
  for (const row of rows) if (row.status !== 'D' && folded.has(row.path.toLowerCase())) paired.add(folded.get(row.path.toLowerCase()));
  for (const row of rows) {
    if (paired.has(row)) continue;                    // 只改大小写的改名，在另一半里处理
    if (swaps.held.has(row)) { refused.push({ path: row.path, reason: swaps.held.get(row) }); continue; }
    const target = subwsJoin(iso.repoRoot, row.path), at = await fsp.lstat(target).catch(() => null);
    const why = [row.oldMode, row.mode].includes('120000') ? 'link' : [row.oldMode, row.mode].includes('160000') ? 'nested_repo'
      : row.status !== 'D' && (at?.isSymbolicLink() || at?.isFile() && at.nlink > 1) ? 'link' : await subwsRefusedTarget(target, ctx, realRoot);   // 换掉链接的一头，另一头就断了
    if (why) { refused.push({ path: row.path, reason: why }); continue; }
    const was = process.platform === 'win32' && row.status !== 'D' ? folded.get(row.path.toLowerCase()) : null;
    const stamp = swaps.over.has(row) ? '' : row.stamp ?? await subwsStamp(target);
    if (stamp === 'folder' || stamp.startsWith('unreadable')) { refused.push({ path: row.path, reason: stamp === 'folder' ? 'exists' : 'in_use' }); continue; }
    const size = Number(stamp.split(':')[0]) || 0;
    // 大得留不了底的：用户没提交过的、用户自己来合的，点名点了头才换；别的和文件工具同一条规矩，不问用户的档位里不动它。能重新生成的产物不受限。
    if (size > JOURNAL_MAX_BEFORE_BYTES && !ctx.include?.has(row.path) && !(row.ignored && row.status !== 'D' && subwsRebuilt(row.path))
      && (ctx.byUser || row.ignored || (await uncommitted()).has(row.path) || await fileDeleteUnaskedMode({ sessionId: ctx.session.id, session: ctx.session, config: ctx.config }))) { refused.push({ path: row.path, reason: 'no_undo' }); continue; }
    const before = !stamp ? null : size > JOURNAL_MAX_BEFORE_BYTES ? { skippedBytes: size } : await fsp.readFile(target);
    if (row.status === 'D') { if (stamp) ops.push({ path: row.path, target, op: 'delete', stamp, before, bytes: null, ...(row.ignored ? { ignored: true } : {}) }); continue; }
    let bytes = await content(row);
    if (typeof bytes === 'string') { refused.push({ path: row.path, reason: bytes }); continue; }
    if (Buffer.isBuffer(before) && (row.merged || await subwsGitEol(iso, row, before, bytes))) bytes = subwsSameEol(before, bytes);
    if (Buffer.isBuffer(before) && before.equals(bytes) && !was) continue;
    // 项目里已经有一个 git 看不见的同名文件：谁的都不能丢。
    if (row.status === 'A' && stamp && !was) { refused.push({ path: row.path, reason: 'exists' }); continue; }
    ops.push({ path: row.path, target, op: stamp ? 'modify' : 'create', stamp, before, bytes, executable: row.mode === '100755', ...(row.ignored ? { ignored: true } : {}),
      ...(was ? { renamedFrom: subwsJoin(iso.repoRoot, was.path) } : {}), ...(swaps.over.has(row) ? { over: true } : {}) });
  }
  for (const row of refused.length ? subwsTogether(rows, new Set(refused.map(item => item.path))) : []) {
    refused.push({ path: row.path, reason: 'together' });
    const at = ops.findIndex(op => op.path === row.path); if (at >= 0) ops.splice(at, 1);
  }
  ops.sort((a, b) => (b.op === 'delete') - (a.op === 'delete') || !!a.ignored - !!b.ignored);
  return { ops, refused };
}
// 数据库连同它的 -wal、-shm、-journal 算一份。''：可以带回来；'database'：不带，写进说明。
// 项目里还没有这个数据库、助手那边也没有程序开着它时，它是助手做出来的新东西，带回来不会碰到谁。
async function subwsDatabaseHeld(iso, rel, confirmed) {
  if (SUBWS_OUTPUT_FILE.test(rel)) return '';   // .coverage 之类：测试工具每次重写的
  const stem = rel.replace(SUBWS_DATABASE_SIDE, ''), sized = async (root, name) => (await fsp.stat(subwsJoin(root, name)).catch(() => null))?.size ?? -1;
  const sqlite = async root => FileTextIo.readHead(subwsJoin(root, stem), 16).then(head => head.toString('latin1') === 'SQLite format 3\0', () => false);
  if (!SUBWS_DATABASE.test(stem) && !await sqlite(iso.path) && !await sqlite(iso.repoRoot)) return '';
  const parts = [stem, stem + '-wal', stem + '-shm', stem + '-journal'], there = await Promise.all(parts.map(name => sized(iso.repoRoot, name)));
  if (there.every(size => size < 0)) return subwsShells(iso).length ? 'database' : '';
  // 用户点名要换，或者这个数据库本来就是它做的、之前合进去过：两边都收好尾的才换。
  const open = there[1] > 0 || there[3] > 0 || await sized(iso.path, parts[1]) > 0 || await sized(iso.path, parts[3]) > 0;
  return (confirmed || iso.merged?.includes(rel)) && rel === stem ? (open ? 'in_use' : '') : 'database';
}
// 被忽略的文件(构建输出、本地数据) git 看不见，单独带回来：只带助手新建的、和它确实改过而项目里没动过的。动没动按内容比。
async function subwsChangedIgnored(iso, { include } = {}) {
  // bare：3.1 在工作数据加密时开的副本，没带任何被忽略的文件，也没有记录文件。转换成普通数据以后，它的改动照样能带回来。
  const meta = safeJsonParse(await fsp.readFile(subwsMetaFile(iso.path), 'utf8').catch(() => ''), null), copies = meta?.copies || (iso.bare ? {} : null);
  const out = { rows: [], refused: [], outputs: 0, gone: 0 };
  if (!copies) return out;
  const found = await subwsIgnored(iso.path, { mode: 'look' }), carried = new Set((iso.left || []).map(row => row.path));
  out.refused.push(...found.left.filter(row => !carried.has(row.path)));
  let files = 0, bytes = 0;
  const row = (file, status, stamp) => out.rows.push({ path: file, status, mode: '100644', oldMode: '100644', ignored: true, stamp });
  for (const file of found.files.sort((a, b) => subwsRebuilt(a.path) - subwsRebuilt(b.path))) {
    const was = copies[file.path];
    if (was && was[0] === file.size && Math.abs(was[1] - file.mtimeMs) <= 2) continue;
    const hash = await subwsHash(subwsJoin(iso.path, file.path)).catch(() => '');
    if (was && was[2] === hash) continue;
    const refuse = reason => { if (reason !== 'database' && subwsRebuilt(file.path)) out.outputs++; else out.refused.push({ path: file.path, reason }); };
    const held = hash ? await subwsDatabaseHeld(iso, file.path, include?.has(file.path)) : 'in_use';
    if (held) { if (held !== 'database' || !SUBWS_DATABASE_SIDE.test(file.path) || file.size) refuse(held); continue; }
    const target = subwsJoin(iso.repoRoot, file.path), stamp = await subwsStamp(target);
    if (stamp === 'folder' || stamp.startsWith('unreadable')) { refuse(stamp === 'folder' ? 'exists' : 'in_use'); continue; }
    const theirs = stamp ? await subwsHash(target).catch(() => '') : '';
    if (stamp && theirs === hash) continue;
    if (stamp ? !was || theirs !== (was[3] || was[2]) : was) { refuse('both_changed'); continue; }   // 项目里那份在这期间改过、删过，或者一开始就没带过来
    if (++files > SUBWS_LIMITS.ignoredFiles || (bytes += file.size) > SUBWS_LIMITS.broughtBytes) { refuse('large_ignored'); continue; }
    row(file.path, stamp ? 'M' : 'A', stamp);
  }
  // 清掉的旧产物照着清；别的(.env、笔记)哪怕助手删了也留在项目里，只说一声。
  const seen = new Set(found.files.map(file => file.path));
  for (const file of Object.keys(copies)) {
    if (seen.has(file) || found.left.some(item => file === item.path || file.startsWith(item.path + '/')) || await subwsExists(subwsJoin(iso.path, file))) continue;
    const was = copies[file], target = subwsJoin(iso.repoRoot, file), stamp = await subwsStamp(target);
    if (!stamp) continue;
    if (SUBWS_OUTPUT_DIR.test(file) && subwsRebuilt(file) && was[0] <= JOURNAL_MAX_BEFORE_BYTES && !SUBWS_DATABASE.test(file) && await subwsHash(target).catch(() => '') === (was[3] || was[2])) row(file, 'D', stamp);
    else if (!SUBWS_DATABASE_SIDE.test(file)) out.gone++;
  }
  return out;
}
const subwsMessage = nodeId => `Ruyi: result of helper ${nodeId}`;
const subwsFold = rel => process.platform === 'win32' ? rel.toLowerCase() : rel;
// 记在 iso 上的几本小账(edited、made、own、spoilt)跟着运行记录走，不能太长。记不下的按「不知道」算：顶多多问用户一句。
function subwsNote(iso, key, file, value) {
  const book = iso[key] ||= {};
  if (!(file in book) && Object.keys(book).length >= SUBWS_LIMITS.noted) return false;
  book[file] = value;
  return true;
}
// 助手用点名文件的工具(file_write、file_edit、file_delete……)做成的改动是有意的。记在 iso.edited 里：left 是它写完时的内容，
// from 是它动手之前文件的样子(连着几次点名改的只算第一次)。写完又被命令换掉的不算；动手之前文件已经不是用户那份的也不算：
// 脚本先还原、助手再接着改，用户的内容早就没了。
const subwsPlain = bytes => crypto.createHash('sha256').update(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1').digest('hex').slice(0, 32);   // 换行不同不算不同
function subwsNoteEdit(iso, ownRoot, pending, file, wrote) {
  if (!file || !pathWithinRoot(file, ownRoot)) return;
  const rel = subwsFold(subwsSlash(path.relative(ownRoot, file))), was = iso.edited?.[rel];
  let bytes = null;
  try { if (fs.statSync(file).size > SUBWS_LIMITS.editBytes) throw new Error('too large'); bytes = fs.readFileSync(file); } catch (error) { if (error.code !== 'ENOENT') { delete iso.edited?.[rel]; pending.delete(rel); return; } }
  const now = bytes ? crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32) : '';
  if (wrote) { if (pending.has(rel)) subwsNote(iso, 'edited', rel, { left: now, from: pending.get(rel) }); }
  else pending.set(rel, was && was.left === now ? was.from : [...new Set([...(was?.from || []), bytes ? subwsPlain(bytes) : ''])].slice(-12));
}
// ''：没有点名改过，或者说明不了什么，照常判断。
async function subwsEdits(iso, files, uncommitted) {
  const out = new Map(), rows = files.map(file => ({ file, was: uncommitted.get(file), edit: iso.edited?.[subwsFold(file)] })).filter(row => row.edit);
  if (!rows.length) return out;
  const blobs = await subwsBlobs(iso, rows.flatMap(({ was }) => [was.base, was.head, was.staged]), subwsPlain), plain = oid => oid ? blobs.get(oid) : '';
  for (const { file, was, edit } of rows) {
    const own = [plain(was.base), 'kept'], full = subwsJoin(iso.path, file);   // kept：换起点时确认过(见 subwsKeep)
    const same = edit.left ? await subwsHash(full).catch(() => '') === edit.left : !await subwsExists(full);
    if (edit.from.some(from => !own.includes(from) && (from === '' || from === plain(was.head) || from === plain(was.staged)))) out.set(file, 'undone');
    else if (own.includes(edit.from[0])) out.set(file, same && edit.from.every(from => own.includes(from)) ? 'meant' : 'edited');
  }
  return out;
}
// 这些文件现在的内容，哪些是 Git 里早就有的：不是写出来的，是从别的提交里取出来的。要赶在拍快照之前问，拍了就都有了。
// iso.made：上几次拍快照时确认过是新写出来的，不会因为拍过就变成「早就有」。
async function subwsFromHistory(iso, uncommitted) {
  const files = [], oids = [], out = new Set();
  for (const file of uncommitted.keys()) if ((await fsp.lstat(subwsJoin(iso.path, file)).catch(() => null))?.isFile()) files.push(file);
  for (let at = 0; at < files.length;) {   // 遇到读不了的 git 就停在那里：跳过它接着问
    const got = (await subwsGit(iso.path, ['hash-object', '--stdin-paths'], { input: files.slice(at).map(file => file + '\n').join(''), ok: [0, 128] })).out.toString('utf8').split('\n').filter(Boolean);
    got.forEach((oid, i) => { if (oid !== uncommitted.get(files[at + i]).base && oid !== iso.made?.[files[at + i]]) oids.push([files[at + i], oid]); });
    at += got.length + 1;
  }
  if (!oids.length) return out;
  const known = (await subwsGit(iso.path, ['cat-file', '--batch-check'], { input: oids.map(([, oid]) => oid + '\n').join('') })).out.toString('utf8').split('\n');
  oids.forEach(([file, oid], i) => { if (/ missing$/.test(known[i])) subwsNote(iso, 'made', file, oid); else out.add(file); });
  return out;
}
const subwsLines = bytes => new Set(bytes.toString('latin1').split(/\r?\n/).map(line => line.trim()).filter(line => /[\w\x80-\xff]/.test(line)));
// 一次从 Git 里取出一批文件内容，每份只留 use 的结果。
async function subwsBlobs(iso, oids, use) {
  const out = new Map([['', use(Buffer.alloc(0))]]), list = [...new Set(oids)].filter(Boolean);
  for (let i = 0; i < list.length; i += 100) {
    const bytes = (await subwsGit(iso.path, ['cat-file', '--batch'], { input: list.slice(i, i + 100).join('\n') + '\n' })).out;
    for (let at = 0; at < bytes.length;) {
      const end = bytes.indexOf(10, at), [oid, , size] = bytes.toString('latin1', at, end).split(' ');
      if (size === undefined) { out.set(oid, use(Buffer.alloc(0))); at = end + 1; continue; }   // 本机没有这份内容
      out.set(oid, use(bytes.subarray(end + 1, end + 1 + Number(size)))); at = end + 2 + Number(size);
    }
  }
  return out;
}
// 用户没提交的改动还在不在这份内容里。suspect：有迹象说明它从 Git 里取回来过，那么他写的行少了一行、删掉的行回来一行就算不在；
// 没有迹象的，他加的行一行不剩、删掉的行全回来了才算(git show 盖掉、apply -R 之后又接着写)。只是换了排版的，不算。
function subwsUndone(now, base, old, suspect) {
  const added = [...base].filter(line => !old.has(line)), removed = [...old].filter(line => !base.has(line));
  if (suspect) return added.some(line => !now.has(line)) || removed.some(line => now.has(line));
  const bare = line => line.replace(/[\s'"`;,]+/g, ''), there = new Set([...now].map(bare));   // 只是排版(空格、引号、分号)换了样子的，还在
  return added.length + removed.length > 0 && removed.every(line => now.has(line)) && !added.some(line => there.has(bare(line)));
}
// 哪些改动会把用户没提交的内容换掉或删掉(user_work)。不看助手跑了什么命令，只看结果：
// 没了；和上一次提交、和暂存的样子相同；被 git 写回过再改的；内容里用户的改动不在了(见上)。只有点名文件的工具做成的例外。
// 断定过一次就记着(iso.spoilt)，换了起点、又接着写也一样，直到文件变回起点的样子，或者从那里重新点名改。
async function subwsUserWork(iso, rows, uncommitted, history, unread) {
  const spoilt = iso.spoilt ||= {}, changed = new Set([...rows, ...unread].map(row => row.path));
  for (const file of Object.keys(spoilt)) if (!changed.has(file)) delete spoilt[file];
  const out = new Set(), touched = rows.filter(row => (uncommitted.has(row.path) || spoilt[row.path]) && row.oldMode !== '160000'), unsure = [];
  out.kept = [];   // 命令改过、照常合的那几个：合进去之后点名说一声
  if (!touched.length) return out;
  const traces = await subwsTraces(iso, uncommitted), edits = await subwsEdits(iso, touched.map(row => row.path).filter(file => uncommitted.has(file)), uncommitted);
  for (const row of touched) {
    const file = row.path, was = uncommitted.get(file), now = row.status === 'D' || row.mode === '160000' ? '' : row.oid;   // 换成了内嵌仓库：文件也没了
    const edit = edits.get(file);
    if (edit === 'meant' || now === was?.base) { delete spoilt[file]; continue; }   // 后一种：只改了可执行位
    if (!was || spoilt[file] || iso.spoiltMore) { out.add(file); continue; }
    const trace = traces.get(file) || '', fresh = !!trace && trace !== iso.traces?.[file];
    if (edit === 'undone' || !now || now === was.head || now === was.staged || fresh && trace.startsWith('git ')) out.add(file);
    else unsure.push({ file, now, was, suspect: fresh || history.has(file), edit });   // 脚本自己 git add 过、别的文件恰好同样内容，说明不了一定是还原
  }
  const lines = await subwsBlobs(iso, unsure.flatMap(({ now, was }) => [now, was.base, was.head, was.staged]), subwsLines);
  for (const { file, now, was, suspect, edit } of unsure)
    if ((suspect || !edit) && [was.head, was.staged].some(old => old !== was.base && subwsUndone(lines.get(now), lines.get(was.base), lines.get(old), suspect))) out.add(file); else out.kept.push(file);
  for (const file of out) if (!subwsNote(iso, 'spoilt', file, 1)) iso.spoiltMore = true;   // 记不下了：这些文件往后一律先问
  return out;
}
// 助手的改动。held：不该自己进项目的，从快照里去掉，不参加合并(不然一个数据库撞车，别的改动也跟着进不来)。
// include：用户在卡片上看着名单点了头的那几个，照常合。
async function subwsCollect(iso, nodeId, signal, include) {
  const uncommitted = await subwsUncommitted(iso), history = await subwsFromHistory(iso, uncommitted);
  const snap = await subwsSnapshot(iso.path, { parent: iso.base, base: iso.base, links: [...(iso.links || []), ...(iso.detached || [])], signal, message: subwsMessage(nodeId) }, async s => ({ tree: s.tree, commit: s.commit, unread: s.unread }));
  const rows = await subwsDiff(iso.path, iso.base, snap.commit), work = await subwsUserWork(iso, rows, uncommitted, history, snap.unread);
  const held = snap.unread.map(({ path: file, reason }) => ({ row: null, path: file, reason }));
  for (const row of rows) {
    const reason = row.oldMode === '160000' ? '' : iso.apart?.some(name => subwsRelated(name, row.path)) ? 'two_versions' : work.has(row.path) && !include?.has(row.path) ? 'user_work' : row.mode === '160000' ? 'nested_repo' : await subwsDatabaseHeld(iso, row.path, include?.has(row.path));
    if (reason) held.push({ row, path: row.path, reason });
  }
  if (held.length) for (const row of subwsTogether(rows.filter(row => row.oldMode !== '160000'), new Set(held.map(item => item.path)))) held.push({ row, path: row.path, reason: 'together' });
  // 项目里没登记过的内嵌仓库本来就没带过来，不是助手删的。
  const out = new Set([...held.map(item => item.row).filter(Boolean), ...rows.filter(row => row.oldMode === '160000' && row.status === 'D')]);
  if (!out.size) return { ...snap, rows, held, overWork: work.kept };
  return { ...await subwsWithout(iso, snap.tree, [...out], subwsMessage(nodeId)), rows: rows.filter(row => !out.has(row)), held, overWork: work.kept };
}
// 助手新建的空文件夹(命令要往里写的)也建到项目里。
async function subwsNewDirs(iso) {
  const meta = safeJsonParse(await fsp.readFile(subwsMetaFile(iso.path), 'utf8').catch(() => ''), null), known = new Set(meta?.empty || []), out = [];
  if (!meta) return out;
  for (const rel of (await subwsScanDirs(iso.path, [...(iso.links || []), ...(iso.detached || [])])).empty) if (!known.has(rel) && !await subwsExists(subwsJoin(iso.repoRoot, rel))) out.push(rel);
  return out.slice(0, SUBWS_LIMITS.listed);
}
// 要用户看着名单点头才合的三类(会冲掉没提交的内容、数据库、大得留不了底的)：卡片在哪种状态下都列出来。
const subwsAsks = rows => rows.filter(row => ['user_work', 'database', 'no_undo'].includes(row.reason)).map(({ path: file, reason }) => ({ path: file, reason })).slice(0, SUBWS_LIMITS.listed);
async function subwsMergeOnce(iso, ctx) {
  // 还有冲突标记的文件绝不能进项目，不管是谁来合、第几次合。
  const marked = await subwsStillMarked(iso);
  if (marked.length) return { status: 'conflict', marked: true, conflicts: marked, files: [], refused: [] };
  let mine = await subwsCollect(iso, ctx.nodeId, ctx.signal, ctx.include);
  const extra = await subwsChangedIgnored(iso, ctx), dirs = await subwsNewDirs(iso), left = { outputs: extra.outputs, gone: extra.gone };
  if (!mine.rows.length && !extra.rows.length && !mine.held.length && !extra.refused.length && !dirs.length) return { status: 'clean', files: [], refused: [], ...left };
  // 用户正合并或变基到一半：这时写进去的内容会混进正在做的那个提交。
  if (await subwsMidMerge(path.resolve(await subwsText(iso.repoRoot, ['rev-parse', '--absolute-git-dir'], { signal: ctx.signal }))) || (await subwsList(iso.repoRoot, ['ls-files', '-z', '--unmerged'], { signal: ctx.signal })).length) return { status: 'blocked', files: [], refused: [], withheld: subwsAsks([...mine.held, ...extra.refused]), blocked: { path: '', reason: 'mid_merge' } };
  return subwsSnapshot(iso.repoRoot, { parent: iso.base, base: iso.base, links: iso.outer, signal: ctx.signal, message: 'Ruyi: project before a merge', staged: true }, async now => {
    // 项目里已经是这个内容(或者也没有了)，就没有什么会被冲掉。
    const project = mine.held.some(item => item.reason === 'user_work') ? new Map((await subwsDiff(iso.repoRoot, iso.base, now.commit)).map(row => [row.path, row.oid])) : new Map();
    const withheld = [...mine.held.filter(item => item.reason !== 'user_work' || project.get(item.path) !== item.row.oid).map(({ path: file, reason }) => ({ path: file, reason })), ...extra.refused].filter(row => row.reason !== 'nested_repo' || !iso.repos?.includes(row.path));   // 上次已经复制过来的仓库
    let asks = subwsAsks(withheld);
    // 项目里这会儿读不了的文件(别的程序独占着)：不知道用户改成了什么，助手改过的也不合，别的照合。
    const shut = new Set(now.unread.map(row => row.path)), closed = mine.rows.filter(row => shut.has(row.path));
    if (closed.length) {
      mine = { ...mine, ...await subwsWithout(iso, mine.tree, closed, subwsMessage(ctx.nodeId)), rows: mine.rows.filter(row => !shut.has(row.path)) };
      withheld.push(...closed.map(row => ({ path: row.path, reason: 'in_use' })));
    }
    const merged = await subwsMergeTree(iso.repoRoot, now.commit, mine.commit, ctx.signal);
    if (!merged.clean) return { status: 'conflict', conflicts: merged.conflicts, project: now.commit, result: mine.commit, files: [], refused: [], withheld: asks };
    const own = new Map(mine.rows.map(row => [row.path, row.oid])), fixed = [], paths = [];
    let dirtyNow = null;
    const content = async row => {
      let bytes;
      // 过滤器藏起来的那部分(密码、笔记本的输出)用户后来改过：Git 看着两份一样，照抄副本就把他的改动退回去了。
      if (!row.ignored && row.status !== 'A' && iso.hidden?.[row.path] && await subwsHash(subwsJoin(iso.repoRoot, row.path)).catch(() => '') !== iso.hidden[row.path]
        && await subwsLossy(iso, now.tree, row.path, ctx.signal)) return 'two_versions';
      if (row.ignored || own.get(row.path) === row.oid) bytes = await fsp.readFile(subwsJoin(iso.path, row.path));   // 只有助手改过：逐字节拿它文件夹里的
      else {
        row.merged = true; bytes = await subwsBlob(iso.repoRoot, merged.tree, row.path);
        // 过滤器从这个文件里去掉过东西(密码、笔记本的输出)：合出来的那份里没有它，写进去就没了。
        if (await subwsLossy(iso, now.tree, row.path, ctx.signal)) return 'two_versions';
      }
      if (/^<<<<<<< this copy\r?$/m.test(bytes.toString('latin1'))) return 'both_changed';   // 冲突标记绝不进项目，哪怕记录里没写着它
      const said = subwsOwnPaths(bytes, iso);
      if (said.fixed) fixed.push(row.path);
      if (said.left) paths.push(row.path);
      return said.bytes;
    };
    const { ops, refused } = await subwsPrepareOps([...await subwsDiff(iso.repoRoot, now.tree, merged.tree), ...extra.rows], iso, ctx, content, () => (dirtyNow ||= subwsDiff(iso.repoRoot, 'HEAD', now.tree).then(rows => new Set(rows.map(row => row.path)))));
    refused.push(...withheld); asks = subwsAsks(refused);
    // 拍完快照到现在，用户可能又存了一次。
    const moved = new Set(await subwsList(iso.repoRoot, ['diff-files', '--name-only', '--ignore-submodules=dirty', '-z'], { index: now.index, signal: ctx.signal }));
    if (ops.some(op => moved.has(op.path))) return null;
    const written = ops.length ? await subwsWriteOps(ops, ctx) : { ok: true, ops, skipped: [] };
    if (written.changed) return null;
    if (written.blocked) return { status: 'blocked', files: [], withheld: asks, refused: [...refused, ...(written.left || []).map(file => ({ path: file, reason: 'half_written' }))], blocked: written.blocked };
    for (const row of written.skipped) if (subwsRebuilt(row.path)) left.outputs++; else refused.push(row);
    const files = written.ops.map(op => ({ path: op.path, op: op.op })), landed = new Set(files.map(file => file.path)), realRoot = await realpathForContainment(iso.repoRoot);
    const emptied = written.ops.filter(op => op.op === 'delete');
    const parents = emptied.flatMap(op => { const rels = []; for (let rel = path.posix.dirname(op.path); rel !== '.' && rel; rel = path.posix.dirname(rel)) rels.push(subwsJoin(iso.repoRoot, rel)); return rels; });
    if (parents.length) await journalRemoveFolders(ctx.session.id, [...new Set(parents)],
      async () => { for (const op of emptied) await subwsDropEmptyParents(op, iso); });
    for (const rel of dirs) if (!await subwsRefusedTarget(subwsJoin(iso.repoRoot, rel), ctx, realRoot)) await fsp.mkdir(subwsJoin(iso.repoRoot, rel), { recursive: true }).catch(() => {});
    // 它在项目里新建、克隆的仓库：最后一次合并时，项目里没有这个名字就整个复制过来。
    const repos = [];
    if (ctx.last) for (const row of refused.filter(row => row.reason === 'nested_repo')) if (await subwsBringRepo(iso, row.path, ctx, realRoot)) { repos.push(row.path); refused.splice(refused.indexOf(row), 1); }
    const branch = iso.branch ? await subwsText(iso.repoRoot, ['symbolic-ref', '--short', '-q', 'HEAD'], { ok: [0, 1] }) : '';
    return { status: refused.length ? 'partial' : files.length || repos.length ? 'merged' : 'clean', files, refused, withheld: asks, mine, now, dirs, repos, ...(branch !== (iso.branch || '') ? { branch: branch || '(no branch)' } : {}),
      hashes: Object.fromEntries(written.ops.filter(op => op.ignored && op.bytes).map(op => [op.path, crypto.createHash('sha256').update(op.bytes).digest('hex').slice(0, 32)])),
      noUndo: written.ops.filter(op => op.before?.skippedBytes).map(op => op.path), ignored: extra.rows.map(row => row.path).filter(file => !written.skipped.some(row => row.path === file)), ...left,
      overWork: [...mine.overWork, ...extra.rows.filter(row => row.status === 'M' && !subwsRebuilt(row.path)).map(row => row.path)].filter(file => landed.has(file)),   // 被忽略的文件(.env、笔记)也是用户的，改了就点名
      fixed: fixed.filter(file => landed.has(file)), paths: paths.filter(file => landed.has(file)), warn: written.warn, over: now.tree !== await subwsText(iso.repoRoot, ['rev-parse', iso.base + '^{tree}']) };
  });
}
// 整个仓库复制过来：先复制到旁边，再改名，不会留下半个。里面有链接、太大，或者它本身只是别处仓库的一个工作树，就不复制。
async function subwsBringRepo(iso, rel, ctx, realRoot) {
  const from = subwsJoin(iso.path, rel), to = subwsJoin(iso.repoRoot, rel), aside = to + '.ruyi-' + subwsRandom();
  if (await fsp.lstat(to).catch(() => null) || !(await fsp.lstat(path.join(from, '.git')).catch(() => null))?.isDirectory() || await subwsRefusedTarget(to, ctx, realRoot)) return false;
  let bytes = 0, files = 0, plain = 0;
  // 里面的每个文件也和别的改动守同一条规矩：受保护的位置(代理设置、钩子)一个也不能有。它自己的 .git 另看：不能有钩子，配置里只能有不会跑程序的。
  const git = path.join(from, '.git');
  if (await fsp.lstat(path.join(git, 'commondir')).catch(() => null)) return false;   // 配置和钩子从别处取，下面那两道就看不到了
  if ((await fsp.readdir(path.join(git, 'hooks')).catch(() => [])).some(name => !name.endsWith('.sample'))) return false;
  const keys = (await subwsText(iso.path, ['config', '--file', path.join(git, 'config'), '--name-only', '--list'], { ok: [0, 1] }).catch(() => 'unreadable')).split(/\r?\n/).filter(Boolean);
  if (!keys.every(key => /^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|precomposeunicode|autocrlf|eol|longpaths)|user\.(?:name|email)|init\.defaultbranch|remote\..*\.(?:url|fetch|pushurl|tagopt)|branch\..*\.(?:remote|merge|rebase))$/i.test(key))) return false;
  const fits = async dir => {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name);
      if (!pathWithinRoot(at, git) && !entry.isDirectory() && (++plain > SUBWS_LIMITS.ignoredFiles || await subwsRefusedTarget(path.join(to, path.relative(from, at)), ctx, realRoot))) return false;
      if (entry.isDirectory()) { if (!await fits(at)) return false; }
      else if (!entry.isFile() || ++files > SUBWS_LIMITS.files || (bytes += (await fsp.lstat(at)).size) > SUBWS_LIMITS.broughtBytes) return false;
    }
    return true;
  };
  try {
    if (!await fits(from)) return false;
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.cp(from, aside, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    if (await fsp.lstat(to).catch(() => null)) throw new Error('exists');
    await fsp.rename(aside, to);
    return true;
  } catch { await fsp.rm(aside, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); return false; }
}
// after：趁还占着项目时做的事(合并后接着干，见 mergeNow)。
async function subwsBringIn(iso, ctx, after) {
  const lease = await (ctx.lease ? ctx.lease(subwsWriteSpecs(iso.repoRoot)) : acquireResourceLease(ctx.group, subwsWriteSpecs(iso.repoRoot), ctx.signal, ctx.onWait, 0, ctx.slot));
  try {
    return await runKeyedChain(subwsRepoChains, subwsKey(await realpathForContainment(iso.repoRoot)), async () => {
      ctx.signal?.throwIfAborted();
      for (let i = 0; i < SUBWS_LIMITS.restarts; i++) {
        const out = await subwsMergeOnce(iso, ctx);
        if (out) { if (out.withheld) iso.withheld = out.withheld; await after?.(out); return out; }
      }
      return { status: 'blocked', files: [], refused: [], blocked: { path: '', reason: 'changing' } };
    });
  } finally { releaseResourceLease(lease); }
}
// 项目后来提交过、暂存过：助手用 git 看到的也跟上。它自己提交过的话，它的历史不动。
async function subwsFollow(iso, now, wrote = false) {
  const [own, head] = await Promise.all([iso.path, iso.repoRoot].map(dir => subwsText(dir, ['rev-parse', 'HEAD'])));
  if (own !== iso.head) iso.ownCommits = true;
  else if (wrote || head !== iso.head || now.staged !== iso.staged) await subwsShowState(iso, head, now);
}
// 合并之后还有没进去的，或者助手还要接着干：进了项目的那些成为新的起点，没进去的仍算它的改动。
// 不换起点的话，下一次合并会把已经进去过的再写一遍，用户之后改回去、删掉的又回来了。
async function subwsLanded(iso, out) {
  const fold = file => process.platform === 'win32' ? file.toLowerCase() : file, kept = new Set(out.refused.map(row => fold(row.path)));
  const { commit } = await subwsWithout(iso, out.mine.tree, out.mine.rows.filter(row => kept.has(fold(row.path))), 'Ruyi: merged into the project so far'), before = await subwsUncommitted(iso);
  // 真是这次合并写进去的才算它的：用户自己也删了、也改成一样的，那是用户的，它不能再收回去。
  const wrote = new Set(out.files.map(file => fold(file.path)));
  for (const row of out.mine.rows) if (wrote.has(fold(row.path)) && !kept.has(fold(row.path)) && !before.has(row.path)) subwsNote(iso, 'own', row.path, row.status === 'D' ? '' : row.oid);
  await subwsKeep(iso, commit);
  const metaFile = subwsMetaFile(iso.path), meta = safeJsonParse(await fsp.readFile(metaFile, 'utf8').catch(() => ''), null);
  const landed = out.ignored.filter(file => !kept.has(fold(file)));
  if (!meta?.copies || !landed.length && !out.dirs.length) return;
  meta.empty = [...new Set([...(meta.empty || []), ...out.dirs])];
  for (const file of landed) {
    const full = subwsJoin(iso.path, file), own = await fsp.lstat(full).catch(() => null);
    if (!own) { delete meta.copies[file]; continue; }
    // 项目那份按我们写进去的内容记，不回头去读：用户可能刚在上面又存过，读到的会把他的改动当成原样。
    const mine = await subwsHash(full).catch(() => ''), project = out.hashes[file];
    if (project) meta.copies[file] = [own.size, Math.round(own.mtimeMs), mine, project];   // 项目里那份可能换过路径，和助手的不完全一样
  }
  await fsp.writeFile(metaFile, JSON.stringify(meta));
}
// 一个文件，或者占着同一个名字的文件夹里的东西。
const subwsRelated = (name, file) => file === name || file.startsWith(name + '/') || name.startsWith(file + '/');
// 存进 Git 的那份还原不出项目里的样子：过滤器去掉过东西(密码、笔记本的输出)。拿 Git 合出来的内容写回去，去掉的就没了。
async function subwsLossy(iso, tree, file, signal) {
  if (iso.auto || !(await subwsFiltered(iso.repoRoot, [file], signal)).size) return false;   // 自动开的项目里没有过滤器
  const [stored, live] = await Promise.all([subwsBlob(iso.repoRoot, tree, file), fsp.readFile(subwsJoin(iso.repoRoot, file))].map(one => one.catch(() => null)));
  return !!stored && !!live && !subwsSameEol(live, stored).equals(live);
}
// 把项目后来的改动放进助手的文件夹。冲突处两边都在，用标记隔开；返回需要助手处理的文件。
const SUBWS_MARKS = ['<<<<<<< this copy', '>>>>>>> project now'];   // 助手和用户都会看到
// resolve：false，有冲突就不动它的文件夹，返回 null。'marks'，标出冲突，有一处标不了就整个不动。'apart'，标不了的记进 iso.apart：
// 它们从此不参加合并、一直点名，别的照标、照合。标不了的：一边删了、不是文本，或者过滤器会从合出来的内容里去掉东西(密码)。
async function subwsImport(iso, ctx, resolve) {
  const mine = await subwsCollect(iso, ctx.nodeId, ctx.signal, ctx.include), held = new Set(mine.held.map(item => item.path));
  return subwsSnapshot(iso.repoRoot, { parent: iso.base, base: iso.base, links: iso.outer, signal: ctx.signal, message: 'Ruyi: project for a helper', staged: true }, async now => {
    const merged = await subwsMergeTree(iso.path, mine.commit, now.commit, ctx.signal);
    if (!merged.clean && !resolve) return null;
    const theirs = new Map((await subwsDiff(iso.path, iso.base, now.commit)).map(row => [row.path, row.oid]));
    const texts = new Map(), apart = new Set(), own = new Set(mine.rows.map(row => row.path));
    if (!iso.auto) {
      const both = (await subwsDiff(iso.path, mine.tree, merged.tree)).map(row => row.path).filter(file => own.has(file) && theirs.has(file));
      for (const file of new Set([...both, ...merged.conflicts])) if (await subwsLossy(iso, now.tree, file, ctx.signal)) apart.add(file);
    }
    for (const file of merged.conflicts) {
      if (apart.has(file)) continue;
      const text = await subwsBlob(iso.path, merged.tree, file).then(bytes => bytes.toString('latin1'), () => '');
      if (!text.includes('<<<<<<< ' + mine.commit)) { apart.add(file); continue; }
      texts.set(file, Buffer.from(text.split('<<<<<<< ' + mine.commit).join(SUBWS_MARKS[0]).split('>>>>>>> ' + now.commit).join(SUBWS_MARKS[1]), 'latin1'));
    }
    if (apart.size && resolve !== 'apart') return null;
    const aside = file => [...apart].some(name => subwsRelated(name, file.replace(/~[0-9a-f]{40,64}$/, '')));
    const news = await subwsDiff(iso.path, mine.tree, merged.tree), same = [];
    for (const row of news) {
      const target = subwsJoin(iso.path, row.path);
      if (['120000', '160000'].includes(row.mode) || held.has(row.path) || aside(row.path)) continue;
      await ctx.changed?.(target);
      if (row.status === 'D') { await fsp.rm(target, { force: true }); continue; }
      await fsp.mkdir(path.dirname(target), { recursive: true });
      if (!texts.has(row.path) && theirs.get(row.path) === row.oid) same.push({ path: row.path, oid: row.oid });
      else {
        // git 按仓库设置给的换行(autocrlf)不一定是项目里那份的样子：照项目里的写，不然整个文件的换行会跟着合回去。
        const bytes = texts.get(row.path) || await subwsBlob(iso.path, merged.tree, row.path), live = await fsp.readFile(subwsJoin(iso.repoRoot, row.path)).catch(() => fsp.readFile(target)).catch(() => null);
        await fsp.writeFile(target, live ? subwsSameEol(live, bytes) : bytes);
      }
    }
    await subwsCopyExact(iso, same, now.commit, ctx.signal);
    await subwsFollow(iso, now, news.length > 0);
    await subwsKeep(iso, now.commit);
    iso.marked = [...new Set([...(iso.marked || []), ...texts.keys()])];
    if (apart.size) iso.apart = [...new Set([...(iso.apart || []), ...apart])];
    return subwsStillMarked(iso);
  });
}
async function subwsStillMarked(iso) {
  const left = [];
  for (const file of iso.marked || []) {
    const text = await fsp.readFile(subwsJoin(iso.path, file), 'latin1').catch(() => '');
    if (SUBWS_MARKS.some(mark => text.includes(mark))) left.push(file);
  }
  return left;
}

// ── 一个助手 ────────────────────────────────────────────────────────────────────────────────────────
// 不看文件夹就能断定的理由。''：可以试。
function subwsSharedReason(run, node, config, context = '') {
  if (config.agentSubWorkspacesV1 === false || ['steward_delegation', 'thread_relay', 'existing_thread_relay'].includes(run.kind)) return 'off';
  if (node.loop) return 'loop';
  if ((node.resources || []).some(value => /^(?:read:)?(?:file|office|workspace)/i.test(String(value)))) return 'declared';
  // 命令行助手的调用不经过我们，没法在用那个程序之前先把改动合进去。
  if (node.engine === 'claude' && (node.resources || []).some(value => /^shared:/i.test(String(value)))) return 'shared_program';
  if (PrivacyGateway.enabled(config) || PrivacyGateway.active()) return 'privacy';
  const text = [node.task, node.nodeContext, context].filter(Boolean).join('\n').replace(SUBWS_NEGATED, ' ');
  if (SUBWS_NEEDS_PROJECT.test(text)) return 'needs_project';
  return '';
}
// 第一条命令就要动仓库历史、还原文件或用按文件夹认人的容器：留在项目里做，和从前一样。
const subwsWorksInProject = text => SUBWS_GIT_WORK.test(text) || SUBWS_PLACE_COMMAND.test(text);
const subwsOnlyLooks = text => !!text.trim() && text.split(/[;|&\r\n]+/).every(part => SUBWS_GIT_LOOK.test(part));
const subwsWrites = node => !node.wait && node.toolTier !== 'read' && !['vote', 'dedupe', 'coverage', 'propagate'].includes(node.gate?.mode);
// 只有可能同时有别人在写项目时才值得开；一个助手单独干活和从前一样。
function subwsMayOverlap(run, node) {
  if (run.background) return true;
  const nodes = run.nodes || [], byId = new Map(nodes.map(row => [row.id, row]));
  const reaches = (from, to, seen = new Set()) => (byId.get(from)?.dependsOn || []).some(id => id === to || !seen.has(id) && (seen.add(id), reaches(id, to, seen)));
  if (Number(run.concurrency) !== 1 && nodes.some(other => other !== node && other.id !== node.id && subwsWrites(other) && !SUBWS_SETTLED.has(other.status) && !reaches(node.id, other.id) && !reaches(other.id, node.id))) return true;
  return [...activeAgentRuns.values()].some(row => row.run && row.run.id !== run.id && row.run.sessionId === run.sessionId && (row.run.nodes || []).some(other => subwsWrites(other) && !SUBWS_SETTLED.has(other.status)));
}
const subwsTrackerMethods = ['before', 'changedSinceRead', 'changedUnderRead', 'version', 'readFile', 'observe', 'commandChanged', 'touch', 'revoke', 'pending', 'read', 'staleFiles', 'overwritten'];
// 打开之前看的是项目那本账，打开之后换成自己文件夹的账。
function subwsSwitchFiles(project, starts, wrote) {
  let current = project;
  const out = { use(next) { current = next; } };
  for (const name of subwsTrackerMethods) out[name] = (...args) => current?.[name]?.(...args);
  // 文件工具动手之前、做成之后各来报一次。
  out.before = (...args) => { starts(...args); return current?.before?.(...args); };
  out.observe = (...args) => { wrote(...args); return current?.observe?.(...args); };
  return out;
}
const subwsShort = files => files.slice(0, 12).join(', ') + (files.length > 12 ? ` and ${files.length - 12} more` : '');
function subwsPlaceNote(iso) {
  const dir = subwsJoin(iso.path, iso.prefix || ''), left = (iso.left || []).map(row => `${row.path} (${SUBWS_WHY[row.reason] || row.reason})`);
  return (iso.auto ? `You now work in your own copy of the project, because others work in it at the same time: ${dir}. Your commands and file tools use it. What others change meanwhile does not show up here. When you finish, your changes are merged with theirs into the project, so do not copy them yourself and do not commit. Changes to database files are not merged.`
    : `You work in your own copy of the project: ${dir}. Work only there. Your changes are kept for the user, who decides whether they go into the project; do not commit.`)
    + (iso.dirty ? ' It holds the uncommitted work that was in the project; git shows it as uncommitted, as in the project.' : '') + (iso.branch ? ` The copy is on no branch; the project is on "${iso.branch}".` : '')
    + (left.length ? ` Not in your copy: ${subwsShort(left)}. Read them by their full path in the project: ${iso.given || iso.repoRoot}` : '');
}
// Neither the folder nor one above it has a .git: git finds no repository there, so no copy can be made. Known without git and without
// anybody waiting. False whenever that is not certain; then git itself is asked, behind the commands of the others as before.
async function subwsOutsideGit(cwd) {
  if (process.env.GIT_DIR) return false;
  try {
    for (let dir = await fsp.realpath(path.resolve(cwd)); ; dir = path.dirname(dir)) {
      if (await fsp.lstat(path.join(dir, '.git')).then(() => true, error => { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; return false; })) return false;
      if (path.dirname(dir) === dir) return true;
    }
  } catch { return false; }
}
function subwsHelper(options) {
  const { run, node, parentSession, config, cwd } = options;
  const auto = node.isolationMode !== 'worktree';
  const pending = new Map(), files = subwsSwitchFiles(options.files, (name, targets) => { if (iso) for (const file of targets) subwsNoteEdit(iso, ownRoot, pending, file, false); }, noteEdited);
  let ownRoot = '', iso = null, session = parentSession, note = '', reason = auto ? subwsSharedReason(run, node, config, run.contextText) : '';
  let ownFiles = null, shellSeen = false, decided = false, useKey = '', dirty = false;
  const connectors = new Set();   // 已经提醒过的连接器
  const base = { group: options.group, slot: options.slot, nodeId: node.id, files: options.files, scope: String(parentSession.id), config, session: parentSession };
  const context = signal => ({ ...base, signal, onWait: options.onWait, fullSession: { ...parentSession, cwd: iso.repoRoot },
    // 助手读过的文件被换成了合并后的内容：改之前得重读。
    changed: async file => { if (ownFiles) files.changedUnderRead(await realpathForContainment(file)); } });
  const stay = code => { decided = true; if (!['off', 'alone'].includes(code)) node.sharedReason = code; };

  function noteEdited(result, targets) {
    if (!iso || result?.ok !== true || result.unchanged) return;
    const [from, to] = targets, gone = result.op === 'delete' || result.op === 'move' ? from : '', made = result.op === 'move' || result.op === 'copy' ? to : ['modify', 'create'].includes(result.op) ? from : '';
    for (const file of [gone, made]) subwsNoteEdit(iso, ownRoot, pending, file, true);
  }
  async function settle(next) {
    iso = next; node.isolation = iso; delete node.sharedReason;
    ownRoot = await realpathForContainment(iso.path);
    useKey = subwsKey(iso.path);
    subwsInUse.add(useKey);
    const dir = subwsJoin(iso.path, iso.prefix || '');
    // 会话对象本身照旧，只有工作目录换成自己的。
    session = auto ? new Proxy(parentSession, { get: (target, key) => key === 'cwd' ? dir : Reflect.get(target, key) }) : { ...parentSession, cwd: dir };
    const stale = files.staleFiles() || [];
    ownFiles = joinAgentWorkspace({ id: parentSession.id, createdAt: parentSession.createdAt }, await realpathForContainment(iso.path), run.id);
    const tracker = ownFiles.files(node.id);
    // 读过之后在项目里又变了的文件，到了自己文件夹里也得重读。
    for (const file of stale) { const mapped = await subwsMapPath(file, iso); if (mapped) tracker.changedUnderRead(await realpathForContainment(mapped)); }
    files.use(tracker);
    await subwsUsed(iso);
    note = auto ? subwsPlaceNote(iso) : '';
    await options.save?.();
  }
  async function adopt() {
    // 卡片上正合着它的改动(可能在等项目文件夹)：等合完再看还有没有自己的文件夹，不然会在一个马上要删的文件夹里干活。
    while (subwsActing.has(run.id + '\n' + node.id)) { options.signal?.throwIfAborted(); await new Promise(resolve => setTimeout(resolve, 200)); }
    const old = subwsNow(node.isolation);
    if (!auto || old?.v !== 2 || !old.path || !old.head || !(await subwsExists(old.path))) return false;
    if (await subwsExists(subwsGapFile(old.path))) { node.warning = ['上次的工作副本缺文件，没有接着用；需要的内容请自己取：' + old.path, node.warning].filter(Boolean).join(' ').slice(0, 500); return false; }
    await subwsKnown(old);
    const state = await subwsGitState(old.path, old.git);
    if (state) { node.warning = [(state === 'unreachable' ? '上次的工作副本连不上项目的 Git 数据' : '上次的工作副本里 .git 文件被改过') + '，没有接着用；需要的内容请自己取：' + old.path, node.warning].filter(Boolean).join(' ').slice(0, 500); return false; }
    delete old.withheld;
    old.status = 'running';
    for (const key of ['completedAt', 'conflicts', 'blocked', 'notMerged', 'repos']) delete old[key];   // repos：接着干可能又改了它，重新看
    iso = old;
    const lease = await acquireResourceLease(options.group, subwsWriteSpecs(cwd), options.signal, options.onWait, 0, options.slot);
    try { await subwsImport(old, context(options.signal), false).catch(error => { if (error.name === 'AbortError') throw error; }); }
    finally { releaseResourceLease(lease); }
    await settle(old);
    dirty = true;
    return true;
  }
  const open = (signal, command = '') => subwsOpen({ cwd, auto, sessionId: run.sessionId, runId: run.id, nodeId: node.id, signal,
    intent: [node.task, node.nodeContext, run.contextText, command].filter(Boolean).join('\n') });
  // 用到只有一份的程序(开着的编辑器、测试机)之前调用：先把改动合进项目，那个程序才看得到，然后接着在自己的文件夹里干。
  // ok:false 时别去用那个程序，把 note 交给模型。等不到项目文件夹时和跑命令一样抛「忙」。
  async function mergeNow({ signal, onEvent, actor } = {}) {
    if (!iso) return { ok: true, status: 'project' };
    if (!auto) return { ok: true, status: 'waits', note: 'This program works on the project folder and does not see your changes: they wait there until the user decides about them.' };
    if (!dirty && !subwsShells(iso).length) return { ok: true, status: 'clean' };
    const own = subwsJoin(iso.path, iso.prefix || '');
    const ctx = { ...context(signal || options.signal), lease: specs => acquireToolResourceLease(options.group, specs, signal || options.signal, onEvent, actor, options.slot, true) };
    let out, conflicts = null;
    dirty = false;
    try {
      for (let round = 0; round < SUBWS_LIMITS.conflictRounds; round++) {
        out = await subwsBringIn(iso, ctx, async result => {
          if (result.status === 'conflict') conflicts = result.marked ? result.conflicts : await subwsImport(iso, ctx, 'marks');
          else if (result.mine) {
            subwsCount(iso, result);
            if (!result.over) await subwsFollow(iso, result.now);
            await subwsLanded(iso, result);
            if (result.over) await subwsImport(iso, ctx, false).catch(error => { if (error.name === 'AbortError') throw error; });   // 拿不到别人的改动不耽误
          }
        });
        if (out.status !== 'conflict' || !conflicts || conflicts.length) break;   // 合到一起后没有要人看的了：再来一次
      }
      const files = out.files.map(file => file.path), list = subwsShort;
      if (files.length) iso.mergedAt = nowIso();
      dirty = ['conflict', 'blocked'].includes(out.status);
      if (out.status === 'clean') return { ok: true, status: 'clean' };
      await options.save?.();
      if (out.status === 'conflict') return { ok: false, status: 'conflict', conflicts: conflicts || out.conflicts, note: conflicts
        ? `Not done yet: this program works on the project folder, and your changes cannot be merged into it, because the project changed in the same places. In your copy (${own}) these files now hold both versions between the lines "${SUBWS_MARKS[0]}" and "${SUBWS_MARKS[1]}": ${list(conflicts)}. Settle them, remove those lines and call the tool again.`
        : `Not done: this program works on the project folder, and your changes cannot be merged into it, because the project changed or deleted the same files: ${list(out.conflicts)}. Finish without the program and say so.` };
      if (out.status === 'blocked') return { ok: false, status: 'blocked', blocked: out.blocked, note: `Not done: this program works on the project folder, and your changes could not be merged into it (${out.blocked.path || 'the project'}: ${SUBWS_WHY[out.blocked.reason] || out.blocked.reason}). Try again later or finish without the program.` };
      return { ok: true, status: out.status, files, ...(out.refused.length ? { notMerged: out.refused } : {}),
        note: `Your changes so far are now in the project (${files.length} file(s)), so the program sees them.` + (out.refused.length ? ` Not merged: ${list(out.refused.map(row => `${row.path} (${SUBWS_WHY[row.reason] || row.reason})`))}.` : '')
          + (out.over ? ' Your copy now also holds what changed in the project meanwhile.' : '') + ` Go on in your copy: ${own}.` };
    } catch (error) { dirty = true; throw error; }
  }
  // 要在项目那一份上做的事(连接器后面的程序、替用户打开的文件、按文件夹认人的容器)：先把改动合进项目，指着自己那份的完整路径换成项目里的。
  async function inProject(args, { signal, onEvent, actor, always }) {
    const hits = new Set(), swap = { repoRoot: iso.path, path: iso.given || iso.repoRoot };
    const turn = value => typeof value === 'string' ? subwsRewrite(value, swap, { short: false, hit: rel => hits.add(rel) }) : Array.isArray(value) ? value.map(turn)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, turn(item)])) : value;
    const turned = turn(args);
    if (!hits.size && !always) return { args };
    const merged = await mergeNow({ signal, onEvent, actor });
    if (!merged.ok) return { refusal: { ok: false, code: 'sub_workspace_' + merged.status, executed: false, error: merged.note } };
    const missing = [];
    for (const rel of hits) if (rel && await subwsExists(subwsJoin(iso.path, rel)) && !await subwsExists(subwsJoin(iso.repoRoot, rel))) missing.push(rel);
    if (missing.length) return { refusal: { ok: false, code: 'own_workspace_path', executed: false,
      error: `Not done: this works on the project folder (${swap.path}), and ${subwsShort(missing)} is only in your copy; it could not be merged into the project.${merged.note ? ' ' + merged.note : ''} Pass a path in the project, or put the file somewhere the project can take it.` } };
    return { args: hits.size ? turned : args, note: [merged.note, hits.size ? `Paths in your copy were passed as the same paths in the project (${swap.path}).` : ''].filter(Boolean).join(' ') };
  }

  return {
    files,
    get session() { return session; },
    get dir() { return iso ? subwsJoin(iso.path, iso.prefix || '') : ''; },
    // 起助手之前：明说要 worktree 的、命令行助手、接着上一次的，现在就开；其余等到第一条命令。
    async start() {
      if (await adopt()) return;
      if (node.isolation?.v === 2) node.isolation = null;   // 上一次的记录
      if (auto && (node.engine !== 'claude' || node.toolTier === 'read')) return;
      if (auto && (reason || !subwsMayOverlap(run, node))) return stay(reason || 'alone');
      // A folder without Git: said before anything is reserved. It used to wait for every command in the folder first, only to hear that.
      if (await subwsOutsideGit(cwd)) { if (auto) return stay('no_repository'); throw subwsFail('no_repository', 'The folder is not a Git repository'); }
      const lease = await acquireResourceLease(options.group, subwsWriteSpecs(cwd), options.signal, options.onWait, 0, options.slot);
      try { await settle(await open(options.signal)); }
      catch (error) {
        if (error.name === 'AbortError' || !auto) throw error;
        stay(error.subws || 'error');
      } finally { releaseResourceLease(lease); }
    },
    task(text) {
      if (!iso) return text;
      note = '';
      const keep = rel => !!rel && !fs.existsSync(subwsJoin(iso.path, rel)) && fs.existsSync(subwsJoin(iso.repoRoot, rel));
      return subwsRewrite(text, iso, { keep }) + '\n\n' + subwsPlaceNote(iso);
    },
    // 08 每次工具调用之前。null：照旧在项目里跑。
    async route(name, args, { bridge, tier, signal, onEvent, actor }) {
      const inner = unwrapToolInvokeCall({ name, input: args });
      const tool = bridge ? String(bridge.toolName || '') : inner.name, level = tier || nativeToolTier(tool);
      const texts = subwsCommandTexts(inner.input).map(row => row[1]).join('\n');
      // 连接器背后的程序(编辑器、设备、数据库)开着的是项目那一份：目录与锁都按没有自己文件夹算。明说要 worktree 的不替用户合，只说明。
      const connector = bridge && bridge.serverId !== 'ai-computer-control' ? bridge.serverId : '';
      const shows = SUBWS_SHOWING_TOOLS.has(tool) && !/^\s*https?:/i.test(String(inner.input?.url || ''));
      if (connector || iso && auto && (shows || SUBWS_COMMAND_TOOLS.has(tool) && (SUBWS_PLACE_COMMAND.test(texts) || iso.databases && SUBWS_DATABASE_COMMAND.test(texts)))) {
        if (!iso) return null;
        if (tool === 'shell_send' && !connector) return { refusal: { ok: false, code: 'own_workspace_path', executed: false, error: 'Not run: this shell works in your copy of the project, but this command belongs to the project folder itself. Run the command with powershell_run: it then runs in the project folder, with your changes merged first.' } };
        const first = connector ? '' : note, known = !connector || connectors.has(connector); connectors.add(connector);
        const there = auto ? await inProject(args, { signal, onEvent, actor, always: !connector }) : { args };
        if (there.refusal) return there;
        if (first) note = '';
        const notes = [first, known ? '' : `${connector} works on the project folder itself (${cwd}), not on your copy.`, connector ? '' : `This was done in the project folder itself (${cwd}); files it changes are there, not in your copy.`, there.note].filter(Boolean);
        return { args: there.args, dir: cwd, session: parentSession, ...(notes.length ? { note: notes.join(' ') } : {}) };
      }
      if (!bridge && SUBWS_PROJECT_TOOLS.test(tool)) return iso ? { args, dir: cwd, session: parentSession } : null;
      if (!iso) {
        if (tool === 'shell_start') shellSeen = true;
        // 装依赖要落在项目里，后面的人才用得上；只看不改的 git 命令在项目里看就行。
        if (decided || !SUBWS_OPENING_TOOLS.has(tool) || Array.isArray(inner.input?.readFiles) || SUBWS_INSTALL.test(texts) || subwsOnlyLooks(texts) || !subwsMayOverlap(run, node)) return null;
        if (reason || shellSeen || subwsWorksInProject(texts)) { stay(reason || (shellSeen ? 'shell' : 'needs_project')); return null; }
        if (await subwsOutsideGit(cwd)) { stay('no_repository'); return null; }
        // 拍快照时不能有别的命令正在项目里写：和跑命令一样排队，等不到就和从前一样回一句忙。
        const lease = await acquireToolResourceLease(options.group, subwsWriteSpecs(cwd), signal, onEvent, actor, options.slot, true);
        try { await settle(await open(signal, texts)); }
        catch (error) {
          if (error.name === 'AbortError' || signal?.aborted) throw error;
          logEvent({ kind: 'agent_sub_workspace', state: 'shared', reason: error.subws || 'error', error: String(error.message || '').slice(0, 300) });
          stay(error.subws || 'error');
          return null;
        } finally { releaseResourceLease(lease); }
      }
      const first = note; note = '';
      if (level !== 'read') dirty = true;
      if (SUBWS_COMMAND_TOOLS.has(tool) || (bridge && level === 'exec')) {
        const refusal = subwsCommandRefusal(iso, inner.input);
        if (refusal) return { refusal: { ...refusal, ...(first ? { workspace: first } : {}) } };
        const install = SUBWS_INSTALL.test(texts);
        if (iso.links.length && (install || SUBWS_TREE_DELETE.test(texts) && /node_modules|bower_components|\*|\s\.{1,2}(?:[\\/]?(?:\s|$))|clean/i.test(texts))) await subwsDetachLinks(iso);
        if (install) iso.installed = true;
      }
      const moved = [], only = [], reads = key => level === 'read' || key === 'cwd' || tool === 'file_copy' && key === 'from';
      const mapped = await subwsMapArgs(args, iso, moved, '', only, reads), taken = moved.filter(([, to]) => pathWithinRoot(to, iso.path));
      const notes = [first, taken.length ? `${taken.slice(0, 3).map(([from, to]) => `${from} was taken as ${to}`).join('; ')} (your own copy).` : '',
        only.length ? `${subwsShort([...new Set(only)])} is only in the project folder, not in your copy: it was not carried over, came later, or you removed it. Read it by that full path; to change it, first copy it into your copy with file_copy.` : '',
        tool === 'git_commit' ? 'This commit exists only in your copy; the project gets the changed files, not the commit.' : ''].filter(Boolean);
      // 读项目那份：读的边界要认项目文件夹(自己那份在如意的数据目录里，本来就认)。
      // project:按项目记的账(HyperLink 的历史、选择、登记的素材)仍记在项目名下,助手和主会话看到的是同一份。
      return { args: mapped, dir: subwsJoin(iso.path, iso.prefix || ''), project: cwd, session: only.length ? parentSession : session, ...(notes.length ? { note: notes.join(' ') } : {}) };
    },
    mergeNow,
    // 助手做完（或停下）之后。again(task) 让同一个助手在同一个文件夹里再做一小步。
    async finish({ stopped, again }) {
      if (!iso) return;
      const signal = options.signal, status = node.status;
      try {
        await subwsStopShells(iso);
        const head = await subwsText(iso.path, ['rev-parse', 'HEAD']).catch(() => iso.head);
        if (head !== iso.head) iso.ownCommits = true;
        // 脚本里的 git stash 存进的是整个仓库共用的那一摞：说一声，不替用户删。
        const stashed = iso.branch ? (await subwsText(iso.path, ['stash', 'list', '--format=%ct%x09%gs']).catch(() => '')).split('\n').filter(row => /^(\d+)\t(?:WIP on|On) \(no branch\)/.test(row) && parseInt(row, 10) * 1000 >= Date.parse(iso.createdAt) - 1000).length : 0;
        if (stashed) iso.stashLeft = stashed;
        if (stopped || status !== 'succeeded' || !auto) {
          const { changed, withheld } = await subwsLeftOver(iso, node.id);
          iso.changeSummary = changed.slice(0, SUBWS_LIMITS.listed); iso.withheld = withheld;
          iso.changed = changed.length;
          if (!changed.length) { iso.status = iso.mergedCount ? 'merged' : 'clean'; await subwsRemove(iso); return; }
          iso.status = stopped ? 'stopped' : status !== 'succeeded' ? 'failed' : 'ready';
          return;
        }
        iso.status = 'merging'; node.status = 'running'; await options.save?.();
        const last = { ...context(signal), last: true }, landed = async out => { if (out.status === 'partial') { subwsCount(iso, out); await subwsLanded(iso, out); await options.save?.(); } };
        let out = await subwsBringIn(iso, last, landed);
        for (let round = 0; out.status === 'conflict' && round < SUBWS_LIMITS.conflictRounds; round++) {
          const lease = await acquireResourceLease(options.group, subwsWriteSpecs(iso.repoRoot), signal, options.onWait, 0, options.slot);
          let conflicts;
          try { conflicts = await subwsImport(iso, context(signal), 'marks'); } finally { releaseResourceLease(lease); }
          if (!conflicts) break;
          iso.status = 'resolving'; iso.conflicts = conflicts; await options.save?.();
          if (conflicts.length) await again(`Your work is finished, but the project changed in the same places meanwhile. In your copy (${subwsJoin(iso.path, iso.prefix || '')}) these files now hold both versions between the lines "${SUBWS_MARKS[0]}" and "${SUBWS_MARKS[1]}":\n${conflicts.map(file => '- ' + file).join('\n')}\nEdit each one so that both intentions are kept and remove the marker lines. Change nothing else. Then answer in one sentence.`);
          signal?.throwIfAborted();
          out = await subwsBringIn(iso, last, landed);
        }
        await subwsRecord(iso, out);
      } catch (error) {
        const aborted = error.name === 'AbortError' || signal?.aborted;
        Object.assign(iso, { status: aborted ? 'stopped' : 'error', ...(aborted ? {} : { error: String(error.gitStderr || error.message || error).slice(0, 1000), gitState: ['redirected', 'unreachable'].includes(error.subws) ? error.subws : '' }) });
        if (!auto && status === 'succeeded' && !aborted) { node.status = 'failed'; node.error = '子工作区收尾失败：' + iso.error; node.errorClass = 'worktree_error'; return; }
      } finally {
        if (node.status === 'running' || node.status === 'waiting_resource') node.status = status;
        node.waitingForResources = []; node.resourceBlockers = [];
        if (node.status === 'succeeded' && auto && ['conflict', 'partial', 'blocked', 'error', 'stopped'].includes(iso.status)) {
          node.degraded = true;
          node.warning = ['有改动没有合进项目。', node.warning].filter(Boolean).join(' ').slice(0, 500);
        }
        iso.completedAt = nowIso();
        await subwsUsed(iso);
        subwsResultPaths(node, iso);
        subwsInUse.delete(useKey);
        ownFiles?.release();
      }
    },
  };
}
// 文件夹里有没有还没进项目的东西，被 git 忽略的文件(生成的结果、状态文件)也算。
async function subwsLeftOver(iso, nodeId) {
  const mine = await subwsCollect(iso, nodeId), extra = await subwsChangedIgnored(iso), large = [];
  for (const row of [...mine.rows, ...extra.rows]) if (!(row.ignored && row.status !== 'D' && subwsRebuilt(row.path)) && (await fsp.stat(subwsJoin(iso.repoRoot, row.path)).catch(() => null))?.size > JOURNAL_MAX_BEFORE_BYTES) large.push({ path: row.path, reason: 'no_undo' });
  return { changed: [...mine.rows, ...mine.held.map(item => item.row || { status: 'M', path: item.path }), ...extra.rows.filter(row => row.status !== 'D'), ...extra.refused.map(row => ({ status: 'M', path: row.path }))].map(row => row.status + ' ' + row.path),
    withheld: subwsAsks([...mine.held, ...extra.refused, ...large]) };
}
// 明说要 worktree 的，里面还有没处理的改动：重跑会重新开一份、这一份就没了，先请用户决定。
// 3.2:数据恢复或搬动过之后,记录里还写着文件夹从前的位置;它跟着数据走了,用现在的这一份。
function subwsHere(iso) {
  const now = iso?.v === 2 && iso.path && DataBackupHooks.present?.(iso.path, 'agent-worktrees') || '';
  if (now && subwsKey(now) !== subwsKey(iso.path) && fs.existsSync(now)) iso.path = now;
  return iso;
}
// 数据换过位置的,项目的 git 还记着文件夹从前的地方:动它之前改过来。已经对的不变;老 git 不认这个写法,就照旧。
async function subwsKnown(iso) {
  if (DataBackupHooks.former?.().roots.length) await subwsGit(iso.repoRoot, ['worktree', 'repair', iso.path]).catch(() => {});
  const now = await subwsGitFile(iso.path);
  if (now && now.file !== iso.git?.file) {
    // 从前开的没有记，或者刚才由 git 重写过：项目的仓库里给这个文件夹登记的是哪一处，就只认那一处。
    const common = iso.git ? subwsCommon(iso.git) : path.resolve(iso.repoRoot, await subwsText(iso.repoRoot, ['rev-parse', '--git-common-dir']).catch(() => ''));
    const dir = path.join(common, 'worktrees', path.basename(iso.path));
    const same = subwsKey(now.dir) === subwsKey(dir) || path.parse(now.dir).root.toLowerCase() === path.parse(dir).root.toLowerCase() && await realpathForContainment(now.dir) === await realpathForContainment(dir);
    if (same) iso.git = { file: now.file, dir };   // 记项目那边的写法：文件里写的可以是绕着走的一条路(链接)，共用的配置就会从半路上取
  }
  subwsCopies.set(subwsKey(iso.path), { ...iso.git, project: iso.repoRoot });
}
const subwsUnmerged = iso => subwsHere(iso)?.v === 2 && !!iso.path && !['clean', 'merged', 'discarded', 'expired'].includes(iso.status) && fs.existsSync(iso.path);
const subwsWaiting = iso => iso?.auto !== true && subwsUnmerged(iso);
// 工作台中途退出时停在半路的，状态说明不了什么，看过文件夹才知道；看不成就当有。any：自动开的那份也算(删记录会连文件夹一起删掉)。
async function subwsHoldsWork(iso, any = false) {
  if (!(any ? subwsUnmerged(iso) : subwsWaiting(iso))) return false;
  return !['running', 'merging', 'resolving'].includes(iso.status) || await subwsKnown(iso).then(() => subwsLeftOver(iso, '')).then(found => found.changed.length > 0, () => true);
}
const subwsShells = iso => [...shellSessions].filter(([, shell]) => shell.cwd && pathWithinRoot(path.resolve(shell.cwd), iso.path));
async function subwsStopShells(iso) {
  for (const [shellId, shell] of subwsShells(iso)) {
    if (shell.running) iso.stoppedCommands = (iso.stoppedCommands || 0) + 1;
    await shellKillAndWait({ shellId }, { sessionId: shell.sessionId, session: { id: shell.sessionId } }).catch(() => {});
  }
}
function subwsCount(iso, out) {
  const known = new Set(iso.merged || []), more = out.files.map(file => file.path).filter(file => !known.has(file));
  iso.merged = [...known, ...more].slice(0, SUBWS_LIMITS.listed);
  iso.mergedCount = (iso.mergedCount || 0) + more.length;
  if (out.over) iso.mergedOver = true;
  if (out.outputs) iso.outputsLeft = out.outputs;
  if (out.gone) iso.goneIgnored = out.gone;
  if (out.branch) iso.branchNow = out.branch;
  if (out.warn) iso.checkpointWarn = out.warn;
  for (const [key, list] of [['pathsFixed', out.fixed], ['pathsLeft', out.paths], ['overWork', out.overWork], ['noUndo', out.noUndo], ['repos', out.repos]]) if (list?.length) iso[key] = [...new Set([...(iso[key] || []), ...list])].slice(0, SUBWS_LIMITS.listed);
}
async function subwsRecord(iso, out) {
  subwsCount(iso, out);
  // 中途已经合过、之后没有再改：不是「没有改动」。
  iso.status = out.status === 'clean' && iso.mergedCount ? 'merged' : out.status;
  iso.notMerged = out.refused.slice(0, SUBWS_LIMITS.listed);
  if (!out.withheld && ['merged', 'clean'].includes(out.status)) delete iso.withheld;   // 没走到重算那一步的(冲突标记还在、项目一直在变)，留着上次的
  if (out.files.length) iso.mergedAt = nowIso();
  if (out.status === 'conflict') iso.conflicts = out.conflicts.slice(0, SUBWS_LIMITS.listed); else delete iso.conflicts;
  if (out.blocked) iso.blocked = out.blocked; else delete iso.blocked;
  delete iso.error;
  if (['merged', 'clean'].includes(out.status)) { iso.folder = iso.path; await subwsRemove(iso); }
}
// 结果里写的是助手文件夹的路径；合进项目之后那个文件夹就没了，换成项目里的路径。
function subwsResultPaths(node, iso) {
  const folder = iso.folder || iso.path;
  if (!folder || !['merged', 'clean'].includes(iso.status)) return;
  const swap = { repoRoot: folder, path: iso.repoRoot };
  const walk = value => typeof value === 'string' ? subwsRewrite(value, swap) : Array.isArray(value) ? value.map(walk)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)])) : value;
  if (typeof node.result === 'string') node.result = walk(node.result);
  if (node.structuredResult) node.structuredResult = walk(node.structuredResult);
  delete iso.folder;
}

// ── 给模型看的一句话 ────────────────────────────────────────────────────────────────────────────────
const SUBWS_WHY = { protected: 'protected place', link: 'link', nested_repo: 'repository inside the project', exists: 'a file of that name is in the project', folder_there: 'in the project this is a folder with other files in it', together: 'takes the place of a folder or file of the same name; goes only together with the others of that name',
  two_versions: 'both sides changed it and the two versions cannot be put together; to use this one, make the change in the project',
  both_changed: 'also changed in the project', large_ignored: 'too much ignored output', python_env: 'a Python environment', build_tree: 'a build folder tied to its place', links: 'link', submodules: 'repository inside the project', in_use: 'open in another program', read_only: 'read-only', half_written: 'could not be put back after a failed write',
  mid_merge: 'a merge or rebase is not finished, or files have unsettled conflicts', no_undo: 'so large that the change could not be undone; the user can merge it on the card',
  database: 'a database is never replaced; run the step that changes it in the project itself', user_work: 'would undo or delete work that is not committed', write_failed: 'could not be written' };
// 运行中断时记录停在半路：文件夹还在，改动没合。
const subwsState = node => SUBWS_SETTLED.has(node.status) && ['running', 'merging', 'resolving'].includes(node.isolation.status) ? 'stopped' : node.isolation.status;
function subwsDescribe(node) {
  const iso = subwsHere(node?.isolation);
  if (iso?.v !== 2) return null;
  const state = subwsState(node), list = subwsShort;
  const kept = iso.path ? ` They are in ${iso.path}.` : '';
  const half = (iso.notMerged || []).filter(row => row.reason === 'half_written').map(row => row.path);
  const act = ` orchestrate_agents {action:'merge'|'discard', runId, nodeId:'${node.id}'} merges them or throws them away.`;
  const text = {
    merged: `Worked in its own copy; ${iso.mergedCount || 0} file(s) were merged into the project.` + (iso.mergedOver ? ' The project had changed meanwhile, so the merged whole is not tested yet.' : ''),
    clean: 'Worked in its own copy; no file changed.',
    partial: `Worked in its own copy; ${iso.mergedCount || 0} file(s) were merged into the project, not these: ${list((iso.notMerged || []).map(row => `${row.path} (${SUBWS_WHY[row.reason] || row.reason})`))}.${kept}`,
    conflict: `NOT in the project yet: its changes and later changes of the project touch the same places in ${list(iso.conflicts || [])}. Nothing was written.${kept} ${iso.conflicts?.some(file => iso.marked?.includes(file))
      ? `There these files hold both versions between the lines "${SUBWS_MARKS[0]}" and "${SUBWS_MARKS[1]}": settle them, remove those lines and merge again.` : 'Merge again: that puts both versions into these files in that folder, to be settled there; files that cannot hold both are left out and the rest is merged.'} Or make the change in the project yourself and discard them.${act}`,
    blocked: `NOT in the project yet: ${iso.blocked?.path || 'the project'} ${{ in_use: 'is open in another program', read_only: 'is read-only', changing: 'kept changing', busy: 'was being restored', mid_merge: 'is in the middle of a merge or rebase, or has files with unsettled conflicts' }[iso.blocked?.reason] || 'could not be written'}. ${half.length ? 'These files could not be put back after the failed write, check them: ' + list(half) + '.' : 'Nothing was written.'}${kept}${act}`,
    stopped: `Stopped before the merge; ${iso.changed ?? 'its'} change(s) are NOT in the project.${kept}${act}`,
    failed: `Did not finish; ${iso.changed ?? 'its'} change(s) are NOT in the project.${kept}${act}`,
    error: `The merge failed (${iso.error || 'unknown'}); its changes are NOT in the project.${kept}${act}`,
    ready: `Its ${iso.changed ?? ''} change(s) wait for the user, who decides whether they go into the project.${kept}`,
    discarded: 'Its changes were thrown away.', expired: 'Its unmerged changes were removed 7 days after the last use.',
  }[state];
  if (!text) return null;
  const undoes = iso.path && [...(iso.notMerged || []), ...(iso.withheld || [])].some(row => row.reason === 'user_work') ? ' If undoing that work is meant, do it in the project itself with the file tools.' : '';
  const asks = state === 'partial' ? [] : iso.path && iso.withheld || [];
  const plain = (iso.overWork || []).filter(file => !iso.noUndo?.includes(file));
  return text + (asks.length ? ` Left out of any merge unless the user confirms it on the card: ${list(asks.map(row => `${row.path} (${SUBWS_WHY[row.reason]})`))}.` : '') + undoes + (iso.mergedCount && ['conflict', 'blocked', 'stopped', 'failed', 'error'].includes(state) ? ` ${iso.mergedCount} file(s) had been merged into the project before that.` : '') + (iso.ownCommits ? ' Its own commits were not carried over, only the files.' : '') + (iso.installed ? ' It installed packages in its copy only; install them in the project if they are needed.' : '')
    + (iso.stoppedCommands ? ` ${iso.stoppedCommands} background command(s) it had started were stopped with its copy.` : '') + (iso.outputsLeft ? ' Some build output was built on both sides; build again.' : '')
    + (plain.length ? ` It also changed files that already had uncommitted work: ${list(plain)}.${iso.checkpointWarn && !iso.noUndo?.length ? '' : ' The change can be undone.'}` : '')
    + (iso.noUndo?.length ? ` Too large to keep the previous contents, so replacing them cannot be undone: ${list(iso.noUndo)}.` : iso.checkpointWarn ? ' Not all previous contents could be saved, so the merge perhaps cannot be undone.' : '')
    + (iso.repos?.length ? ` It made a repository inside the project, copied there as a whole; the program's undo does not cover that: ${list(iso.repos)}.` : '')
    + (iso.branchNow && iso.mergedCount ? ` The project was on branch "${iso.branch}" when it started and is on "${iso.branchNow}" now; its changes are there.` : '')
    + (iso.path && iso.keptUntil && SUBWS_SETTLED.has(node.status) ? ` Its folder is kept until ${new Date(iso.keptUntil).toLocaleDateString('sv-SE')}, then the unmerged changes are deleted.` : '')
    + (iso.stashLeft ? ` A script it ran left ${iso.stashLeft} entry in the stash list of the user's repository, marked "(no branch)"; tell the user.` : '')
    + (iso.goneIgnored ? ` ${iso.goneIgnored} ignored file(s) it deleted in its copy are still in the project.` : '') + (iso.pathsFixed?.length ? ` Its commands had written the path of its copy into ${list(iso.pathsFixed)}; that was replaced by the path of the project.` : '')
    + (iso.pathsLeft?.length ? ` These files still name the folder of its copy, which is or will be gone; check them: ${list(iso.pathsLeft)}.` : '');
}

// ── 合并、丢弃 ──────────────────────────────────────────────────────────────────────────────────────
// include：用户在卡片上看着名单又点了一次头的那几个文件(会冲掉他没提交的内容，或者会换掉数据库)。没点名的照样不合。
// 记录里的这份可能已经被别处用旧的盖过：起点不一样，就用进程里记着的。
function subwsNow(iso) {
  subwsHere(iso);
  const latest = iso?.path ? subwsLatest.get(subwsKey(iso.path)) : null;
  return latest?.path && latest.base !== iso.base ? latest : iso;
}
// 同一个助手同时只做一件；占位在读记录之前，否则两次按下去会拿着同一份旧记录各做各的。
async function subwsAction(options) {
  if (options.action === 'open') return subwsAct(options);
  const who = options.runId + '\n' + options.nodeId;
  if (subwsActing.has(who)) return { ok: false, code: 'merging', error: 'A merge of this helper is already waiting for the project folder or running. Do not start another one.' };
  subwsActing.add(who);
  try { return await subwsAct(options); }
  catch (error) { if (!['redirected', 'unreachable'].includes(error.subws)) throw error; return { ok: false, code: error.subws, error: error.message }; }
  finally { subwsActing.delete(who); }
}
async function subwsAct({ sessionId, runId, nodeId, action, session, config, signal, byUser = false, include = [] }) {
  const live = activeAgentRuns.get(runId);
  const run = live?.run || await readAgentRunSnapshot(sessionId, runId).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return null; });
  const node = run?.sessionId === sessionId ? run.nodes?.find(row => row.id === nodeId) : null;
  const iso = subwsNow(node?.isolation);
  if (!node || !iso) return { ok: false, code: 'not_found', error: 'No kept changes of this helper were found.' };
  node.isolation = iso;
  if (!SUBWS_SETTLED.has(node.status) || iso.path && subwsInUse.has(subwsKey(iso.path))) return { ok: false, code: 'running', error: 'The helper is still running.' };
  if (iso.v !== 2) return { ok: false, code: 'old_record', error: 'This run was made by an earlier version; the user can apply it on its card.' };
  if (!iso.path || !(await subwsExists(iso.path))) return { ok: false, code: 'gone', error: 'The folder of this helper no longer exists.', status: iso.status };
  await subwsKnown(iso);
  if (action === 'open') return DesktopShell.revealInExplorer(path.join(iso.path, path.sep), 'open') ? { ok: true, path: iso.path } : { ok: false, code: 'open_failed' };
  if (action !== 'discard' && await subwsExists(subwsGapFile(iso.path))) return { ok: false, code: 'incomplete', error: 'Some files of this helper\'s copy could not be read when the data was backed up or converted. Merging could delete them in the project, so nothing was merged. The user can open the folder and take over what is needed.' };
  if (!byUser && !iso.auto) return { ok: false, code: 'user_decides', error: 'This helper was started with isolation "worktree": the user decides on its card.' };
  const key = subwsKey(iso.path);
  subwsInUse.add(key);
  const settled = target => { if (['merged', 'clean', 'discarded'].includes(iso.status) && target.warning === '有改动没有合进项目。') { delete target.warning; target.degraded = false; } };
  const save = () => subwsSaveNode(sessionId, runId, nodeId, target => { target.isolation = iso; settled(target); });
  try {
    if (action === 'discard') {
      await subwsStopShells(iso);
      await subwsRemove(iso);
      Object.assign(iso, { status: 'discarded', discardedAt: nowIso() });
      for (const key of ['conflicts', 'blocked', 'notMerged', 'withheld', 'error']) delete iso[key];
    } else {
      const parent = session || await loadSession(sessionId);
      const joined = joinAgentWorkspace(parent, await realpathForContainment(iso.repoRoot), runId);
      try {
        const ctx = { session: parent, fullSession: { ...parent, cwd: iso.repoRoot }, config, signal, nodeId, byUser, include: byUser ? new Set(include) : undefined, group: `${runId}:${nodeId}:merge`,
          files: joined.files(nodeId), scope: String(sessionId), last: true };
        let out, conflicts;
        for (let round = 0; round <= SUBWS_LIMITS.conflictRounds; round++) {
          out = await subwsBringIn(iso, ctx, async result => {
            if (result.status === 'conflict') conflicts = result.marked ? result.conflicts : await subwsImport(iso, ctx, 'apart').finally(save);   // 两份都放进它的文件夹，改好再合
            else if (result.status === 'partial') { subwsCount(iso, result); await subwsLanded(iso, result); await save(); }
          });
          if (out.status !== 'conflict') break;
          if (conflicts?.length) { out.conflicts = conflicts; break; }
        }
        await subwsRecord(iso, out);
      } finally { joined.release(); }
    }
    delete iso.folder;
    await subwsUsed(iso);
    settled(node);
    await save();
    if (['merged', 'discarded'].includes(iso.status)) ActivityHooks.record(byUser ? 'you' : 'assistant', 'helper_work', { sessionId, did: iso.status });
    return { ok: !['conflict', 'blocked'].includes(iso.status), status: iso.status, merged: iso.mergedCount || 0, ...(iso.conflicts ? { conflicts: iso.conflicts } : {}),
      ...(iso.notMerged?.length ? { notMerged: iso.notMerged } : {}), ...(iso.blocked ? { blocked: iso.blocked } : {}), message: subwsDescribe(node) };
  } finally { subwsInUse.delete(key); }
}

Object.assign(SubWorkspaceHooks, {
  helper: subwsHelper, here: subwsHere, describe: subwsDescribe, waiting: subwsWaiting, holdsWork: subwsHoldsWork, action: subwsAction, sweep: () => subwsSweep(true),
  // git_commit 问的：这个文件夹在不在一份 .git 被改过、或者连不上项目的副本里。只看副本自己的 .git，不看里面子模块的。
  gitState: async dir => { for (const [folder, at] of subwsCopies) if (pathWithinRoot(subwsKey(dir), folder)) return subwsGitState(folder, at); return ''; },
  // 自动开的文件夹，重试接着用里面的内容；其余照旧清掉重来。
  keeps: iso => iso?.v === 2 && iso.auto === true && !!iso.path,
});
