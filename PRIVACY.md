# Privacy & Data Handling Policy -- SOP Compliance Ledger

Last updated: 2026-12-06

`SOP Compliance Ledger` is built natively on **Atlassian Forge** and is eligible for **Runs on Atlassian**.

## Zero External Data Egress

- This application does **not** operate any external backend servers, third-party databases, or external AI/LLM inference endpoints.
- All SOP rule evaluations, Teamwork Graph queries, and SHA-256 hash-chain ledger operations execute strictly inside Atlassian's Forge runtime boundary.
- No Confluence page content, Jira issue data, or user information ever leaves Atlassian Cloud infrastructure.

## Data Stored Inside Atlassian Forge KVS

To deliver auditable regulatory compliance evidence, the app stores the following scoped operational records exclusively within your site's Atlassian-hosted Forge Key-Value Storage (`storage:app`):

- Confluence space regulation profile settings (e.g., `FINANCE_SOX_PCI` or `HEALTHCARE_GXP_21CFR11` and optional default Jira CAPA project key).
- Per-page append-only compliance audit ledger entries containing Confluence page ID, page version, normalized content SHA-256 hash, actor Atlassian `accountId`, display name, compliance score, Segregation of Duties status, Teamwork Graph snapshot hash, and cryptographic chain hashes (`prevHash`, `entryHash`).
- References to Jira CAPA issue keys created from the compliance workbench.

## Data Retention & Deletion

- All stored records remain governed by your Atlassian Cloud site residency and security policies.
- Uninstalling the app from your Atlassian site removes app execution access; site administrators may contact the maintainer via the project GitHub repository issues page for any support or data-handling inquiries.
