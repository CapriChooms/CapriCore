// SPDX-License-Identifier: GPL-3.0-only
// Follow the computer clock, including changes to the time zone between openings.
export function messageClock() {
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
  return (node, createdAt) => {
    const instant = Date.parse(createdAt);
    node.hidden = !Number.isFinite(instant);
    if (node.hidden) return;
    node.dateTime = new Date(instant).toISOString();
    node.textContent = time.format(instant);
    node.title = date.format(instant);
  };
}

export function conversationDetails(root, ui, read, layout) {
  const pressure = root.querySelector('.history-pressure');
  const meter = root.querySelector('progress');
  const percent = root.querySelector('span');
  const summary = root.querySelector('.history-summary');
  let generation = 0;
  let timer;
  let last;
  function render(value) {
    last = value;
    pressure.hidden = !Number.isFinite(value?.percent);
    if (!pressure.hidden) {
      pressure.querySelector('label').textContent = ui.text('Estimated context use');
      meter.value = value.percent;
      meter.toggleAttribute('data-near', value.percent >= 85);
      percent.textContent = value.percent + '%';
    }
    summary.hidden = !value?.summaries;
    const note = summary.hidden
      ? ''
      : ui.text('Older messages were summarized.') +
        (value.summaries > 1 ? ' ×' + value.summaries : '');
    if (summary.textContent !== note) summary.textContent = note;
    root.hidden = pressure.hidden && summary.hidden;
    layout();
  }
  async function poll(epoch) {
    let value;
    try {
      value = await read();
    } catch {
      // The core may be restarting. Never substitute CTX or a stale measurement.
    }
    if (epoch !== generation) return;
    if (last?.percent !== value?.percent || last?.summaries !== value?.summaries) render(value);
    timer = setTimeout(() => poll(epoch), 4000);
  }
  return {
    visible(open) {
      clearTimeout(timer);
      generation++;
      render(null);
      if (open) void poll(generation);
    },
    refreshLocale: () => render(last),
  };
}
