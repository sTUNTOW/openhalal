export type Verdict = 'halal_certified' | 'no_forbidden' | 'doubtful' | 'haram' | 'unknown';

export interface Reason {
  level: 'haram' | 'doubtful';
  /** The words found in the ingredient list. */
  found: string;
  /** Rule id in rules.json. */
  rule: string;
  explanation: { en: string; fr: string; [lang: string]: string };
}

export interface Result {
  verdict: Verdict;
  certified: boolean;
  reasons: Reason[];
}

export interface CheckOptions {
  /** Open Food Facts label tags, e.g. ["en:halal"]. */
  labels?: string[];
  /** Additive tags, e.g. ["en:e471"]. */
  additives?: string[];
  /** Open Food Facts normalized ingredient tags, e.g. ["en:pork-gelatin"]. */
  tags?: string[];
}

export function check(ingredients?: string, options?: CheckOptions): Result;
export function normalize(text: string): string;
export const VERDICTS: Verdict[];
export const RULES: unknown;
