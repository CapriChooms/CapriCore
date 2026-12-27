// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopCommand, modelRoute, readOnlyRequest } from '../apps/desktop/realtime/routing.mjs';
import { navigationIntent, navigationPlan } from '../apps/desktop/realtime/navigation.mjs';
import { parseIntent } from '../apps/desktop/realtime/intent.mjs';
import { modelAction } from '../apps/desktop/realtime/model-actions.mjs';
import { spokenRequest } from '../apps/desktop/realtime/desktop.mjs';
import { exactTarget } from '../apps/desktop/realtime/targets.mjs';

const classify = (goal, intent, target = '', reply = '') =>
  modelRoute({
    goal,
    interpret: async () => ({ intent, target, reply }),
    valid: () => true,
    onEvent() {},
    signal: new AbortController().signal,
  });

test('tab titles, directions and explicit names are distinct across word orders', () => {
  for (const [goal, kind] of [
    ['Ve a la pestaña anterior', 'previousTab'],
    ['Abre la pestaña siguiente', 'nextTab'],
    ['Ouvre le prochain onglet', 'nextTab'],
    ['Abra a aba anterior', 'previousTab'],
    ['Перейди на вкладку левее', 'previousTab'],
    ['Перейди на вкладку справа', 'nextTab'],
  ]) {
    const plan = navigationPlan(goal, { includeSingle: true });
    assert.deepEqual(plan?.steps, [{ kind }], goal);
  }
  for (const name of ['previous', 'left', 'last', 'two', 'next']) {
    const plan = navigationPlan('Go to the tab named ' + name);
    assert.deepEqual(plan?.steps, [{ kind: 'tab', name }]);
  }
  assert.deepEqual(navigationPlan('Open tab number three')?.steps, [{ kind: 'tab', index: 3 }]);
});

test('a model cannot reverse a spoken direction, ignore a conflicting direction or strip the tab name', () => {
  for (const [goal, wrong, kind] of [
    ['Верни меня на вкладку слева от этой', 'nextTab', 'previousTab'],
    ['Можно на вкладку правее?', 'previousTab', 'nextTab'],
    ['¿Podemos ir a la pestaña anterior?', 'nextTab', 'previousTab'],
    ['Geh bitte zum nächsten Tab', 'previousTab', 'nextTab'],
    ['Peux-tu afficher le précédent onglet ?', 'nextTab', 'previousTab'],
  ])
    assert.deepEqual(navigationIntent(goal, wrong), { kind }, goal);
  for (const goal of [
    'На вкладку справа или слева?',
    'Switch to the tab named Left',
    'Покажи вкладку под названием Вперёд',
  ])
    assert.equal(navigationIntent(goal, 'nextTab'), null, goal);
});

test('an explicit return after a question is a step, not part of the read-only question', () => {
  for (const [goal, query] of [
    ['Открой третью вкладку, прочитай заголовок и вернись.', 'прочитай заголовок'],
    ['Go to the third tab, read the heading and come back.', 'read the heading'],
  ]) {
    const plan = desktopCommand(goal);
    assert.deepEqual(plan?.steps, [
      { kind: 'tab', index: 3 },
      { kind: 'tab', origin: true, readBefore: true },
    ]);
    assert.equal(plan.query, query);
  }
  assert.equal(
    desktopCommand('Перейди на третью вкладку и прочитай заголовок и нажми Купить'),
    null,
  );
});

test('politeness is not another step, actual follow-on instructions stay intact', async () => {
  for (const lead of ['Хорошо', 'Vale', 'Certo', "D'accord", 'Gut', 'All right']) {
    const request = lead + ', I want you to open Discord.';
    assert.equal(spokenRequest(request), 'open Discord', request);
    assert.equal(
      await classify(lead + ', do not open Discord', 'launch', 'Discord').then((r) => r.kind),
      'notice',
    );
  }
  for (const phrase of [
    'Ouvre Discord, s’il te plaît.',
    'Abre Discord, por favor.',
    'Öffne Discord, bitte.',
  ]) {
    const route = await classify(phrase, 'launch', 'Discord');
    assert.ok(
      route.applicationName === 'Discord' || route.destination?.queries?.includes('Discord'),
      phrase,
    );
  }
  for (const phrase of ['Open Discord, then read the chat', 'Abre Discord, luego abre Chrome']) {
    const route = await classify(phrase, 'launch', 'Discord');
    assert.deepEqual(route, { kind: 'task' }, phrase);
  }
});

test('a model cannot reduce a destination inside an app to launching a part of its name', async () => {
  for (const [goal, target] of [
    ['Go to the Steam library.', 'Steam'],
    ['Открой настройки Firefox', 'Firefox'],
    ['Abre Telegram Desktop', 'Telegram'],
    ['Ouvre le calendrier Outlook', 'Outlook'],
    ['Start Visual Studio Code', 'Visual Studio'],
  ]) {
    assert.deepEqual(await classify(goal, 'launch', target), { kind: 'task' }, goal);
  }
});

test('a grounded model operand cannot swallow an unhandled instruction', async () => {
  for (const args of [
    ['Click Maps and inspect my route', 'activate', 'Maps'],
    ['Press the green button, then count the items', 'activate', 'green'],
    ['Find jazz on YouTube and start playing it', 'search', 'YouTube', 'jazz'],
    ['Напиши Том в поле Имя и проверь результат', 'write', 'Имя', 'Том'],
    ['Draft a greeting in Subject and archive this conversation', 'draft', 'Subject', 'Hello'],
  ])
    assert.deepEqual(await classify(...args), { kind: 'task' }, args[0]);

  const search = await classify(
    'Find jazz and blues on YouTube',
    'search',
    'YouTube',
    'jazz and blues',
  );
  assert.equal(search.kind, 'destination');
  assert.match(new URL(search.destination.url).searchParams.get('search_query'), /jazz and blues/);
  assert.equal(
    (await classify('Click Save and Exit', 'activate', 'Save and Exit')).label,
    'Save and Exit',
  );
  assert.equal(
    (await classify('Write «Hello and goodbye» into Title', 'write', 'Title', 'Hello and goodbye'))
      .text,
    'Hello and goodbye',
  );
});

test('model-directed scrolling preserves the extent and never guesses a conflicting distance', async () => {
  for (const [phrase, intent, amount] of [
    ['Can you bring the bottom of the page into view?', 'scrollToBottom', -1],
    ['Jump all the way up please', 'scrollToTop', 1],
    ['Прокрути, пожалуйста, в самый низ', 'scrollToBottom', -1],
    ['Можешь вернуться к началу страницы?', 'scrollToTop', 1],
    ['请滚动到页面底部', 'scrollToBottom', -1],
    ['最初まで戻って', 'scrollToTop', 1],
  ])
    assert.deepEqual(
      await classify(phrase, intent),
      { kind: 'scroll', boundary: true, amount },
      phrase,
    );
  for (const [phrase, intent, amount] of [
    ['Desplázate un poco hacia abajo', 'scrollDownSmall', -1],
    ['Можешь поднять страницу немного повыше?', 'scrollUpSmall', 1],
    ['Scroll the document down just a bit for me', 'scrollDownSmall', -1],
    ['Could you scroll this list up by five notches?', 'scrollUp', 5],
    ['Прокрути это на два шага вниз, пожалуйста', 'scrollDown', -2],
    ['Bitte 4 Schritte nach oben scrollen', 'scrollUp', 4],
    ['Bitte 4 Schritte nach oben scrollen', 'scrollUpSmall', 4],
    ['한 단계만 내려주세요', 'scrollDownSmall', -1],
  ])
    assert.deepEqual(await classify(phrase, intent), { kind: 'scroll', amount }, phrase);
  for (const phrase of [
    'Scroll this up by 30 steps',
    'Scroll down by 0 steps',
    'Scroll up to the bottom of the page',
    'Scroll down by 2 or 3 notches',
    'Scroll down 1.5 steps',
    'Scroll down -2',
    'Scroll down eleven steps',
    'Scroll down by two or five steps',
  ])
    assert.equal(navigationIntent(phrase, 'scrollDown'), null, phrase);
  assert.equal(navigationIntent('Scroll down 4 steps', 'scrollToBottom'), null);
  const packet = (intent, target = '', reply = '') => ({
    done: true,
    message: { content: JSON.stringify({ intent, target, reply }) },
  });
  for (const intent of [
    'scrollUp',
    'scrollDown',
    'scrollUpSmall',
    'scrollDownSmall',
    'scrollToTop',
    'scrollToBottom',
  ]) {
    assert.deepEqual(parseIntent(packet(intent)), { intent, reply: '' });
    assert.equal(parseIntent(packet(intent, '7')), null);
    assert.equal(parseIntent(packet(intent, '', '9')), null);
  }
});

test('a topic on a named search site goes to the model while pointing at UI stays local', () => {
  for (const phrase of [
    'Show me footage of deer on YouTube',
    'Покажи ролики про пингвинов на ютубе',
    'Montre-moi des images de fleurs sur Google',
  ])
    assert.equal(desktopCommand(phrase), null, phrase);
  for (const phrase of [
    'Show me where Search is on YouTube',
    'Где настройки на ютубе',
    'Point to the menu on Google',
    'Покажи где поиск на YouTube',
    'Show me "YouTube"',
    'Покажи вкладку «Google»',
  ])
    assert.ok(['guide', 'navigation'].includes(desktopCommand(phrase)?.kind), phrase);
});

test('a request to locate a control stays read only on the semantic route', async () => {
  for (const phrase of [
    'Point to Google',
    'Where is the Continue button?',
    'Покажи мне, где кнопка Дальше.',
    'Show me "YouTube"',
    'Show me where Search is on YouTube',
  ]) {
    for (const intent of ['nextTab', 'task', 'launch', 'activate', 'search']) {
      const result = await classify(phrase, intent, 'Google');
      assert.equal(result.kind, 'screen', phrase + ' ' + intent);
    }
  }
});

test('a display request can search only for the topic actually spoken on the named service', async () => {
  const goal = 'Montre-moi des images de fleurs sur Google';
  const route = (target, reply) =>
    modelRoute({
      goal,
      interpret: async () => ({ intent: 'search', target, reply }),
      valid: () => true,
      onEvent() {},
      signal: new AbortController().signal,
    });
  const ok = await route('Google', 'images de fleurs');
  assert.equal(ok.kind, 'destination');
  assert.equal(new URL(ok.destination.url).searchParams.get('q'), 'images de fleurs');
  for (const [site, query] of [
    ['YouTube', 'fleurs'],
    ['Google', 'something else'],
  ])
    assert.equal((await route(site, query)).kind, 'notice');
});

test('model operands bind to whole Unicode words in the original speech, even without spaces', () => {
  const activate = (goal, target) => modelAction(goal, { intent: 'activate', target });
  for (const [goal, target, label] of [
    ['点一下继续按钮', '继续', '继续'],
    ['İstanbul, press Save', 'save', 'Save'],
    ['In Playback press Play', 'play', 'Play'],
    ['Нажми на кнопку продолжить', 'кнопка продолжить', 'продолжить'],
    ['Click the X+Z control', 'X+Z', 'X+Z'],
  ]) {
    const result = activate(goal, target);
    assert.equal(result.kind, 'invoke', goal);
    assert.equal(result.label, label, goal);
    assert.ok(result.review && result.semantic);
  }
  for (const [goal, target] of [
    ['Select Playback', 'Play'],
    ['Click app_name', 'app'],
    ['Click e\u0301dit', 'e'],
    ['Click Release2', 'Release'],
    ['Click play.example', 'play'],
  ])
    assert.equal(activate(goal, target).kind, 'notice', goal);
  assert.deepEqual(modelAction('打开Steam', { intent: 'launch', target: 'Steam' }), {
    kind: 'destination',
    destination: { queries: ['Steam'] },
  });
  for (const [goal, target, reply] of [
    ['東京をYouTubeで検索して', 'YouTube', '東京'],
    ['用Google搜月球', 'Google', '月球'],
    ['jazz auf YouTube suchen', 'YouTube', 'jazz'],
  ])
    assert.equal(modelAction(goal, { intent: 'search', target, reply }).kind, 'destination', goal);
});

test('quoted operands are indivisible and quoted commands cannot donate an app name', () => {
  for (const [phrase, target] of [
    ['Elle a dit « ouvre Google Chrome ».', 'Google Chrome'],
    ['The popup says “Open Steam”', 'Steam'],
    ['It says "Launch Sound Cloud"', 'SoundCloud'],
    ['彼は「Firefox を開く」と言った', 'Firefox'],
  ])
    assert.equal(modelAction(phrase, { intent: 'launch', target }).kind, 'notice', phrase);
  for (const [phrase, target, label] of [
    ['Нажми «Далее»', '«Далее»', 'Далее'],
    ['Press “Next page”', 'Next page', 'Next page'],
    ['Click "Retry" in the toolbar', '"Retry"', 'Retry'],
  ])
    assert.equal(modelAction(phrase, { intent: 'activate', target }).label, label, phrase);
  for (const [phrase, target, reply] of [
    ['Type "New York" in City', 'City', 'York'],
    ['Type «My City» in Note', 'City', 'My'],
    ['Set Name to “John Smith”', 'Name', 'John'],
  ])
    assert.equal(modelAction(phrase, { intent: 'write', target, reply }).kind, 'notice', phrase);
});

test('a known alias can ground the same destination but cannot authorize a different one', () => {
  for (const [goal, target, expected] of [
    ['Можешь открыть мне Гугл Хром?', 'Google Chrome', 'Google Chrome'],
    ['Please bring Блокнот forward', 'Notepad', 'Notepad'],
    ['Könntest du den Taschenrechner starten?', 'Calculator', 'Calculator'],
  ])
    assert.ok(
      modelAction(goal, { intent: 'launch', target }).destination?.queries.includes(expected),
      goal,
    );
  for (const goal of [
    'What is the word «Запусти Блокнот»?',
    'Could you please start another application?',
    'The name is MyБлокнот',
  ]) {
    assert.equal(modelAction(goal, { intent: 'launch', target: 'Notepad' }).kind, 'notice', goal);
  }
});

test('an explicit role binds selection to the button, even next to an identical list entry', () => {
  const view = {
    controls: [
      { id: '1', role: 'Button', label: 'Resume', actions: ['invoke'] },
      { id: '2', role: 'ListItem', label: 'Resume', actions: ['select'] },
    ],
  };
  for (const text of [
    'Could you select the button labelled Resume?',
    'Выбери кнопку Resume',
    'Select Resume button',
  ]) {
    const cmd = desktopCommand(spokenRequest(text));
    assert.equal(cmd.kind, 'invoke', text);
    assert.equal(exactTarget(view, cmd)?.id, '1', text);
    assert.ok(!exactTarget({ controls: view.controls.slice(1) }, cmd), text);
  }
  assert.equal(exactTarget(view, desktopCommand('Select Resume'))?.id, '2');
});

test('the field must be named outside the content supplied for that field', () => {
  const write = (goal, target, reply) => modelAction(goal, { intent: 'write', target, reply });
  for (const [goal, field, value] of [
    ['输入东京到城市', '城市', '东京'],
    ['Put New York City in City', 'City', 'New York City'],
    ['Enter City in City', 'City', 'City'],
    ['Впиши в адресную строку example.org', 'address bar', 'example.org'],
  ])
    assert.deepEqual(
      write(goal, field, value),
      { kind: 'set', text: value, label: field, review: true, semantic: true },
      goal,
    );
  for (const [goal, field, value] of [
    ['Write Paris in City', 'address bar', 'Paris'],
    ['Type address bar in City', 'address bar', 'address bar'],
    ['Type New York City in Reply', 'City', 'New York City'],
    ['Type C++ in Language', 'Language', 'C#'],
    ['Put Hello there in Reply', 'Imaginary', 'Hello there'],
  ])
    assert.equal(write(goal, field, value).kind, 'notice', goal);
  assert.equal(
    modelAction('Compose a title', {
      intent: 'draft',
      target: 'address bar',
      reply: 'A spring day',
    }).kind,
    'notice',
  );
});

test('a named button does not become a browser shortcut after a bad classification', async () => {
  for (const [phrase, intent, label] of [
    ['Hit Next', 'nextTab', 'Next'],
    ['Нажми Назад', 'back', 'Назад'],
    ['Tap Reload', 'reload', 'Reload'],
  ]) {
    const result = await classify(phrase, intent);
    assert.equal(result.kind, 'invoke', phrase);
    assert.equal(result.label, label);
  }
});

test('negated requests and questions are not permission, even with a wrong action prediction', async () => {
  for (const phrase of [
    'Я не хочу открывать Steam.',
    'Слушай, не открывай Steam.',
    'Я сказал не открывать Steam.',
    'Я хочу, чтобы ты не открывала Steam.',
    'Никто не просил открывать Steam.',
    'Как бы я мог запустить Steam?',
    'I do not want you to open Steam',
    'Nobody asked you to open Steam.',
    'Could you please not launch Steam?',
    'Do you know how to launch Steam?',
  ]) {
    assert.ok(readOnlyRequest(phrase), phrase);
    assert.equal((await classify(phrase, 'launch', 'Steam')).kind, 'notice', phrase);
  }
  for (const phrase of [
    'Не могла бы ты открыть Steam?',
    'Press “Don’t Save”',
    'Type "I don’t want to" in Reply',
  ])
    assert.equal(readOnlyRequest(phrase), false, phrase);
});

test('an attention getter cannot turn a single operation into a multi-step plan', async () => {
  for (const phrase of ['Слушай, покажи мне мой Steam.', 'Listen, show me Steam.']) {
    const result = await classify(phrase, 'launch', 'Steam');
    assert.deepEqual(result, { kind: 'destination', destination: { queries: ['Steam'] } });
  }
  assert.equal((await classify('Open Photos, show me Steam', 'launch', 'Steam')).kind, 'task');
});

test('a request for content on a search site cannot become a click or a broader task', async () => {
  for (const goal of ['Покажи ролики про пингвинов на ютубе', 'Show me birds on YouTube.']) {
    for (const intent of [
      'activate',
      'launch',
      'task',
      'windowTask',
      'nextTab',
      'write',
      'search',
    ]) {
      const result = await classify(goal, intent, goal.split(' ').at(-1).replace('.', ''));
      assert.ok(['notice', 'guide'].includes(result.kind), goal + ' ' + intent);
    }
  }
});

test('contradictory scroll directions and positions do not cause an opposite jump', () => {
  for (const goal of ['Scroll up to the bottom of the page', 'Scroll down to the top'])
    assert.equal(desktopCommand(goal), null, goal);
  for (const goal of ['Scroll down to the bottom', 'Scroll up to the top'])
    assert.equal(desktopCommand(goal).boundary, true, goal);
});

test('ASR pauses at a role are delimiters, commas inside the operand still belong to it', () => {
  for (const [phrase, label, desired] of [
    ['Отметь флажок, музыка.', 'музыка', 1],
    ['Сними галочку, музыка.', 'музыка', 0],
    ['Check the box, Background playback', 'Background playback', 1],
    ['Untick the checkbox, "Show history".', 'Show history', 0],
    ['Поставь галочку, «Сохранить, как есть»', 'Сохранить, как есть', 1],
  ])
    assert.deepEqual(desktopCommand(phrase), { kind: 'toggle', label, desired }, phrase);
  for (const [phrase, label] of [
    ['Покажи, где настройки.', 'настройки'],
    ['Покажи мне, где кнопка Загрузить', 'Загрузить'],
    ['Where is the continue button?', 'continue'],
    ['Where is the "Fancy button"?', 'Fancy button'],
  ])
    assert.deepEqual(desktopCommand(phrase), { kind: 'guide', label }, phrase);
  assert.equal(desktopCommand('Check the box, then open Chrome'), null);
  assert.equal(desktopCommand('Untick the checkbox, Show history.'), null);
});

test('a follow-on ordinal is a position, not a relative move guessed by a model', () => {
  for (const goal of [
    'Переключись на первую вкладку, затем на третью.',
    'Go to the first tab and then to the third one',
  ]) {
    assert.deepEqual(
      desktopCommand(goal)?.steps,
      [
        { kind: 'tab', index: 1 },
        { kind: 'tab', index: 3 },
      ],
      goal,
    );
  }
  assert.deepEqual(desktopCommand('Переключись на вкладку справа, затем на левую')?.steps, [
    { kind: 'nextTab' },
    { kind: 'previousTab' },
  ]);
  assert.equal(desktopCommand('Go to the first tab and then open the third one'), null);
});

test('a count plus a direction remains relative even next to an absolute position', () => {
  for (const [phrase, index, kind, count] of [
    ['Go to the first tab, then move one tab to the right.', 1, 'nextTab', 1],
    ['Go to the fifth tab and move two tabs to the left', 5, 'previousTab', 2],
    ['Открой вторую вкладку и переключись на три вкладки вправо', 2, 'nextTab', 3],
  ]) {
    const steps = [{ kind: 'tab', index }, ...Array.from({ length: count }, () => ({ kind }))];
    assert.deepEqual(desktopCommand(phrase)?.steps, steps, phrase);
  }
  for (const phrase of [
    'Move one tab to the left or right',
    'Switch back two tabs forward',
    'Move two tabs to the right of Inbox',
  ])
    assert.equal(navigationPlan(phrase, { includeSingle: true }), null, phrase);
});

test('page boundaries are distinct from moving through history and named tabs', async () => {
  for (const [phrase, amount] of [
    ['Давай вернёмся к началу страницы.', 1],
    ['Верни меня в конец документа', -1],
    ['Bring the bottom of the page into view', -1],
    ['Go back to the very top of this document', 1],
    ['Take me to the bottom of this page', -1],
  ])
    assert.deepEqual(
      desktopCommand(phrase) ??
        (await classify(phrase, amount > 0 ? 'scrollToTop' : 'scrollToBottom')),
      { kind: 'scroll', boundary: true, amount },
      phrase,
    );
  for (const phrase of [
    'Go back to the first page',
    'Bring up the last tab',
    'Return to the beginning of the video',
    'Давай вернемся к началу разговора',
  ])
    assert.notEqual(desktopCommand(phrase)?.kind, 'scroll', phrase);
});

test('an ASR fragment naming an app is never a launch command, with or without punctuation', async () => {
  for (const [phrase, label] of [
    ['Task Manager.', 'Task Manager'],
    ['  Диспетчер задач!  ', 'Taskmgr'],
    ['Capri, Дискорд.', 'Discord'],
    ['Photo Shop!', 'Photoshop'],
    ['Krita 5?', 'Krita 5'],
    ['Calculator, please.', 'Calculator'],
    ['Крой, дискорд.', 'Discord'],
    ['Крой калькулятор.', 'Калькулятор'],
  ]) {
    const route = await classify(phrase, 'launch', label);
    assert.deepEqual(route, { kind: 'notice', key: 'missingAction' }, phrase);
  }
  for (const guess of ['task', 'activate', 'launch', 'ignore']) {
    assert.equal((await classify('Discord.', guess, 'Discord')).key, 'missingAction');
  }
  assert.equal(
    (await classify('Could you bring up the calculator?', 'launch', 'calculator')).kind,
    'destination',
  );
  assert.equal((await classify('打开Steam', 'launch', 'Steam')).kind, 'destination');
});

test('a short answer to a clarification is passed to the task with its context, never launched on its own', async () => {
  const request = {
    goal: 'Discord.',
    previous: { request: 'Close my chat app.', reply: 'Which one?', outcome: 'clarify' },
    signal: AbortSignal.timeout(1000),
    valid: () => true,
    onEvent() {},
    interpret: async () => ({ intent: 'launch', target: 'Discord', reply: '' }),
  };
  assert.deepEqual(await modelRoute(request), { kind: 'task' });
  assert.equal(
    (await modelRoute({ ...request, previous: { outcome: 'verified' } })).key,
    'missingAction',
  );
});

test('a tab direction cannot turn into a title lookup or a browser history action', async () => {
  for (const [phrase, kind] of [
    ['Go to my next tab.', 'nextTab'],
    ['Can you switch to my previous tab?', 'previousTab'],
  ]) {
    const plan = desktopCommand(phrase);
    assert.deepEqual(plan?.steps ?? [plan], [{ kind }], phrase);
  }
  assert.equal(desktopCommand('Next tab?'), null);
  assert.equal(desktopCommand('How do I go to my previous tab?'), null);
  assert.deepEqual(navigationPlan('Open tab named My Next')?.steps, [
    { kind: 'tab', name: 'my next' },
  ]);
  assert.deepEqual(await classify('Geh bitte zwei Tabs zurück.', 'back'), {
    kind: 'task',
    withinWindow: true,
  });
  assert.equal((await classify('Go back in browser history', 'back')).kind, 'back');
});

test('courtesy can separate a window verb and its object without entering its title', async () => {
  const { windowRequest } = await import('../apps/desktop/realtime/window-command.mjs');
  assert.deepEqual(windowRequest('Schließe bitte Spotify.'), {
    operation: 'close',
    name: 'Spotify',
  });
  assert.deepEqual(windowRequest('Ferme la fenêtre de Firefox.'), {
    operation: 'close',
    name: 'Firefox',
  });
  assert.deepEqual(windowRequest('Close the tab named Winter.'), {
    operation: 'closeTab',
    name: 'Winter',
  });
  assert.equal(windowRequest('Close please.'), undefined);
  assert.equal(windowRequest('Do not close Explorer.'), undefined);
});
