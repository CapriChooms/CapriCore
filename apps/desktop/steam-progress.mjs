// SPDX-License-Identifier: GPL-3.0-only
import { isSteamClient, steamGamePage } from './steam-task-state.mjs';

// A Library reference without a client name only has meaning in Steam.
// Do not consume a prefix of a longer workflow or a conditional request.
export function foregroundLibraryTitle(command, view, identity) {
  if (
    !isSteamClient(identity?.executable) ||
    view.window?.applicationKind !== 'steam' ||
    view.window.modal ||
    view.window.windowId !== identity.windowId
  )
    return;
  const request = command.replace(/^(?:try again|повтори|попробуй (?:снова|ещё раз))[,.\s]+/iu, '');
  const match =
    /^(?:(?:the[n]?|please|затем|пожалуйста)\s+)?(?:go to|open|show|перейди в|открой)\s+(?:(?:the|my)\s+)?(?:library|библиотеку)(?:\s*[,.;]\s*|\s+)(?:(?:and then|and|then|и|затем|потом)\s+)?(?:open|play|start|launch|открой|запусти)\s+(?:the game\s+|игру\s+)?([\p{L}\d][\p{L}\d +'-]{1,79})[.!]?$/iu.exec(
      request.trim(),
    );
  if (!match || /(?:^|\s)(?:and|then|if|unless|without|or|и|затем|если|без|или)\s/iu.test(match[1]))
    return;
  return match[1].trim();
}

// These milestones belong only to a single, catalog-resolved game launch.
// No language-model claim or count of delivered clicks advances the chain.
export class SteamProgress {
  constructor(game, plan, language) {
    this.game = game;
    this.plan = plan;
    this.ru = language === 'ru';
    const milestone = (id, label) => ({ id, label, successCriterion: label });
    const issue = plan.startOutline({
      milestones: [
        milestone('steam-library', this.ru ? 'Библиотека Steam' : 'Steam Library'),
        milestone('steam-title', game.name),
      ],
      outcome: milestone('running', this.ru ? 'Игра запущена' : 'Game running'),
    });
    if (issue) throw new Error(issue);
  }
  observe(view) {
    if (view.window?.applicationKind !== 'steam' || view.window.modal) return;
    const library = view.steamLibrary;
    if (!['library', 'game'].includes(library?.page)) return;
    const proofs = [{ id: 'steam-library', evidence: library.page }];
    if (steamGamePage(this.game, view))
      proofs.push({ id: 'steam-title', evidence: library.gameTitle });
    const pending = this.plan.context().remainingCheckpoints;
    const verifiedCheckpoints = proofs.filter((p) => pending.some((step) => step.id === p.id));
    if (verifiedCheckpoints.length)
      this.plan.update(
        { verifiedCheckpoints },
        {
          observation: view,
          evidenceExists: (v, value) =>
            v.steamLibrary.page === value ||
            (steamGamePage(this.game, v) && v.steamLibrary.gameTitle === value),
        },
      );
  }
  next(steam, launcherTarget, history) {
    const targetId =
      launcherTarget || steam?.libraryTarget || steam?.gameTarget || steam?.playTarget;
    if (!targetId) return;
    const stage = launcherTarget
      ? 'launcher'
      : steam.libraryTarget
        ? 'library'
        : steam.gameTarget
          ? 'title'
          : 'play';
    if (history.some((item) => item.steamStage === stage)) return;
    return { action: 'click', targetId, button: 'left', clickCount: 1, summary: stage };
  }
  finish(view, processVerified = false) {
    if (
      !this.plan.confirmOutcome(
        view,
        this.game.name,
        (v) =>
          processVerified ||
          (steamGamePage(this.game, v) && v.steamLibrary.launchState === 'running'),
        { newlyObserved: true },
      )
    )
      return;
    return this.ru ? 'Игра «' + this.game.name + '» запущена.' : this.game.name + ' is running.';
  }
}
