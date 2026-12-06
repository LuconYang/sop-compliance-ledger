import { kvs } from '@forge/kvs';
import {
  ComplianceState,
  IndustryProfileId,
  LedgerEntry,
  LinkedCapaRecord,
  SodStatus,
  SpaceCompliancePolicy,
} from '../domain/types';

export interface SpaceTrackedSopSummary {
  pageId: string;
  title: string;
  version: number;
  state: ComplianceState;
  score: number;
  sodStatus: SodStatus;
  isOrphanSop: boolean;
  linkedPageCount: number;
  openCapaCount: number;
  ledgerCount: number;
  headHash: string;
  lastEvaluatedAt: string;
  lastAttestedVersion?: number;
  nextReviewDueAt?: string;
  webUrl?: string;
}

export interface AttestedTextSnapshot {
  version: number;
  contentSha256: string;
  normalizedText: string;
  attestedAt: string;
}

const KEYS = {
  spacePolicy: (spaceId: string) => `policy:space:${spaceId}`,
  pageLedger: (pageId: string) => `ledger:page:${pageId}`,
  pageCapas: (pageId: string) => `capas:page:${pageId}`,
  spaceIndex: (spaceId: string) => `index:space:${spaceId}`,
  attestedSnapshot: (pageId: string) => `snapshot:attested:${pageId}`,
};

const MAX_LEDGER_ENTRIES_PER_PAGE = 120;
const MAX_SNAPSHOT_CHARS = 24000;

export async function getSpacePolicy(
  spaceId: string
): Promise<SpaceCompliancePolicy | null> {
  if (!spaceId) return null;
  const stored = await kvs.get<SpaceCompliancePolicy>(KEYS.spacePolicy(spaceId));
  return stored ?? null;
}

export async function saveSpacePolicy(
  policy: SpaceCompliancePolicy
): Promise<SpaceCompliancePolicy> {
  await kvs.set(KEYS.spacePolicy(policy.spaceId), policy);
  return policy;
}

export async function getEffectiveProfileId(
  spaceId: string
): Promise<IndustryProfileId> {
  const policy = await getSpacePolicy(spaceId);
  return policy?.profileId ?? 'FINANCE_SOX_PCI';
}

export async function getPageLedger(pageId: string): Promise<LedgerEntry[]> {
  if (!pageId) return [];
  const entries = await kvs.get<LedgerEntry[]>(KEYS.pageLedger(pageId));
  return Array.isArray(entries) ? entries : [];
}

export async function savePageLedger(
  pageId: string,
  entries: LedgerEntry[]
): Promise<LedgerEntry[]> {
  const bounded =
    entries.length > MAX_LEDGER_ENTRIES_PER_PAGE
      ? entries.slice(-MAX_LEDGER_ENTRIES_PER_PAGE)
      : entries;
  await kvs.set(KEYS.pageLedger(pageId), bounded);
  return bounded;
}

export async function getPageCapas(pageId: string): Promise<LinkedCapaRecord[]> {
  if (!pageId) return [];
  const list = await kvs.get<LinkedCapaRecord[]>(KEYS.pageCapas(pageId));
  return Array.isArray(list) ? list : [];
}

export async function addPageCapa(
  pageId: string,
  record: LinkedCapaRecord
): Promise<LinkedCapaRecord[]> {
  const existing = await getPageCapas(pageId);
  const filtered = existing.filter((c) => c.issueKey !== record.issueKey);
  const updated = [record, ...filtered].slice(0, 40);
  await kvs.set(KEYS.pageCapas(pageId), updated);
  return updated;
}

export async function getSpaceTrackedSops(
  spaceId: string
): Promise<Record<string, SpaceTrackedSopSummary>> {
  if (!spaceId) return {};
  const map = await kvs.get<Record<string, SpaceTrackedSopSummary>>(
    KEYS.spaceIndex(spaceId)
  );
  return map && typeof map === 'object' ? map : {};
}

export async function upsertSpaceTrackedSop(
  spaceId: string,
  summary: SpaceTrackedSopSummary
): Promise<void> {
  if (!spaceId || !summary.pageId) return;
  const map = await getSpaceTrackedSops(spaceId);
  map[summary.pageId] = summary;
  await kvs.set(KEYS.spaceIndex(spaceId), map);
}

export async function getAttestedTextSnapshot(
  pageId: string
): Promise<AttestedTextSnapshot | null> {
  if (!pageId) return null;
  const snap = await kvs.get<AttestedTextSnapshot>(KEYS.attestedSnapshot(pageId));
  return snap ?? null;
}

export async function saveAttestedTextSnapshot(
  pageId: string,
  snapshot: AttestedTextSnapshot
): Promise<void> {
  if (!pageId) return;
  const bounded: AttestedTextSnapshot = {
    ...snapshot,
    normalizedText: snapshot.normalizedText.slice(0, MAX_SNAPSHOT_CHARS),
  };
  await kvs.set(KEYS.attestedSnapshot(pageId), bounded);
}
