import React, { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Code,
  CodeBlock,
  Heading,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  TextArea,
  xcss,
} from '@forge/react';
import { invoke, requestTeamworkGraph } from '@forge/bridge';
import {
  PageWorkspacePayload,
  shortHash,
  shortIso,
  sodToLozenge,
  stateToLozenge,
} from './uiHelpers';

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.150',
});

const itemCardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.100',
  padding: 'space.100',
});

export const BylineWorkbench: React.FC = () => {
  const [data, setData] = useState<PageWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [noticeMsg, setNoticeMsg] = useState<string>('');
  const [bridgeTwgOk, setBridgeTwgOk] = useState<boolean | null>(null);

  const [reviewNote, setReviewNote] = useState('');
  const [useBreakGlass, setUseBreakGlass] = useState(false);
  const [breakGlassReason, setBreakGlassReason] = useState('');

  const [selectedProjectKey, setSelectedProjectKey] = useState<string>('');
  const [capaNotes, setCapaNotes] = useState('');

  const [evidenceExport, setEvidenceExport] = useState<{
    jsonText: string;
    markdownText: string;
    packDigest: string;
  } | null>(null);
  const [exportFormat, setExportFormat] = useState<'markdown' | 'json'>('markdown');

  const loadWorkspace = useCallback(async (recordScan = false) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [res, ping] = await Promise.all([
        invoke<PageWorkspacePayload>('getPageComplianceState', { recordScan }),
        requestTeamworkGraph('query sopledger_uiPing { __typename }')
          .then((r) => Boolean(r?.data && !r?.errors?.length))
          .catch(() => false),
      ]);
      const payload = res as PageWorkspacePayload;
      setData(payload);
      setBridgeTwgOk(ping);
      if (payload.policy?.defaultJiraProjectKey) {
        setSelectedProjectKey(payload.policy.defaultJiraProjectKey);
      } else if (payload.jira.projects.length > 0) {
        setSelectedProjectKey((prev) => prev || payload.jira.projects[0].key);
      }
      if (recordScan) {
        setNoticeMsg(`Recorded immutable compliance scan for SOP v${payload.doc.version}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(false);
  }, [loadWorkspace]);

  const handleSubmitReview = async () => {
    setBusyAction('submit');
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const updated = (await invoke<PageWorkspacePayload>('submitSopForReview', {
        note: reviewNote,
      })) as PageWorkspacePayload;
      setData(updated);
      setReviewNote('');
      setNoticeMsg('SOP version submitted for independent four-eyes compliance review.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleAttest = async () => {
    setBusyAction('attest');
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const updated = (await invoke<PageWorkspacePayload>('attestSopVersion', {
        note: reviewNote,
        breakGlassException: useBreakGlass,
        exceptionJustification: breakGlassReason,
      })) as PageWorkspacePayload;
      setData(updated);
      setReviewNote('');
      setBreakGlassReason('');
      setUseBreakGlass(false);
      setNoticeMsg(
        `SOP v${updated.doc.version} attested and sealed into SHA-256 audit ledger.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleCreateCapa = async () => {
    if (!selectedProjectKey) {
      setErrorMsg('Please select a target Jira project first.');
      return;
    }
    setBusyAction('capa');
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const res = (await invoke('createCapaForPage', {
        projectKey: selectedProjectKey,
        extraNotes: capaNotes,
      })) as {
        createdCapa: { issueKey: string };
        workspace: PageWorkspacePayload;
      };
      setData(res.workspace);
      setCapaNotes('');
      setNoticeMsg(
        `Created Jira CAPA ${res.createdCapa.issueKey} and sealed reference into audit ledger.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  const handleExportEvidence = async () => {
    setBusyAction('export');
    setErrorMsg('');
    try {
      const res = (await invoke('exportEvidencePack')) as {
        jsonText: string;
        markdownText: string;
        pack: { packDigestSha256: string };
      };
      setEvidenceExport({
        jsonText: res.jsonText,
        markdownText: res.markdownText,
        packDigest: res.pack.packDigestSha256,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction('');
    }
  };

  if (loading && !data) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Evaluating SOP compliance and querying Teamwork Graph...</Text>
        </Inline>
      </Box>
    );
  }

  if (!data) {
    return (
      <Box padding="space.200">
        <SectionMessage appearance="error" title="Unable to load SOP compliance workbench">
          <Text>{errorMsg || 'Missing Confluence page context.'}</Text>
        </SectionMessage>
      </Box>
    );
  }

  const stateBadge = stateToLozenge(data.evaluation.state);
  const sodBadge = sodToLozenge(data.evaluation.sodStatus);
  const isSelfBlocked = data.evaluation.sodStatus === 'SELF_APPROVAL_BLOCKED';
  const hasBlockingGaps =
    data.evaluation.criticalFailures > 0 || data.evaluation.highFailures > 0;
  const projectOptions = data.jira.projects.map((p) => ({
    label: `${p.key} -- ${p.name}`,
    value: p.key,
  }));

  const riskyDownstream = data.downstreamDependencyRisks.filter(
    (d) =>
      d.state === 'ACTION_REQUIRED' ||
      d.state === 'DRIFT_DETECTED' ||
      d.openCapaCount > 0
  );

  const diffPreviewLines = data.driftDiff
    ? [
        ...data.driftDiff.removedLines.map((l) => `- ${l}`),
        ...data.driftDiff.addedLines.map((l) => `+ ${l}`),
      ].join('\n')
    : '';

  return (
    <Box padding="space.150">
      <Stack space="space.150">
        {/* Header Summary Card */}
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Inline spread="space-between" alignBlock="center" shouldWrap>
              <Heading as="h4">SOP Compliance Ledger</Heading>
              <Inline space="space.075" shouldWrap>
                <Lozenge appearance={stateBadge.appearance}>{stateBadge.label}</Lozenge>
                <Lozenge appearance={sodBadge.appearance}>{sodBadge.label}</Lozenge>
              </Inline>
            </Inline>

            <Text>
              Profile: {data.evaluation.profileName} | Version: v{data.doc.version} |
              Score: {data.evaluation.score}/100
            </Text>

            <ProgressBar
              ariaLabel="Compliance score"
              value={data.evaluation.score / 100}
              appearance={data.evaluation.score >= 100 ? 'success' : 'default'}
            />

            <Inline spread="space-between" alignBlock="center" shouldWrap>
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Text>
                  SHA-256: <Code>{shortHash(data.evaluation.contentSha256, 14)}</Code>
                </Text>
                <Tag
                  text={
                    data.twg.available && bridgeTwgOk !== false
                      ? 'TWG Connected'
                      : 'TWG Partial'
                  }
                  color={data.twg.available ? 'greenLight' : 'yellowLight'}
                />
                {riskyDownstream.length > 0 ? (
                  <Tag
                    text={`Cascading Risk: ${riskyDownstream.length}`}
                    color="redLight"
                  />
                ) : null}
              </Inline>
              <Button
                appearance="subtle"
                isDisabled={loading}
                onClick={() => void loadWorkspace(true)}
              >
                {loading ? 'Scanning...' : 'Record Scan'}
              </Button>
            </Inline>
          </Stack>
        </Box>

        {errorMsg ? (
          <SectionMessage appearance="error" title="Action blocked">
            <Text>{errorMsg}</Text>
          </SectionMessage>
        ) : null}

        {noticeMsg ? (
          <SectionMessage appearance="success" title="Recorded">
            <Text>{noticeMsg}</Text>
          </SectionMessage>
        ) : null}

        <Tabs id="sop-byline-tabs">
          <TabList>
            <Tab>Controls ({data.evaluation.checks.length})</Tab>
            <Tab>
              TWG Impact ({data.twg.linkedPages.length + data.linkedCapas.length})
            </Tab>
            <Tab>Sign-Off</Tab>
            <Tab>Ledger ({data.ledger.length})</Tab>
          </TabList>

          {/* Tab 1: Controls + Clause-Level Drift Diff + Cascading Risk */}
          <TabPanel>
            <Box paddingBlockStart="space.100">
              <Stack space="space.100">
                {data.evaluation.state === 'DRIFT_DETECTED' ? (
                  <SectionMessage
                    appearance="warning"
                    title={`Compliance drift since attested v${data.evaluation.lastAttestedVersion ?? '?'}`}
                  >
                    <Stack space="space.075">
                      <Text>
                        {data.driftDiff
                          ? data.driftDiff.summary
                          : `Content changed after prior attestation. Re-verify controls and complete four-eyes sign-off for v${data.doc.version}.`}
                      </Text>
                      {diffPreviewLines ? (
                        <CodeBlock language="diff" text={diffPreviewLines} />
                      ) : null}
                    </Stack>
                  </SectionMessage>
                ) : null}

                {riskyDownstream.length > 0 ? (
                  <SectionMessage
                    appearance="warning"
                    title={`Cascading Dependency Risk (${riskyDownstream.length} linked SOP)`}
                  >
                    <Stack space="space.050">
                      {riskyDownstream.map((dep) => (
                        <Text key={dep.pageId}>
                          {dep.title}: {dep.state} ({dep.score}/100, {dep.criticalFailures}{' '}
                          CRITICAL
                          {dep.openCapaKeys.length > 0
                            ? `, Open CAPA: ${dep.openCapaKeys.join(', ')}`
                            : ''}
                          )
                        </Text>
                      ))}
                    </Stack>
                  </SectionMessage>
                ) : null}

                {data.evaluation.checks.map((check) => (
                  <Box key={check.ruleId} xcss={itemCardStyle}>
                    <Stack space="space.050">
                      <Inline spread="space-between" alignBlock="center">
                        <Inline space="space.075" alignBlock="center">
                          <Lozenge appearance={check.passed ? 'success' : 'removed'}>
                            {check.passed ? 'PASS' : 'FAIL'}
                          </Lozenge>
                          <Text>
                            {check.ruleId} -- {check.title}
                          </Text>
                        </Inline>
                        <Badge
                          appearance={
                            check.severity === 'CRITICAL' ? 'important' : 'default'
                          }
                        >
                          {check.severity}
                        </Badge>
                      </Inline>
                      <Text>
                        Ref: {check.controlRef} | {check.evidence}
                      </Text>
                      {!check.passed ? (
                        <Text>Remediation: {check.remediationHint}</Text>
                      ) : null}
                    </Stack>
                  </Box>
                ))}
              </Stack>
            </Box>
          </TabPanel>

          {/* Tab 2: Teamwork Graph Cross-Product Impact & Cascading Dependencies */}
          <TabPanel>
            <Box paddingBlockStart="space.100">
              <Stack space="space.150">
                <Box xcss={itemCardStyle}>
                  <Stack space="space.075">
                    <Heading as="h5">Teamwork Graph Governance Signals</Heading>
                    <Text>
                      Owners:{' '}
                      {data.twg.owners.map((o) => o.name).join(', ') ||
                        'None (Orphan SOP risk)'}
                    </Text>
                    <Text>
                      Contributors:{' '}
                      {data.twg.contributors.map((c) => c.name).join(', ') || 'None'}
                    </Text>
                    <Text>
                      Governance Teams ({data.twg.actorTeams.length}):{' '}
                      {data.twg.actorTeams
                        .slice(0, 5)
                        .map((t) => t.displayName)
                        .join(', ') || 'None linked'}
                    </Text>
                    <Text>
                      TWG Snapshot Hash:{' '}
                      <Code>{shortHash(data.twg.snapshotHash, 16)}</Code>
                    </Text>
                  </Stack>
                </Box>

                <Box xcss={itemCardStyle}>
                  <Stack space="space.075">
                    <Heading as="h5">
                      Downstream SOP Blast Radius ({data.twg.linkedPages.length})
                    </Heading>
                    {data.downstreamDependencyRisks.length > 0 ? (
                      data.downstreamDependencyRisks.map((dep) => {
                        const depBadge = stateToLozenge(dep.state);
                        return (
                          <Box key={dep.pageId} xcss={cardStyle}>
                            <Stack space="space.050">
                              <Inline spread="space-between" alignBlock="center" shouldWrap>
                                {dep.webUrl ? (
                                  <Link href={dep.webUrl} openNewTab>
                                    {dep.title}
                                  </Link>
                                ) : (
                                  <Text>{dep.title}</Text>
                                )}
                                <Lozenge appearance={depBadge.appearance}>
                                  {depBadge.label}
                                </Lozenge>
                              </Inline>
                              <Text>
                                v{dep.version} | Score: {dep.score}/100 | Critical Gaps:{' '}
                                {dep.criticalFailures}
                                {dep.openCapaKeys.length > 0
                                  ? ` | Open CAPA: ${dep.openCapaKeys.join(', ')}`
                                  : ''}
                              </Text>
                            </Stack>
                          </Box>
                        );
                      })
                    ) : data.twg.linkedPages.length > 0 ? (
                      data.twg.linkedPages.map((p) => (
                        <Inline key={p.ari} spread="space-between" alignBlock="center">
                          {p.webUrl ? (
                            <Link href={p.webUrl} openNewTab>
                              {p.title}
                            </Link>
                          ) : (
                            <Text>{p.title}</Text>
                          )}
                          <Text>{shortIso(p.lastUpdatedAt)}</Text>
                        </Inline>
                      ))
                    ) : (
                      <Text>
                        No downstream Confluence page links recorded in Teamwork Graph for
                        this SOP yet.
                      </Text>
                    )}
                  </Stack>
                </Box>

                {/* Cross-Product Jira CAPA Closure */}
                <Box xcss={itemCardStyle}>
                  <Stack space="space.100">
                    <Heading as="h5">
                      Cross-Product Jira CAPA Remediation ({data.linkedCapas.length})
                    </Heading>

                    {data.linkedCapas.length > 0 ? (
                      <Stack space="space.050">
                        {data.linkedCapas.map((capa) => (
                          <Inline
                            key={capa.issueKey}
                            spread="space-between"
                            alignBlock="center"
                            shouldWrap
                          >
                            {capa.webUrl ? (
                              <Link href={capa.webUrl} openNewTab>
                                {capa.issueKey} -- {capa.summary}
                              </Link>
                            ) : (
                              <Text>
                                {capa.issueKey} -- {capa.summary}
                              </Text>
                            )}
                            <Lozenge appearance="inprogress">
                              {capa.latestTwgStatus ?? 'Tracked'}
                            </Lozenge>
                          </Inline>
                        ))}
                      </Stack>
                    ) : (
                      <Text>No Jira CAPA tickets opened for this SOP yet.</Text>
                    )}

                    {data.twgCapaItems.length > 0 ? (
                      <Stack space="space.050">
                        <Text>
                          Teamwork Graph Verified SOP CAPAs ({data.twgCapaItems.length}):
                        </Text>
                        <TagGroup>
                          {data.twgCapaItems.slice(0, 6).map((item) => (
                            <Tag
                              key={item.ari}
                              text={`${item.key}: ${item.status ?? 'Open'}`}
                              color="purpleLight"
                            />
                          ))}
                        </TagGroup>
                      </Stack>
                    ) : null}

                    {data.otherTwgJiraCount > 0 ? (
                      <Text>
                        Non-compliance Jira items in user graph: {data.otherTwgJiraCount}{' '}
                        (filtered out of SOP CAPA scope)
                      </Text>
                    ) : null}

                    {data.jira.available && projectOptions.length > 0 ? (
                      <Stack space="space.075">
                        <Select
                          inputId="capa-project-select"
                          options={projectOptions}
                          value={
                            projectOptions.find((o) => o.value === selectedProjectKey) ??
                            projectOptions[0]
                          }
                          onChange={(opt) => {
                            if (opt && typeof opt === 'object' && 'value' in opt) {
                              setSelectedProjectKey(String(opt.value));
                            }
                          }}
                        />
                        <TextArea
                          id="capa-notes-input"
                          placeholder="Optional auditor remediation notes for Jira CAPA ticket..."
                          value={capaNotes}
                          onChange={(e) => setCapaNotes(e.target.value)}
                        />
                        <Button
                          appearance="primary"
                          isDisabled={busyAction === 'capa'}
                          onClick={() => void handleCreateCapa()}
                        >
                          {busyAction === 'capa'
                            ? 'Creating Jira CAPA...'
                            : 'Create Jira CAPA Ticket'}
                        </Button>
                      </Stack>
                    ) : (
                      <SectionMessage appearance="information" title="Jira CAPA optional">
                        <Text>
                          {data.jira.warning ||
                            'Install SOP Compliance Ledger on Jira on this site to open CAPA tickets directly.'}
                        </Text>
                      </SectionMessage>
                    )}
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          {/* Tab 3: Four-Eyes Sign-Off Gate + TWG Reviewer Discovery */}
          <TabPanel>
            <Box paddingBlockStart="space.100">
              <Stack space="space.150">
                <SectionMessage
                  appearance={
                    data.evaluation.sodStatus === 'FOUR_EYES_VERIFIED'
                      ? 'success'
                      : isSelfBlocked
                        ? 'warning'
                        : 'information'
                  }
                  title={`Segregation of Duties: ${sodBadge.label}`}
                >
                  <Text>{data.evaluation.sodMessage}</Text>
                </SectionMessage>

                {isSelfBlocked ? (
                  <Box xcss={itemCardStyle}>
                    <Stack space="space.050">
                      <Heading as="h5">
                        Teamwork Graph Independent Reviewer Discovery
                      </Heading>
                      {data.twg.suggestedReviewers.length > 0 ? (
                        <TagGroup>
                          {data.twg.suggestedReviewers.map((rev) => (
                            <Tag
                              key={rev.ari}
                              text={`${rev.name} (${rev.teamName})`}
                              color="tealLight"
                            />
                          ))}
                        </TagGroup>
                      ) : (
                        <Text>
                          Scanned governance teams ({data.twg.actorTeams
                            .slice(0, 3)
                            .map((t) => t.displayName)
                            .join(', ') || 'none'}
                          ) via atlassianTeamMembers; no second independent user found on
                          this single-admin demo site. Add a QA/Risk teammate or use the
                          audited Break-Glass exception below.
                        </Text>
                      )}
                    </Stack>
                  </Box>
                ) : null}

                {hasBlockingGaps ? (
                  <SectionMessage appearance="error" title="Attestation gate locked">
                    <Text>
                      Resolve {data.evaluation.criticalFailures} CRITICAL and{' '}
                      {data.evaluation.highFailures} HIGH control failures before sealing
                      compliance attestation.
                    </Text>
                  </SectionMessage>
                ) : null}

                <TextArea
                  id="signoff-note"
                  placeholder="Compliance review or submission rationale (sealed into SHA-256 ledger)..."
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />

                {isSelfBlocked ? (
                  <Box xcss={itemCardStyle}>
                    <Stack space="space.075">
                      <Checkbox
                        label="Break-Glass Emergency Exception (logs immutable SELF_APPROVAL_EXCEPTION audit flag)"
                        isChecked={useBreakGlass}
                        onChange={(e) => setUseBreakGlass(Boolean(e.target.checked))}
                      />
                      {useBreakGlass ? (
                        <TextArea
                          id="break-glass-reason"
                          placeholder="Mandatory written justification (min 20 chars), e.g., Emergency regulatory patch authorized by VP Risk under INC-442..."
                          value={breakGlassReason}
                          onChange={(e) => setBreakGlassReason(e.target.value)}
                        />
                      ) : null}
                    </Stack>
                  </Box>
                ) : null}

                <Inline space="space.100">
                  <Button
                    appearance="default"
                    isDisabled={Boolean(busyAction)}
                    onClick={() => void handleSubmitReview()}
                  >
                    {busyAction === 'submit' ? 'Submitting...' : 'Submit for Review'}
                  </Button>
                  <Button
                    appearance="primary"
                    isDisabled={
                      Boolean(busyAction) ||
                      hasBlockingGaps ||
                      (isSelfBlocked &&
                        (!useBreakGlass || breakGlassReason.trim().length < 20))
                    }
                    onClick={() => void handleAttest()}
                  >
                    {busyAction === 'attest'
                      ? 'Sealing Ledger...'
                      : isSelfBlocked
                        ? `Attest v${data.doc.version} (Break-Glass)`
                        : `Attest SOP v${data.doc.version}`}
                  </Button>
                </Inline>
              </Stack>
            </Box>
          </TabPanel>

          {/* Tab 4: SHA-256 Hash-Chain Ledger & Verifiable Evidence Pack */}
          <TabPanel>
            <Box paddingBlockStart="space.100">
              <Stack space="space.150">
                <SectionMessage
                  appearance={data.chainVerification.valid ? 'success' : 'error'}
                  title={
                    data.chainVerification.valid
                      ? `Hash-Chain Verified (${data.chainVerification.entryCount} entries)`
                      : `Chain Tamper Alert at #${data.chainVerification.brokenAtSequence}`
                  }
                >
                  <Text>
                    Head Hash:{' '}
                    <Code>{shortHash(data.chainVerification.headHash, 24)}</Code>
                    {data.evaluation.nextReviewDueAt
                      ? ` | Next Review Due: ${shortIso(data.evaluation.nextReviewDueAt)}`
                      : ''}
                  </Text>
                </SectionMessage>

                <Inline space="space.100">
                  <Button
                    appearance="primary"
                    isDisabled={busyAction === 'export'}
                    onClick={() => void handleExportEvidence()}
                  >
                    {busyAction === 'export'
                      ? 'Generating Pack...'
                      : 'Generate Verifiable Evidence Pack'}
                  </Button>
                  {evidenceExport ? (
                    <Button
                      appearance="subtle"
                      onClick={() =>
                        setExportFormat((f) => (f === 'markdown' ? 'json' : 'markdown'))
                      }
                    >
                      Switch to {exportFormat === 'markdown' ? 'JSON' : 'Markdown'}
                    </Button>
                  ) : null}
                </Inline>

                {evidenceExport ? (
                  <Stack space="space.075">
                    <Text>
                      Pack SHA-256 Digest:{' '}
                      <Code>{shortHash(evidenceExport.packDigest, 24)}</Code> | Offline
                      verify: <Code>node scripts/verify-evidence.mjs evidence-pack.json</Code>
                    </Text>
                    <CodeBlock
                      language={exportFormat === 'json' ? 'json' : 'markdown'}
                      text={
                        exportFormat === 'json'
                          ? evidenceExport.jsonText
                          : evidenceExport.markdownText
                      }
                    />
                  </Stack>
                ) : null}

                {data.ledger.length === 0 ? (
                  <Text>
                    No ledger entries yet. Click &quot;Record Scan&quot; or submit for review
                    to initialize the cryptographic chain.
                  </Text>
                ) : (
                  [...data.ledger].reverse().map((entry) => (
                    <Box key={entry.sequence} xcss={itemCardStyle}>
                      <Stack space="space.050">
                        <Inline spread="space-between" alignBlock="center">
                          <Inline space="space.075" alignBlock="center">
                            <Badge>#{entry.sequence}</Badge>
                            <Lozenge
                              appearance={
                                entry.eventType === 'ATTESTED'
                                  ? 'success'
                                  : entry.eventType === 'DRIFT_DETECTED' ||
                                      entry.eventType === 'ATTESTED_WITH_EXCEPTION'
                                    ? 'moved'
                                    : 'inprogress'
                              }
                            >
                              {entry.eventType}
                            </Lozenge>
                            <Text>v{entry.pageVersion}</Text>
                          </Inline>
                          <Text>{shortIso(entry.timestamp)}</Text>
                        </Inline>
                        <Text>
                          Actor: {entry.actorDisplayName} | Score: {entry.complianceScore}
                          /100 | Hash: <Code>{shortHash(entry.entryHash, 14)}</Code>
                        </Text>
                        <Text>{entry.note}</Text>
                      </Stack>
                    </Box>
                  ))
                )}
              </Stack>
            </Box>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
};
