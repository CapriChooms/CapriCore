// SPDX-License-Identifier: GPL-3.0-only
import { revealPanel } from './panel-reveal.mjs';

export class ToolbarHoverMenu {
  constructor({ button, menu, slider, onLayout }) {
    Object.assign(this, { button, menu, slider, onLayout });
    const leave = () => {
      clearTimeout(this.hoverTimer);
      if (!this.pinned) this.hoverTimer = setTimeout(() => this.close(), 160);
    };
    button.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      clearTimeout(this.hoverTimer);
      this.hoverTimer = setTimeout(() => this.open(), 240);
    });
    button.addEventListener('pointerleave', leave);
    this.menu.addEventListener('pointerenter', () => clearTimeout(this.hoverTimer));
    this.menu.addEventListener('pointerleave', leave);
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.open(true);
    });
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      this.open(true);
    });
    this.slider.addEventListener('pointerdown', () => {
      this.pinned = true;
      clearTimeout(this.hoverTimer);
    });
    document.addEventListener('pointerdown', (event) => {
      if (!button.contains(event.target) && !this.menu.contains(event.target)) this.close();
    });
    document.addEventListener(
      'keydown',
      (event) => {
        if (this.menu.hidden || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.close();
        button.focus();
      },
      true,
    );
    this.menu.addEventListener('focusout', (event) => {
      if (
        event.relatedTarget &&
        !this.menu.contains(event.relatedTarget) &&
        !button.contains(event.relatedTarget)
      )
        this.close();
    });
    window.addEventListener('resize', () => this.position());
    window.addEventListener('blur', () => this.close());
  }

  position() {
    if (this.menu.hidden) return;
    const { left, top, bottom, right } = this.button.getBoundingClientRect();
    if (!this.available || right === left) return this.close();
    const below = Math.max(0, innerHeight - bottom - 6);
    const above = Math.max(0, top - 6);
    const placeBelow = this.menu.scrollHeight <= below || below >= above;
    this.menu.style.maxHeight = (placeBelow ? below : above) + 'px';
    const { offsetWidth: width, offsetHeight: height } = this.menu;
    this.menu.style.left =
      Math.max(6, Math.min(innerWidth - width - 6, (left + right - width) / 2)) + 'px';
    this.menu.style.top = Math.max(0, placeBelow ? bottom : top - height) + 'px';
    this.onLayout();
  }

  open(pinned = false) {
    clearTimeout(this.hoverTimer);
    if (!this.available) return;
    const opening = this.menu.hidden;
    this.pinned ||= pinned;
    this.menu.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    this.render();
    this.position();
    if (opening && !this.menu.hidden) revealPanel(this.menu, { duration: 160 });
    if (pinned) this.slider.focus({ preventScroll: true });
  }

  get available() {
    return (
      !this.button.hidden && !this.button.disabled && this.button.dataset.skillEnabled !== 'false'
    );
  }

  close() {
    clearTimeout(this.hoverTimer);
    if (this.menu.hidden) return;
    this.pinned = false;
    this.menu.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    this.onLayout();
  }
}
