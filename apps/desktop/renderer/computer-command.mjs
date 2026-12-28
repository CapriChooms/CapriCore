// SPDX-License-Identifier: GPL-3.0-only
const russianMode = String.raw`(?:режим\s+)?полн(?:ого|ое|ый|ом|ым)\s+(?:управлени[ея]|доступ[а]?)\s+(?:ко?\s+)?(?:(?:всему|моим|моему|моего|всего)\s+)*(?:компьютер(?:ом|у|а)?|пк)`;
export const englishMode = String.raw`(?:full\s+(?:computer|pc|desktop)\s+(?:control|access)|full\s+(?:control|access)\s+(?:of|to|over)\s+(?:(?:my|the|this|entire|whole)\s+)*(?:computer|pc|desktop)|computer\s+control)(?:\s+mode)?`;
export const mode = String.raw`(?:${russianMode}|${englishMode})`;
export const prefix =
  /^(?:(?:hi|hey|hello|привет)[,\s]+)?(?:capr[ie]|капри|johnny(?:\s+silver\s*hand)?|джон+и(?:\s+сильверхенд)?)[,.!?！？\s:]+/iu;

export const polite =
  /^(?:if you (?:could|would), +|(?:please|пожалуйста)[,\s]+|(?:can|could|would)\s+you\s+(?:please\s+)?|(?:можешь|можете)\s+(?:пожалуйста\s+)?)/iu;
export const enable = new RegExp(
  String.raw`^(?:enable|activate|turn\s+on|switch\s+to|use|включи(?:ть)?|активируй|используй|задействуй|перейди\s+в)\s+(?:the\s+)?${mode}(?=$|[\s,.:;!?])`,
  'iu',
);

export const using = new RegExp(
  String.raw`^(?:using|with|in|через|используя|в(?:\s+режиме)?)\s+${mode}(?=$|[\s,.:;!?])`,
  'iu',
);
export const trailing = new RegExp(
  String.raw`\s+(?:using|with|через|используя|в(?:\s+режиме)?)\s+${mode}[.!?\s]*$`,
  'iu',
);
export const action =
  /^(?:open|launch|start|find|search|google|type|write|click|move|create|copy|delete|play|calculate|открой|запусти|найди|поищи|погугли|введи|напиши|нажми|перемести|создай|скопируй|удали|включи|посчитай)(?=\s)/iu;

// Keep conversational openers consistent with screen follow-ups. Only a
// separate introductory clause can be omitted from an action request.
export const acknowledgement =
  /^(?:ok(?:ay)?|alright|all right|right|ладно|окей|хорошо|d'accord|vale|certo|gut)/iu;
const lead = new RegExp(acknowledgement.source + '[,，.!:]+\\s+(?=\\S)', 'iu');
export const requestText = (text) =>
  String(text)
    .normalize('NFKC')
    .trim()
    .replace(prefix, '')
    .replace(/^(?:hi|hey|hello|привет|здравствуй)[,!.]\s+/iu, '')
    .replace(lead, '')
    .replace(/^(?:короче|так вот|so)[,:]\s+/iu, '')
    .replace(polite, '')
    .replace(/^(?:i\s+(?:want|need|would\s+like)\s+you\s+to\s+|я\s+(?:хочу|прошу)\s+)/iu, '')
    .replace(/^(?:uh|um|please|пожалуйста)\s+/iu, '');

export const recoveredMode =
  /^(?:useful\s+(?:computer|pc|desktop)\s+(?:access|control)|use\s+my\s+(?:computer|pc|desktop)\s+via\s+full\s+access|используй\s+(?:(?:мой|этот)\s+)?(?:компьютер|пк)(?=\s*[,.:;]|\s+и\s))(?=\s|[,.:;!?]|$)/iu;
export const personalComputer =
  /^(?:use\s+(?:my|the|this)\s+(?:computer|pc|desktop)(?:\s+(?:to|and(?:\s+then)?)\s+|\s*[,;:]\s*)|(?:используй|использовать)\s+(?:мой|этот)\s+(?:компьютер|пк)\s*,?\s*чтобы\s+)/iu;
export const personalComputerCommand = (request) => {
  const match = personalComputer.exec(request);
  if (!match) return null;
  const task = request.slice(match[0].length);
  return action.test(task) || /^(?:открыть|запустить|найти|ввести|нажать)\s+\S/iu.test(task)
    ? task
    : null;
};

export const followingCommand =
  /(?:(?:uh+|um+|erm+|э+|эм)[,\s]+){0,4}(?:go\s+to|switch\s+to|click|open|launch|search|find|google|type|write|press|show|play|do|close|quit|перейди|переключись|открой|нажми|найди|напиши|введи|запусти|закрой|va|ouvre|ouvrez|lance|lancez|clique|cliquez|cherche|recherche|tape|écris|ferme|quitte)(?:\s|$)/iu;
export const chainSeparator = new RegExp(
  String.raw`(?:[,.;:!?]\s*(?:(?:then|потом|затем|puis|ensuite)\s+)?|\s+(?:and\s+(?:then\s+)?|then\s+|потом\s+|затем\s+|и\s+|et\s+(?:(?:puis|ensuite)\s+)?|puis\s+|ensuite\s+))(?=${followingCommand.source})`,
  'iu',
);

export function computerTaskCommand(text) {
  const request = requestText(text).replace(
    /^(?:(?:por\s+favor|s['’]il (?:te|vous) plaît)[,\s]+|(?:puedes|podrías|peux-tu|pourrais-tu|pouvez-vous)\s+)/iu,
    '',
  );
  const access = enable.exec(request) ?? using.exec(request);
  const command = access
    ? request.slice(access[0].length)
    : (personalComputerCommand(request) ?? request.replace(recoveredMode, ''));
  return command
    .replace(/^[,.:;\s]+/u, '')
    .replace(/^(?:and|to|и)\s+/iu, '')
    .replace(trailing, '');
}

/** A single local executable explicitly named in the owner's launch request. */
export function ownerExecutableLaunch(text) {
  const found = /^(.*?)((?:["«“])?[a-z]:[\\/][^\r\n]+)$/iu.exec(String(text).trim());
  if (!found) return null;
  const [, prefix, literal] = found;
  const command = computerTaskCommand(prefix);
  const verb =
    /^(?:open|launch|start|открой|открыть|запусти|запустить|выполни\s+запуск)(?:\s+мне)?(?=$|[\s:])/iu.exec(
      command,
    );
  const qualifier = verb ? command.slice(verb[0].length).trim() : '';
  if (
    !verb ||
    chainSeparator.test(command) ||
    /\bas\s+(?:an?\s+)?admin(?:istrator)?\b|(?:^|\s)от\s+имени\s+администратора(?:\s|$)/iu.test(
      qualifier,
    ) ||
    (qualifier &&
      qualifier !== ':' &&
      !/^(?:[\p{L}\p{N}_. -]{1,80}\s+)?(?:(?:действуя\s+)?по\s+пути|(?:from|at|using)\s+(?:the\s+)?path)\s*:?$/iu.test(
        qualifier,
      ))
  )
    return null;
  const quoted = /^(?:"([^"]+)"|«([^»]+)»|“([^”]+)”)[.!?]?$/u.exec(literal);
  const file =
    quoted?.[1] ?? quoted?.[2] ?? quoted?.[3] ?? literal.replace(/(?<=\.exe)[.?]$/iu, '');
  if (
    file.length > 1024 ||
    !/^[a-z]:[\\/](?:[^\\/:*?"<>|«»“”\p{Cc}]+[\\/])*[^\\/:*?"<>|«»“”\p{Cc}]+\.exe$/iu.test(file) ||
    /\.exe\s/iu.test(file) ||
    file
      .slice(3)
      .split(/[\\/]/u)
      .some((part) => part.trim() !== part || part.endsWith('.'))
  )
    return null;
  return file;
}

export const executableDraftIsLocal = (text, { platform, coding }) =>
  platform === 'win32' && !coding && Boolean(ownerExecutableLaunch(text));
