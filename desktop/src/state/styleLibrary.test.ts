import { describe, expect, it, vi } from 'vitest';
import { createStyleLibrary } from './styleLibrary';
import { captureStyle } from '@shared/styles';
import { newSidecar } from '@shared/sidecar';
describe('style library persistence', () => {
  it('isolates storage, persists favourites and rename, and retains data on a failed write', async () => {
    let document: unknown = null;
    const storage = { load: async () => document, save: vi.fn(async value => { document = structuredClone(value); }) };
    const store = createStyleLibrary(storage); await store.getState().init();
    await store.getState().add(captureStyle(newSidecar(), 'Portrait'));
    const id = store.getState().styles[0]!.id;
    await store.getState().favourite(id); await store.getState().rename(id, 'Portrait B');
    const reopened = createStyleLibrary(storage); await reopened.getState().init();
    expect(reopened.getState().favourites).toEqual([id]); expect(reopened.getState().styles[0]!.name).toBe('Portrait B');
    storage.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(store.getState().remove(id)).rejects.toThrow('disk full');
    expect(store.getState().styles).toHaveLength(1);
  });
  it('refuses malformed libraries instead of replacing them with an empty saved library', async () => {
    const storage = { load: async () => ({ version: 8, styles: [] }), save: vi.fn() };
    const store = createStyleLibrary(storage); await store.getState().init();
    expect(store.getState().ready).toBe(false); expect(store.getState().error).toContain('Invalid');
    await expect(store.getState().add(captureStyle(newSidecar(), 'Test'))).rejects.toThrow();
    expect(storage.save).not.toHaveBeenCalled();
  });
});
