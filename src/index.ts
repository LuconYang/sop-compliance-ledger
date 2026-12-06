import Resolver from '@forge/resolver';
import { computeClauseDriftDiff, isControlledSopTitle } from './domain/diff';
import {
  computeContentSha256,
  evaluateSopCompliance,
  stripHtmlToText,
} from './domain/evaluator';
import {
  appendLedgerEntry,
  buildEvidencePack,
  formatEvidenceMarkdown,
  verifyLedgerChain,
} from './domain/ledger';
import { getIndustryProfile, listIndustryProfiles } from './domain/profiles';
import {
  DownstreamDependencyRisk,
  DriftDiffReport,
  IndustryProfileId,
  LedgerEntry,
  TwgImpactSnapshot,
} from './domain/types';
import {
  fetchSopDocument,
  fetchUserDisplayName,
  listSpaceSopDocuments,
} from './services/confluence';
import {
  createJiraCapaTicket,
  hydrateCapasWithTwgStatus,
  listAvailableJiraProjects,
} from './services/jiraCapa';
import {
  addPageCapa,
  getAttestedTextSnapshot,
  getEffectiveProfileId,
  getPageCapas,
  getPageLedger,
  getSpacePolicy,
  getSpaceTrackedSops,
  saveAttestedTextSnapshot,
  savePageLedger,
  saveSpacePolicy,
  upsertSpaceTrackedSop,
} from './services/storage';
import { fetchTwgImpactSnapshot } from './services/teamworkGraph';

const resolver = new Resolver();

interface ForgeExtensionContext {
  cloudId?: string;
  accountId?: string;
  moduleKey?: string;
  extension?: {
    content?: { id?: string };
    space?: { id?: string; key?: string };
  };
}

function getContextIds(ctx: ForgeExtensionContext) {
  return {
    cloudId: ctx.cloudId ?? '',
    accountId: ctx.accountId ?? '',
    pageId: ctx.extension?.content?.id ? String(ctx.extension.content.id) : '',
    spaceId: ctx.extension?.space?.id ? String(ctx.extension.space.id) : '',
    spaceKey: ctx.extension?.space?.key ?? '',
  };
}

function resolveActorNameFromTwg(
  accountId: string,
  twg: TwgImpactSnapshot
): string | undefined {
  const candidates = [...twg.owners, ...twg.contributors, ...twg.creator];
  const hit = candidates.find(
    (p) => p.accountId === accountId || p.ari.endsWith(`/${accountId}`)
  );
  return hit?.name;
}

async function resolveActorDisplayName(
  accountId: string,
  twg: TwgImpactSnapshot
): Promise<string> {
  return resolveActorNameFromTwg(accountId, twg) ?? fetchUserDisplayName(accountId);
}

const EMPTY_TWG_FALLBACK: Omit<TwgImpactSnapshot, 'queriedAt'> = {
  available: false,
  source: 'partial-fallback',
  warnings: [],
  creator: [],
  owners: [],
  contributors: [],
  linkedPages: [],
  actorTeams: [],
  spaceTeams: [],
  suggestedReviewers: [],
  relatedJiraItems: [],
  relatedPagesByContributors: [],
  snapshotHash: '0'.repeat(64),
};

async function evaluateDownstreamDependencies(params: {
  twg: TwgImpactSnapshot;
  profileId: IndustryProfileId;
  actorAccountId: string;
}): Promise<DownstreamDependencyRisk[]> {
  const targets = params.twg.linkedPages
    .filter((p) => Boolean(p.pageId))
    .slice(0, 5);
  if (targets.length === 0) return [];

  const results = await Promise.all(
    targets.map(async (linked): Promise<DownstreamDependencyRisk | null> => {
      const targetId = linked.pageId!;
      try {
        const [childDoc, childLedger, childCapas] = await Promise.all([
          fetchSopDocument(targetId, 'user'),
          getPageLedger(targetId),
          getPageCapas(targetId),
        ]);
        const hydratedCapas = hydrateCapasWithTwgStatus(
          childCapas,
          params.twg.relatedJiraItems
        );
        const childEval = evaluateSopCompliance({
          doc: childDoc,
          profileId: params.profileId,
          twg: { ...EMPTY_TWG_FALLBACK, queriedAt: new Date().toISOString() },
          ledgerEntries: childLedger,
          linkedCapas: hydratedCapas,
          currentActorAccountId: params.actorAccountId,
        });
        const openCapas = hydratedCapas.filter(
          (c) =>
            !c.latestTwgStatus ||
            !['done', 'closed', 'resolved'].includes(c.latestTwgStatus.toLowerCase())
        );
        return {
          pageId: childDoc.pageId,
          title: childDoc.title,
          version: childDoc.version,
          state: childEval.state,
          score: childEval.score,
          criticalFailures: childEval.criticalFailures,
          highFailures: childEval.highFailures,
          openCapaCount: openCapas.length,
          openCapaKeys: openCapas.map((c) => c.issueKey),
          webUrl: linked.webUrl ?? childDoc.webUrl,
        };
      } catch {
        return null;
      }
    })
  );

  return results.filter((r): r is DownstreamDependencyRisk => r !== null);
}

async function computeDriftDiffForPage(params: {
  pageId: string;
  currentVersion: number;
  currentContentSha256: string;
  currentBodyHtml: string;
}): Promise<DriftDiffReport | undefined> {
  const baseline = await getAttestedTextSnapshot(params.pageId);
  if (!baseline) return undefined;
  if (
    baseline.version === params.currentVersion &&
    baseline.contentSha256 === params.currentContentSha256
  ) {
    return undefined;
  }
  return computeClauseDriftDiff({
    baselineVersion: baseline.version,
    currentVersion: params.currentVersion,
    baselineText: baseline.normalizedText,
    currentText: stripHtmlToText(params.currentBodyHtml),
  });
}

async function computePageWorkspace(params: {
  cloudId: string;
  accountId: string;
  pageId: string;
  overrideProfileId?: IndustryProfileId;
  recordScan?: boolean;
}) {
  const doc = await fetchSopDocument(params.pageId, 'user');
  const spaceId = doc.spaceId;
  const policy = await getSpacePolicy(spaceId);
  const profileId =
    params.overrideProfileId ?? policy?.profileId ?? 'FINANCE_SOX_PCI';

  const [twg, existingLedger, storedCapas, jiraProjects] = await Promise.all([
    fetchTwgImpactSnapshot({
      cloudId: params.cloudId,
      pageId: doc.pageId,
      spaceId,
      actorAccountId: params.accountId,
      excludeEditorAccountId: doc.lastAuthorAccountId,
    }),
    getPageLedger(doc.pageId),
    getPageCapas(doc.pageId),
    listAvailableJiraProjects(),
  ]);

  const linkedCapas = hydrateCapasWithTwgStatus(storedCapas, twg.relatedJiraItems);

  let ledger = existingLedger;
  let evaluation = evaluateSopCompliance({
    doc,
    profileId,
    twg,
    ledgerEntries: ledger,
    linkedCapas,
    currentActorAccountId: params.accountId,
  });

  if (params.recordScan) {
    const actorName = await resolveActorDisplayName(params.accountId, twg);
    const failedRuleIds = evaluation.checks
      .filter((c) => !c.passed)
      .map((c) => c.ruleId);
    const nextEntry = appendLedgerEntry(ledger, {
      eventType:
        evaluation.state === 'DRIFT_DETECTED' ? 'DRIFT_DETECTED' : 'SCAN_RECORDED',
      pageId: doc.pageId,
      pageTitle: doc.title,
      pageVersion: doc.version,
      contentSha256: evaluation.contentSha256,
      profileId,
      actorAccountId: params.accountId,
      actorDisplayName: actorName,
      sodStatus: evaluation.sodStatus,
      twgSnapshotHash: twg.snapshotHash,
      complianceScore: evaluation.score,
      failedRuleIds,
      note:
        failedRuleIds.length === 0
          ? `Deterministic ${profileId} compliance scan passed (${evaluation.score}/100).`
          : `Detected ${failedRuleIds.length} compliance gap(s): ${failedRuleIds.join(', ')}.`,
    });
    ledger = await savePageLedger(doc.pageId, [...ledger, nextEntry]);
    evaluation = evaluateSopCompliance({
      doc,
      profileId,
      twg,
      ledgerEntries: ledger,
      linkedCapas,
      currentActorAccountId: params.accountId,
    });
  }

  const [driftDiff, downstreamDependencyRisks] = await Promise.all([
    computeDriftDiffForPage({
      pageId: doc.pageId,
      currentVersion: doc.version,
      currentContentSha256: evaluation.contentSha256,
      currentBodyHtml: doc.bodyStorageHtml,
    }),
    evaluateDownstreamDependencies({
      twg,
      profileId,
      actorAccountId: params.accountId,
    }),
  ]);

  const chainVerification = verifyLedgerChain(ledger);

  await upsertSpaceTrackedSop(spaceId, {
    pageId: doc.pageId,
    title: doc.title,
    version: doc.version,
    state: evaluation.state,
    score: evaluation.score,
    sodStatus: evaluation.sodStatus,
    isOrphanSop: evaluation.isOrphanSop,
    linkedPageCount: twg.linkedPages.length,
    openCapaCount: evaluation.impactSummary.openCapaCount,
    ledgerCount: ledger.length,
    headHash: chainVerification.headHash,
    lastEvaluatedAt: evaluation.evaluatedAt,
    lastAttestedVersion: evaluation.lastAttestedVersion,
    nextReviewDueAt: evaluation.nextReviewDueAt,
    webUrl: doc.webUrl,
  });

  // Partition TWG Jira items cleanly into SOP CAPA items vs other background work
  const capaKeySet = new Set(linkedCapas.map((c) => c.issueKey));
  const twgCapaItems = twg.relatedJiraItems.filter(
    (item) => capaKeySet.has(item.key) || /\[sop capa\]/i.test(item.summary)
  );
  const otherTwgJiraCount = Math.max(
    0,
    twg.relatedJiraItems.length - twgCapaItems.length
  );

  return {
    doc: {
      pageId: doc.pageId,
      spaceId: doc.spaceId,
      title: doc.title,
      version: doc.version,
      versionCreatedAt: doc.versionCreatedAt,
      lastAuthorAccountId: doc.lastAuthorAccountId,
      webUrl: doc.webUrl,
    },
    policy,
    profiles: listIndustryProfiles().map((p) => ({
      id: p.id,
      name: p.name,
      shortLabel: p.shortLabel,
      regulations: p.regulations,
      reviewCycleDays: p.reviewCycleDays,
    })),
    evaluation,
    driftDiff: driftDiff ?? null,
    downstreamDependencyRisks,
    twg,
    twgCapaItems,
    otherTwgJiraCount,
    linkedCapas,
    ledger,
    chainVerification,
    jira: jiraProjects,
  };
}

resolver.define('getPageComplianceState', async (req) => {
  const { cloudId, accountId, pageId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  const payload = (req.payload ?? {}) as {
    pageId?: string;
    recordScan?: boolean;
  };
  const targetPageId = payload.pageId || pageId;
  if (!targetPageId) {
    throw new Error('Missing Confluence page context.');
  }
  return computePageWorkspace({
    cloudId,
    accountId,
    pageId: targetPageId,
    recordScan: Boolean(payload.recordScan),
  });
});

resolver.define('submitSopForReview', async (req) => {
  const { cloudId, accountId, pageId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  const payload = (req.payload ?? {}) as { note?: string };
  if (!pageId) throw new Error('Missing Confluence page context.');

  const doc = await fetchSopDocument(pageId, 'user');
  const profileId = await getEffectiveProfileId(doc.spaceId);
  const [twg, ledger, storedCapas] = await Promise.all([
    fetchTwgImpactSnapshot({
      cloudId,
      pageId: doc.pageId,
      spaceId: doc.spaceId,
      actorAccountId: accountId,
      excludeEditorAccountId: doc.lastAuthorAccountId,
    }),
    getPageLedger(doc.pageId),
    getPageCapas(doc.pageId),
  ]);
  const actorName = await resolveActorDisplayName(accountId, twg);

  const evaluation = evaluateSopCompliance({
    doc,
    profileId,
    twg,
    ledgerEntries: ledger,
    linkedCapas: storedCapas,
    currentActorAccountId: accountId,
  });

  const failedRuleIds = evaluation.checks
    .filter((c) => !c.passed)
    .map((c) => c.ruleId);

  const entry = appendLedgerEntry(ledger, {
    eventType: 'SUBMITTED_FOR_REVIEW',
    pageId: doc.pageId,
    pageTitle: doc.title,
    pageVersion: doc.version,
    contentSha256: evaluation.contentSha256,
    profileId,
    actorAccountId: accountId,
    actorDisplayName: actorName,
    sodStatus: evaluation.sodStatus,
    twgSnapshotHash: twg.snapshotHash,
    complianceScore: evaluation.score,
    failedRuleIds,
    note:
      (payload.note ?? '').trim() ||
      `Submitted SOP v${doc.version} for independent four-eyes compliance review.`,
  });

  await savePageLedger(doc.pageId, [...ledger, entry]);

  return computePageWorkspace({
    cloudId,
    accountId,
    pageId: doc.pageId,
    recordScan: false,
  });
});

resolver.define('attestSopVersion', async (req) => {
  const { cloudId, accountId, pageId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  const payload = (req.payload ?? {}) as {
    note?: string;
    breakGlassException?: boolean;
    exceptionJustification?: string;
  };
  if (!pageId) throw new Error('Missing Confluence page context.');

  const doc = await fetchSopDocument(pageId, 'user');
  const profileId = await getEffectiveProfileId(doc.spaceId);
  const [twg, ledger, storedCapas] = await Promise.all([
    fetchTwgImpactSnapshot({
      cloudId,
      pageId: doc.pageId,
      spaceId: doc.spaceId,
      actorAccountId: accountId,
      excludeEditorAccountId: doc.lastAuthorAccountId,
    }),
    getPageLedger(doc.pageId),
    getPageCapas(doc.pageId),
  ]);
  const actorName = await resolveActorDisplayName(accountId, twg);

  const evaluation = evaluateSopCompliance({
    doc,
    profileId,
    twg,
    ledgerEntries: ledger,
    linkedCapas: storedCapas,
    currentActorAccountId: accountId,
  });

  if (evaluation.criticalFailures > 0 || evaluation.highFailures > 0) {
    throw new Error(
      `Attestation blocked: resolve ${evaluation.criticalFailures} CRITICAL and ${evaluation.highFailures} HIGH compliance failures first.`
    );
  }

  const isSelfApproval = evaluation.sodStatus === 'SELF_APPROVAL_BLOCKED';
  if (isSelfApproval && !payload.breakGlassException) {
    throw new Error(
      'Segregation of Duties (Four-Eyes) blocked self-approval. Ask an independent reviewer to attest, or supply a mandatory Break-Glass justification.'
    );
  }

  const justification = (payload.exceptionJustification ?? '').trim();
  if (isSelfApproval && justification.length < 20) {
    throw new Error(
      'Break-Glass emergency self-approval requires a written audit justification of at least 20 characters.'
    );
  }

  const entry = appendLedgerEntry(ledger, {
    eventType: isSelfApproval ? 'ATTESTED_WITH_EXCEPTION' : 'ATTESTED',
    pageId: doc.pageId,
    pageTitle: doc.title,
    pageVersion: doc.version,
    contentSha256: evaluation.contentSha256,
    profileId,
    actorAccountId: accountId,
    actorDisplayName: actorName,
    sodStatus: isSelfApproval
      ? 'SELF_APPROVAL_EXCEPTION'
      : 'FOUR_EYES_VERIFIED',
    twgSnapshotHash: twg.snapshotHash,
    complianceScore: evaluation.score,
    failedRuleIds: [],
    note: isSelfApproval
      ? `[BREAK-GLASS EXCEPTION] ${justification}`
      : (payload.note ?? '').trim() ||
        `Independent four-eyes attestation completed for SOP v${doc.version}.`,
  });

  await Promise.all([
    savePageLedger(doc.pageId, [...ledger, entry]),
    saveAttestedTextSnapshot(doc.pageId, {
      version: doc.version,
      contentSha256: evaluation.contentSha256,
      normalizedText: stripHtmlToText(doc.bodyStorageHtml),
      attestedAt: entry.timestamp,
    }),
  ]);

  return computePageWorkspace({
    cloudId,
    accountId,
    pageId: doc.pageId,
    recordScan: false,
  });
});

resolver.define('createCapaForPage', async (req) => {
  const { cloudId, accountId, pageId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  const payload = (req.payload ?? {}) as {
    projectKey?: string;
    extraNotes?: string;
  };
  if (!pageId) throw new Error('Missing Confluence page context.');
  if (!payload.projectKey) throw new Error('Select a target Jira project key.');

  const doc = await fetchSopDocument(pageId, 'user');
  const profileId = await getEffectiveProfileId(doc.spaceId);
  const profile = getIndustryProfile(profileId);
  const [twg, ledger, storedCapas] = await Promise.all([
    fetchTwgImpactSnapshot({
      cloudId,
      pageId: doc.pageId,
      spaceId: doc.spaceId,
      actorAccountId: accountId,
      excludeEditorAccountId: doc.lastAuthorAccountId,
    }),
    getPageLedger(doc.pageId),
    getPageCapas(doc.pageId),
  ]);
  const actorName = await resolveActorDisplayName(accountId, twg);

  const evaluation = evaluateSopCompliance({
    doc,
    profileId,
    twg,
    ledgerEntries: ledger,
    linkedCapas: storedCapas,
    currentActorAccountId: accountId,
  });

  const failedChecks = evaluation.checks.filter((c) => !c.passed);
  const createdCapa = await createJiraCapaTicket({
    projectKey: payload.projectKey,
    pageId: doc.pageId,
    pageTitle: doc.title,
    pageVersion: doc.version,
    pageUrl: doc.webUrl,
    profileName: profile.name,
    failedChecks,
    actorAccountId: accountId,
    extraNotes: payload.extraNotes,
  });

  await addPageCapa(doc.pageId, createdCapa);

  const entry = appendLedgerEntry(ledger, {
    eventType: 'CAPA_CREATED',
    pageId: doc.pageId,
    pageTitle: doc.title,
    pageVersion: doc.version,
    contentSha256: evaluation.contentSha256,
    profileId,
    actorAccountId: accountId,
    actorDisplayName: actorName,
    sodStatus: evaluation.sodStatus,
    twgSnapshotHash: twg.snapshotHash,
    complianceScore: evaluation.score,
    failedRuleIds: failedChecks.map((c) => c.ruleId),
    note: `Opened Jira CAPA ${createdCapa.issueKey} in project ${createdCapa.projectKey}.`,
  });
  await savePageLedger(doc.pageId, [...ledger, entry]);

  return {
    createdCapa,
    workspace: await computePageWorkspace({
      cloudId,
      accountId,
      pageId: doc.pageId,
      recordScan: false,
    }),
  };
});

resolver.define('exportEvidencePack', async (req) => {
  const { cloudId, accountId, pageId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  if (!pageId) throw new Error('Missing Confluence page context.');

  const doc = await fetchSopDocument(pageId, 'user');
  const profileId = await getEffectiveProfileId(doc.spaceId);
  const [twg, ledger, storedCapas] = await Promise.all([
    fetchTwgImpactSnapshot({
      cloudId,
      pageId: doc.pageId,
      spaceId: doc.spaceId,
      actorAccountId: accountId,
      excludeEditorAccountId: doc.lastAuthorAccountId,
    }),
    getPageLedger(doc.pageId),
    getPageCapas(doc.pageId),
  ]);

  const linkedCapas = hydrateCapasWithTwgStatus(storedCapas, twg.relatedJiraItems);
  const evaluation = evaluateSopCompliance({
    doc,
    profileId,
    twg,
    ledgerEntries: ledger,
    linkedCapas,
    currentActorAccountId: accountId,
  });

  const [driftDiff, downstreamDependencyRisks] = await Promise.all([
    computeDriftDiffForPage({
      pageId: doc.pageId,
      currentVersion: doc.version,
      currentContentSha256: evaluation.contentSha256,
      currentBodyHtml: doc.bodyStorageHtml,
    }),
    evaluateDownstreamDependencies({
      twg,
      profileId,
      actorAccountId: accountId,
    }),
  ]);

  const pack = buildEvidencePack({
    siteCloudId: cloudId,
    doc,
    evaluation,
    twg,
    linkedCapas,
    entries: ledger,
    driftDiff,
    downstreamDependencyRisks,
  });

  return {
    pack,
    jsonText: JSON.stringify(pack, null, 2),
    markdownText: formatEvidenceMarkdown(pack),
  };
});

resolver.define('getSpaceDashboard', async (req) => {
  const { cloudId, accountId, spaceId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  if (!spaceId) throw new Error('Missing Confluence space context.');

  const [policy, spaceListing, trackedMap, jiraProjects] = await Promise.all([
    getSpacePolicy(spaceId),
    listSpaceSopDocuments(spaceId, 25),
    getSpaceTrackedSops(spaceId),
    listAvailableJiraProjects(),
  ]);

  const profileId: IndustryProfileId = policy?.profileId ?? 'FINANCE_SOX_PCI';
  const profile = getIndustryProfile(profileId);

  const pageRows = await Promise.all(
    spaceListing.pages.map(async (doc) => {
      const [ledger, capas] = await Promise.all([
        getPageLedger(doc.pageId),
        getPageCapas(doc.pageId),
      ]);
      const cached = trackedMap[doc.pageId];
      const evalReport = evaluateSopCompliance({
        doc,
        profileId,
        twg: { ...EMPTY_TWG_FALLBACK, queriedAt: new Date().toISOString() },
        ledgerEntries: ledger,
        linkedCapas: capas,
        currentActorAccountId: accountId,
      });
      const chain = verifyLedgerChain(ledger);
      const isControlledSop =
        isControlledSopTitle(doc.title) || ledger.length > 0 || capas.length > 0;
      return {
        pageId: doc.pageId,
        title: doc.title,
        version: doc.version,
        isControlledSop,
        state: evalReport.state,
        score: evalReport.score,
        criticalFailures: evalReport.criticalFailures,
        highFailures: evalReport.highFailures,
        sodStatus: evalReport.sodStatus,
        isOrphanSop: cached?.isOrphanSop ?? false,
        linkedPageCount: cached?.linkedPageCount ?? 0,
        openCapaCount: evalReport.impactSummary.openCapaCount,
        capaKeys: capas.map((c) => c.issueKey),
        ledgerCount: ledger.length,
        chainValid: chain.valid,
        headHash: chain.headHash,
        lastAttestedVersion: evalReport.lastAttestedVersion,
        nextReviewDueAt: evalReport.nextReviewDueAt,
        webUrl: doc.webUrl,
      };
    })
  );

  const firstControlled =
    pageRows.find((r) => r.isControlledSop) ?? pageRows[0];
  const spaceTwg = firstControlled
    ? await fetchTwgImpactSnapshot({
        cloudId,
        pageId: firstControlled.pageId,
        spaceId,
        actorAccountId: accountId,
      })
    : null;

  const allSpaceCapaKeys = new Set(pageRows.flatMap((r) => r.capaKeys));
  const twgCapaItems = spaceTwg
    ? spaceTwg.relatedJiraItems.filter(
        (item) =>
          allSpaceCapaKeys.has(item.key) || /\[sop capa\]/i.test(item.summary)
      )
    : [];
  const otherJiraCount = spaceTwg
    ? Math.max(0, spaceTwg.relatedJiraItems.length - twgCapaItems.length)
    : 0;

  return {
    spaceId,
    spaceName: spaceListing.spaceName ?? spaceListing.spaceKey ?? spaceId,
    spaceKey: spaceListing.spaceKey ?? '',
    policy: policy ?? {
      spaceId,
      profileId,
      updatedAt: new Date().toISOString(),
      updatedByAccountId: accountId,
    },
    activeProfile: {
      id: profile.id,
      name: profile.name,
      shortLabel: profile.shortLabel,
      regulations: profile.regulations,
      reviewCycleDays: profile.reviewCycleDays,
    },
    profiles: listIndustryProfiles().map((p) => ({
      id: p.id,
      name: p.name,
      shortLabel: p.shortLabel,
      regulations: p.regulations,
      reviewCycleDays: p.reviewCycleDays,
    })),
    pages: pageRows,
    twgOverview: spaceTwg
      ? {
          available: spaceTwg.available,
          actorTeamCount: spaceTwg.actorTeams.length,
          actorTeams: spaceTwg.actorTeams,
          spaceTeams: spaceTwg.spaceTeams,
          suggestedReviewers: spaceTwg.suggestedReviewers,
          capaJiraItems: twgCapaItems,
          otherJiraCount,
        }
      : null,
    jira: jiraProjects,
  };
});

resolver.define('updateSpacePolicy', async (req) => {
  const { accountId, spaceId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  const payload = (req.payload ?? {}) as {
    profileId?: IndustryProfileId;
    defaultJiraProjectKey?: string;
  };
  if (!spaceId) throw new Error('Missing Confluence space context.');
  const profile = getIndustryProfile(payload.profileId);

  return saveSpacePolicy({
    spaceId,
    profileId: profile.id,
    defaultJiraProjectKey: payload.defaultJiraProjectKey || undefined,
    updatedAt: new Date().toISOString(),
    updatedByAccountId: accountId,
  });
});

resolver.define('getBannerSummary', async (req) => {
  const { cloudId, accountId, pageId } = getContextIds(
    req.context as ForgeExtensionContext
  );
  if (!pageId) throw new Error('Missing Confluence page context.');
  const workspace = await computePageWorkspace({
    cloudId,
    accountId,
    pageId,
    recordScan: false,
  });
  const latestAttestation: LedgerEntry | undefined = [...workspace.ledger]
    .reverse()
    .find(
      (e) =>
        e.eventType === 'ATTESTED' || e.eventType === 'ATTESTED_WITH_EXCEPTION'
    );
  const cascadingRiskCount = workspace.downstreamDependencyRisks.filter(
    (d) =>
      d.state === 'ACTION_REQUIRED' ||
      d.state === 'DRIFT_DETECTED' ||
      d.openCapaCount > 0
  ).length;

  return {
    title: workspace.doc.title,
    version: workspace.doc.version,
    profileName: workspace.evaluation.profileName,
    state: workspace.evaluation.state,
    score: workspace.evaluation.score,
    contentSha256: workspace.evaluation.contentSha256,
    sodStatus: workspace.evaluation.sodStatus,
    chainValid: workspace.chainVerification.valid,
    headHash: workspace.chainVerification.headHash,
    ledgerCount: workspace.ledger.length,
    nextReviewDueAt: workspace.evaluation.nextReviewDueAt,
    ownerNames: workspace.twg.owners.map((o) => o.name),
    linkedPageCount: workspace.twg.linkedPages.length,
    openCapaCount: workspace.evaluation.impactSummary.openCapaCount,
    cascadingRiskCount,
    driftDiffSummary: workspace.driftDiff?.summary ?? null,
    latestAttestation: latestAttestation
      ? {
          actorDisplayName: latestAttestation.actorDisplayName,
          timestamp: latestAttestation.timestamp,
          pageVersion: latestAttestation.pageVersion,
          eventType: latestAttestation.eventType,
        }
      : null,
  };
});

/**
 * Trigger handler for avi:confluence:updated:page
 * Automatically records cryptographic drift entries whenever a previously enrolled SOP changes.
 */
export async function onPageUpdated(event: {
  eventType?: string;
  atlassianId?: string;
  content?: { id?: string; title?: string; space?: { id?: string } };
}) {
  const pageId = event.content?.id ? String(event.content.id) : '';
  if (!pageId) return;

  try {
    const existingLedger = await getPageLedger(pageId);
    if (existingLedger.length === 0) return;

    const doc = await fetchSopDocument(pageId, 'app');
    const profileId = await getEffectiveProfileId(doc.spaceId);
    const contentSha256 = computeContentSha256(doc);
    const lastEntry = existingLedger[existingLedger.length - 1];

    if (
      lastEntry.pageVersion === doc.version &&
      lastEntry.contentSha256 === contentSha256
    ) {
      return;
    }

    const diff = await computeDriftDiffForPage({
      pageId: doc.pageId,
      currentVersion: doc.version,
      currentContentSha256: contentSha256,
      currentBodyHtml: doc.bodyStorageHtml,
    });

    const driftNote = diff
      ? `Automated drift on v${doc.version}: ${diff.summary}`
      : `Automated drift detected on Confluence update to v${doc.version}; prior attestation invalidated until independent review.`;

    const nextEntry = appendLedgerEntry(existingLedger, {
      eventType: 'DRIFT_DETECTED',
      pageId: doc.pageId,
      pageTitle: doc.title,
      pageVersion: doc.version,
      contentSha256,
      profileId,
      actorAccountId: event.atlassianId ?? doc.lastAuthorAccountId ?? 'system',
      actorDisplayName: event.atlassianId
        ? `Editor (${event.atlassianId.slice(-6)})`
        : 'Confluence Page Update',
      sodStatus: 'NOT_ATTESTED',
      twgSnapshotHash: '0'.repeat(64),
      complianceScore: lastEntry.complianceScore,
      failedRuleIds: [],
      note: driftNote,
    });

    await savePageLedger(pageId, [...existingLedger, nextEntry]);
  } catch (err) {
    console.error('SOP_TRIGGER_ERROR', err instanceof Error ? err.message : String(err));
  }
}

export const handler = resolver.getDefinitions();
