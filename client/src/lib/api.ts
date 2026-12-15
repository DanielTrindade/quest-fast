import type {
  CastSpellRequest,
  CastSpellResponse,
  AssetUploadResponse,
  AvatarCrop,
  CampaignArchiveResponse,
  CampaignDetail,
  CampaignJoin,
  CampaignsResponse,
  CharacterInput,
  CharacterListResponse,
  MyCharacterListResponse,
  CharacterResponse,
  CharacterStateInput,
  CombatantInput,
  CombatantPatch,
  TokenJoinInput,
  ConcentrationRequest,
  ConcentrationSaveRequest,
  AttackRequest,
  ApplyDamageRequest,
  ConditionRequest,
  EffectRequest,
  DeathSaveRequest,
  CreatedCampaign,
  InvitePreview,
  EncounterListResponse,
  EncounterResponse,
  ChatMessageResponse,
  ChatPageResponse,
  ChatSendRequest,
  FeedResponse,
  FreeRollRequest,
  HpRequest,
  InitiativeRequest,
  DamageRollRequest,
  LinkedRollRequest,
  InventoryCoinsInput,
  InventoryItemInput,
  InventoryItemPatch,
  InventoryItemResponse,
  InventoryResponse,
  InventoryTransferInput,
  MeResponse,
  RewardDistributionRequest,
  RewardDistributionResponse,
  OnboardingPatch,
  OnboardingResponse,
  MembersResponse,
  BansResponse,
  RollResponse,
  StatblockInput,
  WorldEntryInput,
  WorldEntryPatch,
  WorldEntryResponse,
  WorldListResponse,
  StatblockListResponse,
  StatblockResponse,
  TokenInput,
  TokenPatch,
  TurnEconomyRequest,
  TurnRequest,
  ActiveSceneRequest,
  PlaceEncounterRequest,
  AreaInput,
  AreaPatch,
  FogOperation,
  SceneInput,
  SceneListResponse,
  SceneResponse,
  SceneView,
} from '@quest-fast/shared';

/**
 * API client. The server is the source of truth: there is no role or
 * visibility computation here, only transport and error translation.
 */

export class ApiError extends Error {
  // Field declared and assigned in the body: `erasableSyntaxOnly` forbids
  // parameter properties, which would require a type-driven transform.
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }

  /** Missing or expired session: the app should return to the login screen. */
  get unauthenticated() {
    return this.status === 401;
  }
}

/** The server's `{ error }`, or a fallback for what is not one (a proxy's HTML, a dropped connection). */
function failureMessage(payload: unknown): string {
  // Player-facing text, so it stays in Portuguese.
  return payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
    ? (payload as { error: string }).error
    : 'Não foi possível falar com o servidor.';
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // A FormData body carries its own multipart boundary; forcing the JSON
  // header would break the parser on the server.
  const isFormData = init.body instanceof FormData;
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: { ...(isFormData ? {} : { 'content-type': 'application/json' }), ...(init.headers ?? {}) },
  });

  if (!response.ok) {
    // A server error arrives as { error }. A network failure or a proxy's HTML
    // does not, and must not turn into "undefined" on screen. The fallback is
    // player-facing text, so it stays in Portuguese.
    const payload = await response.json().catch(() => null);
    throw new ApiError(response.status, failureMessage(payload));
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Where a multipart upload is: sending the file, or waiting for the server to process it. */
export type UploadProgress = { phase: 'uploading'; percent: number } | { phase: 'processing' };

/** Thrown when the caller aborted an upload; nothing went wrong to show. */
export class UploadAborted extends Error {}

/**
 * A multipart request with upload progress, which `fetch` does not report.
 * Once the last byte is sent the server still decodes and converts the file,
 * so the progress turns into `processing` until it answers.
 */
function upload<T>(method: 'POST' | 'PUT', path: string, form: FormData, options: {
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
} = {}): Promise<T> {
  const { onProgress, signal } = options;
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadAborted());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open(method, path);
    xhr.responseType = 'text';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.({ phase: 'uploading', percent: Math.min(100, Math.round((event.loaded / event.total) * 100)) });
    };
    xhr.upload.onload = () => onProgress?.({ phase: 'processing' });
    const parse = () => {
      try {
        return JSON.parse(xhr.responseText) as unknown;
      } catch {
        return null;
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(parse() as T);
      else reject(new ApiError(xhr.status, failureMessage(parse())));
    };
    xhr.onerror = () => reject(new ApiError(0, failureMessage(null)));
    xhr.onabort = () => reject(new UploadAborted());
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    onProgress?.({ phase: 'uploading', percent: 0 });
    xhr.send(form);
  });
}

type UploadOptions = Parameters<typeof upload>[3];

export const api = {
  me: () => request<MeResponse>('/api/auth/me'),
  signOut: () => request<void>('/api/auth/logout', { method: 'POST' }),

  campaigns: () => request<CampaignsResponse>('/api/campaigns'),

  createCampaign: (name: string, description: string) =>
    request<CreatedCampaign>('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),

  joinCampaign: (code: string) =>
    request<CampaignJoin>('/api/campaigns/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  campaign: (id: string) => request<CampaignDetail>(`/api/campaigns/${id}`),
  invite: (code: string) => request<InvitePreview>(`/api/invites/${encodeURIComponent(code)}`),

  rotateInvite: (campaignId: string) =>
    request<{ inviteCode: string }>(`/api/campaigns/${campaignId}/invite`, { method: 'POST' }),

  members: (id: string) => request<MembersResponse>(`/api/campaigns/${id}/members`),

  archiveCampaign: (id: string) => request<CampaignArchiveResponse>(`/api/campaigns/${id}/archive`, { method: 'POST' }),
  unarchiveCampaign: (id: string) => request<CampaignArchiveResponse>(`/api/campaigns/${id}/unarchive`, { method: 'POST' }),

  leaveCampaign: (id: string) => request<void>(`/api/campaigns/${id}/members/me`, { method: 'DELETE' }),

  removeMember: (campaignId: string, memberId: string) =>
    request<void>(`/api/campaigns/${campaignId}/members/${memberId}`, { method: 'DELETE' }),

  bans: (campaignId: string) => request<BansResponse>(`/api/campaigns/${campaignId}/bans`),

  unban: (campaignId: string, userId: string) =>
    request<void>(`/api/campaigns/${campaignId}/bans/${userId}`, { method: 'DELETE' }),

  characters: (campaignId: string) => request<CharacterListResponse>(`/api/campaigns/${campaignId}/characters`),
  character: (campaignId: string, characterId: string) =>
    request<CharacterResponse>(`/api/campaigns/${campaignId}/characters/${characterId}`),
  createCharacter: (campaignId: string, input: CharacterInput) =>
    request<CharacterResponse>(`/api/campaigns/${campaignId}/characters`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateCharacter: (campaignId: string, characterId: string, input: CharacterInput) =>
    request<CharacterResponse>(`/api/campaigns/${campaignId}/characters/${characterId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  updateCharacterState: (campaignId: string, characterId: string, state: CharacterStateInput) =>
    request<CharacterResponse>(`/api/campaigns/${campaignId}/characters/${characterId}/state`, {
      method: 'PATCH',
      body: JSON.stringify(state),
    }),
  castSpell: (campaignId: string, characterId: string, body: CastSpellRequest) =>
    request<CastSpellResponse>(`/api/campaigns/${campaignId}/characters/${characterId}/cast`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteCharacter: (campaignId: string, characterId: string) =>
    request<void>(`/api/campaigns/${campaignId}/characters/${characterId}`, { method: 'DELETE' }),
  activateCharacter: (campaignId: string, characterId: string) =>
    request<CharacterResponse>(`/api/campaigns/${campaignId}/characters/${characterId}/activate`, { method: 'POST' }),
  myCharacters: () => request<MyCharacterListResponse>('/api/me/characters'),
  onboarding: () => request<OnboardingResponse>('/api/me/onboarding'),
  updateOnboarding: (patch: OnboardingPatch) =>
    request<OnboardingResponse>('/api/me/onboarding', { method: 'PATCH', body: JSON.stringify(patch) }),

  uploadAsset: (campaignId: string, file: File, crop?: AvatarCrop) => {
    const form = new FormData();
    form.append('file', file);
    if (crop) form.append('crop', JSON.stringify(crop));
    return request<AssetUploadResponse>(`/api/campaigns/${campaignId}/assets`, { method: 'POST', body: form });
  },

  scenes: (campaignId: string) => request<SceneListResponse>(`/api/campaigns/${campaignId}/scenes`),
  scene: (campaignId: string, sceneId: string) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}`),
  /** The scene open for the table, or null when the map is closed (the server answers 204). */
  activeScene: async (campaignId: string): Promise<SceneView | null> => {
    const response = await request<SceneResponse | undefined>(`/api/campaigns/${campaignId}/scenes/active`);
    return response?.scene ?? null;
  },
  createScene: (campaignId: string, name: string, image: File, options?: UploadOptions) => {
    const form = new FormData();
    form.append('name', name);
    form.append('image', image);
    return upload<SceneResponse>('POST', `/api/campaigns/${campaignId}/scenes`, form, options);
  },
  replaceSceneMap: (campaignId: string, sceneId: string, image: File, options?: UploadOptions) => {
    const form = new FormData();
    form.append('image', image);
    return upload<SceneResponse>('PUT', `/api/campaigns/${campaignId}/scenes/${sceneId}/map`, form, options);
  },
  updateScene: (campaignId: string, sceneId: string, input: SceneInput) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  /** Reveals or hides a shape; the server answers with the fog it computed. */
  createArea: (campaignId: string, sceneId: string, input: AreaInput) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/areas`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateArea: (campaignId: string, sceneId: string, areaId: string, patch: AreaPatch) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/areas/${areaId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeArea: (campaignId: string, sceneId: string, areaId: string) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/areas/${areaId}`, { method: 'DELETE' }),
  changeFog: (campaignId: string, sceneId: string, operation: FogOperation) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/fog`, {
      method: 'POST',
      body: JSON.stringify(operation),
    }),
  deleteScene: (campaignId: string, sceneId: string) =>
    request<void>(`/api/campaigns/${campaignId}/scenes/${sceneId}`, { method: 'DELETE' }),
  /** Every token route answers with the whole scene, as the viewer may see it. */
  createToken: (campaignId: string, sceneId: string, input: TokenInput) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/tokens`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  placeEncounter: (campaignId: string, sceneId: string, input: PlaceEncounterRequest) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/tokens/encounter`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  /** The lock to drag a token; 409 names who is moving it. */
  grabToken: (campaignId: string, sceneId: string, tokenId: string) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/tokens/${tokenId}/grab`, { method: 'POST' }),
  updateToken: (campaignId: string, sceneId: string, tokenId: string, patch: TokenPatch) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/tokens/${tokenId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteToken: (campaignId: string, sceneId: string, tokenId: string) =>
    request<SceneResponse>(`/api/campaigns/${campaignId}/scenes/${sceneId}/tokens/${tokenId}`, { method: 'DELETE' }),
  /** Opens a scene for the table, or closes the map; answers with the opened scene, or null. */
  setActiveScene: async (campaignId: string, body: ActiveSceneRequest): Promise<SceneView | null> => {
    const response = await request<SceneResponse | undefined>(`/api/campaigns/${campaignId}/scenes/active`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
    return response?.scene ?? null;
  },

  chat: (campaignId: string, cursor?: string) => {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return request<ChatPageResponse>(`/api/campaigns/${campaignId}/chat${query}`);
  },
  sendChat: (campaignId: string, input: ChatSendRequest) =>
    request<ChatMessageResponse>(`/api/campaigns/${campaignId}/chat`, { method: 'POST', body: JSON.stringify(input) }),
  removeChat: (campaignId: string, messageId: string) =>
    request<void>(`/api/campaigns/${campaignId}/chat/${messageId}`, { method: 'DELETE' }),

  feed: (campaignId: string, cursor?: string) => {
    const query = cursor ? `?before=${encodeURIComponent(cursor)}` : '';
    return request<FeedResponse>(`/api/campaigns/${campaignId}/feed${query}`);
  },

  roll: (campaignId: string, body: FreeRollRequest) =>
    request<RollResponse>(`/api/campaigns/${campaignId}/rolls`, { method: 'POST', body: JSON.stringify(body) }),
  /** The damage of an attack rolled without a target, once, by who attacked. */
  rollDamage: (campaignId: string, eventId: string, body: DamageRollRequest = {}) =>
    request<RollResponse>(`/api/campaigns/${campaignId}/rolls/${eventId}/damage`, { method: 'POST', body: JSON.stringify(body) }),
  characterRoll: (campaignId: string, characterId: string, body: LinkedRollRequest) =>
    request<RollResponse>(`/api/campaigns/${campaignId}/characters/${characterId}/rolls`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  inventory: (campaignId: string) => request<InventoryResponse>(`/api/campaigns/${campaignId}/inventory`),
  createInventoryItem: (campaignId: string, input: InventoryItemInput) =>
    request<InventoryItemResponse>(`/api/campaigns/${campaignId}/inventory/items`, { method: 'POST', body: JSON.stringify(input) }),
  updateInventoryItem: (campaignId: string, itemId: string, patch: InventoryItemPatch) =>
    request<InventoryItemResponse>(`/api/campaigns/${campaignId}/inventory/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteInventoryItem: (campaignId: string, itemId: string) =>
    request<void>(`/api/campaigns/${campaignId}/inventory/items/${itemId}`, { method: 'DELETE' }),
  adjustInventoryCoins: (campaignId: string, input: InventoryCoinsInput) =>
    request<InventoryResponse>(`/api/campaigns/${campaignId}/inventory/coins`, { method: 'POST', body: JSON.stringify(input) }),
  transferInventory: (campaignId: string, input: InventoryTransferInput) =>
    request<InventoryResponse>(`/api/campaigns/${campaignId}/inventory/transfer`, { method: 'POST', body: JSON.stringify(input) }),
  distributeRewards: (campaignId: string, input: RewardDistributionRequest) =>
    request<RewardDistributionResponse>(`/api/campaigns/${campaignId}/rewards`, { method: 'POST', body: JSON.stringify(input) }),

  worldEntries: (campaignId: string) => request<WorldListResponse>(`/api/campaigns/${campaignId}/world`),
  worldEntry: (campaignId: string, entryId: string) =>
    request<WorldEntryResponse>(`/api/campaigns/${campaignId}/world/${entryId}`),
  createWorldEntry: (campaignId: string, input: WorldEntryInput) =>
    request<WorldEntryResponse>(`/api/campaigns/${campaignId}/world`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateWorldEntry: (campaignId: string, entryId: string, input: WorldEntryPatch | WorldEntryInput) =>
    request<WorldEntryResponse>(`/api/campaigns/${campaignId}/world/${entryId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteWorldEntry: (campaignId: string, entryId: string) =>
    request<void>(`/api/campaigns/${campaignId}/world/${entryId}`, { method: 'DELETE' }),

  statblocks: (campaignId: string) => request<StatblockListResponse>(`/api/campaigns/${campaignId}/statblocks`),
  statblock: (campaignId: string, statblockId: string) =>
    request<StatblockResponse>(`/api/campaigns/${campaignId}/statblocks/${statblockId}`),
  createStatblock: (campaignId: string, input: StatblockInput) =>
    request<StatblockResponse>(`/api/campaigns/${campaignId}/statblocks`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateStatblock: (campaignId: string, statblockId: string, input: StatblockInput) =>
    request<StatblockResponse>(`/api/campaigns/${campaignId}/statblocks/${statblockId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteStatblock: (campaignId: string, statblockId: string) =>
    request<void>(`/api/campaigns/${campaignId}/statblocks/${statblockId}`, { method: 'DELETE' }),

  encounters: (campaignId: string) => request<EncounterListResponse>(`/api/campaigns/${campaignId}/encounters`),
  encounter: (campaignId: string, encounterId: string) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}`),
  createEncounter: (campaignId: string, name: string) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters`, { method: 'POST', body: JSON.stringify({ name }) }),
  deleteEncounter: (campaignId: string, encounterId: string) =>
    request<void>(`/api/campaigns/${campaignId}/encounters/${encounterId}`, { method: 'DELETE' }),
  /** Start, end, turn and "roll every monster": one shape for the encounter-wide actions. */
  encounterAction: (
    campaignId: string,
    encounterId: string,
    action: 'start' | 'end' | 'turn' | 'initiative',
    body: TurnRequest | { secret?: boolean } = {},
  ) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/${action}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  setTieOrder: (campaignId: string, encounterId: string, combatantIds: string[]) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/tie-order`, {
      method: 'PUT',
      body: JSON.stringify({ combatantIds }),
    }),
  /** Adds combatants, or puts a free bestiary token in the fight (`TokenJoinInput`). */
  addCombatant: (campaignId: string, encounterId: string, input: CombatantInput | TokenJoinInput) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateCombatant: (campaignId: string, encounterId: string, combatantId: string, patch: CombatantPatch) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${combatantId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  /** Spends, gives back or grants a part of a combatant's turn. */
  combatantEconomy: (campaignId: string, encounterId: string, combatantId: string, body: TurnEconomyRequest) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${combatantId}/economy`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  removeCombatant: (campaignId: string, encounterId: string, combatantId: string) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${combatantId}`, {
      method: 'DELETE',
    }),
  combatantInitiative: (campaignId: string, encounterId: string, combatantId: string, body: InitiativeRequest) =>
    request<EncounterResponse>(
      `/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${combatantId}/initiative`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /**
   * What happens to one combatant during the fight: one shape for every
   * action, by path below the combatant (`hp`, `conditions/prone`…).
   */
  combatantAction: (
    campaignId: string,
    encounterId: string,
    combatantId: string,
    action: string,
    method: 'POST' | 'PUT' | 'DELETE',
    body?: HpRequest | ConditionRequest | ConcentrationRequest | DeathSaveRequest | ConcentrationSaveRequest | AttackRequest | ApplyDamageRequest | EffectRequest,
  ) =>
    request<EncounterResponse>(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${combatantId}/${action}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
};

/** Login leaves the SPA: Discord answers the server, not the client. */
export const LOGIN_PATH = '/api/auth/discord';

export function loginHref(next?: string): string {
  return next ? `${LOGIN_PATH}?next=${encodeURIComponent(next)}` : LOGIN_PATH;
}
