import { t } from './i18n.js';

function shape(parent,tag,attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
  parent?.append(node);
  return node;
}

// The handle changes the sample pose. Only the button below it puts words in the draft.
function pose(kind) {
  const svg = shape(null,'svg',{ viewBox: '0 0 180 156', 'aria-hidden': 'true' });
  shape(svg,'ellipse',{ cx: 90,cy: 140,rx: 48,ry: 12,stroke: 'currentColor',opacity: .24,fill: 'none' });
  const sit = kind === 'sit', jump = kind === 'jump', walk = kind === 'walk';
  const body = shape(svg,'g',{ transform: sit ? 'translate(-12 23)' : jump ? 'translate(0 -15)' : '',
    fill: 'currentColor',stroke: 'currentColor','stroke-linecap': 'round','stroke-linejoin': 'round' });
  const limb = (d,width,opacity = 1) => shape(body,'path',{ d,fill:'none','stroke-width':width,opacity });
  if (sit) limb('M79 116V51M79 83H110V116M79 64H92',2,.55);
  if (walk) limb('M115 55l-2 29 20 29 -5 24m-14 -52 -14 23 -3 26m15 -75 18 18 10 12m-27 -28 -22 27',7,.15);
  limb(walk ? 'M94 81L114 109 113 131 118 133' : sit ? 'M96 80L123 84 123 114 129 115' :
    jump ? 'M94 81L101 109 97 134 102 137' : 'M94 81L100 108 96 135 102 138',8,.75);
  limb(walk ? 'M85 81L70 108 63 137 70 139' : sit ? 'M86 81L113 85 112 116 119 117' :
    jump ? 'M86 81L90 105 82 130 87 133' : 'M86 81L85 109 84 138 89 141',9);
  limb(jump ? 'M100 53L112 36 111 17' : walk ? 'M100 53L111 72 119 86' :
    sit ? 'M100 53L105 72 120 82' : 'M100 53L103 73 107 91',6,.8);
  shape(body,'path',{ d:'M79 51Q90 46 101 51L98 70 100 80Q90 89 80 80L82 70Z' });
  limb('M90 44V52',6);
  shape(body,'ellipse',{ cx:91,cy:39,rx:7,ry:9 });
  const arm = limb(jump ? 'M80 53L68 36 69 17' : walk ? 'M80 53L70 71 54 83' :
    sit ? 'M80 53L87 74 106 83' : 'M80 53L61 54 61 35',7);
  return { svg,arm };
}

export function motionExamples(make,button,draft) {
  const box = make('div','look-work-start'), { svg,arm } = pose('wave');
  const sample = make('div','look-work-sample',{},svg);
  const hand = make('input','look-work-hand',{ type: 'range', min: '20', max: '78', 'aria-label': t('look.work.drag'), 'aria-orientation':'vertical' });
  const use = button('look.work.wave', () => draft(use.textContent));
  function move() {
    const y = 98 - Number(hand.value), dy = y - 53, x = 61;
    const offset = Math.sqrt(22 ** 2 / (19 ** 2 + dy ** 2) - .25);
    arm.setAttribute('d','M80 53L' + (70.5 + dy * offset) + ' ' + (53 + dy / 2 + 19 * offset) + ' ' + x + ' ' + y);
    const key = y < 35 ? 'look.work.high' : y < 56 ? 'look.work.wave' : 'look.work.low';
    use.textContent = t(key);
    hand.setAttribute('aria-valuetext',use.textContent);
  }
  hand.value = '63';
  hand.oninput = move;
  move();
  sample.append(hand,make('span','',{},t('look.work.drag')));
  const grid = make('div','look-work-examples');
  for (const key of ['look.work.wave','look.work.sit','look.work.jump','look.work.walk']) {
    const pick = button(key, () => draft(t(key)));
    pick.prepend(pose(key.split('.').at(-1)).svg);
    grid.append(pick);
  }
  box.append(make('h3','',{},t('look.work.start')),sample,use,make('p','muted',{},t('look.work.try')),grid);
  return box;
}
