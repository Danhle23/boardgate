# Codegeist 2026 Submission — BoardGate

## Track & Bonus Targets
- **Main Category:** Apps for Specialized Industries (Hardware, Electronics, Embedded Firmware & Manufacturing Engineering)
- **Bonus Prizes Targeted:**
  1. **Best App with Atlassian MCP** (`rovo:mcp` module + open-source `SKILL.md` for IDE agents)
  2. **Best Agents** (`rovo:agent` + 4 strongly-typed Forge `action` modules)

## Inspiration
In electrical, PCB, and embedded firmware teams, releasing a board to fabrication (`EVT -> DVT -> PVT`) or shipping a field firmware build is unforgiving: a single unreviewed EOL regulator swap buried in a Jira comment, a missing Pick-and-Place CPL file, or an unresolved power-rail blocker can turn into a five-figure factory respin. General-purpose project trackers hold all of that context across descriptions, attachments, linked blockers, and comments—but teams still audit readiness manually in spreadsheets.

## What It Does
**BoardGate** turns Jira into a deterministic hardware and firmware release-gate system accessible from three surfaces:
1. **Jira Issue Panel (`jira:issuePanel`, UI Kit native):** Scores any ECO/firmware ticket from `0–100`, renders a clear `GO` / `CONDITIONAL_HOLD` / `NO_GO` verdict, flags hard blockers and unapproved BOM substitutions, lets engineers record discipline sign-offs (`ELECTRICAL`, `FIRMWARE`, `MECHANICAL`, `QA`) into Forge KVS, and generates a pre-fab Markdown checklist.
2. **Rovo Agent (`rovo:agent`):** **BoardGate Release Reviewer** inspects single ECO tickets or rolls up an entire Jira project / `fixVersion`, explaining exactly which blockers or discipline approvals hold up manufacturing.
3. **Atlassian MCP Server (`rovo:mcp` + `SKILL.md`):** Exposes all four Forge actions over MCP so external IDE coding agents (Claude Code, Cursor, VS Code Copilot) can automatically run `audit-release-gate` before tagging a firmware build or exporting KiCad fabrication archives.

## How We Built It
- **Serverless Forge Runtime (`nodejs22.x`):** Built cleanly with `@forge/api`, `@forge/kvs`, `@forge/resolver`, and native UI Kit (`@forge/react`, `@forge/bridge`)—requiring zero external paid LLM API keys or third-party servers.
- **Deterministic Engineering Engine (`src/engine/gateEngine.mjs`):** Pure zero-dependency ES module implementing nested Atlassian Document Format (ADF) extraction, six weighted hardware/firmware gates, BOM substitution drift detection, blocker-chain traversal, and multi-issue release rollups.
- **Automated Verification:** Full Node.js unit test suite (`npm test`) and static Forge manifest validator (`npm run lint:manifest`) verifying every `rovo:mcp`, `rovo:agent`, `action`, and handler contract.

## Demo Video Checklist (< 5 Minutes)
1. **0:00 – 0:45:** Show a realistic Jira ECO ticket (`ECO-104`) with an open blocker and an EOL BOM substitution comment → open **BoardGate Readiness** panel showing `NO_GO` and exact hard blockers.
2. **0:45 – 1:45:** Close the blocking ticket, attach the missing CPL file, and click **Sign Off** for `ELECTRICAL` & `FIRMWARE` in the panel → show live score jumping and automatic Jira audit comment.
3. **1:45 – 2:45:** Open **Rovo** and ask **BoardGate Release Reviewer**: *"Inspect open ECO blockers across project ECO"* and *"Generate a pre-fab checklist for ECO-104"*.
4. **2:45 – 3:45:** Show `manifest.yml` (`rovo:mcp`), `SKILL.md`, and run `npm test && npm run lint:manifest && npm run demo` to prove external IDE agent integration and deterministic verification.
