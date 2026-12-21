/** IDs retained only to recover older local recipes after material removal. */
export function isRetiredResearchPaper(value: unknown): boolean {
  return value === 'research_ilford_fb_warmtone' || value === 'research_ilford_art_300';
}
