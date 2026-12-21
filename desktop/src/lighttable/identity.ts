import type { FileEntry } from '../platform';
export const reviewKey = (file: FileEntry) => JSON.stringify([file.path, file.size, file.mtime_ms]);
export type Decision = 'keep' | 'reject' | 'unmarked';
export function photoDecision(value: unknown): Decision {
  return value === 'keep' || value === 'reject' ? value : 'unmarked';
}
