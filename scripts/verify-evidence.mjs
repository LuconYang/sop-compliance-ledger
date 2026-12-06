#!/usr/bin/env node
/**
 * Independent offline verifier for SOP Compliance Ledger Evidence Packs.
 * Zero third-party dependencies -- uses Node.js built-in crypto & fs modules only.
 *
 * Usage:
 *   node scripts/verify-evidence.mjs <path-to-evidence-pack.json>
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const GENESIS_HASH = '0'.repeat(64);

function computeEntryHash(entry) {
  const canonical = JSON.stringify({
    sequence: entry.sequence,
    eventType: entry.eventType,
    timestamp: entry.timestamp,
    pageId: entry.pageId,
    pageTitle: entry.pageTitle,
    pageVersion: entry.pageVersion,
    contentSha256: entry.contentSha256,
    profileId: entry.profileId,
    actorAccountId: entry.actorAccountId,
    actorDisplayName: entry.actorDisplayName,
    sodStatus: entry.sodStatus,
    twgSnapshotHash: entry.twgSnapshotHash,
    complianceScore: entry.complianceScore,
    failedRuleIds: entry.failedRuleIds,
    note: entry.note,
    prevHash: entry.prevHash,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function verifyEvidencePackObject(pack) {
  const errors = [];

  if (!pack || pack.schemaVersion !== 'sop-evidence-pack/v1') {
    errors.push('Invalid or unsupported Evidence Pack schemaVersion.');
    return { valid: false, errors };
  }

  // 1. Verify top-level pack SHA-256 digest
  const { packDigestSha256, ...unsignedPack } = pack;
  const recomputedPackDigest = createHash('sha256')
    .update(JSON.stringify(unsignedPack), 'utf8')
    .digest('hex');

  if (recomputedPackDigest !== packDigestSha256) {
    errors.push(
      `Pack digest mismatch: expected ${packDigestSha256}, recomputed ${recomputedPackDigest}.`
    );
  }

  // 2. Verify SHA-256 hash chain entry by entry
  const entries = Array.isArray(pack.auditLedger?.entries)
    ? pack.auditLedger.entries
    : [];
  let expectedPrevHash = GENESIS_HASH;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const expectedSeq = i + 1;
    if (entry.sequence !== expectedSeq) {
      errors.push(`Sequence break at index ${i}: expected ${expectedSeq}, found ${entry.sequence}.`);
      break;
    }
    if (entry.prevHash !== expectedPrevHash) {
      errors.push(`prevHash mismatch at sequence ${entry.sequence}.`);
      break;
    }
    const recomputedEntryHash = computeEntryHash(entry);
    if (recomputedEntryHash !== entry.entryHash) {
      errors.push(
        `Entry tamper detected at sequence ${entry.sequence}: stored=${entry.entryHash}, recomputed=${recomputedEntryHash}.`
      );
      break;
    }
    expectedPrevHash = entry.entryHash;
  }

  // 3. Verify headHash matches last entry
  const expectedHead = entries.length > 0 ? entries[entries.length - 1].entryHash : GENESIS_HASH;
  if (pack.auditLedger?.headHash !== expectedHead) {
    errors.push(
      `Ledger headHash mismatch: stored=${pack.auditLedger?.headHash}, expected=${expectedHead}.`
    );
  }

  return {
    valid: errors.length === 0,
    entryCount: entries.length,
    headHash: expectedHead,
    packDigestSha256: recomputedPackDigest,
    documentTitle: pack.document?.title ?? 'Unknown',
    documentVersion: pack.document?.currentVersion,
    complianceState: pack.evaluation?.state,
    sodStatus: pack.evaluation?.sodStatus,
    errors,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: node scripts/verify-evidence.mjs <evidence-pack.json>');
    process.exit(2);
  }
  const raw = readFileSync(filePath, 'utf8');
  const pack = JSON.parse(raw);
  const report = verifyEvidencePackObject(pack);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.valid ? 0 : 1);
}
