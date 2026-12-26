// SPDX-License-Identifier: GPL-3.0-only
import { tapAnimations } from './avatar-face-expressions.mjs';

const reactions = {
  0: { clip: 'tapRecover', expression: 'neutral' },
  2: { clip: 'tapAnnoyed', expression: 'annoyed' },
  3: { clip: 'tapSulk', expression: 'sulking' },
};
const turnAwayMs = 560;
const ease = (value) => {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
};

export class AvatarTapReaction {
  restore(level) {
    this.level = level === 3 ? 3 : undefined;
    this.start = -Infinity;
    this.previousTurn = 0;
  }

  set(level, now = performance.now()) {
    if (
      ![0, 2, 3].includes(level) ||
      (level === this.level && (level !== 2 || this.face(now, false)))
    )
      return false;
    if (this.level === 3 && level !== 0) return false;
    if (level === 0 && this.level !== 3) {
      this.restore(0);
      return true;
    }
    this.previousTurn = this.turn(now, false);
    this.level = level;
    this.start = now;
    return true;
  }

  face(now, reduced) {
    const reaction = reactions[this.level];
    if (!reaction) return null;
    if (now - this.start >= tapAnimations[reaction.clip].duration)
      return this.level === 3 ? { expression: reaction.expression, clip: null } : null;
    return {
      expression: reaction.expression,
      clip: reduced ? null : { id: reaction.clip, start: this.start },
    };
  }

  get active() {
    return Boolean(this.face(performance.now(), true));
  }

  get duration() {
    return tapAnimations[reactions[this.level]?.clip]?.duration ?? 0;
  }

  turn(now, reduced) {
    if (reduced) return this.level === 3 ? 1 : 0;
    const elapsed = now - this.start;
    if (this.level === 3)
      return this.previousTurn + (1 - this.previousTurn) * ease(elapsed / turnAwayMs);
    if (this.level === 0) return this.previousTurn * (1 - ease(elapsed / turnAwayMs));
    if (this.level === 2 && elapsed > 0 && elapsed < 720)
      return -0.75 * ease(elapsed / 140) * (1 - ease((elapsed - 200) / 520));
    return 0;
  }
}
