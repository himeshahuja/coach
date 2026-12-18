export interface Problem {
  id: string;        // 07_some_problem
  num: string;       // 07
  filename: string;  // some_problem.cpp, as on disk in the Coach repo
  name: string;      // short name from the README index
  heading: string;   // first line of the template
  template: string;
  statement: string; // problem.md
}

// What scripts/seal.ts encrypts into public/vault/problems.json.
export interface Bundle {
  problems: Problem[];
  harness: string;
  sealedAt: string;
  locked?: number; // in the open demo: how many problems the passphrase adds
}

export interface Solution {
  n: number;
  at: string;     // YYYY-MM-DD HH:MM
  checks: string; // "N checks passed"
}

export interface Diagnostic {
  line: number;
  col: number;
  severity: 'error' | 'warning';
  message: string;
}

// public/vault/history.json, sealed: every version that passed all its tests.
export interface Saved extends Solution { code: string }
export interface History { v: 1; problems: Record<string, Saved[]> }
export const emptyHistory = (): History => ({ v: 1, problems: {} });
