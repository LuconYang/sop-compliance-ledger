export type IndustryProfileId = 'FINANCE_SOX_PCI' | 'HEALTHCARE_GXP_21CFR11';

export type ComplianceState =
  | 'COMPLIANT'
  | 'DRIFT_DETECTED'
  | 'PENDING_REVIEW'
  | 'ACTION_REQUIRED'
  | 'UNTRACKED';

export type CheckSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

export type SodStatus =
  | 'FOUR_EYES_VERIFIED'
  | 'SELF_APPROVAL_BLOCKED'
  | 'SELF_APPROVAL_EXCEPTION'
  | 'NOT_ATTESTED';

export interface RuleDefinition {
  id: string;
  controlRef: string;
  title: string;
  severity: CheckSeverity;
  description: string;
  requiredHeadingPatterns: string[];
  requiredContentPatterns?: string[];
  remediationHint: string;
}

export interface IndustryProfile {
  id: IndustryProfileId;
  name: string;
  shortLabel: string;
  regulations: string[];
  reviewCycleDays: number;
  requireDistinctReviewer: boolean;
  requireDesignatedOwner: boolean;
  rules: RuleDefinition[];
}

export interface RuleCheckResult {
  ruleId: string;
  controlRef: string;
  title: string;
  severity: CheckSeverity;
  passed: boolean;
  evidence: string;
  remediationHint: string;
}

export interface SopDocumentSnapshot {
  pageId: string;
  spaceId: string;
  spaceKey?: string;
  title: string;
  version: number;
  versionCreatedAt: string;
  lastAuthorAccountId: string;
  bodyStorageHtml: string;
  webUrl?: string;
}

export interface TwgPerson {
  ari: string;
  accountId?: string;
  name: string;
  email?: string;
}

export interface TwgTeam {
  ari: string;
  displayName: string;
  description?: string;
  profileUrl?: string;
}

export interface TwgLinkedPage {
  ari: string;
  pageId?: string;
  title: string;
  status?: string;
  lastUpdatedAt?: string;
  webUrl?: string;
}

export interface TwgJiraItem {
  ari: string;
  issueId?: string;
  key: string;
  summary: string;
  status?: string;
  dueAt?: string;
  resolvedAt?: string;
  webUrl?: string;
  relation?: 'assigned' | 'reported';
}

export interface SuggestedReviewer {
  ari: string;
  accountId?: string;
  name: string;
  teamName: string;
}

export interface DriftDiffReport {
  baselineVersion: number;
  currentVersion: number;
  addedLines: string[];
  removedLines: string[];
  unchangedCount: number;
  summary: string;
}

export interface DownstreamDependencyRisk {
  pageId: string;
  title: string;
  version: number;
  state: ComplianceState;
  score: number;
  criticalFailures: number;
  highFailures: number;
  openCapaCount: number;
  openCapaKeys: string[];
  webUrl?: string;
}

export interface TwgImpactSnapshot {
  queriedAt: string;
  available: boolean;
  source: 'teamwork-graph' | 'partial-fallback';
  warnings: string[];
  creator: TwgPerson[];
  owners: TwgPerson[];
  contributors: TwgPerson[];
  linkedPages: TwgLinkedPage[];
  actorTeams: TwgTeam[];
  spaceTeams: TwgTeam[];
  suggestedReviewers: SuggestedReviewer[];
  relatedJiraItems: TwgJiraItem[];
  relatedPagesByContributors: TwgLinkedPage[];
  snapshotHash: string;
}

export interface LinkedCapaRecord {
  issueKey: string;
  issueId: string;
  summary: string;
  projectKey: string;
  createdAt: string;
  createdByAccountId: string;
  pageVersion: number;
  failedRuleIds: string[];
  webUrl?: string;
  latestTwgStatus?: string;
}

export type LedgerEventType =
  | 'SCAN_RECORDED'
  | 'DRIFT_DETECTED'
  | 'SUBMITTED_FOR_REVIEW'
  | 'ATTESTED'
  | 'ATTESTED_WITH_EXCEPTION'
  | 'CAPA_CREATED';

export interface LedgerEntry {
  sequence: number;
  eventType: LedgerEventType;
  timestamp: string;
  pageId: string;
  pageTitle: string;
  pageVersion: number;
  contentSha256: string;
  profileId: IndustryProfileId;
  actorAccountId: string;
  actorDisplayName: string;
  sodStatus: SodStatus;
  twgSnapshotHash: string;
  complianceScore: number;
  failedRuleIds: string[];
  note: string;
  prevHash: string;
  entryHash: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  entryCount: number;
  brokenAtSequence?: number;
  reason?: string;
  headHash: string;
}

export interface SopEvaluationReport {
  pageId: string;
  pageTitle: string;
  pageVersion: number;
  profileId: IndustryProfileId;
  profileName: string;
  contentSha256: string;
  evaluatedAt: string;
  state: ComplianceState;
  score: number;
  criticalFailures: number;
  highFailures: number;
  checks: RuleCheckResult[];
  sodStatus: SodStatus;
  sodMessage: string;
  isOrphanSop: boolean;
  lastAttestedVersion?: number;
  nextReviewDueAt?: string;
  impactSummary: {
    linkedPageCount: number;
    contributorCount: number;
    ownerCount: number;
    openCapaCount: number;
    actorTeamCount: number;
  };
}

export interface SpaceCompliancePolicy {
  spaceId: string;
  profileId: IndustryProfileId;
  defaultJiraProjectKey?: string;
  updatedAt: string;
  updatedByAccountId: string;
}

export interface EvidencePack {
  schemaVersion: 'sop-evidence-pack/v1';
  generatedAt: string;
  appName: 'SOP Compliance Ledger';
  runsOnAtlassian: true;
  siteCloudId: string;
  document: {
    pageId: string;
    spaceId: string;
    title: string;
    currentVersion: number;
    contentSha256: string;
    webUrl?: string;
  };
  regulationProfile: {
    id: IndustryProfileId;
    name: string;
    regulations: string[];
    reviewCycleDays: number;
  };
  evaluation: SopEvaluationReport;
  driftDiff?: DriftDiffReport;
  downstreamDependencyRisks?: DownstreamDependencyRisk[];
  teamworkGraphImpact: TwgImpactSnapshot;
  linkedCapas: LinkedCapaRecord[];
  auditLedger: {
    headHash: string;
    chainVerification: ChainVerificationResult;
    entries: LedgerEntry[];
  };
  packDigestSha256: string;
}
