'use strict';
// What a motion job will make, in one sentence, for the card that asks before it starts. The facts come from the service
// (04jyg RuyiMotionCard): the arguments that are really sent, worked out before the question. This file only has the words.
// The dialog, the small window, the thread, the steward's column and the list of decisions all say the same sentence.
// No DOM and no state: the translation functions are handed in, as in permission-summary.js.
const KINDS = Object.freeze({ make: 'make', several: 'make', redo: 'make', poses: 'make', scene: 'make', follow: 'make', continue: 'make',
  edit: 'edit', repair: 'edit', speed: 'edit', join: 'edit', loop: 'edit', change: 'edit', fit: 'edit', perform: 'edit',
  film: 'view', pictures: 'view', view: 'view', check: 'view', compare: 'view', inspect: 'view', listen: 'view', project: 'view',
  import: 'import', video: 'import', unreal: 'import', convert: 'export', export: 'export', add: 'project', set: 'project', verify: 'project',
  stop: 'stop', state: 'engine', advice: 'engine', unknown: 'engine' });
const PROGRAMS = Object.freeze({ ue: 'Unreal', godot: 'Godot', blender: 'Blender' });
const FORMATS = Object.freeze({ 'soma-bvh': 'BVH', 'g1-csv': 'CSV', amass: 'AMASS', glb: 'GLB', kimodo: 'NPZ' });
const formatName = to => (Object.hasOwn(FORMATS, to) ? FORMATS[to] : String(to || ''));
// The sentence of these already says that nothing else changes.
const QUIET = new Set(['redo', 'film', 'pictures', 'view', 'check', 'compare', 'inspect', 'listen', 'export', 'project', 'state', 'advice']);

// The title alone, for a line that names what is waiting.
export const motionTitle = (kind, t) => (Object.hasOwn(KINDS, kind) ? t('permission.motion.title.' + KINDS[kind]) : '');

export function motionCard(job, { t, tCount, now = new Date(), time = value => String(value) } = {}) {
  if (!job || typeof job !== 'object' || !Object.hasOwn(KINDS, job.kind)) return null;
  const say = (key, params) => t('permission.motion.' + key, params), many = (key, count, params) => tCount('permission.motion.' + key, count, params), quote = name => say('quote', { name });
  const listed = (prefix, names) => names.map(name => say(prefix + '.' + name)).join(say('and'));
  const when = at => { const day = new Date(at); return day.toDateString() === new Date(now).toDateString() ? say('today', { time: time(at, true) }) : time(at); };
  const each = () => job.each ? say('eachPerson') : '';
  const from = () => {
    const f = job.from || {};
    if (f.at) return say('from.take', { when: when(f.at), take: f.who ? say('from.who', { who: f.who }) : f.take ? say('from.number', { n: f.take }) : '' });
    if (f.example) return say('from.example', { name: f.example });
    if (f.poses) return say('from.poses');
    return f.file ? quote(f.file) : say('from.unknown');
  };
  const length = (key = 'seconds') => job.seconds ? say(key, { seconds: job.seconds }) : '', span = () => job.end ? say('span', { start: job.start || 0, end: job.end }) : '';
  const project = () => (job.program ? PROGRAMS[job.program] + ' ' : ''), end = () => say('end');
  const about = job.about ? say('about', { name: t((ABOUT[job.about] || '') + job.about) }) : '';
  const made = params => job.versions ? many('make', job.versions, params) : say('makeOpen', params);
  const SENTENCES = {
    make: () => made({ about, seconds: job.seconds || 0 }) + (job.parts ? say('parts', { n: job.parts }) : ''),
    several: () => say('several', { count: job.different, seconds: job.seconds || 0 }),
    redo: () => many('redo', job.versions || 1, { start: job.start || 0, end: job.end || 0, part: job.part ? say('part', { name: t((Object.hasOwn(PARTS, job.part) ? PARTS[job.part] : '') + job.part) }) : '', from: from() }),
    edit: () => say('edit', { from: from() }) + length() + each(), repair: () => say('repair', { from: from() }) + each(), speed: () => say('speed', { from: from() }) + each(),
    join: () => say('join', { count: job.motions }) + length('total'), loop: () => say('loop', { from: from() }) + each(), export: () => say('export', { from: from() }),
    poses: () => many('poses', job.poses || 0) + length(), change: () => many('change', job.poses || 0, { from: from() }) + length(), continue: () => say('continue', { from: from() }) + length(),
    scene: () => many('scene', job.people || 0) + length(), fit: () => many('fit', job.things || 0, { from: from(), which: listed('thing', job.which || []) }),
    perform: () => job.changes?.length ? say('perform', { from: from(), changes: listed('change', job.changes) }) : say('edit', { from: from() }),
    follow: () => say('follow', { from: from() }), film: () => say('film', { from: from(), span: span() }), pictures: () => say('pictures', { from: from() }), view: () => say('view', { from: from() }), video: () => say('video', { from: from() }),
    check: () => job.from ? say('checkOne', { from: from() }) : many('check', job.motions || 0), compare: () => many('compare', job.motions || 0),
    inspect: () => say('inspect', { from: from() }), listen: () => say('listen', { from: from() }), import: () => say('import', { from: from() }),
    convert: () => job.motions > 1 ? say('convertMany', { count: job.motions, to: formatName(job.to) }) : say('convert', { from: from(), to: formatName(job.to) }),
    project: () => job.project ? say('project', { name: job.project }) : say('projects'), unreal: () => say('unreal'),
    add: () => say(job.program === 'blender' ? 'addBlender' : 'add', { program: project(), name: job.project || '', from: from() }),
    set: () => say('set', { program: project(), name: job.project || '', count: job.items || 0 }), verify: () => say('verify', { name: job.project || '' }),
    state: () => say('state'), advice: () => say('advice'), stop: () => say('stop'), unknown: () => say('unknown', { name: job.tool || '' }),
  };
  const more = [job.most ? say(job.passing === 'all' ? 'againAll' : 'again', { most: job.most }) : job.passing ? say(job.passing === 'all' ? 'passingAll' : 'passing') : '', ['add', 'set', 'verify'].includes(job.kind) && job.program ? say('starts', { program: PROGRAMS[job.program] }) : '', job.draft ? say('draft') : '', job.open ? say('open') : ''].join('');
  const facts = [job.big || job.kind === 'follow' && !job.draft ? say('big') : '', job.gpu === 'yes' ? say('gpu') : job.gpu ? say('gpuMaybe') : '', job.adds && !QUIET.has(job.kind) ? say('unchanged') : ''].filter(Boolean);
  return {
    title: say('title.' + KINDS[job.kind]),
    text: SENTENCES[job.kind]() + end() + more,
    // What is sent to the engine in words, one line for each part.
    words: (job.text || []).map(String), facts,
    // Only files of its own in a new folder: nothing to undo. Otherwise the ordinary warnings stay.
    harmless: job.adds === true, warning: job.strange === true ? say('strange') : '',
    sent: job.sent || null,
  };
}
const ABOUT = Object.freeze(Object.fromEntries([...'idle walk run stop turn jump interaction dance'.split(' ').map(name => [name, 'hl.activity.']), ...'reach sit carry stairs passage slide'.split(' ').map(name => [name, 'hl.purpose.'])]));
const PARTS = Object.freeze({ 'upper-body': 'hl.patchPart.', 'lower-body': 'hl.patchPart.', head: 'hl.joint.', 'left-arm': 'hl.joint.', 'right-arm': 'hl.joint.', 'left-leg': 'hl.joint.', 'right-leg': 'hl.joint.', 'left-hand': 'hl.joint.', 'right-hand': 'hl.joint.' });
