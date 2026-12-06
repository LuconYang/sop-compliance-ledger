import { createHash } from 'node:crypto';
import { getIndustryProfile } from './profiles';
import {
  ComplianceState,
  IndustryProfileId,
  LedgerEntry,
  LinkedCapaRecord,
  RuleCheckResult,
  SodStatus,
  SopDocumentSnapshot,
  SopEvaluationReport,
  TwgImpactSnapshot,
} from './types';

export function stripHtmlToText(storageHtml: string): string {
  return storageHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export function extractHeadings(storageHtml: string): string[] {
  const headings: string[] = [];
  const headingRegex = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi;
  let match: RegExpExecArray | null;
  while ((match = headingRegex.exec(storageHtml)) !== null) {
    const cleaned = stripHtmlToText(match[1]).trim();
    if (cleaned) headings.push(cleaned);
  }
  // Also recognize table header cells or bold section markers in plain SOP docs
  const strongRegex = /<(strong|th)[^>]*>([\s\S]*?)<\/\1>/gi;
  while ((match = strongRegex.exec(storageHtml)) !== null) {
    const cleaned = stripHtmlToText(match[2]).trim();
    if (cleaned && cleaned.length <= 80) headings.push(cleaned);
  }
  return headings;
}

export function computeContentSha256(
  doc: Pick<SopDocumentSnapshot, 'pageId' | 'version' | 'title' | 'bodyStorageHtml'>
): string {
  const normalizedBody = stripHtmlToText(doc.bodyStorageHtml);
  const canonical = JSON.stringify({
    pageId: doc.pageId,
    version: doc.version,
    title: doc.title.trim(),
    normalizedBody,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function evaluateSegregationOfDuties(params: {
  lastAuthorAccountId: string;
  currentActorAccountId: string;
  twg: TwgImpactSnapshot;
  latestAttestation?: LedgerEntry;
  currentVersion: number;
  currentContentHash: string;
}): { status: SodStatus; message: string; canAttestNormally: boolean } {
  const {
    lastAuthorAccountId,
    currentActorAccountId,
    twg,
    latestAttestation,
    currentVersion,
    currentContentHash,
  } = params;

  const isAttestedForCurrentVersion =
    latestAttestation &&
    (latestAttestation.eventType === 'ATTESTED' ||
      latestAttestation.eventType === 'ATTESTED_WITH_EXCEPTION') &&
    latestAttestation.pageVersion === currentVersion &&
    latestAttestation.contentSha256 === currentContentHash;

  if (isAttestedForCurrentVersion) {
    if (latestAttestation.eventType === 'ATTESTED_WITH_EXCEPTION') {
      return {
        status: 'SELF_APPROVAL_EXCEPTION',
        message: `Attested under Break-Glass self-approval exception by ${latestAttestation.actorDisplayName}. Independent QA follow-up CAPA recommended.`,
        canAttestNormally: false,
      };
    }
    return {
      status: 'FOUR_EYES_VERIFIED',
      message: `Four-eyes segregation of duties verified: independently attested by ${latestAttestation.actorDisplayName}.`,
      canAttestNormally: true,
    };
  }

  const contributorAccountIds = new Set<string>(
    twg.contributors
      .map((c) => c.accountId ?? extractAccountIdFromAri(c.ari))
      .filter((id): id is string => Boolean(id))
  );

  const actorIsLastAuthor =
    Boolean(lastAuthorAccountId) && lastAuthorAccountId === currentActorAccountId;
  const actorIsSoleContributor =
    contributorAccountIds.size === 1 && contributorAccountIds.has(currentActorAccountId);

  if (actorIsLastAuthor || actorIsSoleContributor) {
    return {
      status: 'SELF_APPROVAL_BLOCKED',
      message:
        'Four-eyes SoD gate: current user authored/modified this SOP version. Standard sign-off is blocked; an independent reviewer or justified Break-Glass exception is required.',
      canAttestNormally: false,
    };
  }

  return {
    status: 'NOT_ATTESTED',
    message:
      'Current user is independent from the latest SOP editor and is eligible to perform standard four-eyes compliance attestation.',
    canAttestNormally: true,
  };
}

export function extractAccountIdFromAri(ari: string): string | undefined {
  const idx = ari.indexOf('user/');
  if (idx === -1) return undefined;
  return ari.slice(idx + 'user/'.length) || undefined;
}

export function evaluateSopCompliance(params: {
  doc: SopDocumentSnapshot;
  profileId: IndustryProfileId;
  twg: TwgImpactSnapshot;
  ledgerEntries: LedgerEntry[];
  linkedCapas: LinkedCapaRecord[];
  currentActorAccountId: string;
  evaluatedAt?: string;
}): SopEvaluationReport {
  const {
    doc,
    profileId,
    twg,
    ledgerEntries,
    linkedCapas,
    currentActorAccountId,
  } = params;
  const evaluatedAt = params.evaluatedAt ?? new Date().toISOString();
  const profile = getIndustryProfile(profileId);

  const plainText = stripHtmlToText(doc.bodyStorageHtml);
  const plainLower = plainText.toLowerCase();
  const headings = extractHeadings(doc.bodyStorageHtml);
  const headingsLower = headings.map((h) => h.toLowerCase());
  const contentSha256 = computeContentSha256(doc);

  const checks: RuleCheckResult[] = profile.rules.map((rule) => {
    const matchedHeading = headings.find((_, idx) =>
      rule.requiredHeadingPatterns.some((pattern) =>
        headingsLower[idx].includes(pattern.toLowerCase())
      )
    );

    const headingPassed = Boolean(matchedHeading);

    let patternPassed = true;
    let missingPatternDetail = '';
    if (rule.requiredContentPatterns && rule.requiredContentPatterns.length > 0) {
      for (const pat of rule.requiredContentPatterns) {
        const regex = new RegExp(pat, 'i');
        if (!regex.test(plainText)) {
          patternPassed = false;
          missingPatternDetail = `Missing required content pattern: /${pat}/i`;
          break;
        }
      }
    }

    // Fallback: if heading marker absent in short storage HTML, require explicit keyword + substantive length
    const fallbackHeadingHit =
      !headingPassed &&
      plainLower.length >= 120 &&
      rule.requiredHeadingPatterns.some((p) => plainLower.includes(p.toLowerCase()));

    const passed = (headingPassed || fallbackHeadingHit) && patternPassed;

    let evidence = '';
    if (passed) {
      evidence = matchedHeading
        ? `Verified section "${matchedHeading}" and mandatory control tokens.`
        : `Verified required control clause in document body.`;
    } else if (!headingPassed && !fallbackHeadingHit) {
      evidence = `Missing required section (${rule.requiredHeadingPatterns.slice(0, 3).join(' / ')}).`;
    } else {
      evidence = missingPatternDetail;
    }

    return {
      ruleId: rule.id,
      controlRef: rule.controlRef,
      title: rule.title,
      severity: rule.severity,
      passed,
      evidence,
      remediationHint: rule.remediationHint,
    };
  });

  // Governance check driven directly by Teamwork Graph ownership signal
  const isOrphanSop = twg.available && twg.owners.length === 0 && twg.creator.length === 0;
  if (profile.requireDesignatedOwner) {
    const hasOwner = twg.owners.length > 0;
    checks.push({
      ruleId: 'TWG-OWN-01',
      controlRef: 'TWG-GOV-OWNER',
      title: 'Designated SOP Owner in Teamwork Graph',
      severity: 'HIGH',
      passed: !twg.available || hasOwner,
      evidence: !twg.available
        ? 'Teamwork Graph unavailable; owner verification deferred.'
        : hasOwner
          ? `Teamwork Graph verified ${twg.owners.length} owner(s): ${twg.owners.map((o) => o.name).join(', ')}.`
          : 'No Confluence page owner registered in Teamwork Graph (orphan SOP risk).',
      remediationHint:
        'Assign an accountable SOP Owner in Confluence so Teamwork Graph tracks ownership across teams.',
    });
  }

  const totalChecks = checks.length;
  const passedChecks = checks.filter((c) => c.passed).length;
  const score = totalChecks === 0 ? 100 : Math.round((passedChecks / totalChecks) * 100);
  const criticalFailures = checks.filter((c) => !c.passed && c.severity === 'CRITICAL').length;
  const highFailures = checks.filter((c) => !c.passed && c.severity === 'HIGH').length;

  const latestAttestation = [...ledgerEntries]
    .reverse()
    .find(
      (e) =>
        e.eventType === 'ATTESTED' || e.eventType === 'ATTESTED_WITH_EXCEPTION'
    );

  const latestSubmission = [...ledgerEntries]
    .reverse()
    .find((e) => e.eventType === 'SUBMITTED_FOR_REVIEW');

  const sod = evaluateSegregationOfDuties({
    lastAuthorAccountId: doc.lastAuthorAccountId,
    currentActorAccountId,
    twg,
    latestAttestation,
    currentVersion: doc.version,
    currentContentHash: contentSha256,
  });

  const openCapaCount = linkedCapas.filter(
    (c) =>
      !c.latestTwgStatus ||
      !['done', 'closed', 'resolved'].includes(c.latestTwgStatus.toLowerCase())
  ).length;

  let state: ComplianceState;
  let nextReviewDueAt: string | undefined;

  const attestedCurrent =
    latestAttestation &&
    latestAttestation.pageVersion === doc.version &&
    latestAttestation.contentSha256 === contentSha256;

  if (criticalFailures > 0 || highFailures > 0) {
    state =
      latestAttestation && !attestedCurrent ? 'DRIFT_DETECTED' : 'ACTION_REQUIRED';
  } else if (attestedCurrent) {
    state = 'COMPLIANT';
    const due = new Date(
      Date.parse(latestAttestation.timestamp) +
        profile.reviewCycleDays * 24 * 60 * 60 * 1000
    );
    nextReviewDueAt = Number.isNaN(due.getTime()) ? undefined : due.toISOString();
  } else if (latestAttestation) {
    state = 'DRIFT_DETECTED';
  } else if (
    latestSubmission &&
    latestSubmission.pageVersion === doc.version &&
    latestSubmission.contentSha256 === contentSha256
  ) {
    state = 'PENDING_REVIEW';
  } else {
    state = 'PENDING_REVIEW';
  }

  return {
    pageId: doc.pageId,
    pageTitle: doc.title,
    pageVersion: doc.version,
    profileId: profile.id,
    profileName: profile.name,
    contentSha256,
    evaluatedAt,
    state,
    score,
    criticalFailures,
    highFailures,
    checks,
    sodStatus: sod.status,
    sodMessage: sod.message,
    isOrphanSop,
    lastAttestedVersion: latestAttestation?.pageVersion,
    nextReviewDueAt,
    impactSummary: {
      linkedPageCount: twg.linkedPages.length,
      contributorCount: twg.contributors.length,
      ownerCount: twg.owners.length,
      openCapaCount,
      actorTeamCount: twg.actorTeams.length,
    },
  };
}
