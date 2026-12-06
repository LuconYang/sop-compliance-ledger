import { createHash } from 'node:crypto';
import { getIndustryProfile } from './profiles';
import {
  ChainVerificationResult,
  DownstreamDependencyRisk,
  DriftDiffReport,
  EvidencePack,
  IndustryProfileId,
  LedgerEntry,
  LedgerEventType,
  LinkedCapaRecord,
  SodStatus,
  SopDocumentSnapshot,
  SopEvaluationReport,
  TwgImpactSnapshot,
} from './types';

export const GENESIS_HASH = '0'.repeat(64);

export function computeLedgerEntryHash(
  entryWithoutHash: Omit<LedgerEntry, 'entryHash'>
): string {
  const canonical = JSON.stringify({
    sequence: entryWithoutHash.sequence,
    eventType: entryWithoutHash.eventType,
    timestamp: entryWithoutHash.timestamp,
    pageId: entryWithoutHash.pageId,
    pageTitle: entryWithoutHash.pageTitle,
    pageVersion: entryWithoutHash.pageVersion,
    contentSha256: entryWithoutHash.contentSha256,
    profileId: entryWithoutHash.profileId,
    actorAccountId: entryWithoutHash.actorAccountId,
    actorDisplayName: entryWithoutHash.actorDisplayName,
    sodStatus: entryWithoutHash.sodStatus,
    twgSnapshotHash: entryWithoutHash.twgSnapshotHash,
    complianceScore: entryWithoutHash.complianceScore,
    failedRuleIds: entryWithoutHash.failedRuleIds,
    note: entryWithoutHash.note,
    prevHash: entryWithoutHash.prevHash,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function appendLedgerEntry(
  existingEntries: LedgerEntry[],
  input: {
    eventType: LedgerEventType;
    timestamp?: string;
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
  }
): LedgerEntry {
  const prev = existingEntries[existingEntries.length - 1];
  const sequence = prev ? prev.sequence + 1 : 1;
  const prevHash = prev ? prev.entryHash : GENESIS_HASH;

  const base: Omit<LedgerEntry, 'entryHash'> = {
    sequence,
    eventType: input.eventType,
    timestamp: input.timestamp ?? new Date().toISOString(),
    pageId: input.pageId,
    pageTitle: input.pageTitle,
    pageVersion: input.pageVersion,
    contentSha256: input.contentSha256,
    profileId: input.profileId,
    actorAccountId: input.actorAccountId,
    actorDisplayName: input.actorDisplayName,
    sodStatus: input.sodStatus,
    twgSnapshotHash: input.twgSnapshotHash,
    complianceScore: input.complianceScore,
    failedRuleIds: [...input.failedRuleIds],
    note: input.note,
    prevHash,
  };

  return {
    ...base,
    entryHash: computeLedgerEntryHash(base),
  };
}

export function verifyLedgerChain(entries: LedgerEntry[]): ChainVerificationResult {
  if (entries.length === 0) {
    return {
      valid: true,
      entryCount: 0,
      headHash: GENESIS_HASH,
    };
  }

  let expectedPrevHash = GENESIS_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const expectedSeq = i + 1;

    if (entry.sequence !== expectedSeq) {
      return {
        valid: false,
        entryCount: entries.length,
        brokenAtSequence: entry.sequence,
        reason: `Expected sequence ${expectedSeq}, found ${entry.sequence}.`,
        headHash: entries[entries.length - 1].entryHash,
      };
    }

    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        entryCount: entries.length,
        brokenAtSequence: entry.sequence,
        reason: `Previous hash mismatch at sequence ${entry.sequence}.`,
        headHash: entries[entries.length - 1].entryHash,
      };
    }

    const { entryHash, ...withoutHash } = entry;
    const recomputed = computeLedgerEntryHash(withoutHash);
    if (recomputed !== entryHash) {
      return {
        valid: false,
        entryCount: entries.length,
        brokenAtSequence: entry.sequence,
        reason: `Tampered payload detected at sequence ${entry.sequence}: recomputed hash does not match entryHash.`,
        headHash: entries[entries.length - 1].entryHash,
      };
    }

    expectedPrevHash = entryHash;
  }

  return {
    valid: true,
    entryCount: entries.length,
    headHash: entries[entries.length - 1].entryHash,
  };
}

export function computeTwgSnapshotHash(
  twg: Omit<TwgImpactSnapshot, 'snapshotHash' | 'queriedAt'>
): string {
  const canonical = JSON.stringify({
    available: twg.available,
    source: twg.source,
    creator: twg.creator.map((u) => u.ari).sort(),
    owners: twg.owners.map((u) => u.ari).sort(),
    contributors: twg.contributors.map((u) => u.ari).sort(),
    linkedPages: twg.linkedPages.map((p) => p.ari).sort(),
    actorTeams: twg.actorTeams.map((t) => t.ari).sort(),
    spaceTeams: twg.spaceTeams.map((t) => t.ari).sort(),
    relatedJiraItems: twg.relatedJiraItems
      .map((i) => `${i.ari}:${i.status ?? ''}`)
      .sort(),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function buildEvidencePack(params: {
  siteCloudId: string;
  doc: SopDocumentSnapshot;
  evaluation: SopEvaluationReport;
  twg: TwgImpactSnapshot;
  linkedCapas: LinkedCapaRecord[];
  entries: LedgerEntry[];
  driftDiff?: DriftDiffReport;
  downstreamDependencyRisks?: DownstreamDependencyRisk[];
  generatedAt?: string;
}): EvidencePack {
  const profile = getIndustryProfile(params.evaluation.profileId);
  const verification = verifyLedgerChain(params.entries);

  const unsignedPack: Omit<EvidencePack, 'packDigestSha256'> = {
    schemaVersion: 'sop-evidence-pack/v1',
    generatedAt: params.generatedAt ?? new Date().toISOString(),
    appName: 'SOP Compliance Ledger',
    runsOnAtlassian: true,
    siteCloudId: params.siteCloudId,
    document: {
      pageId: params.doc.pageId,
      spaceId: params.doc.spaceId,
      title: params.doc.title,
      currentVersion: params.doc.version,
      contentSha256: params.evaluation.contentSha256,
      webUrl: params.doc.webUrl,
    },
    regulationProfile: {
      id: profile.id,
      name: profile.name,
      regulations: profile.regulations,
      reviewCycleDays: profile.reviewCycleDays,
    },
    evaluation: params.evaluation,
    ...(params.driftDiff ? { driftDiff: params.driftDiff } : {}),
    ...(params.downstreamDependencyRisks && params.downstreamDependencyRisks.length > 0
      ? { downstreamDependencyRisks: params.downstreamDependencyRisks }
      : {}),
    teamworkGraphImpact: params.twg,
    linkedCapas: params.linkedCapas,
    auditLedger: {
      headHash: verification.headHash,
      chainVerification: verification,
      entries: params.entries,
    },
  };

  const packDigestSha256 = createHash('sha256')
    .update(JSON.stringify(unsignedPack), 'utf8')
    .digest('hex');

  return {
    ...unsignedPack,
    packDigestSha256,
  };
}

export function formatEvidenceMarkdown(pack: EvidencePack): string {
  const lines: string[] = [
    `# SOP Compliance Evidence Pack`,
    ``,
    `- **Document**: ${pack.document.title} (Page ID: \`${pack.document.pageId}\`, Version: \`v${pack.document.currentVersion}\`)`,
    `- **Regulation Profile**: ${pack.regulationProfile.name}`,
    `- **Compliance State**: \`${pack.evaluation.state}\` (Score: \`${pack.evaluation.score}/100\`)`,
    `- **Segregation of Duties**: \`${pack.evaluation.sodStatus}\` -- ${pack.evaluation.sodMessage}`,
    `- **Content SHA-256**: \`${pack.document.contentSha256}\``,
    `- **Ledger Integrity**: \`${pack.auditLedger.chainVerification.valid ? 'VALID' : 'BROKEN'}\` (${pack.auditLedger.entries.length} entries, Head Hash: \`${pack.auditLedger.headHash.slice(0, 16)}...\`)`,
    `- **Pack Digest SHA-256**: \`${pack.packDigestSha256}\``,
    `- **Generated At**: \`${pack.generatedAt}\` (Runs on Atlassian -- Zero Egress)`,
    ``,
    `## Deterministic Rule Checks`,
    ``,
    `| Rule | Control Ref | Severity | Status | Evidence |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
    ...pack.evaluation.checks.map(
      (c) =>
        `| \`${c.ruleId}\` | ${c.controlRef} | ${c.severity} | ${c.passed ? 'PASS' : 'FAIL'} | ${c.evidence.replace(/\|/g, '/')} |`
    ),
    ``,
    `## Teamwork Graph Cross-Product Impact`,
    ``,
    `- **Owners**: ${pack.teamworkGraphImpact.owners.map((o) => o.name).join(', ') || 'None recorded'}`,
    `- **Contributors**: ${pack.teamworkGraphImpact.contributors.map((c) => c.name).join(', ') || 'None recorded'}`,
    `- **Linked Confluence SOPs**: ${pack.teamworkGraphImpact.linkedPages.length}`,
    `- **Tracked Jira CAPA Tickets**: ${pack.linkedCapas.length}`,
    `- **TWG Snapshot SHA-256**: \`${pack.teamworkGraphImpact.snapshotHash}\``,
    ...(pack.downstreamDependencyRisks && pack.downstreamDependencyRisks.length > 0
      ? [
          ``,
          `## Cascading Downstream SOP Compliance Risks`,
          ``,
          ...pack.downstreamDependencyRisks.map(
            (d) =>
              `- **${d.title}** (v${d.version}): \`${d.state}\` (${d.score}/100, ${d.criticalFailures} CRITICAL, ${d.openCapaCount} open CAPA${d.openCapaKeys.length ? `: ${d.openCapaKeys.join(', ')}` : ''})`
          ),
        ]
      : []),
    ...(pack.driftDiff
      ? [
          ``,
          `## Clause-Level Compliance Drift Diff (v${pack.driftDiff.baselineVersion} -> v${pack.driftDiff.currentVersion})`,
          ``,
          `- **Summary**: ${pack.driftDiff.summary}`,
          ...pack.driftDiff.removedLines.map((l) => `- \`- ${l}\``),
          ...pack.driftDiff.addedLines.map((l) => `- \`+ ${l}\``),
        ]
      : []),
    ``,
    `## Cryptographic Hash-Chain Ledger`,
    ``,
    `| # | Timestamp | Event | Ver | Actor | SoD | Entry Hash |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |`,
    ...pack.auditLedger.entries.map(
      (e) =>
        `| ${e.sequence} | ${e.timestamp} | \`${e.eventType}\` | v${e.pageVersion} | ${e.actorDisplayName} | \`${e.sodStatus}\` | \`${e.entryHash.slice(0, 12)}...\` |`
    ),
    ``,
    `> Offline verification: save the JSON Evidence Pack and run \`node scripts/verify-evidence.mjs evidence-pack.json\`.`,
  ];
  return lines.join('\n');
}
