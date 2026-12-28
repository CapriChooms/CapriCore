// SPDX-License-Identifier: GPL-3.0-only
export const OWNER_NOTE_LIMIT = 1200;

const optionalName = /^(?:(?:hey\s+)?(?:capri|капри)[,:!]?\s+)/iu;
const optionalJohnny =
  /^(?:(?:hey|hi|эй|хей)[, ]+)?(?:johnny(?:\s+silver\s*hand)?|джонни(?:\s+сильверхенд)?)[,:!]?\s+/iu;
const englishFact = /^(?:my|our)\s+(.+?)\s+(?:is|are|was|were)\s+(.+)$/iu;
const russianFact = /^мо(?:й|я|ё|е|и)\s+(.+?)\s*[:—–-]\s*(.+)$/iu;
const portugueseFact =
  /^(?:(?:o|a|os|as)\s+)?(?:meu|minha|meus|minhas|nosso|nossa|nossos|nossas)\s+(.+?)\s+(?:é|são|era|eram)\s+(.+)$/iu;
const statedPreference = /^(?:eu prefiro|i prefer|я предпочитаю)\s+(.+)$/iu;
const preferenceQuestion =
  /^(?:o que (?:eu )?prefiro|qual (?:é )?(?:a )?minha prefer[eê]ncia|what do i prefer|what(?: is|'s) my preference|что я предпочитаю|какое у меня предпочтение)$/iu;
const memoryOverviewQuestion =
  /^(?:what (?:did i ask you to remember|did you save about me|do you remember about me)|o que (?:eu pedi (?:para|pra) voc[eê] lembrar|voc[eê] (?:lembra|guardou|salvou) sobre mim|voc[eê] tem salvo na mem[oó]ria)|что (?:я просил(?:а)? тебя запомнить|ты (?:запомнила|сохранила|помнишь) обо мне))$/iu;
const fileSubject =
  /(?:^|[^\p{L}\p{N}_])(?:files?|folders?|documents?|workbooks?|spreadsheets?|reports?|scripts?|screenshots?|images?|pictures?|videos?|recordings?|screens?|cameras?|microphones?|logs?|applications?|apps?|programs?|notes?|drafts?|projects?|work|homework|progress|sessions?|tabs?|pages?|windows?|bookmarks?|selections?|clipboard|browsers?|views?|text|content|messages?|chats?|conversations?|arquivos?|ficheiros?|pastas?|documentos?|planilhas?|relat[oó]rios?|imagens?|v[ií]deos?|grava[cç][oõ]es|telas?|c[aâ]meras?|microfones?|aplicativos?|programas?|rascunhos?|projetos?|trabalho|tarefas?|sess[oõ]es|abas?|guias?|p[aá]ginas?|janelas?|favoritos?|marcadores?|sele[cç][aã]o|sele[cç][oõ]es|[aá]rea de transfer[eê]ncia|navegadores?|visualiza[cç][aã]o|textos?|conte[uú]do|mensagens?|conversas?)(?=$|[^\p{L}\p{N}_])|[\\/:]/iu;
export const sensitive =
  /\b(?:password|passphrase|passcode|pin(?: code)?|secret key|api key|access token|private key|recovery phrase|seed phrase|bearer|senhas?|palavra[ -]passe|c[oó]digo de acesso|token de acesso|chave(?: de)? (?:api|acesso|recupera[cç][aã]o|privada|secreta)|frase (?:semente|de recupera[cç][aã]o))\b|парол[ьяюе]|код доступа|секретн\p{L}* ключ|токен|api[ -]?ключ|\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{16,}|github_pat_[\w]{16,}|hf_[\w]{16,}|AKIA[A-Z0-9]{16})\b|-----BEGIN [A-Z ]+PRIVATE KEY-----|https?:\/\/[^\s/@:]+:[^\s/@]+@/iu;
export const compound =
  /(?:\b(?:and|then|also)\s+(?:then\s+)?(?:(?:please|kindly)\s+)?(?:open|launch|start|stop|send|save|store|record|write|type|click|download|delete|install|run|turn|tell|show|search|find|set|change|enable|disable|use|play|pause|resume|press|scroll|move|copy|read)\b|(?:\s|^)(?:и|затем|потом|также)\s+(?:пожалуйста\s+)?(?:открой|запусти|закрой|отправь|сохрани|напиши|нажми|скачай|удали|установи|включи|выключи|скажи|покажи|найди|измени)|(?:\s|^)(?:e|depois|ent[aã]o|tamb[eé]m|em seguida)\s+(?:por\s+favor\s+)?(?:abra|inicie|execute|envie|salve|anote|digite|clique|baixe|apague|exclua|instale|ative|desative|diga|mostre|procure|pesquise|altere|use|toque|pause|copie|mova))/iu;
const prompt = (value, characterId) =>
  value.trim().replace(characterId === 'johnny' ? optionalJohnny : optionalName, '').trim();
const withoutCourtesy = (value) =>
  value
    .replace(/,\s*(?:please|kindly|por favor|пожалуйста)[.!?]*$/iu, '')
    .replace(/[.!?]+$/u, '')
    .trim();
const redundantSave =
  /(?:,\s*(?:and\s+)?|\s+and\s+)(?:(?:please|kindly)\s+)?(?:(?:write|note|jot)\s+(?:it|that)\s+down|(?:save|store|record|remember)\s+(?:it|that)(?:\s+(?:in|to)\s+(?:(?:your|long-term|long term)\s+)?(?:memory|notes))?)$|(?:,\s*(?:e\s+)?|\s+e\s+)(?:anote(?:\s+isso)?|(?:guarde|salve|registre)\s+isso(?:\s+(?:na|em sua)\s+mem[oó]ria)?)$/iu;
const nameRequests = [
  [
    /^(?:remember|save|store|record|(?:write|note|jot)\s+down)\s+(?:that\s+)?my name(?:(?:\s*[.:,;?—–-]\s*|\s+as\s+|\r?\n\s*)(.*)|\s+(\S+))?$/iu,
    /^(?:my name is|it(?:'|’)s|it is)\s+/iu,
    'My name is ',
  ],
  [
    /^(?:пожалуйста[,\s]+)?(?:запомни|сохрани|запиши)(?:те)?\s+мо[её] имя(?:(?:\s*[.:,;?—–-]\s*|\s+как\s+|\r?\n\s*)(.*)|\s+(\S+))?$/iu,
    /^(?:меня зовут|это)\s+/iu,
    'Моё имя: ',
  ],
  [
    /^(?:lembre(?:-se)?|lembrar(?:-se)?|guarde|salve|anote|registre)\s+(?:(?:de|do|o)\s+)?meu nome(?:(?:\s*[.:,;?—–-]\s*|\s+como\s+|\r?\n\s*)(.*)|\s+(\S+))?$/iu,
    /^(?:meu nome é|me chamo|é)\s+/iu,
    'Meu nome é ',
  ],
];
const nameValue =
  /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.’'\-]*(?:\p{Zs}+[\p{L}\p{N}][\p{L}\p{M}\p{N}_.’'\-]*){0,5}$/u;
const nameQuestion =
  /^(?:как меня зовут|какое у меня имя|как тебе меня называть|como (?:eu )?me chamo)$/iu;
const nameAction =
  /^(?:open|launch|start|stop|send|save|write|type|click|download|delete|install|run|play|pause|close|открой|запусти|закрой|напиши|отправь|нажми|abra|inicie|feche|envie|digite|clique|toque)\s/iu;
const nameFiller =
  /^(?:is|are|was|were|as|please|kindly|now|later|too|again|capri|пожалуйста|сейчас|потом|тоже|капри|agora|depois|é)$/iu;

export const ownerFactParts = (value) =>
  englishFact.exec(value) ?? russianFact.exec(value) ?? portugueseFact.exec(value);
export const ownerPreference = (value) => statedPreference.exec(value)?.[1];

function requestedOwnerName(text) {
  for (const [pattern, preamble, statement] of nameRequests) {
    const match = pattern.exec(text);
    if (!match) continue;
    const name = (match[1] ?? match[2] ?? '')
      .replace(preamble, '')
      .replace(/^(?:"([^"]+)"|“([^”]+)”|«([^»]+)»)$/u, '$1$2$3')
      .trim();
    if (!name || (match[2] && nameFiller.test(name))) return { missingName: true };
    if (sensitive.test(name)) return { refused: true };
    // A second command or sentence is not the value of the owner's name.
    if (
      !nameValue.test(name) ||
      name.length > 100 ||
      /\p{L}{2,}\.\s/u.test(name) ||
      nameAction.test(name) ||
      compound.test(name)
    )
      return null;
    return { note: statement + name, named: true };
  }
}

function suppliedFact(value, asValue = false) {
  if (ownerFactParts(value)) return value;
  if (!asValue) return null;
  const english = /^(my|our)\s+(.+?)(?:\s+as\s+|\s*:\s*)(.+)$/iu.exec(value);
  if (english) return `${english[1]} ${english[2]} is ${english[3]}`;
  const portuguese =
    /^(?:(?:o|a|os|as)\s+)?(meu|minha|meus|minhas|nosso|nossa|nossos|nossas)\s+(.+?)\s+como\s+(.+)$/iu.exec(
      value,
    );
  return portuguese ? `${portuguese[1]} ${portuguese[2]} é ${portuguese[3]}` : null;
}

/** Match an explicit note supplied in this user turn, never the model's prose. */
export function ownerNoteRequest(value, characterId) {
  const text = prompt(value, characterId)
    .replace(
      /^(?:(?:please|kindly)[,\s]+)?(?:(?:(?:can|could|would)\s+you|i\s+(?:want|need|would\s+like)\s+you\s+to)\s+)?(?:(?:please|kindly)[,\s]+)?/iu,
      '',
    )
    .replace(
      /^(?:por\s+favor[,\s]+)?(?:(?:voc[eê]\s+)?(?:pode|poderia)\s+(?:por\s+favor[,\s]+)?)?/iu,
      '',
    );
  const name = requestedOwnerName(withoutCourtesy(text));
  if (name !== undefined) return name;
  const explicit =
    /^(?:remember|save|store)\s+(?:the|this|a)\s+fact(?:\s+that\s+|\s*:\s*)(.+)$/iu.exec(text) ??
    /^(?:пожалуйста[, ]+)?(?:запомни(?:те)?\s+факт|сохрани(?:те)?\s+(?:факт|в\s+памяти))(?:,?\s+что\s+|\s*:\s*)(.+)$/iu.exec(text) ??
    /^(?:guarde|guardar|salve|salvar)\s+(?:uma\s+mem[oó]ria(?:\s+permanente)?|na\s+mem[oó]ria|(?:um|este)\s+fato)(?:\s+que\s+|\s*:\s*)(.+)$/iu.exec(text) ??
    /^remember\s*(?:that\s+|:\s*)(.+)$/iu.exec(text) ??
    /^(?:пожалуйста[, ]+)?запомни(?:те)?(?:,?\s+что\s+|\s*:\s*|[, ]+)(.+)$/iu.exec(text) ??
    /^(?:lembre(?:-se)?|lembrar(?:-se)?)(?:\s+de)?(?:\s+que\s+|\s*:\s*)(.+)$/iu.exec(text);
  const plain = /^(?:remember|lembre(?:-se)?|lembrar(?:-se)?)\s+(?:de\s+)?(.+)$/iu.exec(text);
  const alias =
    /^(?:save|store)\s+(?:in|to)\s+(?:your\s+)?memory\s*:\s*(.+)$/iu.exec(text) ??
    /^(?:save|store|record|write\s+down|note\s+down|jot\s+down|anote|anotar|guarde|guardar|salve|salvar|registre|registrar)(?:\s+(?:(?:that|que)\s+)?|:\s*)(.+)$/iu.exec(
      text,
    );
  let note = withoutCourtesy((explicit?.[1] ?? plain?.[1] ?? alias?.[1] ?? '').trim());
  for (let n = 0; n < 2; n++) note = note.replace(redundantSave, '').trim();
  if (!note) return null;
  if (!explicit) {
    note = suppliedFact(note, Boolean(alias));
    if (!note) return null;
    const fact = ownerFactParts(note);
    if (alias && fileSubject.test(fact[1])) return null;
  }
  if (sensitive.test(note)) return { refused: true };
  if (
    note.length > OWNER_NOTE_LIMIT ||
    /[\p{Cc}\p{Zl}\p{Zp}]/u.test(note) ||
    /\?(?:\s|$)/.test(note) ||
    compound.test(note)
  )
    return null;
  return { note };
}

export const subjectKey = (value) => {
  const key = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return key === 'имя' || key === 'nome' ? 'name' : key;
};
const recallSubject = (value) =>
  /^(?:what(?: is| was|'s)|do you remember|can you recall|tell me)\s+(?:my|our)\s+(.+?)(?:\s+(?:is|was))?[?.!]*$/iu.exec(
    value,
  )?.[1] ??
  /^(?:what|which)\s+(.+?)\s+did I (?:ask|tell) you to (?:remember|save)[?.!]*$/iu.exec(
    value,
  )?.[1] ??
  /^(?:како[йея]|какая|какие|какого цвета)\s+(?:мо[йяёи]|мое)\s+(.+?)[?.!]*$/iu.exec(value)?.[1] ??
  /^(?:(?:voc[eê]\s+)?(?:se\s+)?lembra\s+(?:de\s+)?)?(?:qual|quais)\s+(?:(?:é|são|era|eram)\s+)?(?:(?:o|a|os|as)\s+)?(?:meu|minha|meus|minhas|nosso|nossa|nossos|nossas)\s+(.+?)[?.!]*$/iu.exec(
    value,
  )?.[1];

export function ownerRecallRequest(value, characterId) {
  const question = withoutCourtesy(prompt(value, characterId));
  if (/[\p{Cc}\p{Zl}\p{Zp};]|\?\s/u.test(question) || compound.test(question)) return null;
  const asksPreference = preferenceQuestion.test(question);
  const asksOverview = memoryOverviewQuestion.test(question);
  const key = nameQuestion.test(question) ? 'name' : subjectKey(recallSubject(question) ?? '');
  if ((!asksPreference && !asksOverview && !key) || key.length > 120 || sensitive.test(question))
    return null;
  const explicit =
    asksOverview ||
    asksPreference ||
    key === 'name' ||
    /^(?:do you remember|can you recall)\s|\b(?:did i (?:ask|tell) you to (?:remember|save))$|^(?:voc[eê]\s+)?(?:se\s+)?lembra\s/iu.test(
      question,
    );
  return { asksPreference, asksOverview, key, explicit };
}

// A question about shared experience is different from a request to list saved notes.
export function conversationalRecall(value, characterId) {
  const question = prompt(value, characterId);
  if (compound.test(question) || sensitive.test(question)) return false;
  return /^(?:(?:do|did|can|could) you (?:still )?(?:remember|recall)|(?:ты )?(?:помнишь|припоминаешь|помните)|(?:voc[eê] )?(?:se )?lembra|(?:te )?acuerdas|recuerdas|(?:tu )?te souviens|erinnerst du dich|ti ricordi)(?=[\s,?!.]|$)|^(?:覚えて|还记得|你还记得|기억나)/iu.test(question);
}

export function explicitOwnerRecall(value, characterId) {
  return ownerRecallRequest(value, characterId)?.explicit === true;
}

export function explicitOwnerMemory(text, characterId) {
  return (
    typeof text === 'string' &&
    (Boolean(ownerNoteRequest(text, characterId)) || explicitOwnerRecall(text, characterId))
  );
}
