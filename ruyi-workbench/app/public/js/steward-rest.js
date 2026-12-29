'use strict';

import { isNextLook } from './look.js';

// "Stop all" and "wake" in the new look (3.5 面2), as far as they are about the steward himself. He has no line in the list, but his own round is work, too:
//   stop    he is in the middle of a round: he is stopped the way the key in Settings does it, and sleeps. Only cutting the round off is not enough: a round that he
//           began himself begins again a few seconds later. He is doing nothing: he keeps watching.
//   wake    whoever speaks to him wakes him; the word at the foot of the list does it, too.
//   follow  is he in a round, is he asleep: the server says it at every connection and whenever a round begins or ends (13r).
// Starting and stopping stay in one place, steward-settings.js.
export function createStewardRest({ api, state, settings, board, conversation }) {
  conversation.setBeforeSend(async () => { if (isNextLook() && settings.isStopped() && state?.config?.stewardEnabledV1 === true) await settings.toggleStopped(); });
  const follow = now => { if (!now) return; board.stewardAtWork(now.running === true && now.asleep !== true); if (isNextLook()) settings.setStopped(now.asleep === true); };
  return Object.freeze({
    // → '' he had nothing to do | 'stopped' | 'left'
    async stop() {
      const now = await api('/api/steward/state').catch(() => null);
      if (now && (now.stopped === true || !now.inflight)) return '';
      settings.setStopped(false);
      return await settings.toggleStopped() ? 'stopped' : 'left';
    },
    bind(eventStream) { eventStream.on('presence.ack', data => follow(data?.steward)); eventStream.on('steward.turn', follow); },
  });
}
