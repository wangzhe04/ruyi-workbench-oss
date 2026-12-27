// 00d-this-computer.js - what is different on a real computer than on the one Ruyi is written on (3.5 slice 机1):
//   UserFolders      where Windows keeps "Desktop", "Documents" and "Downloads"; OneDrive and administrators move them
//   VcRuntime        whether the five files of the Microsoft Visual C++ runtime are there that onnxruntime.dll loads
//   withoutHomePath  a text without the user's home folder, and so without the user's name, for logs that are handed on
// Refers only to 00c; 01-config and the others may use it without closing a ring. unit/this-computer.test.js.
const { UserFolders, VcRuntime, withoutHomePath } = (() => {
  const files = require('node:fs'), nodePath = require('node:path'), system = require('node:os'), childProcess = require('node:child_process');

  // ── the folders of the user ───────────────────────────────────────────────────────────────────────────────────────
  const SHELL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
  const SHELL_NAMES = { desktop: 'Desktop', documents: 'Personal', downloads: '{374DE290-123F-4565-9164-39C4925E467B}' };
  // The export and not `reg query`: that one prints in the code page of the console, where a name it does not have becomes "?".
  function exportShellFolders() {
    return new Promise(resolve => {
      const file = nodePath.join(system.tmpdir(), 'ruyi-folders-' + require('node:crypto').randomBytes(8).toString('hex') + '.reg');
      childProcess.execFile(programToStart('reg.exe'), ['export', SHELL_KEY, file, '/y'], { windowsHide: true, timeout: 5000 }, () => {
        let text = '';
        try { text = files.readFileSync(file).toString('utf16le').replace(/^\uFEFF/, ''); } catch { /* no export: unknown */ }
        try { files.unlinkSync(file); } catch { /* it was never written */ }
        resolve(text);
      });
    });
  }
  // "Name"="C:\\path" or "Name"=hex(2):25,00,… (REG_EXPAND_SZ in UTF-16LE), long values broken with a backslash at the end of the line.
  function readShellFolders(text, env = process.env) {
    const variables = new Map(Object.entries(env).map(([name, value]) => [name.toLowerCase(), value])), found = {};
    for (const line of String(text || '').replace(/\\\r?\n\s*/g, '').split(/\r?\n/)) {
      const [, name, plain, hex] = /^"([^"]+)"=(?:"(.*)"|hex\(2\):([0-9a-f,]*))\s*$/i.exec(line) || [];
      const key = Object.keys(SHELL_NAMES).find(one => name && SHELL_NAMES[one].toLowerCase() === name.toLowerCase());
      if (!key) continue;
      const raw = plain !== undefined ? plain.replace(/\\(.)/g, '$1') : Buffer.from(hex.replace(/,/g, ''), 'hex').toString('utf16le').replace(/\0+$/, '');
      const dir = raw.replace(/%([^%]+)%/g, (whole, variable) => variables.get(variable.toLowerCase()) ?? whole);
      if (/^(?:[a-z]:[\\/]|\\\\)/i.test(dir) && !dir.includes('%')) found[key] = nodePath.win32.normalize(dir);
    }
    return found;
  }
  // Where a company forbids the tools of the registry, reg.exe writes nothing. PowerShell asks Windows itself; Base64, because it
  // too prints in the code page of the console. Windows names no folder that is not there.
  function askPowerShell() {
    const command = "[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes([Environment]::GetFolderPath('DesktopDirectory') + '|' + [Environment]::GetFolderPath('MyDocuments')))";
    return new Promise(resolve => {
      const child = childProcess.execFile(programToStart('powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 20000 }, (error, stdout) => {
        const [desktop, documentsDir] = error ? [] : Buffer.from(String(stdout).trim(), 'base64').toString('utf16le').split('|');
        resolve(Object.fromEntries(Object.entries({ desktop, documents: documentsDir }).filter(([, dir]) => /^(?:[a-z]:[\\/]|\\\\)/i.test(dir || ''))));
      });
      child.stdin?.end();
    });
  }
  let known = {};
  // An answer from before is good enough where only the slow way is left.
  async function find(before = {}, exported = exportShellFolders, slowly = askPowerShell) {
    const text = await exported(), found = text ? readShellFolders(text) : Object.keys(before).length ? before : await slowly();
    return Object.keys(found).length ? found : before;
  }
  // Ruyi with a home folder that is not the one of the signed-in user (a test, a portable copy) keeps to that home folder.
  const ownHome = () => { try { return nodePath.relative(system.userInfo().homedir, system.homedir()) === ''; } catch { return false; } };
  async function ask() {
    if (process.platform !== 'win32' || !ownHome()) return known;
    return (known = await find(known));
  }
  // A folder on a share that is switched off answers after half a minute or never.
  const isFolder = dir => Promise.race([files.promises.stat(dir).then(stat => stat.isDirectory(), () => false), new Promise(resolve => { setTimeout(resolve, 2000, false).unref?.(); })]);
  // "Documents" as Windows has it; without an answer the folder of that name in the home folder, and without that the home folder.
  async function documents() {
    const home = system.homedir();
    for (const dir of [(await UserFolders.ask()).documents, nodePath.join(home, 'Documents')]) if (dir && await isFolder(dir)) return dir;
    return home;
  }

  // ── the Microsoft Visual C++ runtime ──────────────────────────────────────────────────────────────────────────────
  const VC_FILES = Object.freeze(['MSVCP140.dll', 'MSVCP140_1.dll', 'MSVCP140_ATOMIC_WAIT.dll', 'VCRUNTIME140.dll', 'VCRUNTIME140_1.dll']);
  function isX64Library(file) {
    let handle;
    try {
      handle = files.openSync(file, 'r');
      const at = (length, position) => { const bytes = Buffer.alloc(length); return files.readSync(handle, bytes, 0, length, position) === length ? bytes : null; };
      const head = at(64, 0);
      if (!head || head.toString('latin1', 0, 2) !== 'MZ') return false;
      const sign = at(6, head.readUInt32LE(60));
      return Boolean(sign) && sign.readUInt32LE(0) === 0x4550 && sign.readUInt16LE(4) === 0x8664;
    } catch { return false; } finally { if (handle !== undefined) files.closeSync(handle); }
  }
  // Which of the five cannot be loaded. Windows looks beside onnxruntime.dll first and takes a file of that name whatever is in it.
  function missing(besideDll, systemFolder = nodePath.join(process.env.SystemRoot || 'C:\\Windows', 'System32')) {
    return VC_FILES.filter(name => {
      const beside = besideDll && nodePath.join(besideDll, name);
      return !isX64Library(beside && files.existsSync(beside) ? beside : nodePath.join(systemFolder, name));
    });
  }

  // ── a text that can be handed on ──────────────────────────────────────────────────────────────────────────────────
  // Every way a home folder is written in a log: one or more slashes of either kind (JSON inside JSON), as a file address, as Git
  // Bash and WSL write a drive (/c, /mnt/c), and C--Users-name as Claude Code names its folders. Another user whose name only begins
  // the same is left alone, except where the text ends inside the name: many entries are cut at 200 characters.
  const homePatterns = new Map();
  function homePattern(home) {
    const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), parts = home.split(/[\\/]+/).filter(Boolean), slash = '[\\\\/]+';
    const spellings = part => [...new Set([part, encodeURIComponent(part), encodeURI(part)])];
    const begun = text => [...text].reduceRight((rest, letter) => literal(letter) + (rest && `(?:${rest})?`), '');
    const whole = parts.map(part => `(?:${spellings(part).map(literal).join('|')})`), name = parts[parts.length - 1];
    if (/^[a-z]:$/i.test(parts[0])) whole[0] = `(?:${whole[0]}|(?:${slash}(?:mnt|cygdrive))?${slash}${parts[0][0]})`;
    const above = (/^[\\/]/.test(home) ? slash : '') + whole.slice(0, -1).map(part => part + slash).join('');
    const dashed = text => text.replace(/[^A-Za-z0-9]/g, '-'), folder = dashed(home), cut = '(?=\\\\*"|…|\\.{3}|$)';
    return new RegExp([above + whole[whole.length - 1] + '(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])', literal(folder) + '(?![A-Za-z0-9])',
      above + `(?:${spellings(name).map(begun).join('|')})` + cut, literal(folder.slice(0, -name.length)) + begun(dashed(name)) + cut].join('|'), 'giu');
  }
  // TEMP often has the home folder in its short form (C:\Users\FIRSTN~1), and so has everything that Ruyi puts there.
  function homesOfUser() {
    const inTemp = [system.tmpdir(), process.env.TEMP, process.env.TMP].map(dir => /^(.+?)[\\/]+AppData[\\/]+Local[\\/]+Temp(?:[\\/]|$)/i.exec(dir || '')?.[1]);
    return [system.homedir(), ...inTemp];
  }
  function withoutHomePath(text, homes = homesOfUser()) {
    let out = String(text ?? '');
    for (const home of new Set(homes.map(dir => String(dir || '').replace(/[\\/]+$/, '')))) {
      if (home.split(/[\\/]+/).filter(Boolean).length < 2) continue;   // a whole drive or /root names nobody
      if (!homePatterns.has(home)) homePatterns.set(home, homePattern(home));
      out = out.replace(homePatterns.get(home), '~');
    }
    return out;
  }

  const UserFolders = { ask, documents, find, known: () => Object.values(known), readShellFolders };
  return { UserFolders, VcRuntime: Object.freeze({ FILES: VC_FILES, missing }), withoutHomePath };
})();
