import React, { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Button,
  Code,
  DynamicTable,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tag,
  TagGroup,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { IndustryProfileId } from '../domain/types';
import {
  SpaceDashboardPayload,
  shortHash,
  sodToLozenge,
  stateToLozenge,
} from './uiHelpers';

const panelStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
});

const kpiStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.150',
  padding: 'space.150',
  minWidth: '160px',
});

export const SpaceDashboard: React.FC = () => {
  const [data, setData] = useState<SpaceDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [selectedProfile, setSelectedProfile] =
    useState<IndustryProfileId>('FINANCE_SOX_PCI');
  const [selectedJiraProject, setSelectedJiraProject] = useState<string>('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = (await invoke<SpaceDashboardPayload>(
        'getSpaceDashboard'
      )) as SpaceDashboardPayload;
      setData(res);
      setSelectedProfile(res.policy.profileId);
      setSelectedJiraProject(
        res.policy.defaultJiraProjectKey ?? res.jira.projects[0]?.key ?? ''
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleSavePolicy = async () => {
    setSavingPolicy(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      await invoke('updateSpacePolicy', {
        profileId: selectedProfile,
        defaultJiraProjectKey: selectedJiraProject || undefined,
      });
      await loadDashboard();
      setNoticeMsg(
        'Updated space regulation profile and re-evaluated all SOP documents.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPolicy(false);
    }
  };

  if (loading && !data) {
    return (
      <Box padding="space.300">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="large" />
          <Text>Loading space SOP compliance matrix and Teamwork Graph context...</Text>
        </Inline>
      </Box>
    );
  }

  if (!data) {
    return (
      <Box padding="space.300">
        <SectionMessage appearance="error" title="Failed to load Space Compliance Ledger">
          <Text>{errorMsg || 'Unable to resolve Confluence space context.'}</Text>
        </SectionMessage>
      </Box>
    );
  }

  const profileOptions = data.profiles.map((p) => ({
    label: p.name,
    value: p.id,
  }));

  const jiraOptions = [
    { label: 'No default Jira project', value: '' },
    ...data.jira.projects.map((p) => ({
      label: `${p.key} -- ${p.name}`,
      value: p.key,
    })),
  ];

  const tableHead = {
    cells: [
      { key: 'title', content: 'SOP Document' },
      { key: 'version', content: 'Ver' },
      { key: 'state', content: 'Compliance State' },
      { key: 'score', content: 'Score' },
      { key: 'sod', content: 'Four-Eyes SoD' },
      { key: 'capa', content: 'CAPAs' },
      { key: 'ledger', content: 'Ledger' },
    ],
  };

  const tableRows = data.pages.map((row) => {
    const stateBadge = stateToLozenge(row.state);
    const sodBadge = sodToLozenge(row.sodStatus);
    return {
      key: row.pageId,
      cells: [
        {
          key: 'title',
          content: row.webUrl ? (
            <Link href={row.webUrl}>{row.title}</Link>
          ) : (
            <Text>{row.title}</Text>
          ),
        },
        { key: 'version', content: <Text>v{row.version}</Text> },
        {
          key: 'state',
          content: (
            <Lozenge appearance={stateBadge.appearance}>{stateBadge.label}</Lozenge>
          ),
        },
        {
          key: 'score',
          content: <Text>{row.score}/100</Text>,
        },
        {
          key: 'sod',
          content: <Lozenge appearance={sodBadge.appearance}>{sodBadge.label}</Lozenge>,
        },
        {
          key: 'capa',
          content: <Text>{row.openCapaCount}</Text>,
        },
        {
          key: 'ledger',
          content:
            row.ledgerCount === 0 ? (
              <Text>Not yet sealed</Text>
            ) : (
              <Inline space="space.075" alignBlock="center">
                <Lozenge appearance={row.chainValid ? 'success' : 'removed'}>
                  {row.chainValid ? `VALID (${row.ledgerCount})` : 'BROKEN'}
                </Lozenge>
                <Code>{shortHash(row.headHash, 10)}</Code>
              </Inline>
            ),
        },
      ],
    };
  });

  return (
    <Box padding="space.300">
      <Stack space="space.250">
        {/* Title & Runs on Atlassian Badge */}
        <Inline spread="space-between" alignBlock="start" shouldWrap>
          <Stack space="space.075">
            <Heading as="h2">SOP Compliance Ledger -- {data.spaceName}</Heading>
            <Text>
              Deterministic regulatory governance, Teamwork Graph impact tracing, and
              SHA-256 cryptographic audit evidence.
            </Text>
            <TagGroup>
              <Tag text="Runs on Atlassian (Zero Egress)" color="greenLight" />
              <Tag text="Teamwork Graph Connected" color="blueLight" />
            </TagGroup>
          </Stack>
          <Button
            appearance="subtle"
            isDisabled={loading}
            onClick={() => void loadDashboard()}
          >
            {loading ? 'Refreshing...' : 'Refresh Matrix'}
          </Button>
        </Inline>

        {errorMsg ? (
          <SectionMessage appearance="error" title="Error">
            <Text>{errorMsg}</Text>
          </SectionMessage>
        ) : null}

        {noticeMsg ? (
          <SectionMessage appearance="success" title="Policy Saved">
            <Text>{noticeMsg}</Text>
          </SectionMessage>
        ) : null}

        {/* KPI Cards */}
        <Inline space="space.150" shouldWrap>
          <Box xcss={kpiStyle}>
            <Stack space="space.050">
              <Text>Controlled SOPs</Text>
              <Heading as="h3">{data.totals.totalPages}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiStyle}>
            <Stack space="space.050">
              <Text>Compliant & Attested</Text>
              <Heading as="h3">{data.totals.compliantCount}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiStyle}>
            <Stack space="space.050">
              <Text>Drift / Action Required</Text>
              <Heading as="h3">
                {data.totals.driftCount + data.totals.actionRequiredCount}
              </Heading>
            </Stack>
          </Box>
          <Box xcss={kpiStyle}>
            <Stack space="space.050">
              <Text>Open Jira CAPAs</Text>
              <Heading as="h3">{data.totals.openCapas}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiStyle}>
            <Stack space="space.050">
              <Text>Sealed Ledger Entries</Text>
              <Heading as="h3">
                {data.totals.totalLedgerEntries}{' '}
                {data.totals.brokenChains === 0 ? '(OK)' : '(ALERT)'}
              </Heading>
            </Stack>
          </Box>
        </Inline>

        {/* Space Policy Configuration */}
        <Box xcss={panelStyle}>
          <Stack space="space.150">
            <Heading as="h4">Space Regulation Profile & CAPA Routing</Heading>
            <Inline space="space.150" alignBlock="end" shouldWrap>
              <Box xcss={xcss({ minWidth: '320px' })}>
                <Stack space="space.050">
                  <Text>Active Regulatory Framework</Text>
                  <Select
                    inputId="space-profile-select"
                    options={profileOptions}
                    value={
                      profileOptions.find((o) => o.value === selectedProfile) ??
                      profileOptions[0]
                    }
                    onChange={(opt) => {
                      if (opt && typeof opt === 'object' && 'value' in opt) {
                        setSelectedProfile(opt.value as IndustryProfileId);
                      }
                    }}
                  />
                </Stack>
              </Box>
              <Box xcss={xcss({ minWidth: '240px' })}>
                <Stack space="space.050">
                  <Text>Default Jira CAPA Project</Text>
                  <Select
                    inputId="space-jira-select"
                    options={jiraOptions}
                    value={
                      jiraOptions.find((o) => o.value === selectedJiraProject) ??
                      jiraOptions[0]
                    }
                    onChange={(opt) => {
                      if (opt && typeof opt === 'object' && 'value' in opt) {
                        setSelectedJiraProject(String(opt.value));
                      }
                    }}
                  />
                </Stack>
              </Box>
              <Button
                appearance="primary"
                isDisabled={savingPolicy}
                onClick={() => void handleSavePolicy()}
              >
                {savingPolicy ? 'Applying...' : 'Apply Policy'}
              </Button>
            </Inline>
            <TagGroup>
              {data.activeProfile.regulations.map((reg) => (
                <Tag key={reg} text={reg} color="purpleLight" />
              ))}
              <Tag
                text={`Review Cycle: ${data.activeProfile.reviewCycleDays} days`}
                color="tealLight"
              />
            </TagGroup>
          </Stack>
        </Box>

        {/* SOP Compliance Matrix */}
        <Box xcss={panelStyle}>
          <Stack space="space.150">
            <Heading as="h4">Space SOP Compliance Matrix</Heading>
            <DynamicTable
              head={tableHead}
              rows={tableRows}
              emptyView={<Text>No Confluence pages found in this space yet.</Text>}
            />
          </Stack>
        </Box>

        {/* Teamwork Graph Cross-Product Context */}
        {data.twgOverview ? (
          <Box xcss={panelStyle}>
            <Stack space="space.150">
              <Inline spread="space-between" alignBlock="center">
                <Heading as="h4">Teamwork Graph Organizational Context</Heading>
                <Lozenge appearance={data.twgOverview.available ? 'success' : 'moved'}>
                  {data.twgOverview.available ? 'LIVE TWG' : 'PARTIAL'}
                </Lozenge>
              </Inline>
              <Text>
                Governance Teams ({data.twgOverview.actorTeamCount}):{' '}
                {data.twgOverview.actorTeams
                  .slice(0, 6)
                  .map((t) => t.displayName)
                  .join(', ') || 'None'}
              </Text>
              <Text>
                Cross-Product Jira Work Items ({data.twgOverview.jiraItemCount}):
              </Text>
              <TagGroup>
                {data.twgOverview.relatedJiraItems.map((item) => (
                  <Tag
                    key={item.ari}
                    text={`${item.key} -- ${item.summary.slice(0, 36)} (${item.status ?? 'Open'})`}
                    color="blueLight"
                  />
                ))}
              </TagGroup>
            </Stack>
          </Box>
        ) : null}
      </Stack>
    </Box>
  );
};
