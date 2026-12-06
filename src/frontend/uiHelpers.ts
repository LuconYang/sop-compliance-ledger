import {
  ChainVerificationResult,
  ComplianceState,
  DownstreamDependencyRisk,
  DriftDiffReport,
  IndustryProfileId,
  LedgerEntry,
  LinkedCapaRecord,
  SodStatus,
  SopEvaluationReport,
  SpaceCompliancePolicy,
  SuggestedReviewer,
  TwgImpactSnapshot,
  TwgJiraItem,
} from '../domain/types';

export interface ProfileOption {
  id: IndustryProfileId;
  name: string;
  shortLabel: string;
  regulations: string[];
  reviewCycleDays: number;
}

export interface JiraProjectOption {
  id: string;
  key: string;
  name: string;
}

export interface PageWorkspacePayload {
  doc: {
    pageId: string;
    spaceId: string;
    title: string;
    version: number;
    versionCreatedAt: string;
    lastAuthorAccountId: string;
    webUrl?: string;
  };
  policy: SpaceCompliancePolicy | null;
  profiles: ProfileOption[];
  evaluation: SopEvaluationReport;
  driftDiff: DriftDiffReport | null;
  downstreamDependencyRisks: DownstreamDependencyRisk[];
  twg: TwgImpactSnapshot;
  twgCapaItems: TwgJiraItem[];
  otherTwgJiraCount: number;
  linkedCapas: LinkedCapaRecord[];
  ledger: LedgerEntry[];
  chainVerification: ChainVerificationResult;
  jira: {
    available: boolean;
    projects: JiraProjectOption[];
    warning?: string;
  };
}

export interface SpacePageRow {
  pageId: string;
  title: string;
  version: number;
  isControlledSop: boolean;
  state: ComplianceState;
  score: number;
  criticalFailures: number;
  highFailures: number;
  sodStatus: SodStatus;
  isOrphanSop: boolean;
  linkedPageCount: number;
  openCapaCount: number;
  capaKeys: string[];
  ledgerCount: number;
  chainValid: boolean;
  headHash: string;
  lastAttestedVersion?: number;
  nextReviewDueAt?: string;
  webUrl?: string;
}

export interface SpaceDashboardPayload {
  spaceId: string;
  spaceName: string;
  spaceKey: string;
  policy: SpaceCompliancePolicy;
  activeProfile: ProfileOption;
  profiles: ProfileOption[];
  pages: SpacePageRow[];
  twgOverview: {
    available: boolean;
    actorTeamCount: number;
    actorTeams: Array<{ ari: string; displayName: string; description?: string }>;
    spaceTeams: Array<{ ari: string; displayName: string; description?: string }>;
    suggestedReviewers: SuggestedReviewer[];
    capaJiraItems: TwgJiraItem[];
    otherJiraCount: number;
  } | null;
  jira: {
    available: boolean;
    projects: JiraProjectOption[];
    warning?: string;
  };
}

export interface BannerSummaryPayload {
  title: string;
  version: number;
  profileName: string;
  state: ComplianceState;
  score: number;
  contentSha256: string;
  sodStatus: SodStatus;
  chainValid: boolean;
  headHash: string;
  ledgerCount: number;
  nextReviewDueAt?: string;
  ownerNames: string[];
  linkedPageCount: number;
  openCapaCount: number;
  cascadingRiskCount: number;
  driftDiffSummary: string | null;
  latestAttestation: {
    actorDisplayName: string;
    timestamp: string;
    pageVersion: number;
    eventType: string;
  } | null;
}

export function stateToLozenge(
  state: ComplianceState
): { label: string; appearance: 'success' | 'removed' | 'moved' | 'inprogress' | 'default' } {
  switch (state) {
    case 'COMPLIANT':
      return { label: 'COMPLIANT', appearance: 'success' };
    case 'DRIFT_DETECTED':
      return { label: 'DRIFT DETECTED', appearance: 'moved' };
    case 'ACTION_REQUIRED':
      return { label: 'ACTION REQUIRED', appearance: 'removed' };
    case 'PENDING_REVIEW':
      return { label: 'PENDING REVIEW', appearance: 'inprogress' };
    default:
      return { label: 'UNTRACKED', appearance: 'default' };
  }
}

export function sodToLozenge(
  sod: SodStatus
): { label: string; appearance: 'success' | 'removed' | 'moved' | 'inprogress' | 'default' } {
  switch (sod) {
    case 'FOUR_EYES_VERIFIED':
      return { label: '4-EYES VERIFIED', appearance: 'success' };
    case 'SELF_APPROVAL_BLOCKED':
      return { label: 'SOD BLOCKED', appearance: 'removed' };
    case 'SELF_APPROVAL_EXCEPTION':
      return { label: 'BREAK-GLASS', appearance: 'moved' };
    default:
      return { label: 'AWAITING REVIEW', appearance: 'inprogress' };
  }
}

export function shortHash(hash?: string, len = 12): string {
  if (!hash) return '--';
  return hash.length > len ? `${hash.slice(0, len)}...` : hash;
}

export function shortIso(iso?: string): string {
  if (!iso) return '--';
  return iso.replace('T', ' ').slice(0, 16) + ' UTC';
}
