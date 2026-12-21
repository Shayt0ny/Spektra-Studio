import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { BUILTIN_STYLES, decodeStyle, styleValueSize, type StylePreset } from '@shared/styles';
import { platform } from '../platform';
import { readCombinations } from '@shared/stockCombinations';
import {defaultPhotoStyle} from './newPhotoDefaults';

interface LibraryDocument { version: 1; styles: StylePreset[]; favourites: string[]; newPhotoDefault:StylePreset|null }
interface Storage { load(): Promise<unknown>; save(value: LibraryDocument): Promise<void> }
interface State extends LibraryDocument {
  ready: boolean; busy: boolean; error: string; open: boolean;
  init(): Promise<void>; add(style: StylePreset): Promise<void>; addMany(styles: StylePreset[]): Promise<void>; remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>; favourite(id: string): Promise<void>;
  setNewPhotoDefault(style:StylePreset|null):Promise<void>;
}
export function createStyleLibrary(storage: Storage) {
  let loading: Promise<void> | undefined;
  return createStore<State>((set, get) => {
    const save = async (next: LibraryDocument) => {
      if (!get().ready || get().busy) throw new Error('The style library is busy');
      if (next.styles.length > 64 || styleValueSize(next) > 32 * 1024 * 1024) throw new Error('Style library limit reached (64 styles / 32 MB)');
      set({ busy: true, error: '' });
      try { await storage.save(next); set(next); }
      catch (e) { set({ error: String(e) }); throw e; }
      finally { set({ busy: false }); }
    };
    const document = (): LibraryDocument => ({ version: 1, styles: get().styles, favourites: get().favourites,newPhotoDefault:get().newPhotoDefault });
    return {
      version: 1, styles: [], favourites: [], newPhotoDefault:null, ready: false, busy: false, error: '', open: false,
      async init() {
        if (get().ready) return;
        loading ??= (async () => {
          try {
            const raw = await storage.load();
            if (raw == null) { set({ ready: true }); return; }
            const d = raw as Partial<LibraryDocument>;
            if (d.version !== 1 || !Array.isArray(d.styles) || d.styles.length > 64 || styleValueSize(d) > 32 * 1024 * 1024) throw new Error('Invalid saved style library');
            const styles = d.styles.map(decodeStyle), ids = new Set(styles.map(s => s.id));
            if (ids.size !== styles.length) throw new Error('Duplicate saved style identity');
            BUILTIN_STYLES.forEach(s => ids.add(s.id));
            set({ styles,newPhotoDefault:d.newPhotoDefault==null?null:defaultPhotoStyle(d.newPhotoDefault), favourites: Array.isArray(d.favourites) ? [...new Set(d.favourites.filter(id => typeof id === 'string' && ids.has(id)))].slice(0, 128) : [], ready: true, error: '' });
          } catch (e) { set({ error: String(e) }); }
          finally { loading = undefined; }
        })();
        await loading;
      },
      async add(style) {
        const value = decodeStyle({ ...style, id: `user:${crypto.randomUUID()}` });
        await save({ ...document(), styles: [...get().styles, value] });
      },
      async addMany(styles) {
        const values = styles.map(style => decodeStyle({ ...style, id: `user:${crypto.randomUUID()}` }));
        await save({ ...document(), styles: [...get().styles, ...values] });
      },
      async remove(id) { await save({ ...document(), styles: get().styles.filter(s => s.id !== id), favourites: get().favourites.filter(x => x !== id) }); },
      async rename(id, name) { await save({ ...document(), styles: get().styles.map(s => s.id === id ? decodeStyle({ ...s, name }) : s) }); },
      async favourite(id) { await save({ ...document(), favourites: get().favourites.includes(id) ? get().favourites.filter(x => x !== id) : [...get().favourites, id] }); },
      async setNewPhotoDefault(style){await save({...document(),newPhotoDefault:style?defaultPhotoStyle(style):null});},
    };
  });
}
export const styleLibrary = createStyleLibrary({ load: async () => {
  const saved = await platform().storeRead('Styles', 'library.json');
  if (saved != null) return saved;
  const combinations = readCombinations(await platform().storeRead('StockCombinations', 'saved'));
  return { version: 1, favourites: [], styles: combinations.map(c => decodeStyle({ format: 'spektra-style', version: 1, id: `user:combination:${c.id}`, name: c.name,
    groups: ['materials'], settings: { params: { filmStock: c.filmStock, printStock: c.printStock, scanFilm: c.output === 'scan', digitalIntermediate: c.output === 'di' } } })) };
}, save: value => platform().storeWrite('Styles', 'library.json', value) });
export const useStyleLibrary = <T,>(selector: (s: State) => T) => useStore(styleLibrary, selector);
export function openStyleLibrary() { styleLibrary.setState({ open: true }); void styleLibrary.getState().init(); }
export function closeStyleLibrary() { styleLibrary.setState({ open: false }); }
/** Freeze once for a batch or review surface; a failed load never uses stale defaults. */
export async function snapshotNewPhotoDefault():Promise<StylePreset|null>{
  if(!styleLibrary.getState().ready)await styleLibrary.getState().init();
  const state=styleLibrary.getState();return state.ready&&state.newPhotoDefault?structuredClone(state.newPhotoDefault):null;
}
