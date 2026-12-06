// SPDX-License-Identifier: GPL-3.0-only
/** A brief visual acknowledgement of input, independent from operation success. */
const toggleSound = (enabled) => (enabled ? 'toggle-on' : 'toggle-off');
const checkbox = 'input[type="checkbox"]:enabled';

export class ButtonFeedback {
  constructor(onPress) {
    this.onPress = onPress;
    this.animations = new Map();
    this.activeCheckboxes = new WeakMap();
    this.onClick = (event) => {
      if (!event.isTrusted) return;
      const target = event.target;
      if (target.matches?.(checkbox)) {
        this.activeCheckboxes.set(target, event);
        setTimeout(() => {
          if (this.activeCheckboxes.get(target) === event) this.activeCheckboxes.delete(target);
        }, 0);
        return;
      }
      const button = event.target.closest?.('button');
      if (button) this.press(button);
    };
    this.onChange = (event) => {
      const control = event.target;
      const click = this.activeCheckboxes.get(control);
      if (
        !click ||
        click.defaultPrevented ||
        !event.isTrusted ||
        control.closest('[data-no-button-feedback], [inert], [aria-disabled="true"]')
      )
        return;
      this.activeCheckboxes.delete(control);
      this.onPress?.(control, toggleSound(control.checked));
    };
    this.onVisibility = () => {
      if (document.hidden) this.clear();
    };
    document.addEventListener('click', this.onClick, true);
    document.addEventListener('change', this.onChange, true);
    document.addEventListener('visibilitychange', this.onVisibility);
  }
  press(button) {
    if (
      button.hasAttribute('data-no-button-feedback') ||
      !button.isConnected ||
      button.disabled ||
      button.getAttribute('aria-disabled') === 'true'
    )
      return;
    const state =
      button.getAttribute('role') === 'switch'
        ? button.getAttribute('aria-checked')
        : button.hasAttribute('data-sound-toggle') && button.dataset.skillEnabled !== 'false'
          ? button.getAttribute('aria-pressed')
          : null;
    const sound =
      state === 'true' || state === 'false' ? toggleSound(state === 'false') : 'button-press';
    this.onPress?.(button, sound);
    this.animations.get(button)?.cancel();
    const surface = button.querySelector(':scope > .general-switch-track') ?? button;
    const style = getComputedStyle(surface);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Animate paint without changing layout or the focus outline.
    // Sampling each button's ink preserves pink support and red destructive actions.
    const lit = {
      backgroundColor: `color-mix(in srgb, ${style.color} 38%, ${style.backgroundColor})`,
      boxShadow: `inset 0 0 0 1px ${style.color}, inset 0 0 18px color-mix(in srgb, ${style.color} 28%, transparent)`,
    };
    const base = { backgroundColor: style.backgroundColor, boxShadow: style.boxShadow };
    const animation = surface.animate(
      reduced
        ? [lit, lit]
        : [
            { ...lit, offset: 0 },
            { ...lit, offset: 0.18 },
            { ...base, offset: 1 },
          ],
      { duration: reduced ? 220 : 520, easing: 'ease-out' },
    );
    animation.id = 'capri-button-feedback';
    this.animations.set(button, animation);
    button.classList.add('button-acknowledged');
    const finish = () => {
      if (this.animations.get(button) !== animation) return;
      this.animations.delete(button);
      button.classList.remove('button-acknowledged');
    };
    animation.onfinish = finish;
    animation.oncancel = finish;
  }
  clear() {
    for (const [button, animation] of this.animations) {
      animation.cancel();
      button.classList.remove('button-acknowledged');
    }
    this.animations.clear();
  }
  destroy() {
    this.clear();
    document.removeEventListener('click', this.onClick, true);
    document.removeEventListener('change', this.onChange, true);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }
}
