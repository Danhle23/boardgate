import {
  VALID_DISCIPLINES,
  buildSignoffRecord,
  evaluateProjectRelease,
  evaluateReleaseGate,
  formatFabChecklistMarkdown,
} from '../src/engine/gateEngine.mjs';

const sampleBlockedEco = {
  key: 'ECO-104',
  fields: {
    summary: 'STM32H743 RS485 Telemetry Board Rev B (DVT)',
    status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
    labels: ['DVT', 'fw-v2.1.0'],
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Hardware Rev B with firmware fw-v2.1.0. ERC 0 errors, DRC 0 errors. CI unit tests passed with ASan/UBSan. Vendor flagged LDO EOL and proposed alternate MPN swap.',
            },
          ],
        },
      ],
    },
    attachment: [
      { filename: 'stm32_revB_gerber.zip' },
      { filename: 'stm32_revB_bom.csv' },
      { filename: 'stm32_revB_schematic.pdf' },
    ],
    comment: { comments: [] },
    issuelinks: [
      {
        type: { inward: 'is blocked by' },
        inwardIssue: {
          key: 'ECO-99',
          fields: {
            summary: 'Verify 24V surge clamping on RS485 bus',
            status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
          },
        },
      },
    ],
    subtasks: [],
  },
};

console.log('=== 1. BEFORE SIGN-OFFS & BLOCKER CLOSURE ===');
const before = evaluateReleaseGate(sampleBlockedEco, {});
console.log(formatFabChecklistMarkdown(before));

console.log('\n=== 2. AFTER BLOCKER CLOSED, CPL ATTACHED & 4 DISCIPLINES SIGNED ===');
const clearedEco = structuredClone(sampleBlockedEco);
clearedEco.fields.issuelinks[0].inwardIssue.fields.status = { name: 'Done', statusCategory: { key: 'done' } };
clearedEco.fields.attachment.push({ filename: 'stm32_revB_cpl.csv' });
clearedEco.fields.comment.comments.push({
  body: '24h Modbus HIL soak test and thermal test passed at 55C. BOM approved after derating check.',
});
const fullSignoffs = Object.fromEntries(
  VALID_DISCIPLINES.map((d) => [
    d,
    buildSignoffRecord({
      issueKey: 'ECO-104',
      discipline: d,
      revisionTag: 'Rev-B / fw-v2.1.0',
      notes: 'Verified clean on bench and CI',
      actorName: 'Thanh Danh Le',
    }),
  ])
);
const after = evaluateReleaseGate(clearedEco, fullSignoffs);
console.log(formatFabChecklistMarkdown(after));

console.log('\n=== 3. PROJECT RELEASE ROLLUP (MCP inspect-eco-blockers) ===');
const rollup = evaluateProjectRelease(
  [
    { issue: clearedEco, signoffs: fullSignoffs },
    { issue: { ...sampleBlockedEco, key: 'ECO-108' }, signoffs: {} },
  ],
  { projectKey: 'ECO', fixVersion: 'DVT-2.0' }
);
console.log(JSON.stringify(rollup, null, 2));
