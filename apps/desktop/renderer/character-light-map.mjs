// SPDX-License-Identifier: GPL-3.0-only

const range = 4;
const bound = (value) => Math.max(-range, Math.min(range, Math.round(value * 20) / 20));

export function characterLightMap(t, select, move, finish) {
  const figure = document.createElement('figure');
  figure.className = 'character-light-map';
  const caption = document.createElement('figcaption');
  caption.textContent = t('Top view');
  const surface = document.createElement('div');
  surface.className = 'character-light-map-surface';
  surface.dir = 'ltr';
  const field = document.createElement('div');
  field.className = 'character-light-map-field';
  const center = document.createElement('span');
  center.className = 'character-light-map-center';
  center.setAttribute('role', 'img');
  center.setAttribute('aria-label', t('Character'));
  const camera = document.createElement('span');
  camera.className = 'character-light-map-camera';
  camera.setAttribute('role', 'img');
  camera.setAttribute('aria-label', t('Camera'));
  surface.append(field, center, camera);
  figure.append(caption, surface);

  const labels = document.createElement('div');
  labels.className = 'character-light-map-axes';
  for (const [axis, key] of [
    ['X', 'Horizontal'],
    ['', 'Camera'],
    ['Z', 'Depth'],
  ]) {
    const label = document.createElement('span');
    label.textContent = axis ? axis + ' · ' + t(key) : t(key);
    labels.append(label);
  }
  figure.append(labels);
  const status = document.createElement('output');
  status.className = 'sr-only';
  status.setAttribute('aria-live', 'polite');
  figure.append(status);
  const format = new Intl.NumberFormat(document.documentElement.lang || undefined, {
    maximumFractionDigits: 2,
  });
  const positionLabel = ({ x, z }) => 'X ' + format.format(x) + ', Z ' + format.format(z);

  let lights = [];
  let drag;
  const pins = [];

  function coordinates(event) {
    const box = field.getBoundingClientRect();
    return [
      bound(drag.x + ((event.clientX - drag.clientX) * 2 * range) / box.width),
      bound(drag.z + ((event.clientY - drag.clientY) * 2 * range) / box.height),
    ];
  }

  function addPin(index) {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'character-light-pin';
    pin.textContent = String(index + 1);
    pin.setAttribute('aria-label', t('Light source') + ' ' + (index + 1));
    pin.addEventListener('click', () => select(index));
    pin.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || drag) return;
      const { x, z } = lights[index];
      drag = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        x,
        z,
      };
      select(index);
      pin.setPointerCapture(event.pointerId);
    });
    pin.addEventListener('pointermove', (event) => {
      if (drag?.pointerId !== event.pointerId) return;
      move(index, ...coordinates(event));
    });
    pin.addEventListener('lostpointercapture', (event) => {
      if (event.pointerId !== drag?.pointerId) return;
      drag = undefined;
      finish();
      if (lights[index]) {
        const position = positionLabel(lights[index]);
        pin.setAttribute('aria-description', position);
        status.value = pin.getAttribute('aria-label') + '. ' + position;
      }
    });
    pin.addEventListener('keydown', (event) => {
      const direction = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[event.key];
      if (!direction || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const { x, z } = lights[index];
      const step = event.shiftKey ? 0.5 : 0.1;
      select(index);
      move(index, bound(x + direction[0] * step), bound(z + direction[1] * step));
      finish();
      status.value = pin.getAttribute('aria-label') + '. ' + positionLabel(lights[index]);
    });
    field.append(pin);
    return pin;
  }

  return {
    element: figure,
    render(next, selected) {
      lights = next;
      while (pins.length > lights.length) pins.pop().remove();
      lights.forEach((light, index) => {
        const pin = (pins[index] ??= addPin(index));
        pin.style.left = 50 + (50 * light.x) / range + '%';
        pin.style.top = 50 + (50 * light.z) / range + '%';
        pin.style.setProperty('--lamp-color', light.color);
        pin.setAttribute('aria-pressed', String(index === selected));
        if (!drag) pin.setAttribute('aria-description', positionLabel(light));
      });
    },
  };
}
