import { numberValue } from './form-attacks';

export function formExperience(value: string, stored: number | null): number | undefined {
  const parsed = numberValue(value);
  if (stored !== null && parsed === stored) return undefined;
  return parsed;
}
