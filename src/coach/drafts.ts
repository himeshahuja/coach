// What's in the editor is kept in this browser as you type. A draft remembers
// the repo's version it started from, so when another device pushes a newer
// solution, a draft you never touched gives way to it.
import type { Problem } from './types';

interface Draft { code: string; base: string | null }
const key = (id: string) => `coach.draft.${id}`;

function read(id: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(key(id)) || 'null'); } catch { return null; }
}

export function initialCode(p: Problem, remote: string | null): string {
  const d = read(p.id);
  if (!d) return remote ?? p.template;
  if (remote != null && d.code === d.base && remote !== d.base) return remote;
  return d.code;
}

export function saveDraft(id: string, code: string, base: string | null) {
  localStorage.setItem(key(id), JSON.stringify({ code, base }));
}

// After a push the repo holds exactly this code, so the draft is clean again.
export function settleDraft(id: string, code: string) {
  localStorage.setItem(key(id), JSON.stringify({ code, base: code }));
}

export const getSelected = () => localStorage.getItem('coach.selected');
export const setSelected = (id: string) => localStorage.setItem('coach.selected', id);
