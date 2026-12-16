// A short-lived local worker. Never pass user paths, provider keys or command lines to Python.
const MotionReference = (() => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const os = require('node:os');
  const { spawn } = require('node:child_process');
  const MiB = 1024 * 1024;
  const inputs = { '.mp4': 128, '.webm': 128, '.npz': 32, '.json': 4 };
  const outputs = { 'motion.json': 4, 'animation.blend': 32, 'review.mp4': 32, 'report.json': 1 };
  const failure = error => ({ ok: false, code: 'motion.' + error, error });
  let busy = false;

  function execute(run, directory, signal, kill, audit) {
    return new Promise(resolve => {
      const env = {};
      for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'LANG']) {
        if (process.env[key]) env[key] = process.env[key];
      }
      const child = spawn(run.command, run.args, { shell: false, windowsHide: true, cwd: run.cwd,
        stdio: ['pipe', 'pipe', 'ignore'], env: { ...env, ...run.env, MPLCONFIGDIR: directory } });
      child.once('spawn', () => audit('start', child.pid));
      let message = '', stopped;
      const stop = reason => {
        if (stopped) return;
        stopped = reason;
        if (child.pid && child.exitCode == null && child.signalCode == null) kill(child.pid);
      };
      const cancel = () => stop('cancelled');
      const timer = setTimeout(() => stop('timeout'), 300000);
      child.on('error', () => stop('worker_unavailable'));
      child.once('close', code => {
        audit('exit', child.pid, code);
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        let result;
        try { result = JSON.parse(message); } catch {}
        resolve(stopped || (code === 0 && result?.ok === true ? '' :
          (typeof result?.error === 'string' && /^[a-z_]{1,48}$/.test(result.error) ? result.error : 'worker_failed')));
      });
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', data => {
        if (message.length + data.length > 2048) stop('invalid_reply');
        else message += data;
      });
      child.stdin.on('error', () => stop('worker_unavailable'));
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
      else child.stdin.end(JSON.stringify({ directory }) + '\n');
    });
  }

  async function regular(file, megabytes) {
    const stat = await fs.lstat(file);
    return stat.isFile() && stat.size > 0 && stat.size <= megabytes * MiB;
  }

  async function build(args, host) {
    if (busy) return failure('busy');
    const ext = path.extname(host.source).toLowerCase();
    const fps = args.fps ?? 30, seconds = args.seconds ?? Math.min(8, 240 / fps);
    if (!inputs[ext] || ![24, 25, 30, 60].includes(fps) || Math.round(seconds * fps) > 240) return failure('input_or_frame_limit');
    busy = true;
    let dir;
    try {
      host.check();
      if (!await regular(host.source, inputs[ext])) return failure('input_invalid_or_too_large');
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ruyi-motion-'));
      const request = { source: 'input' + ext, fps, seconds, start: args.start ?? 0, sourceFps: args.sourceFps ?? 30,
        focusSeconds: args.focusSeconds, step: args.step ?? 6, passes: args.passes ?? 2,
        facing: args.facing || 'auto', rig: args.rig || 'reference', description: String(args.description || '').slice(0, 240) };
      await fs.copyFile(host.source, path.join(dir, request.source));
      await fs.writeFile(path.join(dir, 'request.json'), JSON.stringify(request));
      host.check();
      const error = await execute(host.run, dir, host.signal, host.kill, host.audit);
      host.check();
      if (error) return failure(error);
      const files = {};
      for (const [name, limit] of Object.entries(outputs)) {
        const file = path.join(dir, name);
        if (!await regular(file, limit)) return failure('invalid_output');
        files[name] = await fs.readFile(file);
      }
      const report = JSON.parse(files['report.json']);
      if (report.schema !== 'ruyi.motion.report.v1' || !report.summary || report.summary.frameCount !== report.frames?.length
          || report.summary.fps !== fps || JSON.parse(files['motion.json']).schema !== 'ruyi.motion.v1'
          || files['review.mp4'].toString('ascii', 4, 8) !== 'ftyp') return failure('invalid_output');
      return await host.publish(files, report.summary);
    } finally {
      // Cleanup is best effort. On Windows a lingering grandchild (Blender) can keep the folder busy;
      // that must not turn an already published project into a failure the model would rerun.
      try { if (dir) await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
      catch (error) { try { host.audit('cleanup_failed', undefined, String(error?.code || 'error')); } catch {} }
      finally { busy = false; }
    }
  }

  async function search(query, root, host) {
    const items = [];
    let scanned = 0;
    try {
      for await (const entry of await fs.opendir(root)) {
        if (++scanned > 512) break;
        if (!entry.isDirectory()) continue;
        const dir = path.join(root, entry.name);
        const report = path.join(dir, 'report.json'), motion = path.join(dir, 'motion.json');
        if (!await host.allowed(report) || !await host.allowed(motion)) continue;
        try {
          if (!await regular(report, 1) || !await regular(motion, 4)) continue;
          items.push({ report, motion, modified: (await fs.stat(report)).mtimeMs });
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const docs = [];
    for (const item of items.sort((a, b) => b.modified - a.modified).slice(0, 16)) {
      if (!await host.allowed(item.report)) continue;
      let report;
      try { report = JSON.parse(await fs.readFile(item.report, 'utf8')); } catch { continue; }
      const s = report?.summary;
      if (report?.schema !== 'ruyi.motion.report.v1' || typeof s?.description !== 'string' || !Number.isFinite(s.afterPx)) continue;
      docs.push({ motion: item.motion, report: item.report, description: s.description.slice(0, 240),
        tags: Array.isArray(s.tags) ? s.tags.slice(0, 8).filter(t => typeof t === 'string' && t.length <= 48) : [],
        rig: ['reference', 'hero', 'compact'].includes(s.rig) ? s.rig : '', afterPx: s.afterPx });
    }
    host.check();
    if (!docs.length) return { ok: true, matches: [], mode: 'empty' };
    const texts = docs.map(d => d.description + ' ' + d.tags.join(' ') + ' ' + d.rig + ' ' + path.basename(path.dirname(d.motion)));
    const result = await host.rank(texts, docs);
    host.check();
    const semantic = result?.status === 'ready' && result.scores?.length === docs.length && result.scores.every(Number.isFinite);
    const terms = new Set(query.toLowerCase().match(/[\p{Script=Han}]|[a-z0-9]+/gu) || []);
    const matches = docs.map((doc, i) => ({ ...doc, score: semantic ? result.scores[i] :
      [...terms].filter(word => texts[i].toLowerCase().includes(word)).length / Math.max(1, terms.size) }));
    return { ok: true, mode: semantic ? 'semantic' : 'keyword', semanticStatus: result?.status || 'unavailable',
      truncated: scanned > 512 || items.length > 16, matches: matches.filter(d => d.score > 0).sort((a, b) => b.score - a.score).slice(0, 5) };
  }
  return { build, search };
})();
