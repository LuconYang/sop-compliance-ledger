# SOP Compliance Ledger

Confluence-native SOP change compliance, cross-product Teamwork Graph impact tracing, and cryptographic audit evidence workbench for regulated industries (Financial Risk & Healthcare/Life Sciences).

Built natively on Atlassian Forge (`nodejs24.x`, UI Kit `render: native`, Forge KVS) with zero external backend and zero data egress (`Runs on Atlassian` eligible).

## Problem

In regulated organizations operating under **SOX 404 / PCI-DSS 4.0** (financial services) or **FDA 21 CFR Part 11 / GxP / HIPAA** (healthcare and life sciences), Standard Operating Procedures (SOPs) frequently live in Confluence. When a controlled SOP page is edited, compliance and quality teams face four concrete failure modes:

1. **Silent compliance drift**: edits land on a previously approved SOP without invalidating prior sign-offs or alerting risk/QA teams.
2. **Broken blast-radius visibility**: teams cannot quickly see linked downstream procedures, responsible owners, governance teams, or related Jira remediation items.
3. **Weak Segregation of Duties (SoD)**: the same author who edits a controlled SOP can informally approve it without an auditable four-eyes gate.
4. **Non-verifiable audit evidence**: exporting screenshots or static PDFs does not give external auditors cryptographic proof that review records were not altered post-hoc.

## Architecture

```text
Confluence Cloud (SOP Pages & Spaces)
  ├── confluence:contentBylineItem  --> Page-level Compliance, TWG Impact, Sign-Off & Ledger
  ├── confluence:spacePage          --> Space-wide SOP Matrix, Regulation Profile & CAPA Routing
  ├── macro                         --> Live SOP Compliance Attestation Banner inside page body
  └── trigger (avi:confluence:updated:page)
                                    --> Automated cryptographic DRIFT_DETECTED ledger entry
              │
              ▼ (Runs on Atlassian -- Zero Egress)
Forge Node.js 24 Runtime
  ├── Deterministic Rule Engine     --> Finance (SOX/PCI-DSS) & Healthcare (GxP/21 CFR Part 11)
  ├── Teamwork Graph Client         --> requestTeamworkGraph() curated queries (read-only)
  ├── Cross-Product Jira CAPA       --> One-click CAPA remediation ticket creation & tracking
  └── Forge KVS Hash-Chain Ledger   --> Append-only SHA-256 chain + Verifiable Evidence Pack
              │
              ▼ (Offline Auditor Verification)
scripts/verify-evidence.mjs         --> Zero-dependency Node.js CLI to verify pack SHA-256 chain
```

## Atlassian Teamwork Graph Integration

`SOP Compliance Ledger` consumes Atlassian's Teamwork Graph API directly via both `@forge/api` (`api.asUser().requestTeamworkGraph()`) and `@forge/bridge` (`requestTeamworkGraph()`), adhering to the required `[company]_[operation]` GraphQL operation naming convention and granular read-only object scopes (`read:graph:user:atlassian`, `read:graph:team:atlassian`, `read:graph:page:confluence`, `read:graph:space:confluence`, `read:graph:issue:jira`):

- **Ownership & Orphan Detection**: `confluencePageOwners` and `confluencePageCreator` detect unowned SOPs (`TWG-OWN-01`).
- **Four-Eyes Segregation of Duties & Independent Reviewer Discovery**: `confluencePageContributors`, `atlassianUserInTeams`, `atlassianTeamsBySpace`, and `atlassianTeamMembers` block author self-approval and surface real independent reviewer candidates from governance teams.
- **Downstream Blast Radius & Cascading Risk Propagation**: `confluencePageLinkedConfluencePages` and `atlassianUserContent` map downstream SOPs and live-evaluate their compliance and open CAPAs, surfacing cascading dependency risk alerts on upstream SOPs and inline banners.
- **Cross-Product Remediation Tracking**: `atlassianUserReportedJiraWorkItems` and `atlassianUserAssignedJiraWorkItems` correlate Jira CAPA tickets (`[SOP CAPA]`) with live workflow status while filtering non-compliance engineering noise out of regulated views.

> Compliance note: Per Atlassian's Teamwork Graph Connector terms prohibiting ingestion of regulated financial or health data through `graph:connector`, this app intentionally avoids external connector ingestion and operates strictly as a zero-egress `Runs on Atlassian` consumer of native Atlassian graph context.

## Regulatory Control Profiles

Switchable per Confluence space via the Space Compliance Ledger dashboard:

| Profile | Frameworks | Review Cadence | Core Deterministic Controls |
| :--- | :--- | :--- | :--- |
| `FINANCE_SOX_PCI` | SOX 404, PCI-DSS v4.0, Basel | 90 days | Controlled SOP ID & effective date, Risk/Control boundary assessment, Segregation of Duties approval matrix, Rollback & escalation procedure, Revision history, TWG Owner accountability |
| `HEALTHCARE_GXP_21CFR11` | FDA 21 CFR Part 11, EU GMP Annex 11, HIPAA | 180 days | Controlled GxP ID & effective date, Patient safety / ALCOA+ data integrity & PHI safeguards, QA electronic signature manifestation, Deviation/CAPA & retraining triggers, Revision history, TWG Owner accountability |

## Cryptographic Ledger, Clause-Level Drift Diff & Offline Verification

Every compliance scan, drift event, review submission, CAPA ticket creation, and attestation appends an entry to the page's Forge KVS hash chain:

```text
entryHash = SHA-256(canonical({ sequence, eventType, timestamp, pageId, pageVersion,
                                contentSha256, profileId, actorAccountId, sodStatus,
                                twgSnapshotHash, complianceScore, failedRuleIds, note, prevHash }))
```

When an SOP is attested, its normalized text baseline is stored inside Atlassian-hosted Forge KVS. Subsequent edits trigger `avi:confluence:updated:page`, append a `DRIFT_DETECTED` ledger entry, and compute a deterministic LCS clause-level diff (`src/domain/diff.ts`) pinpointing exact added and removed clauses (for example, threshold changes from `$250,000` to `$500,000`) directly in the workbench, banner macro, and exported Evidence Pack.

When an auditor exports a JSON Evidence Pack from the Confluence byline workbench, integrity can be verified offline without Confluence access using the included zero-dependency script:

```bash
node scripts/verify-evidence.mjs path/to/evidence-pack.json
```

Exit code `0` confirms both the top-level `packDigestSha256` (covering the `driftDiff`, downstream risk signals, and metadata) and every `prevHash -> entryHash` link from genesis to head; exit code `1` reports the exact sequence number where tampering occurred.

Example verified output from a live `production v2.1.0` Confluence SOP export (`SOP-FIN-042` v5, 7 chained entries + clause-level drift diff):

```json
{
  "valid": true,
  "entryCount": 7,
  "headHash": "02e899d1d76765648c3df19619e4cf9b2cc9efff3a8830db0a3554152c3d9ac6",
  "packDigestSha256": "f47fd897c684646fb4caa0e0c7819ab3ba90568c235d7a84ff70f164d718fa8e",
  "documentTitle": "SOP-FIN-042 High-Value Wire Settlement & SOX 404 Control Procedure",
  "documentVersion": 5,
  "complianceState": "DRIFT_DETECTED",
  "sodStatus": "SELF_APPROVAL_BLOCKED",
  "errors": []
}
```

## Public Installation (Production `v2.1.0`)

Install `SOP Compliance Ledger` directly onto any Atlassian Cloud site (Confluence required; Jira optional for one-click CAPA creation) using the Forge Sharing link:

https://developer.atlassian.com/console/install/dc5af9b5-1ef8-4095-9d24-a61fc0920937?signature=AYABeEgpglY6DW2R%2B%2Ba%2FDWw4MDQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBEEqIMocOA7Q%2FxPhLbdeHAwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDO5SaQeb%2FosIMWYpKgIBEIA7JzclQTiBx7DE8aGZKNkl16uO88BDQKW0wY0CjRDAXOJucIyz1FowANmdRgH%2F5%2BzMv3WOSRB1nsUoCsUAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEiqnEWiHjhGEFDf539bH7EAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMeZ9yY6Zv6CNoyFyuAgEQgDtTTyhNk793aPBQpBEU0DQxpr30WV2WDRvyiJ%2FxDZhmGaP%2FaGhO1t5fXQk4TeoLgMSARnYY702jlYGQOwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAdzoIN%2Bm4DDvurUjiEES0c0AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzo8hGozlEGGAnxi3UCARCAO07HV5AVOAe%2BMrUKDMwXoUAYzJRuFXNVnuRqBcN0JH2JN6W9RrdFuTWqHsP9c7vYl3kWx1sL%2B16r%2FHmmAgAAAAAMAAAQAAAAAAAAAAAAAAAAANdiiSkni%2FzkzW8o4IdhIbX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLVGDiwdl8sjG4ArhJy3twNe48ahtwEUPSR%2F%2B4CH8M2wcdQaTnwca8giMjTwS79gbSaT3BcNHUIfhJtKT64PpusJ0A%3D&product=confluence&product=jira

## Development & Verification

Prerequisites: Node.js 22+ (tested on Node `v24.23.0`) and Atlassian Forge CLI (`16.0.0+`).

```bash
# Install dependencies
npm install

# Type-check TypeScript sources
npm run typecheck

# Run deterministic rule engine, hash-chain, and offline CLI verification tests
npm test

# Lint Forge manifest and scopes
forge lint

# Deploy and install on Confluence (required) and Jira (optional, for CAPA creation)
forge deploy -e production
forge install -e production -s <your-site>.atlassian.net -p confluence --confirm-scopes
forge install -e production -s <your-site>.atlassian.net -p jira --confirm-scopes

# Verify Runs on Atlassian eligibility
forge eligibility -e production
```

## License

MIT -- see [LICENSE](./LICENSE).
