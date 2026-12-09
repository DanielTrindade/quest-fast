import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { abilityModifier, applyFog, defaultAttackCost, generateInviteCode, saveModifiers, storedAttack, type AbilityScores, type SaveBonuses, type Attack, type StoredAttack } from '@quest-fast/shared';
import {
  assets,
  campaignMembers,
  campaigns,
  characters,
  combatants,
  createDb,
  encounters,
  scenes,
  sessionEvents,
  sessions,
  statblocks,
  tokens,
  users,
  worldEntries,
  worldEntryViewers,
} from './index.ts';

/**
 * Sample campaign for development and visual review. It also creates a fixed
 * session, so the interface can be opened without going through Discord.
 * Must not be run in production.
 *
 *   npm run db:seed
 *
 * The session printed at the end works as the `qf_session` cookie.
 */

const db = createDb();

const seedUsers = [
  { discordId: 'seed-master', name: 'Lia Martins', avatarUrl: null },
  { discordId: 'seed-rafael', name: 'Rafael Costa', avatarUrl: null },
  { discordId: 'seed-ana', name: 'Ana Beatriz', avatarUrl: null },
  { discordId: 'seed-pedro', name: 'Pedro Alves', avatarUrl: null },
];

/** Upserts by the unique discordId and returns the stored row, so reruns of
 * the seed reuse existing ids instead of referencing fresh UUIDs. */
function ensureUser(profile: (typeof seedUsers)[number]) {
  db.insert(users)
    .values({ id: randomUUID(), ...profile })
    .onConflictDoNothing()
    .run();
  return db.select().from(users).where(eq(users.discordId, profile.discordId)).get()!;
}

const master = ensureUser(seedUsers[0]);
const players = seedUsers.slice(1).map(ensureUser);

// Sample content stays in Portuguese: it is what the table reads.
const campaign = {
  id: randomUUID(),
  name: 'Ecos de Phandalin',
  description: 'A próxima aventura começa com a mesa reunida.',
  inviteCode: generateInviteCode(),
};
db.insert(campaigns).values(campaign).run();

db.insert(campaignMembers)
  .values({ id: randomUUID(), campaignId: campaign.id, userId: master.id, role: 'master' })
  .run();
for (const player of players) {
  db.insert(campaignMembers)
    .values({ id: randomUUID(), campaignId: campaign.id, userId: player.id, role: 'player' })
    .run();
}

// A couple of sheets and a feed warm enough to review the phase-1 interface.
// The campaign is fresh on every run, so there is nothing to deduplicate.
const baseSheet: Omit<import('@quest-fast/shared').CharacterInput, 'name' | 'race' | 'class' | 'ownerId'> = {
  level: 3,
  abilityScores: { strength: 10, dexterity: 18, constitution: 14, intelligence: 12, wisdom: 8, charisma: 13 },
  hp: 24,
  ac: 15,
  skills: ['acrobatics', 'stealth', 'perception'],
  saves: ['dexterity', 'intelligence'],
  attacks: [{ name: 'Adaga', bonus: 7, damage: '1d4+4', range: '6/18 m' }],
  features: ['Ataque furtivo 2d6'],
  description: '',
  avatarAssetId: null,
  // Official D&D 2024 sheet fields.
  subclass: 'Ladra',
  background: 'Criminosa',
  alignment: 'Caótica e Boa',
  experience: 900,
  speed: 9,
  hitDie: 8,
  expertise: ['stealth'],
  armorTraining: ['light'],
  weaponProficiencies: 'Armas Simples e Marciais com Acuidade ou Leve',
  toolProficiencies: 'Ferramentas de ladrão',
  speciesTraits: ['Visão no Escuro', 'Ancestralidade Feérica'],
  feats: ['Alerta'],
  languages: 'Comum, Élfico e Gíria de Ladrão',
  equipment: 'Armadura de couro\nDuas adagas\nFerramentas de ladrão',
  coins: { cp: 0, sp: 15, ep: 0, gp: 40, pp: 0 },
};
const charactersSeed: Array<
  Omit<import('@quest-fast/shared').CharacterInput, 'name' | 'race' | 'class'> & {
    name: string;
    race: string;
    class: string;
    ownerId: string;
  }
> = [
  {
    ...baseSheet,
    name: 'Elara Sombravil',
    race: 'Meio-elfa',
    class: 'Ladina',
    ownerId: players[1].id,
    attacks: [
      { name: 'Adaga', bonus: 7, damage: '1d4+4', damageType: 'Perfurante', range: '6/18 m' },
      { kind: 'save', name: 'Frasco de ácido', dc: 13, saveAbility: 'dexterity', damage: '2d6', damageType: 'Ácido', notes: 'Arremesso', range: '6 m' },
    ],
  },
  {
    ...baseSheet,
    name: 'Bram Linha Longa',
    race: 'Anão',
    class: 'Guerreiro',
    ownerId: master.id,
    level: 4,
    hp: 38,
    ac: 18,
    abilityScores: { strength: 17, dexterity: 12, constitution: 16, intelligence: 10, wisdom: 12, charisma: 9 },
    skills: ['athletics', 'perception'],
    saves: ['strength', 'constitution'],
    attacks: [{ name: 'Machado de batalha', bonus: 6, damage: '1d10+3', damageType: 'Cortante', notes: 'Versátil (1d10)', range: '1,5 m' }],
    subclass: 'Campeão',
    background: 'Soldado',
    alignment: 'Leal e Neutro',
    experience: 2700,
    shield: true,
    speed: 7.5,
    hitDie: 10,
    expertise: [],
    armorTraining: ['light', 'medium', 'heavy', 'shields'],
    weaponProficiencies: 'Armas Simples e Marciais',
    toolProficiencies: 'Ferramentas de ferreiro',
    speciesTraits: ['Visão no Escuro', 'Resiliência Anã'],
    feats: ['Atacante Selvagem'],
    languages: 'Comum e Anão',
    equipment: 'Cota de malha\nEscudo\nMachado de batalha',
    coins: { cp: 30, sp: 0, ep: 0, gp: 12, pp: 0 },
  },
];
const characterIds = new Map<string, string>();
for (const sheet of charactersSeed) {
  const id = randomUUID();
  characterIds.set(sheet.name, id);
  db.insert(characters)
    .values({
      id,
      campaignId: campaign.id,
      ownerId: sheet.ownerId,
      name: sheet.name,
      race: sheet.race,
      class: sheet.class,
      level: sheet.level,
      abilityScores: sheet.abilityScores,
      hp: sheet.hp,
      // A new sheet starts rested, as the API creates it. Each owner has one
      // sheet here, so each is the one they bring to the table.
      hpCurrent: sheet.hp,
      active: true,
      ac: sheet.ac,
      skills: sheet.skills,
      saves: sheet.saves,
      // Stored as the API stores them: every field filled.
      attacks: sheet.attacks.map((attack): Attack => {
        const details = {
          name: attack.name,
          damage: attack.damage,
          damageType: attack.damageType ?? '',
          notes: attack.notes ?? '',
          range: attack.range ?? '',
          cost: attack.cost ?? defaultAttackCost(attack.kind === 'save' ? 'save' : 'attack'),
        };
        return attack.kind === 'save'
          ? { ...details, kind: 'save', dc: attack.dc, saveAbility: attack.saveAbility!, onSave: attack.onSave ?? 'half' }
          : { ...details, kind: 'attack', bonus: attack.bonus };
      }),
      features: sheet.features,
      description: sheet.description,
      avatarAssetId: sheet.avatarAssetId,
      subclass: sheet.subclass ?? '',
      background: sheet.background ?? '',
      alignment: sheet.alignment ?? '',
      experience: sheet.experience ?? 0,
      shield: sheet.shield ?? false,
      speed: sheet.speed ?? 9,
      hitDie: sheet.hitDie ?? 8,
      expertise: sheet.expertise ?? [],
      armorTraining: sheet.armorTraining ?? [],
      weaponProficiencies: sheet.weaponProficiencies ?? '',
      toolProficiencies: sheet.toolProficiencies ?? '',
      speciesTraits: sheet.speciesTraits ?? [],
      feats: sheet.feats ?? [],
      languages: sheet.languages ?? '',
      equipment: sheet.equipment ?? '',
      coins: sheet.coins ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    })
    .run();
}

// The bestiary and an encounter ready to start: the master opens it, rolls
// the monsters' initiative and runs the fight, as `verify:group` does.
type SeedStatblock = {
  name: string;
  size: 'small' | 'medium';
  creatureType: string;
  challengeRating: string;
  ac: number;
  hpAverage: number;
  hpFormula: string;
  speed: string;
  abilityScores: AbilityScores;
  /** Without a cost, the default of the kind. */
  attacks: StoredAttack[];
  saveBonuses?: SaveBonuses;
  traits?: string;
};
const bestiary: SeedStatblock[] = [
  {
    name: 'Goblin',
    size: 'small',
    creatureType: 'Feérico (goblinoide)',
    challengeRating: '1/4',
    ac: 15,
    hpAverage: 7,
    hpFormula: '2d6',
    speed: '9 m',
    abilityScores: { strength: 8, dexterity: 15, constitution: 10, intelligence: 10, wisdom: 8, charisma: 8 },
    attacks: [
      { kind: 'attack', name: 'Cimitarra', bonus: 4, damage: '1d6+2', damageType: 'Cortante', notes: '', range: '1,5 m' },
      { kind: 'attack', name: 'Arco curto', bonus: 4, damage: '1d6+2', damageType: 'Perfurante', notes: '', range: '24/96 m' },
    ],
    traits: 'Fuga ágil: Desengajar ou Esconder como ação bônus.',
  },
  {
    name: 'Lobo',
    size: 'medium',
    creatureType: 'Fera',
    challengeRating: '1/4',
    ac: 12,
    hpAverage: 11,
    hpFormula: '2d8+2',
    speed: '12 m',
    abilityScores: { strength: 14, dexterity: 15, constitution: 12, intelligence: 3, wisdom: 12, charisma: 6 },
    attacks: [{ kind: 'attack', name: 'Mordida', bonus: 4, damage: '1d6+2', damageType: 'Perfurante', notes: 'Alvo Grande ou menor: Caído', range: '1,5 m' }],
    traits: 'Táticas de matilha: vantagem se um aliado estiver a 1,5 m do alvo.',
  },
  {
    name: 'Goblin xamã',
    size: 'small',
    creatureType: 'Feérico (goblinoide)',
    challengeRating: '1',
    ac: 12,
    hpAverage: 13,
    hpFormula: '3d6+3',
    speed: '9 m',
    abilityScores: { strength: 8, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 15, charisma: 12 },
    attacks: [
      { kind: 'attack', name: 'Bordão', bonus: 1, damage: '1d6-1', damageType: 'Concussão', notes: '', range: '1,5 m' },
      { kind: 'save', name: 'Chama sagrada', dc: 12, saveAbility: 'dexterity', damage: '1d8', damageType: 'Radiante', notes: '', range: '18 m' },
    ],
  },
];
const statblockIds = new Map<string, string>();
for (const statblock of bestiary) {
  const id = randomUUID();
  statblockIds.set(statblock.name, id);
  db.insert(statblocks).values({ id, campaignId: campaign.id, ...statblock, attacks: statblock.attacks.map(storedAttack) }).run();
}

const encounterId = randomUUID();
db.insert(encounters).values({ id: encounterId, campaignId: campaign.id, name: 'Emboscada na estrada' }).run();
const combatantIds = new Map<string, string>();
for (const sheet of charactersSeed) {
  db.insert(combatants)
    .values({
      id: randomUUID(),
      encounterId,
      source: 'character',
      characterId: characterIds.get(sheet.name)!,
      name: sheet.name,
      size: 'medium',
      dexModifier: abilityModifier(sheet.abilityScores.dexterity) ?? 0,
    })
    .run();
}
// Copies as the server makes them: numbered, average hit points.
const bestiaryByName = new Map(bestiary.map((entry) => [entry.name, entry]));
for (const [creature, names] of [['Goblin', ['Goblin 1', 'Goblin 2']], ['Lobo', ['Lobo']]] as const) {
  const statblock = bestiaryByName.get(creature)!;
  for (const name of names) {
    const id = randomUUID();
    combatantIds.set(name, id);
    db.insert(combatants)
      .values({
        id,
        encounterId,
        source: 'statblock',
        statblockId: statblockIds.get(creature)!,
        name,
        size: statblock.size,
        ac: statblock.ac,
        hpMax: statblock.hpAverage,
        hpCurrent: statblock.hpAverage,
        hpTemp: 0,
        conditions: [],
        concentrating: false,
        dexModifier: abilityModifier(statblock.abilityScores.dexterity) ?? 0,
        constitutionModifier: abilityModifier(statblock.abilityScores.constitution) ?? 0,
        saveModifiers: saveModifiers(statblock.abilityScores, statblock.saveBonuses ?? {}),
        attacks: statblock.attacks.map(storedAttack),
      })
      .run();
  }
}

// The map of the ambush, open to the table: the party and the foes on the
// road, a crate by the overturned cart, and the wolf among the trees, under the fog. The
// image is the server's own copy of a map (a JPEG `normaliseMap` made), so
// the seed copies it as an upload would land on disk; it needs no `sharp`.
// With ASSET_STORAGE=r2 (the server's switch, whatever R2_* holds) the file
// would not be where the server reads it from.
const SEED_MAP = { file: join(import.meta.dirname, 'seed-assets', 'estrada-da-emboscada.jpg'), width: 1500, height: 1000 };
const CELL = SEED_MAP.width / 30;
let sceneName: string | null = null;
if (process.env.ASSET_STORAGE?.trim() === 'r2') {
  console.warn('ASSET_STORAGE=r2: o seed não cria a cena, porque grava o mapa no disco local.');
} else {
  const path = `campaigns/${campaign.id}/${randomUUID()}.jpg`;
  const target = join(resolve(process.env.UPLOADS_DIR?.trim() || 'uploads'), path);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(SEED_MAP.file, target);
  const mapAssetId = randomUUID();
  db.insert(assets)
    .values({ id: mapAssetId, campaignId: campaign.id, uploadedById: master.id, path, mimeType: 'image/jpeg', size: statSync(target).size })
    .run();

  // The fields and the road are revealed; the woods to the east stay hidden.
  const fog = applyFog([], { mode: 'reveal', shape: { kind: 'rect', x: 0, y: 0, width: 20 * CELL, height: SEED_MAP.height } }, SEED_MAP.width, SEED_MAP.height);
  if ('error' in fog) throw new Error(fog.error);
  const sceneId = randomUUID();
  sceneName = 'Estrada da emboscada';
  db.insert(scenes)
    .values({
      id: sceneId,
      campaignId: campaign.id,
      name: sceneName,
      mapAssetId,
      mapWidth: SEED_MAP.width,
      mapHeight: SEED_MAP.height,
      gridCellSize: CELL,
      fogEnabled: true,
      fogRevealed: fog.revealed,
    })
    .run();
  const at = (column: number, row: number) => ({ x: (column + 0.5) * CELL, y: (row + 0.5) * CELL });
  const placed = [
    { kind: 'character' as const, characterId: characterIds.get('Elara Sombravil')!, ...at(4, 11) },
    { kind: 'character' as const, characterId: characterIds.get('Bram Linha Longa')!, ...at(5, 10) },
    { kind: 'combatant' as const, combatantId: combatantIds.get('Goblin 1')!, ...at(15, 10) },
    { kind: 'combatant' as const, combatantId: combatantIds.get('Goblin 2')!, ...at(16, 12) },
    { kind: 'combatant' as const, combatantId: combatantIds.get('Lobo')!, ...at(24, 6) },
    { kind: 'free' as const, label: 'Caixote de suprimentos', size: 'medium' as const, ...at(12, 7) },
  ];
  for (const token of placed) db.insert(tokens).values({ id: randomUUID(), sceneId, ...token }).run();
  db.update(campaigns).set({ activeSceneId: sceneId }).where(eq(campaigns.id, campaign.id)).run();
}

// The feed with a visible history: a public roll and a secret one (the seed
// opens the interface as master, who may see it).
db.insert(sessionEvents)
  .values({
    id: randomUUID(),
    campaignId: campaign.id,
    userId: master.id,
    type: 'roll',
    secret: false,
    payload: {
      kind: 'roll',
      expression: '1d20+5',
      dice: [{ value: 14, sides: 20 }],
      modifier: 5,
      total: 19,
      mode: 'normal',
    },
  })
  .run();
db.insert(sessionEvents)
  .values({
    id: randomUUID(),
    campaignId: campaign.id,
    userId: players[1].id,
    type: 'roll',
    secret: false,
    payload: {
      kind: 'roll',
      expression: '2d6+3',
      dice: [
        { value: 5, sides: 6 },
        { value: 2, sides: 6 },
      ],
      modifier: 3,
      total: 10,
      mode: 'normal',
    },
  })
  .run();

// The world (phase 3): an NPC with the master's notes, a quest, a handout
// revealed to one player, a private place and a journal.
const worldAt = new Date();
const world = [
  {
    type: 'npc' as const,
    title: 'Sildar Hallwinter',
    body: 'Guerreiro veterano da **Aliança dos Lordes**. Viajava com Gundren quando os goblins os emboscaram.\n\n- Quer encontrar Iarno Albrek\n- Paga bem por notícias da Mina Perdida',
    gmNotes: 'Sabe que Iarno virou o **Cajado de Vidro**, mas não acredita nisso.',
    visibility: 'public' as const,
  },
  {
    type: 'quest' as const,
    title: 'Resgatar Gundren Rockseeker',
    body: 'Gundren foi levado pelos goblins do Clã Cragmaw. A trilha segue para o norte da estrada de Triboar.',
    gmNotes: 'Ele está no Castelo Cragmaw, não no esconderijo.',
    visibility: 'public' as const,
    questStatus: 'active' as const,
  },
  {
    type: 'location' as const,
    title: 'Carta de Gundren',
    body: '> A entrada da mina fica atrás da cachoeira. Não confie no capataz.\n\n— Gundren',
    gmNotes: '',
    visibility: 'some' as const,
    viewerIds: [players[0].id],
  },
  {
    type: 'location' as const,
    title: 'Esconderijo dos Marcas Rubras',
    body: 'Sob a mansão Tresendar, em ruínas.',
    gmNotes: 'Doze bandidos, um nothic na cripta.',
    visibility: 'private' as const,
  },
  {
    type: 'journal' as const,
    title: 'Sessão 1: emboscada na estrada',
    body: 'O grupo caiu numa emboscada goblin a meio dia de Phandalin e seguiu a trilha até a caverna.',
    gmNotes: '',
    visibility: 'public' as const,
    sessionDate: '2026-11-13',
  },
];
for (const { viewerIds = [], ...entry } of world) {
  const id = randomUUID();
  db.insert(worldEntries).values({ id, campaignId: campaign.id, createdAt: worldAt, updatedAt: worldAt, ...entry }).run();
  for (const userId of viewerIds) db.insert(worldEntryViewers).values({ entryId: id, userId }).run();
}

// A second campaign the master archived (#197): it shows in the collapsed
// "Arquivadas" section and opens read-only, with a player in it.
const archived = {
  id: randomUUID(),
  name: 'Mesa criada por engano',
  description: 'Arquivada: só leitura até o mestre reabrir.',
  inviteCode: generateInviteCode(),
  archivedAt: new Date(),
};
db.insert(campaigns).values(archived).run();
db.insert(campaignMembers)
  .values({ id: randomUUID(), campaignId: archived.id, userId: master.id, role: 'master' })
  .run();
db.insert(campaignMembers)
  .values({ id: randomUUID(), campaignId: archived.id, userId: players[0].id, role: 'player' })
  .run();

const session = randomUUID();
db.insert(sessions)
  .values({
    id: session,
    userId: master.id,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  })
  .run();

console.log(`Campaign "${campaign.name}" created with invite code ${campaign.inviteCode}.`);
console.log(`Encounter "Emboscada na estrada" ready to start, with ${bestiary.length} creatures in the bestiary.`);
if (sceneName) console.log(`Scene "${sceneName}" open to the table, with the wolf under the fog.`);
console.log(`World with ${world.length} entries: an NPC, a quest, a handout for ${players[0].name}, a private place and a journal.`);
console.log(`Campaign "${archived.name}" archived, with ${players[0].name} in it.`);
console.log(`Master session (qf_session cookie): ${session}`);
