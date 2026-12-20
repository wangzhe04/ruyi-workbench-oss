'use strict';
// One part of the e2e list, for CI jobs that run the parts at the same time: `--shard 3/8` is part 3 of 8.
// Every file is in exactly one part. Files next to each other in the list go to different parts, because
// neighbours by name (work-data-*, migration-*) are often equally slow. Anything but a valid part is an
// error: a mistyped part must not turn into a short green run.
function shardFiles(files, spec) {
  const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(String(spec || ''));
  if (!m || +m[1] > +m[2]) throw new Error(`--shard needs <part>/<parts>, for example 3/8; got "${spec}"`);
  const part = +m[1] - 1, parts = +m[2];
  return files.filter((_, i) => i % parts === part);
}
module.exports = { shardFiles };
