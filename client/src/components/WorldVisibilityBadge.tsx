import { EyeSlash, Globe, UsersThree } from '@phosphor-icons/react';
import type { WorldVisibility } from '@quest-fast/shared';
import { VISIBILITY_LABELS } from '../lib/world-labels';
import { Badge } from './ui/badge';

/**
 * Who reads an entry. The master sees the visibility as chosen; a player only
 * ever gets public entries and those revealed to them, and the badge says so
 * for the latter, never who else sees it.
 */
export function WorldVisibilityBadge({ visibility, master }: { visibility: WorldVisibility; master: boolean }) {
  if (!master) {
    if (visibility !== 'some') return null;
    return <Badge variant="accent"><UsersThree aria-hidden="true" />Revelada a você</Badge>;
  }
  const Icon = visibility === 'public' ? Globe : visibility === 'private' ? EyeSlash : UsersThree;
  return (
    <Badge variant={visibility === 'public' ? 'secondary' : 'accent'}>
      <Icon aria-hidden="true" />{VISIBILITY_LABELS[visibility]}
    </Badge>
  );
}
