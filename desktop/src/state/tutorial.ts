import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
export type TutorialPage = 'materials' | 'settings' | 'shortcuts';
export const tutorialStore = createStore<{ open: boolean; page: TutorialPage }>(() => ({ open: false, page: 'materials' }));
export function openTutorial(page: TutorialPage = 'materials') { tutorialStore.setState({ open: true, page }); }
export function closeTutorial() { tutorialStore.setState({ open: false }); }
export function useTutorial<T>(selector: (s: ReturnType<typeof tutorialStore.getState>) => T): T { return useStore(tutorialStore, selector); }
