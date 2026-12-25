'use strict';
// Loads the 3.2 backup modules from app/src on their own (they name everything else they need as a host argument).
const fs = require('node:fs'), path = require('node:path');
const SRC = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src');
const FILES = { DataSigns: '01v-data-signs.js', DataBackupFormat: '13bk-data-backup-format.js', DataFolders: '13bl-data-folders.js', DataBackup: '13bm-data-backup.js', DataRestore: '13bn-data-restore.js', DataHome: '13bo-data-home.js' };
// Later modules use earlier ones by name, exactly as in the built server.
function loadDataBackup(names, extra = {}) {
  const wanted = Object.keys(FILES).slice(0, Math.max(...names.map(name => Object.keys(FILES).indexOf(name))) + 1);
  const source = wanted.map(name => fs.readFileSync(path.join(SRC, FILES[name]), 'utf8')).join('\n');
  return new Function('require', ...Object.keys(extra), `${source}\nreturn { ${wanted.join(', ')} };`)(require, ...Object.values(extra));
}
module.exports = { loadDataBackup, SRC, FILES };
