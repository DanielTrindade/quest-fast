import type {
  AttackTarget,
  CampaignArchiveSessionEvent,
  CombatConditionPayload,
  CombatDeathSavePayload,
  CombatEffectPayload,
  CombatHitPointsPayload,
  CombatSessionEvent,
  CombatSummonPayload,
  DamageRoll,
  RollPayload,
  RollSessionEvent,
  SessionEvent,
  SpellCastSessionEvent,
  SpellCastPayload,
} from './api.ts';
import type { Condition } from './combat.ts';
import type { Ability, Skill } from './modifiers.ts';
import { circleLabel } from './spellcasting.ts';
import {
  formatDateTimeInTimeZone,
  formatTimeInTimeZone,
  isValidTimeZone,
  localDateInTimeZone,
  parseIsoInstant,
} from './session.ts';
import { WORLD_LIMITS, type WorldEntryView } from './world.ts';

export const SESSION_SUMMARY_LIMITS = {
  /** A session period cannot be longer than a day. */
  maxPeriodMs: 24 * 60 * 60 * 1000,
  /** Events included in the generated text; the rest is reported as cut. */
  maxEvents: 200,
  /** Same limit as the world entry body. */
  maxText: WORLD_LIMITS.text,
} as const;

export type SummaryDraftInput = {
  from: string;
  to: string;
  timezone: string;
};

export type SummaryDraftFieldErrors = Partial<Record<keyof SummaryDraftInput, string>>;

export type SessionSummaryDraft = {
  title: string;
  sessionDate: string;
  body: string;
  totalEvents: number;
  includedEvents: number;
  truncated: boolean;
  droppedByLimit: number;
  droppedByText: number;
};

export type SummaryDraftInfo = SummaryDraftInput & {
  sessionDate: string;
  totalEvents: number;
  includedEvents: number;
  truncated: boolean;
  droppedByLimit: number;
  droppedByText: number;
};

export type SummaryDraftResponse = {
  entry: WorldEntryView;
  draft: SummaryDraftInfo;
};

export function parseSummaryDraftInput(raw: unknown): { input: SummaryDraftInput } | { errors: SummaryDraftFieldErrors } {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const errors: SummaryDraftFieldErrors = {};

  const fromMs = typeof input.from === 'string' && input.from.trim() !== '' ? parseIsoInstant(input.from) : null;
  if (typeof input.from !== 'string' || input.from.trim() === '') errors.from = 'Informe o início da sessão.';
  else if (fromMs === null) errors.from = 'Informe uma data e hora válidas para o início.';

  const toMs = typeof input.to === 'string' && input.to.trim() !== '' ? parseIsoInstant(input.to) : null;
  if (typeof input.to !== 'string' || input.to.trim() === '') errors.to = 'Informe o fim da sessão.';
  else if (toMs === null) errors.to = 'Informe uma data e hora válidas para o fim.';

  const timezone = typeof input.timezone === 'string' ? input.timezone.trim() : '';
  if (!isValidTimeZone(timezone)) errors.timezone = 'Informe um fuso horário IANA válido.';

  if (fromMs !== null && toMs !== null) {
    if (toMs <= fromMs) errors.to = 'O fim deve ser depois do início.';
    else if (toMs - fromMs > SESSION_SUMMARY_LIMITS.maxPeriodMs) errors.to = 'O período máximo do resumo é de 24 horas.';
  }

  if (Object.keys(errors).length > 0) return { errors };
  return {
    input: {
      from: new Date(fromMs!).toISOString(),
      to: new Date(toMs!).toISOString(),
      timezone,
    },
  };
}

const ABILITY_NAMES: Record<Ability, string> = {
  strength: 'Força',
  dexterity: 'Destreza',
  constitution: 'Constituição',
  intelligence: 'Inteligência',
  wisdom: 'Sabedoria',
  charisma: 'Carisma',
};

const SKILL_NAMES: Record<Skill, string> = {
  acrobatics: 'Acrobacia',
  animalHandling: 'Adestrar Animais',
  arcana: 'Arcanismo',
  athletics: 'Atletismo',
  deception: 'Enganação',
  history: 'História',
  insight: 'Intuição',
  intimidation: 'Intimidação',
  investigation: 'Investigação',
  medicine: 'Medicina',
  nature: 'Natureza',
  perception: 'Percepção',
  performance: 'Atuação',
  persuasion: 'Persuasão',
  religion: 'Religião',
  sleightOfHand: 'Prestidigitação',
  stealth: 'Furtividade',
  survival: 'Sobrevivência',
};

const CONDITION_NAMES: Record<Condition, string> = {
  blinded: 'Cego',
  charmed: 'Enfeitiçado',
  deafened: 'Surdo',
  exhaustion: 'Exaustão',
  frightened: 'Amedrontado',
  grappled: 'Agarrado',
  incapacitated: 'Incapacitado',
  invisible: 'Invisível',
  paralyzed: 'Paralisado',
  petrified: 'Petrificado',
  poisoned: 'Envenenado',
  prone: 'Caído',
  restrained: 'Impedido',
  stunned: 'Atordoado',
  unconscious: 'Inconsciente',
};

/** Escapes dynamic text so a name never turns into markdown markup. */
export function escapeMarkdown(text: string): string {
  return text.replace(/\r\n?|\n/g, ' ').replace(/[\\`*_{}[\]()#+\-.!|>~<&]/g, (character) => `\\${character}`);
}

function saveTargets(payload: RollPayload): AttackTarget[] {
  if (payload.targets) return payload.targets;
  return payload.save && payload.target ? [payload.target] : [];
}

function saveOutcomeText(save: NonNullable<AttackTarget['save']>): string {
  const word = save.success ? 'Passou' : 'Falhou';
  if ('outright' in save && save.outright) return 'Falhou sem rolar';
  return 'total' in save ? `${word} (${save.total})` : word;
}

function damageText(damage: DamageRoll): string {
  const type = damage.damageType ? ` ${escapeMarkdown(damage.damageType.toLowerCase())}` : ' de dano';
  const rolled = [damage.expression, damage.bonus?.expression].filter(Boolean).join(' ');
  return `${damage.total}${type}${rolled ? ` (${rolled})` : ''}`;
}

function targetNames(targets: AttackTarget[]): string {
  const names = targets.map((target) => escapeMarkdown(target.name));
  return names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

function attackLine(event: RollSessionEvent, payload: RollPayload): string {
  const who = escapeMarkdown(payload.characterName ?? event.userName);
  const weapon = escapeMarkdown(payload.attackName ?? '');
  const reached = saveTargets(payload);
  let headline: string;
  if (payload.damageOf) headline = `Dano de ${who} com ${weapon}`;
  else if (payload.save) {
    headline = reached.length === 0
      ? `${who} usou ${weapon}`
      : `${who} usou ${weapon} em ${reached.length > 3 ? `${reached.length} alvos` : targetNames(reached)}`;
  } else if (payload.target) headline = `${who} atacou ${escapeMarkdown(payload.target.name)} com ${weapon}`;
  else headline = `${who} atacou com ${weapon}`;

  const parts = [headline];
  if (payload.save) {
    const dc = `CD ${payload.save.dc} de ${ABILITY_NAMES[payload.save.ability]}`;
    const call = !payload.damage && !payload.damageOf ? `${dc}, sem dano` : dc;
    if (reached.length === 1 && reached[0]?.save) {
      const target = reached[0];
      parts.push(`${call} · ${saveOutcomeText(target.save!)}`);
      if (target.damage !== undefined) parts.push(target.damage === 0 ? 'sem dano' : `${target.damage} de dano`);
    } else if (reached.length > 0) {
      parts.push(call);
      for (const target of reached) {
        const outcome = target.save ? saveOutcomeText(target.save) : 'Atingido';
        const damage = target.damage === undefined ? '' : target.damage === 0 ? ', sem dano' : `, ${target.damage} de dano`;
        parts.push(`${escapeMarkdown(target.name)}: ${outcome}${damage}`);
      }
    } else if (payload.damage) parts.push(`Dano: ${damageText(payload.damage)}`);
    if (payload.damage && reached.length > 0) parts.push(`Dano total: ${damageText(payload.damage)}`);
  } else {
    if (payload.target && !payload.damageOf) {
      const ac = payload.target.ac === undefined ? '' : ` (CA ${payload.target.ac})`;
      parts.push(`${payload.target.hit ? 'Acertou' : 'Errou'}${ac}`);
    }
    if (payload.critical) parts.push('crítico');
    if (payload.damage) parts.push(damageText(payload.damage));
  }
  return parts.filter(Boolean).join('; ');
}

function rollAction(payload: RollPayload): string {
  if (payload.rollKind === 'skill') return `teste de ${payload.skill ? SKILL_NAMES[payload.skill] : ''}`;
  if (payload.rollKind === 'initiative') return 'rolou iniciativa';
  if (payload.rollKind === 'spellAttack') return 'fez um ataque mágico';
  if (payload.rollKind === 'check') return `teste de ${payload.ability ? ABILITY_NAMES[payload.ability] : ''}`;
  if (payload.rollKind === 'save' && payload.concentrationDc !== undefined) {
    return `salvaguarda para manter a concentração (CD ${payload.concentrationDc})`;
  }
  if (payload.rollKind === 'save') return `teste de resistência de ${payload.ability ? ABILITY_NAMES[payload.ability] : ''}`;
  return `rolou ${payload.expression}`;
}

function rollLine(event: RollSessionEvent): string {
  const payload = event.payload;
  if (payload.rollKind === 'attack') return attackLine(event, payload);
  const who = escapeMarkdown(payload.characterName ?? event.userName);
  return `${who} ${rollAction(payload)}: **${payload.total}**`;
}

function spellCastLine(payload: SpellCastPayload): string {
  const how = payload.circle === null ? 'como ritual' : `no ${circleLabel(payload.circle)}`;
  const concentration = payload.concentration ? ' Concentrando-se.' : '';
  return `${escapeMarkdown(payload.characterName)} conjurou ${escapeMarkdown(payload.spellName)} ${how}.${concentration}`;
}

function hitPointsLine(payload: CombatHitPointsPayload): string {
  const name = escapeMarkdown(payload.name);
  if (payload.amount === undefined) {
    if (payload.kind === 'combat.defeated') return `${name} foi derrotado.`;
    const phrase = { unhurt: 'está ileso', wounded: 'está ferido', bloodied: 'está muito ferido', defeated: 'foi derrotado' }[payload.band];
    return `${name} ${phrase}.`;
  }
  if (payload.kind === 'combat.heal') return `${name} recuperou ${payload.amount} PV (${payload.hpCurrent}/${payload.hpMax}).`;
  if (payload.kind === 'combat.defeated') return `${name} sofreu ${payload.amount} de dano e foi derrotado.`;
  if (payload.fell) return `${name} sofreu ${payload.amount} de dano e caiu (${payload.hpCurrent}/${payload.hpMax}).`;
  return `${name} sofreu ${payload.amount} de dano (${payload.hpCurrent}/${payload.hpMax}).`;
}

function conditionLine(payload: CombatConditionPayload): string {
  const name = escapeMarkdown(payload.name);
  const condition = payload.condition.level
    ? `${CONDITION_NAMES[payload.condition.condition]} ${payload.condition.level}`
    : CONDITION_NAMES[payload.condition.condition];
  if (payload.action === 'applied') return `${name} está com a condição ${condition}.`;
  if (payload.action === 'removed') return `${name} não está mais com a condição ${CONDITION_NAMES[payload.condition.condition]}.`;
  return `A condição ${CONDITION_NAMES[payload.condition.condition]} de ${name} acabou.`;
}

function effectLine(payload: CombatEffectPayload): string {
  const name = escapeMarkdown(payload.name);
  const effect = escapeMarkdown(payload.effect.name);
  if (payload.action === 'applied') return `${name} está sob ${effect}.`;
  if (payload.action === 'removed') return `${name} não está mais sob ${effect}.`;
  return `${effect} de ${name} acabou.`;
}

function deathSaveLine(payload: CombatDeathSavePayload): string {
  const name = escapeMarkdown(payload.name);
  const mode = payload.mode && payload.rolls
    ? ` (com ${payload.mode === 'advantage' ? 'vantagem' : 'desvantagem'}: ${payload.rolls[0]} e ${payload.rolls[1]})`
    : '';
  if (payload.outcome === 'revived') return `${name} tirou 20 no teste contra a morte${mode} e voltou com 1 PV.`;
  const { successes, failures } = payload.saves;
  const counts = `${successes} ${successes === 1 ? 'sucesso' : 'sucessos'}, ${failures} ${failures === 1 ? 'falha' : 'falhas'}`;
  const ending = payload.outcome === 'stable' ? '. Está estável.' : payload.outcome === 'dead' ? '. Morreu.' : ` (${counts}).`;
  if (payload.d20 === undefined) {
    return `${name} sofreu dano caído: ${payload.failures === 2 ? 'duas falhas' : 'uma falha'} no teste contra a morte${ending}`;
  }
  const result = payload.d20 === 1 ? 'duas falhas' : payload.d20 >= 10 ? 'sucesso' : 'falha';
  return `${name} tirou ${payload.d20} no teste contra a morte${mode}: ${result}${ending}`;
}

function summonLine(payload: CombatSummonPayload): string {
  const name = escapeMarkdown(payload.name);
  if (payload.action === 'joined') {
    return payload.summonerName
      ? `${escapeMarkdown(payload.summonerName)} invocou ${name}.`
      : `${name} entrou no combate como invocação.`;
  }
  const ending = {
    dismissed: 'foi dispensado',
    concentration: 'sumiu com a concentração',
    duration: 'sumiu ao fim da duração',
    ended: 'sumiu com o fim do combate',
  }[payload.reason ?? 'dismissed'];
  return `${name} ${ending}.`;
}

function combatLine(event: CombatSessionEvent): string {
  const payload = event.payload;
  if (payload.kind === 'combat.started') return `Combate iniciado: ${escapeMarkdown(payload.encounterName)}.`;
  if (payload.kind === 'combat.ended') {
    const rounds = `${payload.rounds} ${payload.rounds === 1 ? 'rodada' : 'rodadas'}`;
    const defeated = payload.defeated.length > 0
      ? ` Derrotados: ${payload.defeated.map((entry) => escapeMarkdown(entry.name)).join(', ')}.`
      : ' Nenhum derrotado.';
    return `Combate encerrado: ${escapeMarkdown(payload.encounterName)}, ${rounds}.${defeated}`;
  }
  if (payload.kind === 'combat.condition') return conditionLine(payload);
  if (payload.kind === 'combat.effect') return effectLine(payload);
  if (payload.kind === 'combat.deathSave') return deathSaveLine(payload);
  if (payload.kind === 'combat.summon') return summonLine(payload);
  return hitPointsLine(payload);
}

function archiveLine(event: CampaignArchiveSessionEvent): string {
  return event.type === 'campaign.archived'
    ? `${escapeMarkdown(event.userName)} arquivou a mesa.`
    : `${escapeMarkdown(event.userName)} reabriu a mesa.`;
}

function describeEvent(event: SessionEvent): string {
  if (event.type === 'roll') return rollLine(event as RollSessionEvent);
  if (event.type === 'spell.cast') return spellCastLine((event as SpellCastSessionEvent).payload);
  if (event.type === 'campaign.archived' || event.type === 'campaign.unarchived') {
    return archiveLine(event as CampaignArchiveSessionEvent);
  }
  if (event.type.startsWith('combat.')) return combatLine(event as CombatSessionEvent);
  return `Evento registrado: ${escapeMarkdown(event.type)}.`;
}

function visibleForSummary(event: SessionEvent): boolean {
  if (event.secret) return false;
  if (event.type === 'roll' && (event.payload as RollPayload).redacted) return false;
  return true;
}

/**
 * Deterministic markdown draft of a session, built from events already
 * projected for a player. The text respects the world entry body limit and
 * says when events were left out by the count or the text limit.
 */
export function buildSessionSummary({ events, from, to, timezone, totalEvents }: {
  events: readonly SessionEvent[];
  from: string;
  to: string;
  timezone: string;
  /** Visible events in the period when the caller stopped reading the feed early. */
  totalEvents?: number;
}): SessionSummaryDraft {
  const visible = events.filter(visibleForSummary);
  const totalVisible = Math.max(totalEvents ?? visible.length, visible.length);
  const localDate = localDateInTimeZone(from, timezone);
  const [year, month, day] = localDate.split('-');
  const displayDate = `${day}/${month}/${year}`;
  const fromTime = formatTimeInTimeZone(from, timezone);
  const toTime = formatTimeInTimeZone(to, timezone);
  const toDate = localDateInTimeZone(to, timezone);
  const intro = toDate === localDate
    ? `Sessão de ${displayDate}, das ${fromTime} às ${toTime} (fuso ${timezone}).`
    : `Sessão de ${formatDateTimeInTimeZone(from, timezone)} a ${formatDateTimeInTimeZone(to, timezone)} (fuso ${timezone}).`;

  const capped = visible.slice(0, SESSION_SUMMARY_LIMITS.maxEvents);
  const droppedByLimit = totalVisible - capped.length;
  const lines = capped.map((event) => {
    const description = describeEvent(event);
    return `- ${formatTimeInTimeZone(event.createdAt, timezone)} — ${description.endsWith('.') ? description : `${description}.`}`;
  });

  const compose = (count: number, droppedByText: number) => {
    const notices: string[] = [];
    if (droppedByLimit > 0) {
      notices.push(`> **Corte:** ${droppedByLimit} ${droppedByLimit === 1 ? 'evento não coube' : 'eventos não couberam'} no limite de ${SESSION_SUMMARY_LIMITS.maxEvents} eventos.`);
    }
    if (droppedByText > 0) {
      notices.push(`> **Corte:** ${droppedByText} ${droppedByText === 1 ? 'evento não coube' : 'eventos não couberam'} no limite de ${SESSION_SUMMARY_LIMITS.maxText.toLocaleString('pt-BR')} caracteres.`);
    }
    const parts = [intro, ...(notices.length > 0 ? [notices.join('\n')] : [])];
    if (totalVisible === 0) parts.push('Nenhum evento visível aconteceu no período.');
    else if (count > 0) parts.push(lines.slice(0, count).join('\n'));
    return parts.join('\n\n');
  };

  let included = lines.length;
  let droppedByText = 0;
  let body = compose(included, droppedByText);
  while (included > 0 && body.length > SESSION_SUMMARY_LIMITS.maxText) {
    included -= 1;
    droppedByText = capped.length - included;
    body = compose(included, droppedByText);
  }
  if (included === 0 && capped.length > 0 && droppedByText === 0) {
    droppedByText = capped.length;
    body = compose(0, droppedByText);
  }

  return {
    title: `Resumo da sessão — ${displayDate}`,
    sessionDate: localDate,
    body,
    totalEvents: totalVisible,
    includedEvents: included,
    truncated: droppedByLimit + droppedByText > 0,
    droppedByLimit,
    droppedByText,
  };
}
