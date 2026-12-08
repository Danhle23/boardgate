---
name: boardgate-release-gate
description: >-
  Audit hardware ECOs, PCB fabrication deliverables, BOM substitutions, and embedded
  firmware release gates directly against Jira through the BoardGate Atlassian MCP server.
  Use before tagging firmware releases, exporting Gerber/BOM/CPL packages, or closing
  EVT/DVT/PVT milestones.
---

# BoardGate Atlassian MCP Workflow Skill

Connect your IDE coding agent (Claude Code, Cursor, VS Code Copilot, or Antigravity) to the
**BoardGate MCP** server (`rovo:mcp` key `boardgate-mcp`) installed on your Atlassian Cloud site.

## Available MCP Tools

1. `audit-release-gate` (`GET`)
   - **Inputs:** `{ "issueKey": "HW-104" }`
   - **Returns:** Numeric readiness score (`0–100`), explicit verdict (`GO`, `CONDITIONAL_HOLD`, `NO_GO`), hard blockers, BOM substitution drift flags, missing fab artifacts, and discipline sign-off status.
2. `inspect-eco-blockers` (`GET`)
   - **Inputs:** `{ "projectKey": "HW", "fixVersion": "DVT-2.0" }` (`fixVersion` optional)
   - **Returns:** Project-wide release verdict, average readiness score, discipline bottleneck counts, and highest-risk Jira tickets sorted ascending by score.
3. `generate-fab-checklist` (`GET`)
   - **Inputs:** `{ "issueKey": "HW-104" }`
   - **Returns:** Concise Markdown checklist listing only open gates and missing sign-offs required before sending files to JLCPCB/EMS fabrication.
4. `record-gate-signoff` (`POST`)
   - **Inputs:** `{ "issueKey": "HW-104", "discipline": "FIRMWARE", "revisionTag": "fw-v2.1.0", "notes": "ASan/UBSan + 24h Modbus HIL soak passed" }`
   - **Guardrail:** Never invoke this write tool automatically without explicit engineer confirmation and verified local CI/DRC output.

## Standard Pre-Release Agent Sequence

1. **Before tagging a firmware release or generating fabrication Gerbers:**
   - Call `audit-release-gate` for the active Jira ECO ticket.
   - If `verdict === "NO_GO"`, halt release tagging and surface every entry in `hardBlockers` with exact Jira issue keys.
2. **During release triage or weekly EVT/DVT/PVT standups:**
   - Call `inspect-eco-blockers` for the hardware project key and active `fixVersion`.
   - Report the top blocking tickets and which engineering discipline (`ELECTRICAL`, `FIRMWARE`, `MECHANICAL`, `QA`) holds the largest sign-off backlog.
3. **After local verification passes (`clang++` sanitizer tests, KiCad DRC/ERC, or HIL bench run):**
   - Ask the engineer to confirm the `discipline` and `revisionTag`, then call `record-gate-signoff` so the approval is persisted in Forge storage and logged on the Jira issue timeline.
