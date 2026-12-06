import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  appendLedgerEntry,
  buildEvidencePack,
  formatEvidenceMarkdown,
  GENESIS_HASH,
  verifyLedgerChain,
} from '../ledger';
import { computeContentSha256, evaluateSopCompliance } from '../evaluator';
import { LedgerEntry, SopDocumentSnapshot, TwgImpactSnapshot } from '../types';

const SAMPLE_TWG: TwgImpactSnapshot = {
  queriedAt: '2026-12-06T10:00:00.000Z',
  available: true,
  source: 'teamwork-graph',
  warnings: [],
  creator: [{ ari: 'ari:cloud:identity::user/u1', accountId: 'u1', name: 'Alice' }],
  owners: [{ ari: 'ari:cloud:identity::user/u2', accountId: 'u2', name: 'Bob' }],
  contributors: [{ ari: 'ari:cloud:identity::user/u1', accountId: 'u1', name: 'Alice' }],
  linkedPages: [],
  actorTeams: [],
  spaceTeams: [],
  suggestedReviewers: [],
  relatedJiraItems: [],
  relatedPagesByContributors: [],
  snapshotHash: 'b'.repeat(64),
};

describe('Cryptographic Hash-Chain Ledger & Evidence Pack', () => {
  it('appends chained SHA-256 entries and verifies chain integrity cleanly', () => {
    const entries: LedgerEntry[] = [];
    const e1 = appendLedgerEntry(entries, {
      eventType: 'SCAN_RECORDED',
      timestamp: '2026-12-06T10:00:00.000Z',
      pageId: '501',
      pageTitle: 'SOP-FIN-001',
      pageVersion: 1,
      contentSha256: '1'.repeat(64),
      profileId: 'FINANCE_SOX_PCI',
      actorAccountId: 'u1',
      actorDisplayName: 'Alice',
      sodStatus: 'NOT_ATTESTED',
      twgSnapshotHash: SAMPLE_TWG.snapshotHash,
      complianceScore: 80,
      failedRuleIds: ['FIN-04'],
      note: 'Initial automated scan.',
    });
    entries.push(e1);

    const e2 = appendLedgerEntry(entries, {
      eventType: 'ATTESTED',
      timestamp: '2026-12-06T10:15:00.000Z',
      pageId: '501',
      pageTitle: 'SOP-FIN-001',
      pageVersion: 2,
      contentSha256: '2'.repeat(64),
      profileId: 'FINANCE_SOX_PCI',
      actorAccountId: 'u2',
      actorDisplayName: 'Bob (Compliance)',
      sodStatus: 'FOUR_EYES_VERIFIED',
      twgSnapshotHash: SAMPLE_TWG.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Independent compliance attestation.',
    });
    entries.push(e2);

    assert.equal(e1.prevHash, GENESIS_HASH);
    assert.equal(e2.prevHash, e1.entryHash);

    const verification = verifyLedgerChain(entries);
    assert.equal(verification.valid, true);
    assert.equal(verification.entryCount, 2);
    assert.equal(verification.headHash, e2.entryHash);
  });

  it('detects tampering of any historical ledger entry payload', () => {
    const e1 = appendLedgerEntry([], {
      eventType: 'SUBMITTED_FOR_REVIEW',
      timestamp: '2026-12-06T10:00:00.000Z',
      pageId: '502',
      pageTitle: 'SOP-GXP-010',
      pageVersion: 1,
      contentSha256: '3'.repeat(64),
      profileId: 'HEALTHCARE_GXP_21CFR11',
      actorAccountId: 'u1',
      actorDisplayName: 'Alice',
      sodStatus: 'SELF_APPROVAL_BLOCKED',
      twgSnapshotHash: SAMPLE_TWG.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Submitted for QA review.',
    });

    const e2 = appendLedgerEntry([e1], {
      eventType: 'ATTESTED_WITH_EXCEPTION',
      timestamp: '2026-12-06T10:05:00.000Z',
      pageId: '502',
      pageTitle: 'SOP-GXP-010',
      pageVersion: 1,
      contentSha256: '3'.repeat(64),
      profileId: 'HEALTHCARE_GXP_21CFR11',
      actorAccountId: 'u1',
      actorDisplayName: 'Alice',
      sodStatus: 'SELF_APPROVAL_EXCEPTION',
      twgSnapshotHash: SAMPLE_TWG.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Emergency hotfix approved with director verbal escalation.',
    });

    // Simulate covert post-hoc mutation of entry #1 note
    const tampered: LedgerEntry[] = [{ ...e1, note: 'Forged approval note' }, e2];
    const check = verifyLedgerChain(tampered);

    assert.equal(check.valid, false);
    assert.equal(check.brokenAtSequence, 1);
    assert.match(check.reason ?? '', /Tampered payload/);
  });

  it('generates an Evidence Pack verified end-to-end by scripts/verify-evidence.mjs', async () => {
    const doc: SopDocumentSnapshot = {
      pageId: '777',
      spaceId: '888',
      title: 'SOP-FIN-099 FX Exposure Limit Control',
      version: 3,
      versionCreatedAt: '2026-12-06T10:00:00.000Z',
      lastAuthorAccountId: 'u1',
      bodyStorageHtml:
        '<h2>Document Control</h2><p>SOP-FIN-099 2026-12-06</p><h2>Risk Assessment</h2><p>FX risk</p><h2>Approval</h2><p>Dual sign-off</p><h2>Rollback</h2><p>Restore limits</p><h2>Revision History</h2><p>v3</p>',
    };

    const e1 = appendLedgerEntry([], {
      eventType: 'ATTESTED',
      timestamp: '2026-12-06T10:10:00.000Z',
      pageId: doc.pageId,
      pageTitle: doc.title,
      pageVersion: doc.version,
      contentSha256: computeContentSha256(doc),
      profileId: 'FINANCE_SOX_PCI',
      actorAccountId: 'u2',
      actorDisplayName: 'Bob',
      sodStatus: 'FOUR_EYES_VERIFIED',
      twgSnapshotHash: SAMPLE_TWG.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Quarterly SOX attestation passed.',
    });

    const evaluation = evaluateSopCompliance({
      doc,
      profileId: 'FINANCE_SOX_PCI',
      twg: SAMPLE_TWG,
      ledgerEntries: [e1],
      linkedCapas: [],
      currentActorAccountId: 'u2',
      evaluatedAt: '2026-12-06T10:12:00.000Z',
    });

    const pack = buildEvidencePack({
      siteCloudId: '0de461d4-133a-44b2-b5e2-3895eede8e07',
      doc,
      evaluation,
      twg: SAMPLE_TWG,
      linkedCapas: [],
      entries: [e1],
      generatedAt: '2026-12-06T10:15:00.000Z',
    });

    const md = formatEvidenceMarkdown(pack);
    assert.ok(md.includes('SOP-FIN-099'));
    assert.ok(md.includes(pack.packDigestSha256));

    // Verify using the standalone zero-dependency offline CLI end-to-end
    const scriptPath = path.resolve(process.cwd(), 'scripts/verify-evidence.mjs');
    const workDir = mkdtempSync(path.join(tmpdir(), 'sop-ledger-verify-'));
    try {
      const validFile = path.join(workDir, 'valid-pack.json');
      writeFileSync(validFile, JSON.stringify(pack, null, 2), 'utf8');
      const stdout = execFileSync(process.execPath, [scriptPath, validFile], {
        encoding: 'utf8',
      });
      const offlineValid = JSON.parse(stdout);
      assert.equal(offlineValid.valid, true);
      assert.equal(offlineValid.entryCount, 1);

      // Confirm offline CLI catches tampering of top-level evaluation score with exit code 1
      const forgedPack = {
        ...pack,
        evaluation: { ...pack.evaluation, score: 50 },
      };
      const forgedFile = path.join(workDir, 'forged-pack.json');
      writeFileSync(forgedFile, JSON.stringify(forgedPack, null, 2), 'utf8');
      const forgedRun = spawnSync(process.execPath, [scriptPath, forgedFile], {
        encoding: 'utf8',
      });
      assert.equal(forgedRun.status, 1);
      const offlineForged = JSON.parse(forgedRun.stdout);
      assert.equal(offlineForged.valid, false);
      assert.ok(offlineForged.errors.length >= 1);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
