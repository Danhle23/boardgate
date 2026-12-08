# BoardGate

**Deterministic Hardware & Firmware Release Readiness Agent and Atlassian MCP Server for Jira**

BoardGate prevents costly PCB fabrication respins and faulty firmware releases by enforcing six deterministic engineering gates directly inside Jira Cloud, Rovo Studio, and external MCP-compatible coding agents (Claude Code, Cursor, VS Code Copilot).

## What BoardGate Evaluates

Every Engineering Change Order (ECO) or hardware/firmware release ticket is audited against six verifiable gates (`0–100` score + explicit `GO`, `CONDITIONAL_HOLD`, or `NO_GO` verdict):

1. **Revision & Build Stage Traceability (15 pts):** Confirms explicit hardware/firmware revision identifiers (`Rev B`, `fw-v2.1.0`) and build phase (`EVT`, `DVT`, `PVT`, `MP`).
2. **Manufacturing & Design Artifacts (20 pts):** Verifies presence of Gerber/ODB++, BOM, Pick-and-Place CPL, and Schematic PDF deliverables across Jira attachments and issue context.
3. **BOM & Part Substitution Drift (15 pts):** Detects EOL/NRND notices, unapproved alternate MPN swaps, DNI/DNP population ambiguities, and electrical/thermal derating flags in descriptions and comments.
4. **Blocking Dependencies & Subtasks (20 pts):** Traverses `is blocked by` Jira issue links and open subtasks to surface hard blockers with exact issue keys.
5. **Verification & Safety Evidence (15 pts):** Checks for ERC/DRC zero-error runs, firmware CI/sanitizer tests (`ASan`/`UBSan`), bench/HIL soak tests, and thermal/EMC safety records.
6. **Multi-Discipline Sign-Offs (15 pts):** Persists immutable `ELECTRICAL`, `FIRMWARE`, `MECHANICAL`, and `QA` sign-offs in Atlassian Forge KVS (`@forge/kvs`) and posts structured audit entries to the Jira ticket timeline.

## Atlassian Forge & Rovo Capabilities

- **`jira:issuePanel` (`render: native`, UI Kit `@forge/react`):** Live readiness score, verdict lozenge, hard-blocker banner, 6-gate breakdown, interactive discipline sign-off form, and one-click pre-fab checklist inside any Jira issue.
- **`rovo:agent` (`BoardGate Release Reviewer`):** Native Rovo agent wired to all four Forge actions for interactive ECO review, blocker triage, and controlled sign-off recording.
- **`rovo:mcp` (`BoardGate MCP`) + [`SKILL.md`](./SKILL.md):** Exposes all four actions (`audit-release-gate`, `inspect-eco-blockers`, `record-gate-signoff`, `generate-fab-checklist`) as MCP tools so IDE coding agents can gate firmware tags and Gerber exports directly against live Jira state.

## Quick Local Verification (Zero Credentials Required)

```bash
npm test
npm run lint:manifest
npm run demo
```

## Deploy to Your Free Atlassian Forge Developer Site

1. Install the Forge CLI and sign in with your Atlassian API token:
   ```bash
   npm install -g @forge/cli
   forge login
   ```
2. Install project dependencies and register the app ID in `manifest.yml`:
   ```bash
   npm install
   forge register
   ```
3. Lint, deploy, and install onto your Jira Cloud development site:
   ```bash
   forge lint
   forge deploy
   forge install --product jira
   ```
4. Open any Jira issue in your test project (e.g., `ECO-1`) and click **BoardGate Readiness** in the issue panel, or open **Rovo** to chat with **BoardGate Release Reviewer** / connect **BoardGate MCP** via `SKILL.md`.

## License

MIT — see [LICENSE](./LICENSE).
