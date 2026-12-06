import api, { route } from '@forge/api';
import { SopDocumentSnapshot } from '../domain/types';

interface ConfluenceV2Page {
  id: string;
  spaceId: string;
  title: string;
  status?: string;
  authorId?: string;
  version?: {
    number?: number;
    createdAt?: string;
    authorId?: string;
  };
  body?: {
    storage?: {
      value?: string;
    };
  };
  _links?: {
    webui?: string;
    base?: string;
  };
}

function mapPageToSnapshot(
  page: ConfluenceV2Page,
  baseUrl?: string
): SopDocumentSnapshot {
  const webui = page._links?.webui ?? '';
  const resolvedBase = page._links?.base ?? baseUrl ?? '';
  const webUrl =
    webui && resolvedBase
      ? `${resolvedBase.replace(/\/+$/, '')}${webui}`
      : webui || undefined;

  return {
    pageId: String(page.id),
    spaceId: String(page.spaceId),
    title: page.title ?? `Page ${page.id}`,
    version: page.version?.number ?? 1,
    versionCreatedAt: page.version?.createdAt ?? new Date().toISOString(),
    lastAuthorAccountId: page.version?.authorId ?? page.authorId ?? '',
    bodyStorageHtml: page.body?.storage?.value ?? '',
    webUrl,
  };
}

export async function fetchSopDocument(
  pageId: string,
  mode: 'user' | 'app' = 'user'
): Promise<SopDocumentSnapshot> {
  const client = mode === 'app' ? api.asApp() : api.asUser();
  const res = await client.requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=storage`
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `Failed to fetch Confluence page ${pageId} (${res.status}): ${body.slice(0, 200)}`
    );
  }
  const page = (await res.json()) as ConfluenceV2Page;
  return mapPageToSnapshot(page);
}

export async function listSpaceSopDocuments(
  spaceId: string,
  limit = 25
): Promise<{ spaceName?: string; spaceKey?: string; pages: SopDocumentSnapshot[] }> {
  let spaceName: string | undefined;
  let spaceKey: string | undefined;

  try {
    const spaceRes = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/spaces/${spaceId}`);
    if (spaceRes.ok) {
      const spaceJson = (await spaceRes.json()) as { name?: string; key?: string };
      spaceName = spaceJson.name;
      spaceKey = spaceJson.key;
    }
  } catch {
    // Non-fatal metadata enrichment
  }

  const pagesRes = await api
    .asUser()
    .requestConfluence(
      route`/wiki/api/v2/spaces/${spaceId}/pages?limit=${limit}&body-format=storage&status=current&sort=-modified-date`
    );

  if (!pagesRes.ok) {
    const errText = await pagesRes.text();
    throw new Error(
      `Failed to list Confluence pages in space ${spaceId} (${pagesRes.status}): ${errText.slice(0, 200)}`
    );
  }

  const json = (await pagesRes.json()) as {
    results?: ConfluenceV2Page[];
    _links?: { base?: string };
  };
  const baseUrl = json._links?.base;
  const pages = (json.results ?? []).map((p) => ({
    ...mapPageToSnapshot(p, baseUrl),
    spaceKey,
  }));

  return { spaceName, spaceKey, pages };
}

export async function fetchUserDisplayName(accountId: string): Promise<string> {
  if (!accountId) return 'Unknown User';
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/rest/api/user?accountId=${accountId}`);
    if (res.ok) {
      const data = (await res.json()) as {
        displayName?: string;
        publicName?: string;
      };
      return data.displayName ?? data.publicName ?? accountId;
    }
  } catch {
    // Fallback to accountId
  }
  return accountId;
}
