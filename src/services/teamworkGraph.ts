import api from '@forge/api';
import { computeTwgSnapshotHash } from '../domain/ledger';
import {
  SuggestedReviewer,
  TwgImpactSnapshot,
  TwgJiraItem,
  TwgLinkedPage,
  TwgPerson,
  TwgTeam,
} from '../domain/types';

interface TwgGraphResponse<T> {
  data?: T;
  errors?: Array<{ message?: string }>;
}

async function queryTwg<T>(
  operationName: string,
  query: string,
  variables: Record<string, unknown>
): Promise<{ data?: T; error?: string }> {
  try {
    const res = await api
      .asUser()
      .requestTeamworkGraph(query, variables, operationName);
    const raw = await res.text();
    if (!res.ok) {
      return { error: `TWG HTTP ${res.status}: ${raw.slice(0, 180)}` };
    }
    const parsed = JSON.parse(raw) as TwgGraphResponse<T>;
    if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
      const msg = parsed.errors
        .map((e) => e.message ?? 'GraphQL error')
        .join('; ');
      return { data: parsed.data, error: msg };
    }
    return { data: parsed.data };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

type RawUserNode = {
  __typename?: string;
  id?: string;
  accountId?: string;
  name?: string;
  email?: string;
};

type RawPageNode = {
  __typename?: string;
  id?: string;
  pageId?: string;
  title?: string;
  lastUpdatedAt?: string;
  webUrl?: string;
};

type RawTeamNode = {
  __typename?: string;
  id?: string;
  displayName?: string;
  description?: string;
  profileUrl?: string;
};

type RawJiraNode = {
  __typename?: string;
  id?: string;
  issueId?: string;
  key?: string;
  summary?: string;
  dueAt?: string;
  resolvedAt?: string;
  webUrl?: string;
  status?: { name?: string };
};

function mapPeople(edges?: Array<{ node?: RawUserNode }>): TwgPerson[] {
  const seen = new Set<string>();
  const out: TwgPerson[] = [];
  for (const edge of edges ?? []) {
    const n = edge.node;
    if (!n?.id || seen.has(n.id)) continue;
    seen.add(n.id);
    out.push({
      ari: n.id,
      accountId: n.accountId,
      name: n.name || n.accountId || n.id.split('/').pop() || 'Atlassian User',
      email: n.email,
    });
  }
  return out;
}

function mapPages(
  edges?: Array<{ node?: RawPageNode }>,
  excludePageId?: string
): TwgLinkedPage[] {
  const seen = new Set<string>();
  const out: TwgLinkedPage[] = [];
  for (const edge of edges ?? []) {
    const n = edge.node;
    if (!n?.id || n.__typename !== 'ConfluencePage' || seen.has(n.id)) continue;
    if (excludePageId && n.pageId === excludePageId) continue;
    seen.add(n.id);
    out.push({
      ari: n.id,
      pageId: n.pageId,
      title: n.title || `Confluence Page ${n.pageId ?? ''}`.trim(),
      lastUpdatedAt: n.lastUpdatedAt,
      webUrl: n.webUrl,
    });
  }
  return out;
}

function mapTeams(edges?: Array<{ node?: RawTeamNode }>): TwgTeam[] {
  const seen = new Set<string>();
  const out: TwgTeam[] = [];
  for (const edge of edges ?? []) {
    const n = edge.node;
    if (!n?.id || seen.has(n.id)) continue;
    seen.add(n.id);
    out.push({
      ari: n.id,
      displayName: n.displayName || `Team ${n.id.slice(-8)}`,
      description: n.description,
      profileUrl: n.profileUrl,
    });
  }
  return out;
}

function mapJiraItems(
  edges: Array<{ node?: RawJiraNode }> | undefined,
  relation: 'assigned' | 'reported'
): TwgJiraItem[] {
  const seen = new Set<string>();
  const out: TwgJiraItem[] = [];
  for (const edge of edges ?? []) {
    const n = edge.node;
    if (!n?.id || n.__typename !== 'JiraWorkItem' || seen.has(n.id)) continue;
    seen.add(n.id);
    out.push({
      ari: n.id,
      issueId: n.issueId,
      key: n.key || n.issueId || n.id.split('/').pop() || 'JIRA',
      summary: n.summary || 'Jira Work Item',
      status: n.status?.name ?? (n.resolvedAt ? 'Resolved' : 'Open'),
      dueAt: n.dueAt,
      resolvedAt: n.resolvedAt,
      webUrl: n.webUrl,
      relation,
    });
  }
  return out;
}

function mergeJiraItems(
  reported: TwgJiraItem[],
  assigned: TwgJiraItem[]
): TwgJiraItem[] {
  const map = new Map<string, TwgJiraItem>();
  // Reported items first so newly opened SOP CAPA tickets appear prominently
  for (const item of [...reported, ...assigned]) {
    if (!map.has(item.ari)) {
      map.set(item.ari, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const aCapa = /\[sop capa\]/i.test(a.summary) ? 0 : 1;
    const bCapa = /\[sop capa\]/i.test(b.summary) ? 0 : 1;
    if (aCapa !== bCapa) return aCapa - bCapa;
    return a.key.localeCompare(b.key);
  });
}

const PAGE_GOVERNANCE_QUERY = `
  query sopledger_pageGovernance($pageAri: ID!) {
    confluencePageContributors(id: $pageAri, first: 20) {
      edges {
        node {
          __typename
          ... on AtlassianUser {
            id
            accountId
            name
            email
          }
        }
      }
    }
    confluencePageCreator(id: $pageAri, first: 5) {
      edges {
        node {
          __typename
          ... on AtlassianUser {
            id
            accountId
            name
            email
          }
        }
      }
    }
    confluencePageOwners(id: $pageAri, first: 10) {
      edges {
        node {
          __typename
          ... on AtlassianUser {
            id
            accountId
            name
            email
          }
        }
      }
    }
    confluencePageLinkedConfluencePages(id: $pageAri, first: 20) {
      edges {
        node {
          __typename
          ... on ConfluencePage {
            id
            pageId
            title
            lastUpdatedAt
            webUrl
          }
        }
      }
    }
  }
`;

const USER_CONTEXT_QUERY_WITH_STATUS = `
  query sopledger_userCrossProduct($userAri: ID!) {
    atlassianUserInTeams(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on AtlassianTeam {
            id
            displayName
            description
            profileUrl
          }
        }
      }
    }
    atlassianUserReportedJiraWorkItems(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on JiraWorkItem {
            id
            issueId
            key
            summary
            dueAt
            resolvedAt
            webUrl
            status {
              name
            }
          }
        }
      }
    }
    atlassianUserAssignedJiraWorkItems(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on JiraWorkItem {
            id
            issueId
            key
            summary
            dueAt
            resolvedAt
            webUrl
            status {
              name
            }
          }
        }
      }
    }
    atlassianUserContent(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on ConfluencePage {
            id
            pageId
            title
            lastUpdatedAt
            webUrl
          }
        }
      }
    }
  }
`;

const USER_CONTEXT_QUERY_SCALAR_FALLBACK = `
  query sopledger_userCrossProductScalar($userAri: ID!) {
    atlassianUserInTeams(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on AtlassianTeam {
            id
            displayName
            description
            profileUrl
          }
        }
      }
    }
    atlassianUserReportedJiraWorkItems(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on JiraWorkItem {
            id
            issueId
            key
            summary
            dueAt
            resolvedAt
            webUrl
          }
        }
      }
    }
    atlassianUserAssignedJiraWorkItems(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on JiraWorkItem {
            id
            issueId
            key
            summary
            dueAt
            resolvedAt
            webUrl
          }
        }
      }
    }
    atlassianUserContent(userId: $userAri, first: 15) {
      edges {
        node {
          __typename
          ... on ConfluencePage {
            id
            pageId
            title
            lastUpdatedAt
            webUrl
          }
        }
      }
    }
  }
`;

const SPACE_TEAMS_QUERY = `
  query sopledger_spaceGovernanceTeams($spaceAri: ID!) {
    atlassianTeamsBySpace(spaceAri: $spaceAri, first: 15) {
      edges {
        node {
          __typename
          ... on AtlassianTeam {
            id
            displayName
            description
            profileUrl
          }
        }
      }
    }
  }
`;

const TEAM_MEMBERS_QUERY = `
  query sopledger_teamMembers($teamAri: ID!) {
    atlassianTeamMembers(teamAri: $teamAri, first: 10) {
      edges {
        node {
          __typename
          ... on AtlassianUser {
            id
            accountId
            name
          }
        }
      }
    }
  }
`;

const GOVERNANCE_TEAM_PATTERN =
  /(legal|vault|risk|compliance|security|audit|quality|qa|governance|atlas)/i;

async function discoverIndependentReviewers(params: {
  teams: TwgTeam[];
  excludeAccountIds: Set<string>;
}): Promise<SuggestedReviewer[]> {
  const prioritized = [...params.teams].sort((a, b) => {
    const aGov = GOVERNANCE_TEAM_PATTERN.test(
      `${a.displayName} ${a.description ?? ''}`
    )
      ? 0
      : 1;
    const bGov = GOVERNANCE_TEAM_PATTERN.test(
      `${b.displayName} ${b.description ?? ''}`
    )
      ? 0
      : 1;
    return aGov - bGov;
  });

  const targetTeams = prioritized.slice(0, 3);
  if (targetTeams.length === 0) return [];

  const responses = await Promise.all(
    targetTeams.map(async (team) => {
      const res = await queryTwg<{
        atlassianTeamMembers?: { edges?: Array<{ node?: RawUserNode }> };
      }>('sopledger_teamMembers', TEAM_MEMBERS_QUERY, { teamAri: team.ari });
      return { team, members: mapPeople(res.data?.atlassianTeamMembers?.edges) };
    })
  );

  const seenAri = new Set<string>();
  const reviewers: SuggestedReviewer[] = [];
  for (const { team, members } of responses) {
    for (const member of members) {
      if (seenAri.has(member.ari)) continue;
      if (member.accountId && params.excludeAccountIds.has(member.accountId)) {
        continue;
      }
      seenAri.add(member.ari);
      reviewers.push({
        ari: member.ari,
        accountId: member.accountId,
        name: member.name,
        teamName: team.displayName,
      });
    }
  }
  return reviewers.slice(0, 8);
}

export async function fetchTwgImpactSnapshot(params: {
  cloudId: string;
  pageId: string;
  spaceId: string;
  actorAccountId: string;
  excludeEditorAccountId?: string;
}): Promise<TwgImpactSnapshot> {
  const queriedAt = new Date().toISOString();
  const warnings: string[] = [];

  if (!params.cloudId || !params.pageId) {
    const emptyBase = {
      available: false,
      source: 'partial-fallback' as const,
      warnings: ['Missing cloudId or pageId context for Teamwork Graph query.'],
      creator: [],
      owners: [],
      contributors: [],
      linkedPages: [],
      actorTeams: [],
      spaceTeams: [],
      suggestedReviewers: [],
      relatedJiraItems: [],
      relatedPagesByContributors: [],
    };
    return {
      ...emptyBase,
      queriedAt,
      snapshotHash: computeTwgSnapshotHash(emptyBase),
    };
  }

  const pageAri = `ari:cloud:confluence:${params.cloudId}:page/${params.pageId}`;
  const spaceAri = params.spaceId
    ? `ari:cloud:confluence:${params.cloudId}:space/${params.spaceId}`
    : '';
  const userAri = params.actorAccountId
    ? `ari:cloud:identity::user/${params.actorAccountId}`
    : '';

  const [pageGovRes, spaceTeamsRes] = await Promise.all([
    queryTwg<{
      confluencePageContributors?: { edges?: Array<{ node?: RawUserNode }> };
      confluencePageCreator?: { edges?: Array<{ node?: RawUserNode }> };
      confluencePageOwners?: { edges?: Array<{ node?: RawUserNode }> };
      confluencePageLinkedConfluencePages?: {
        edges?: Array<{ node?: RawPageNode }>;
      };
    }>('sopledger_pageGovernance', PAGE_GOVERNANCE_QUERY, { pageAri }),
    spaceAri
      ? queryTwg<{
          atlassianTeamsBySpace?: { edges?: Array<{ node?: RawTeamNode }> };
        }>('sopledger_spaceGovernanceTeams', SPACE_TEAMS_QUERY, { spaceAri })
      : Promise.resolve({ data: undefined, error: undefined }),
  ]);

  if (pageGovRes.error) warnings.push(`Page graph query: ${pageGovRes.error}`);
  if (spaceTeamsRes.error) warnings.push(`Space teams query: ${spaceTeamsRes.error}`);

  type UserCrossProductPayload = {
    atlassianUserInTeams?: { edges?: Array<{ node?: RawTeamNode }> };
    atlassianUserReportedJiraWorkItems?: {
      edges?: Array<{ node?: RawJiraNode }>;
    };
    atlassianUserAssignedJiraWorkItems?: {
      edges?: Array<{ node?: RawJiraNode }>;
    };
    atlassianUserContent?: { edges?: Array<{ node?: RawPageNode }> };
  };

  let userRes: { data?: UserCrossProductPayload; error?: string } = {};
  if (userAri) {
    userRes = await queryTwg<UserCrossProductPayload>(
      'sopledger_userCrossProduct',
      USER_CONTEXT_QUERY_WITH_STATUS,
      { userAri }
    );
    if (!userRes.data && userRes.error) {
      const fallback = await queryTwg<UserCrossProductPayload>(
        'sopledger_userCrossProductScalar',
        USER_CONTEXT_QUERY_SCALAR_FALLBACK,
        { userAri }
      );
      if (fallback.data) {
        userRes = fallback;
      } else if (fallback.error) {
        warnings.push(`User cross-product query: ${fallback.error}`);
      }
    } else if (userRes.error) {
      warnings.push(`User cross-product partial warning: ${userRes.error}`);
    }
  }

  const actorTeams = mapTeams(userRes.data?.atlassianUserInTeams?.edges);
  const spaceTeams = mapTeams(spaceTeamsRes.data?.atlassianTeamsBySpace?.edges);
  const contributors = mapPeople(pageGovRes.data?.confluencePageContributors?.edges);

  const excludeAccountIds = new Set<string>();
  if (params.excludeEditorAccountId) {
    excludeAccountIds.add(params.excludeEditorAccountId);
  }
  if (params.actorAccountId) {
    excludeAccountIds.add(params.actorAccountId);
  }

  const suggestedReviewers = await discoverIndependentReviewers({
    teams: [...spaceTeams, ...actorTeams],
    excludeAccountIds,
  });

  const reportedJira = mapJiraItems(
    userRes.data?.atlassianUserReportedJiraWorkItems?.edges,
    'reported'
  );
  const assignedJira = mapJiraItems(
    userRes.data?.atlassianUserAssignedJiraWorkItems?.edges,
    'assigned'
  );

  const available = Boolean(pageGovRes.data || userRes.data);
  const base = {
    available,
    source: available ? ('teamwork-graph' as const) : ('partial-fallback' as const),
    warnings,
    creator: mapPeople(pageGovRes.data?.confluencePageCreator?.edges),
    owners: mapPeople(pageGovRes.data?.confluencePageOwners?.edges),
    contributors,
    linkedPages: mapPages(
      pageGovRes.data?.confluencePageLinkedConfluencePages?.edges,
      params.pageId
    ),
    actorTeams,
    spaceTeams,
    suggestedReviewers,
    relatedJiraItems: mergeJiraItems(reportedJira, assignedJira),
    relatedPagesByContributors: mapPages(
      userRes.data?.atlassianUserContent?.edges,
      params.pageId
    ),
  };

  return {
    ...base,
    queriedAt,
    snapshotHash: computeTwgSnapshotHash(base),
  };
}
