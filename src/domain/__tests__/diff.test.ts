import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { computeClauseDriftDiff, isControlledSopTitle } from '../diff';
import { computeContentSha256, evaluateSopCompliance } from '../evaluator';
import { appendLedgerEntry, buildEvidencePack, formatEvidenceMarkdown } from '../ledger';
import { DownstreamDependencyRisk, SopDocumentSnapshot, TwgImpactSnapshot } from '../types';

describe('Clause-Level Compliance Drift Diff & Controlled SOP Filter', () => {
  it('identifies added and removed regulatory threshold clauses deterministically', () => {
    const baseline = [
      'Document Control',
      'Controlled ID: SOP-FIN-042 | Effective Date: 2026-12-06',
      'Tier 2 wire transfer limit: $50,000 to $250,000 requires Risk Officer review.',
      'Revision History',
      'v2.0 Initial certified baseline.',
    ].join('\n');

    const updated = [
      'Document Control',
      'Controlled ID: SOP-FIN-042 | Effective Date: 2026-12-06',
      'Tier 2 wire transfer limit: $50,000 to $500,000 requires Risk Officer review.',
      'Revision History',
      'v2.0 Initial certified baseline.',
      'v3.0 Increased Tier 2 daily wire threshold pending Risk Committee re-attestation.',
    ].join('\n');

    const diff = computeClauseDriftDiff({
      baselineVersion: 2,
      currentVersion: 3,
      baselineText: baseline,
      currentText: updated,
    });

    assert.equal(diff.removedLines.length, 1);
    assert.equal(diff.addedLines.length, 2);
    assert.equal(diff.unchangedCount, 4);
    assert.match(diff.removedLines[0], /\$250,000/);
    assert.match(diff.addedLines[0], /\$500,000/);
    assert.match(diff.summary, /\+2 added, -1 removed/);
  });

  it('reports zero textual delta when only formatting changed', () => {
    const diff = computeClauseDriftDiff({
      baselineVersion: 1,
      currentVersion: 2,
      baselineText: 'Document Control\n\nSOP-FIN-042',
      currentText: '  Document Control \nSOP-FIN-042\n',
    });
    assert.equal(diff.addedLines.length, 0);
    assert.equal(diff.removedLines.length, 0);
    assert.match(diff.summary, /No textual clause delta/);
  });

  it('distinguishes controlled SOP pages from default Confluence templates', () => {
    assert.equal(isControlledSopTitle('SOP-FIN-042 High-Value Wire Settlement'), true);
    assert.equal(isControlledSopTitle('SOP-GXP-204 Clinical Batch Release'), true);
    assert.equal(isControlledSopTitle('POL-AML-01 Sanctions Screening'), true);
    assert.equal(isControlledSopTitle('Template - Meeting notes'), false);
    assert.equal(isControlledSopTitle('Template - Project plan'), false);
    assert.equal(isControlledSopTitle('Regulated SOP Governance'), true);
  });

  it('seals driftDiff and downstreamDependencyRisks into offline-verifiable Evidence Pack', () => {
    const doc: SopDocumentSnapshot = {
      pageId: '3735553',
      spaceId: '3637254',
      title: 'SOP-FIN-042 Wire Settlement',
      version: 3,
      versionCreatedAt: '2026-12-06T12:00:00.000Z',
      lastAuthorAccountId: 'u1',
      bodyStorageHtml:
        '<h2>Document Control</h2><p>SOP-FIN-042 2026-12-06</p><h2>Risk Assessment</h2><p>Risk</p><h2>Approval</h2><p>SoD</p><h2>Rollback</h2><p>Backout</p><h2>Revision History</h2><p>v3</p>',
    };

    const twg: TwgImpactSnapshot = {
      queriedAt: '2026-12-06T12:00:00.000Z',
      available: true,
      source: 'teamwork-graph',
      warnings: [],
      creator: [{ ari: 'ari:cloud:identity::user/u1', accountId: 'u1', name: 'Alice' }],
      owners: [{ ari: 'ari:cloud:identity::user/u1', accountId: 'u1', name: 'Alice' }],
      contributors: [{ ari: 'ari:cloud:identity::user/u1', accountId: 'u1', name: 'Alice' }],
      linkedPages: [{ ari: 'ari:cloud:confluence:s:page/9', pageId: '9', title: 'SOP-FIN-043' }],
      actorTeams: [],
      spaceTeams: [],
      suggestedReviewers: [{ ari: 'ari:cloud:identity::user/u2', accountId: 'u2', name: 'Elena', teamName: 'Legal' }],
      relatedJiraItems: [],
      relatedPagesByContributors: [],
      snapshotHash: 'c'.repeat(64),
    };

    const entry = appendLedgerEntry([], {
      eventType: 'DRIFT_DETECTED',
      timestamp: '2026-12-06T12:00:00.000Z',
      pageId: doc.pageId,
      pageTitle: doc.title,
      pageVersion: 3,
      contentSha256: computeContentSha256(doc),
      profileId: 'FINANCE_SOX_PCI',
      actorAccountId: 'u1',
      actorDisplayName: 'Alice',
      sodStatus: 'SELF_APPROVAL_BLOCKED',
      twgSnapshotHash: twg.snapshotHash,
      complianceScore: 100,
      failedRuleIds: [],
      note: 'Automated drift detected on v3.',
    });

    const evalReport = evaluateSopCompliance({
      doc,
      profileId: 'FINANCE_SOX_PCI',
      twg,
      ledgerEntries: [entry],
      linkedCapas: [],
      currentActorAccountId: 'u1',
    });

    const driftDiff = computeClauseDriftDiff({
      baselineVersion: 2,
      currentVersion: 3,
      baselineText: 'Threshold $250,000',
      currentText: 'Threshold $500,000',
    });

    const downstreamRisks: DownstreamDependencyRisk[] = [
      {
        pageId: '3146019',
        title: 'SOP-FIN-043 Treasury Wire Limit Matrix',
        version: 1,
        state: 'ACTION_REQUIRED',
        score: 33,
        criticalFailures: 3,
        highFailures: 1,
        openCapaCount: 1,
        openCapaKeys: ['CLSD-7'],
      },
    ];

    const pack = buildEvidencePack({
      siteCloudId: 'cloud-1',
      doc,
      evaluation: evalReport,
      twg,
      linkedCapas: [],
      entries: [entry],
      driftDiff,
      downstreamDependencyRisks: downstreamRisks,
    });

    const md = formatEvidenceMarkdown(pack);
    assert.ok(md.includes('Cascading Downstream SOP Compliance Risks'));
    assert.ok(md.includes('CLSD-7'));
    assert.ok(md.includes('Clause-Level Compliance Drift Diff'));
    assert.ok(md.includes('$500,000'));

    const scriptPath = path.resolve(process.cwd(), 'scripts/verify-evidence.mjs');
    const workDir = mkdtempSync(path.join(tmpdir(), 'sop-diff-pack-'));
    try {
      const validFile = path.join(workDir, 'pack.json');
      writeFileSync(validFile, JSON.stringify(pack), 'utf8');
      const okOut = JSON.parse(
        execFileSync(process.execPath, [scriptPath, validFile], { encoding: 'utf8' })
      );
      assert.equal(okOut.valid, true);

      // Tampering with a single digit in driftDiff must fail pack digest check
      const tampered = {
        ...pack,
        driftDiff: { ...driftDiff, addedLines: ['Threshold $250,000'] },
      };
      const badFile = path.join(workDir, 'tampered.json');
      writeFileSync(badFile, JSON.stringify(tampered), 'utf8');
      const badRun = spawnSync(process.execPath, [scriptPath, badFile], { encoding: 'utf8' });
      assert.equal(badRun.status, 1);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
