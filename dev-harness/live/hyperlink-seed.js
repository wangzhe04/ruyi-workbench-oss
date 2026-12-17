'use strict';
// Optional fixture for a disposable browser project + known trusted registry.
// Only requests kimodo_status, never submits, edits or imports a job.
const fs=require('node:fs'), path=require('node:path');
const {releaseEnvironment}=require('../lib/release-checks');
const {loadServerInternals}=require('../lib/server-internals');
const assert=require('node:assert/strict');
async function main() {
  const [home,cwd,registry,...ids]=process.argv.slice(2);
  assert([home,cwd,registry].every(p=>p && path.isAbsolute(p)));
  assert(ids.length>0 && ids.every(id=>/^[0-9a-f]{32}$/.test(id)));
  assert(fs.existsSync(path.join(home,'config.json')) && path.dirname(cwd)===path.dirname(home));
  assert(path.basename(path.dirname(home)).startsWith('ruyi-') && path.basename(home)==='home' && path.basename(cwd)==='work');
  Object.assign(process.env,releaseEnvironment(path.join(path.dirname(home),'probe'),home),{
    RUYI_TOOLBOX_HOME:registry,RUYI_TOOLBOX_COMPONENTS_DIR:path.join(registry,'components')
  });
  const app=loadServerInternals(['readConfig','invokeAdaptiveMcpTool','toolCall','killAllMcpClients','flushWorkbenchLogs']);
  const ctx={session:{id:'rlink-seed',cwd,mcpServers:['toolbox-kimodo']},workingDir:cwd,config:await app.readConfig()};
  try {
    for (const id of ids) {
      const r=await app.invokeAdaptiveMcpTool('exec','toolbox_kimodo__kimodo_status',{id},ctx);
      assert(r.rlink?.run && r.rlink.recorded!==false && ['done','partial'].includes(r.rlink.state),'missing or unverified job');
    }
    const lib=await app.toolCall('hyperlink',{action:'library'},ctx);
    assert(lib.ok);
    console.log(JSON.stringify({jobs:ids.length,masters:lib.total,previews:lib.items.reduce((n,i)=>n+i.previews.length,0)}));
  } finally { await app.killAllMcpClients(); await app.flushWorkbenchLogs(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
