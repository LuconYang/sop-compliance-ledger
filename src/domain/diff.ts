import { DriftDiffReport } from './types';

const MAX_LINES_TO_DIFF = 160;
const MAX_REPORTED_CHANGES = 25;

export function normalizeTextToClauses(plainText: string): string[] {
  return plainText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .slice(0, MAX_LINES_TO_DIFF);
}

/**
 * Deterministic clause/line-level LCS diff between an attested SOP baseline
 * and a newly edited Confluence page version. Zero external dependencies.
 */
export function computeClauseDriftDiff(params: {
  baselineVersion: number;
  currentVersion: number;
  baselineText: string;
  currentText: string;
}): DriftDiffReport {
  const a = normalizeTextToClauses(params.baselineText);
  const b = normalizeTextToClauses(params.currentText);

  const m = a.length;
  const n = b.length;

  // DP table for Longest Common Subsequence
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const removedLines: string[] = [];
  const addedLines: string[] = [];
  let unchangedCount = 0;

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      unchangedCount += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      removedLines.push(a[i]);
      i += 1;
    } else {
      addedLines.push(b[j]);
      j += 1;
    }
  }

  while (i < m) {
    removedLines.push(a[i]);
    i += 1;
  }
  while (j < n) {
    addedLines.push(b[j]);
    j += 1;
  }

  const boundedAdded = addedLines.slice(0, MAX_REPORTED_CHANGES);
  const boundedRemoved = removedLines.slice(0, MAX_REPORTED_CHANGES);

  const summary =
    boundedAdded.length === 0 && boundedRemoved.length === 0
      ? `No textual clause delta between v${params.baselineVersion} and v${params.currentVersion} (formatting or metadata update).`
      : `+${addedLines.length} added, -${removedLines.length} removed clause(s) since attested v${params.baselineVersion}.`;

  return {
    baselineVersion: params.baselineVersion,
    currentVersion: params.currentVersion,
    addedLines: boundedAdded,
    removedLines: boundedRemoved,
    unchangedCount,
    summary,
  };
}

const CONTROLLED_SOP_PATTERN =
  /^(sop|gxp|pol|policy|ctrl|qms)[-\s:_]/i;

export function isControlledSopTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed) return false;
  if (CONTROLLED_SOP_PATTERN.test(trimmed)) return true;
  if (/\bsop\b/i.test(trimmed) && !/^template\s*-/i.test(trimmed)) return true;
  return false;
}
