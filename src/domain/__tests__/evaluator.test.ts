import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContentSha256,
  evaluateSopCompliance,
  stripHtmlToText,
} from '../evaluator';
import { appendLedgerEntry } from '../ledger';
import { SopDocumentSnapshot, TwgImpactSnapshot } from '../types';

const BASE_TWG: TwgImpactSnapshot = {
  queriedAt: '2026-12-06T10:00:00.000Z',
  available: true,
  source: 'teamwork-graph',
  warnings: [],
  creator: [{ ari: 'ari:cloud:identity::user/author-1', accountId: 'author-1', name: 'Alice Chen' }],
  owners: [{ ari: 'ari:cloud:identity::user/owner-1', accountId: 'owner-1', name: 'Marcus Vance' }],
  contributors: [{ ari: 'ari:cloud:identity::user/author-1', accountId: 'author-1', name: 'Alice Chen' }],
  linkedPages: [
    {
      ari: 'ari:cloud:confluence:site:page/999',
      pageId: '999',
      title: 'Treasury Wire Limit Matrix',
    },
  ],
  actorTeams: [{ ari: 'ari:cloud:identity::team/risk-1', displayName: 'Model Risk Governance' }],
  spaceTeams: [],
  suggestedReviewers: [],
  relatedJiraItems: [],
  relatedPagesByContributors: [],
  snapshotHash: 'a'.repeat(64),
};

const COMPLIANT_FINANCE_HTML = `
  <h2>Document Control</h2>
  <p>Controlled ID: SOP-FIN-042 | Effective Date: 2026-12-01 | Review Cadence: Quarterly</p>
  <h2>Risk Assessment</h2>
  <p>Changes to wire settlement thresholds directly impact SOX Section 404 ITGC controls.</p>
  <h2>Approval and Segregation of Duties</h2>
  <p>Author prepares updates; independent Financial Risk Officer executes dual-control approval.</p>
  <h2>Rollback and Escalation</h2>
  <p>Revert parameter table to prior certified snapshot and escalate to Treasury Ops within 15 minutes.</p>
  <h2>Revision History</h2>
  <p>v1.0 Initial controlled release for Q4 audit readiness.</p>
`;

const COMPLIANT_HEALTHCARE_HTML = `
  <h2>Document Control</h2>
  <p>Controlled SOP: SOP-GXP-204 | Effective Date: 2026-12-01</p>
  <h2>Data Integrity and Patient Safety (ALCOA+)</h2>
  <p>All clinical trial batch records enforce attributable electronic signatures and HIPAA PHI safeguards.</p>
  <h2>Quality Assurance Electronic Signature</h2>
  <p>Independent QA Director review is mandatory before clinical protocol activation.</p>
  <h2>Deviation, CAPA and Training Impact</h2>
  <p>Any protocol deviation triggers CAPA within 24 hours and mandatory staff retraining sign-off.</p>
  <h2>Revision History</h2>
  <p>v2.0 Added Annex 11 audit trail verification checklist.</p>
`;

describe('SOP Deterministic Compliance Evaluator', () => {
  it('passes all SOX/PCI-DSS checks and verifies four-eyes SoD when reviewed by an independent user', () => {
    const doc: SopDocumentSnapshot = {
      pageId: '1001',
      spaceId: '2001',
      title: 'SOP-FIN-042 High-Value Wire Settlement Controls',
      version: 2,
      versionCreatedAt: '2026-12-06T09:00:00.000Z',
      lastAuthorAccountId: 'author-1',
      bodyStorageHtml: COMPLIANT_FINANCE_HTML,
    };

    const contentHash = computeContentSha256(doc);
    const entry = appendLedgerEntry([], {
      eventType: 'ATTESTED',
      timestamp: '2026-12-06T09:30:00.000Z',
      pageId: doc.pageId,
      pageTitle: doc.title,
      pageVersion: doc.version,
      contentSha256: contentHash,
      profileId: 'FINANCE_SOX_PCI',
      actorAccountId: 'reviewer-2',
      actorDisplayName: 'Elena Rostova (Risk)',
      sodStatus: 'FOUR_EYES_VERIFIED',
      twgSnapshotHash: BASE_TWG.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Verified SOX-404 control boundaries and dual approval matrix.',
    });

    const report = evaluateSopCompliance({
      doc,
      profileId: 'FINANCE_SOX_PCI',
      twg: BASE_TWG,
      ledgerEntries: [entry],
      linkedCapas: [],
      currentActorAccountId: 'reviewer-2',
      evaluatedAt: '2026-12-06T10:00:00.000Z',
    });

    assert.equal(report.state, 'COMPLIANT');
    assert.equal(report.score, 100);
    assert.equal(report.criticalFailures, 0);
    assert.equal(report.sodStatus, 'FOUR_EYES_VERIFIED');
    assert.equal(report.isOrphanSop, false);
    assert.ok(report.nextReviewDueAt);
  });

  it('blocks self-approval under four-eyes SoD when current actor authored the latest SOP version', () => {
    const doc: SopDocumentSnapshot = {
      pageId: '1002',
      spaceId: '2001',
      title: 'SOP-FIN-042 High-Value Wire Settlement Controls',
      version: 2,
      versionCreatedAt: '2026-12-06T09:00:00.000Z',
      lastAuthorAccountId: 'author-1',
      bodyStorageHtml: COMPLIANT_FINANCE_HTML,
    };

    const report = evaluateSopCompliance({
      doc,
      profileId: 'FINANCE_SOX_PCI',
      twg: BASE_TWG,
      ledgerEntries: [],
      linkedCapas: [],
      currentActorAccountId: 'author-1',
    });

    assert.equal(report.state, 'PENDING_REVIEW');
    assert.equal(report.score, 100);
    assert.equal(report.sodStatus, 'SELF_APPROVAL_BLOCKED');
  });

  it('detects version drift immediately when SOP content changes after a prior attestation', () => {
    const v1Doc: SopDocumentSnapshot = {
      pageId: '1003',
      spaceId: '2001',
      title: 'SOP-FIN-042 Wire Controls',
      version: 1,
      versionCreatedAt: '2026-12-05T09:00:00.000Z',
      lastAuthorAccountId: 'author-1',
      bodyStorageHtml: COMPLIANT_FINANCE_HTML,
    };
    const v1Entry = appendLedgerEntry([], {
      eventType: 'ATTESTED',
      timestamp: '2026-12-05T10:00:00.000Z',
      pageId: v1Doc.pageId,
      pageTitle: v1Doc.title,
      pageVersion: 1,
      contentSha256: computeContentSha256(v1Doc),
      profileId: 'FINANCE_SOX_PCI',
      actorAccountId: 'reviewer-2',
      actorDisplayName: 'Elena Rostova',
      sodStatus: 'FOUR_EYES_VERIFIED',
      twgSnapshotHash: BASE_TWG.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Initial v1 attestation.',
    });

    const v2Doc: SopDocumentSnapshot = {
      ...v1Doc,
      version: 2,
      bodyStorageHtml: `${COMPLIANT_FINANCE_HTML}<p>Unreviewed threshold change to $250,000.</p>`,
    };

    const report = evaluateSopCompliance({
      doc: v2Doc,
      profileId: 'FINANCE_SOX_PCI',
      twg: BASE_TWG,
      ledgerEntries: [v1Entry],
      linkedCapas: [],
      currentActorAccountId: 'reviewer-2',
    });

    assert.equal(report.state, 'DRIFT_DETECTED');
    assert.equal(report.lastAttestedVersion, 1);
  });

  it('flags Healthcare GxP / 21 CFR Part 11 violations and orphan SOP owner gaps', () => {
    const incompleteDoc: SopDocumentSnapshot = {
      pageId: '2001',
      spaceId: '3001',
      title: 'Clinical Cold Chain Handling Draft',
      version: 1,
      versionCreatedAt: '2026-12-06T08:00:00.000Z',
      lastAuthorAccountId: 'author-1',
      bodyStorageHtml: '<h2>Overview</h2><p>Store samples between 2C and 8C.</p>',
    };

    const orphanTwg: TwgImpactSnapshot = {
      ...BASE_TWG,
      owners: [],
      creator: [],
    };

    const report = evaluateSopCompliance({
      doc: incompleteDoc,
      profileId: 'HEALTHCARE_GXP_21CFR11',
      twg: orphanTwg,
      ledgerEntries: [],
      linkedCapas: [],
      currentActorAccountId: 'reviewer-2',
    });

    assert.equal(report.state, 'ACTION_REQUIRED');
    assert.ok(report.criticalFailures >= 3);
    assert.equal(report.isOrphanSop, true);
    assert.ok(report.checks.some((c) => c.ruleId === 'TWG-OWN-01' && !c.passed));
  });

  it('passes Healthcare GxP / 21 CFR Part 11 profile on a compliant clinical SOP', () => {
    const doc: SopDocumentSnapshot = {
      pageId: '2002',
      spaceId: '3001',
      title: 'SOP-GXP-204 Clinical Batch Release & Electronic Signature',
      version: 2,
      versionCreatedAt: '2026-12-06T08:00:00.000Z',
      lastAuthorAccountId: 'author-1',
      bodyStorageHtml: COMPLIANT_HEALTHCARE_HTML,
    };

    const report = evaluateSopCompliance({
      doc,
      profileId: 'HEALTHCARE_GXP_21CFR11',
      twg: BASE_TWG,
      ledgerEntries: [],
      linkedCapas: [],
      currentActorAccountId: 'reviewer-2',
    });

    assert.equal(report.score, 100);
    assert.equal(report.criticalFailures, 0);
    assert.equal(report.state, 'PENDING_REVIEW');
    assert.ok(stripHtmlToText(doc.bodyStorageHtml).includes('SOP-GXP-204'));
  });
});
