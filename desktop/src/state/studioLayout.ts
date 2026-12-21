// Temporary viewing choices. Never change the saved rail widths, collapse
// preferences, photograph or edit history when switching workspaces.
import { create } from 'zustand';

export type ShelfPage = 'film' | 'paper' | 'styles' | 'favorites' | 'photos';
type Drawer = 'inspector' | 'history' | 'instant' | null;
export const useStudioLayout = create<{
  immersive: boolean;
  page: ShelfPage;
  drawer: Drawer;
}>(() => ({ immersive: false, page: 'film', drawer: null }));

export function toggleImmersive() {
  useStudioLayout.setState(s => ({ immersive: !s.immersive, drawer: null }));
}
export function toggleDrawer(drawer: NonNullable<Drawer>) {
  useStudioLayout.setState(s => ({ drawer: s.drawer === drawer ? null : drawer }));
}
export function closeStudioLayer() {
  const { immersive, drawer } = useStudioLayout.getState();
  if (!immersive) return false;
  if (drawer) useStudioLayout.setState({ drawer: null });
  else toggleImmersive();
  return true;
}
