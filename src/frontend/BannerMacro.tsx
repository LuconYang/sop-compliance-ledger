import React, { useEffect, useState } from 'react';
import {
  Box,
  Code,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tag,
  TagGroup,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  BannerSummaryPayload,
  shortHash,
  shortIso,
  sodToLozenge,
  stateToLozenge,
} from './uiHelpers';

const bannerStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border.bold',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
});

export const BannerMacro: React.FC = () => {
  const [data, setData] = useState<BannerSummaryPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    invoke<BannerSummaryPayload>('getBannerSummary')
      .then((res) => setData(res as BannerSummaryPayload))
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : String(err)));
  }, []);

  if (errorMsg) {
    return (
      <SectionMessage appearance="error" title="SOP Compliance Attestation Banner">
        <Text>{errorMsg}</Text>
      </SectionMessage>
    );
  }

  if (!data) {
    return (
      <Box padding="space.150">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading cryptographic SOP compliance attestation...</Text>
        </Inline>
      </Box>
    );
  }

  const stateBadge = stateToLozenge(data.state);
  const sodBadge = sodToLozenge(data.sodStatus);

  return (
    <Box xcss={bannerStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center" shouldWrap>
          <Heading as="h4">Controlled SOP Attestation</Heading>
          <Text>
            Controlled Version: v{data.version} | Score: {data.score}/100
          </Text>
        </Inline>

        <Inline space="space.075" alignBlock="center" shouldWrap>
          <Lozenge appearance={stateBadge.appearance}>{stateBadge.label}</Lozenge>
          <Lozenge appearance={sodBadge.appearance}>{sodBadge.label}</Lozenge>
          <Lozenge appearance={data.chainValid ? 'success' : 'removed'}>
            {data.chainValid ? `LEDGER VALID (${data.ledgerCount})` : 'CHAIN ALERT'}
          </Lozenge>
          {data.cascadingRiskCount > 0 ? (
            <Lozenge appearance="removed">
              CASCADING RISK ({data.cascadingRiskCount})
            </Lozenge>
          ) : null}
        </Inline>

        <Text>
          Framework: {data.profileName} | Content SHA-256:{' '}
          <Code>{shortHash(data.contentSha256, 16)}</Code> | Ledger Head:{' '}
          <Code>{shortHash(data.headHash, 16)}</Code>
        </Text>

        {data.driftDiffSummary ? (
          <Text>Clause Drift Delta: {data.driftDiffSummary}</Text>
        ) : null}

        <Text>
          {data.latestAttestation
            ? `Last Attested: v${data.latestAttestation.pageVersion} by ${data.latestAttestation.actorDisplayName} on ${shortIso(data.latestAttestation.timestamp)}`
            : 'Not yet attested for current version -- open SOP Compliance byline to complete four-eyes review.'}
          {data.nextReviewDueAt
            ? ` | Next Review Due: ${shortIso(data.nextReviewDueAt)}`
            : ''}
        </Text>

        <TagGroup>
          <Tag
            text={`TWG Owners: ${data.ownerNames.join(', ') || 'Unassigned'}`}
            color={data.ownerNames.length > 0 ? 'greenLight' : 'redLight'}
          />
          <Tag text={`Linked SOPs: ${data.linkedPageCount}`} color="blueLight" />
          <Tag
            text={`Open CAPAs: ${data.openCapaCount}`}
            color={data.openCapaCount > 0 ? 'yellowLight' : 'standard'}
          />
          {data.cascadingRiskCount > 0 ? (
            <Tag
              text={`Downstream Risks: ${data.cascadingRiskCount}`}
              color="redLight"
            />
          ) : null}
          <Tag text="Runs on Atlassian" color="tealLight" />
        </TagGroup>
      </Stack>
    </Box>
  );
};
