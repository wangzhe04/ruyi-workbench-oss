import { t } from './i18n.js';
import { el } from './util.js';
import { project } from './motion-stage-math.js';

// Project the displayed pose, including camera changes. The offset is a request, never a change to the file.
export function poseHandles(edit,signal) {
  const hint = el('p','look-work-hint',t('look.work.pose'));
  const handles = new Map();
  let drag, frame;
  function reset() {
    if (drag) drag.node.style.transform = '';
    drag = null;
    hint.textContent = t('look.work.pose');
  }
  function move(cm) {
    drag.cm = Math.max(-50,Math.min(50,Math.round(cm)));
    drag.node.style.transform = 'translateY(' + (-drag.cm * drag.scale) + 'px)';
    hint.textContent = drag.cm ? t(drag.cm > 0 ? 'look.work.raise' : 'look.work.lower',
      { frame, part: drag.label, cm: Math.abs(drag.cm) }) : t('look.work.pose');
  }
  function finish() {
    if (drag?.cm && !signal.aborted) edit(hint.textContent);
    reset();
  }
  function handle(view,label) {
    const node = el('button','look-work-joint');
    node.type = 'button';
    node.setAttribute('aria-label',label);
    node.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Enter');
    node.title = t('look.work.adjust',{ part: label });
    const start = () => { reset(); drag = { node,label,scale:Number(node.dataset.scale),cm:0 }; };
    node.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      start();
      drag.y = event.clientY;
      node.setPointerCapture(event.pointerId);
    };
    node.onpointermove = e => {
      if (drag?.node === node && node.hasPointerCapture(e.pointerId)) move((drag.y - e.clientY) / drag.scale);
    };
    node.onpointerup = e => { if (drag?.node === node && node.hasPointerCapture(e.pointerId)) finish(); };
    node.onpointercancel = node.onblur = () => { if (drag?.node === node) reset(); };
    node.onkeydown = event => {
      if (!['ArrowUp','ArrowDown','Escape','Enter',' '].includes(event.key)) return;
      if (event.key === 'Escape' && !drag) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') return reset();
      if (drag?.node !== node) start();
      if (event.key === 'Enter' || event.key === ' ') finish();
      else move(drag.cm + (event.key === 'ArrowUp' ? 5 : -5));
    };
    view.append(node);
    return node;
  }
  function draw(pane,at,view) {
    if (signal.aborted) return;
    if (drag && (frame !== at || !pane)) reset();
    frame = at;
    if (!pane && !handles.size) return;
    const seen = new Set();
    for (const {take,seat} of pane?.heads || []) {
      const body = take.people.find(person => person.seat === seat);
      if (!body?.roles) continue;
      for (const side of ['L','R']) for (const part of ['hand','foot']) {
        const joint = body.roles[side]?.[part];
        if (!Number.isInteger(joint)) continue;
        const [x,y,z] = body.pose.subarray(joint * 3,joint * 3 + 3);
        const point = project(pane.camera.matrix,[x,y,z]), up = project(pane.camera.matrix,[x,y + .1,z]);
        if (!point || !up || !(point.x > 0 && point.x < 1 && point.y > 0 && point.y < 1)) continue;
        const scale = (point.y - up.y) * view.clientHeight / 10;
        if (!(scale > .2)) continue;
        const jointName = t('look.work.joint',{ side:t('hl.stage.side.' + (side === 'L' ? 'left' : 'right')), part:t('hl.stage.part.' + part) });
        const label = take.crowd ? t('hl.stage.person',{ n: seat + 1 }) + ' · ' + jointName : jointName;
        const node = handles.get(label) || handle(view,label);
        handles.set(label,node);
        seen.add(label);
        node.style.left = (point.x * 100) + '%';
        node.style.top = (point.y * 100) + '%';
        node.dataset.scale = String(scale);
      }
    }
    for (const [label,node] of handles) if (!seen.has(label)) {
      if (drag?.node === node) reset();
      node.remove();
      handles.delete(label);
    }
  }
  return { draw,hint };
}
