import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VALID_DISCIPLINES,
  buildSignoffRecord,
  evaluateProjectRelease,
  evaluateReleaseGate,
  extractTextFromAdf,
  formatFabChecklistMarkdown,
} from '../src/engine/gateEngine.mjs';

function makeAdf(lines) {
  return {
    type: 'doc',
    version: 1,
    content: lines.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };
}

function makeReadyIssue(overrides = {}) {
  return {
    key: 'HW-104',
    fields: {
      summary: 'STM32H743 Dual-Modem RTU Rev B (DVT) Release Package',
      status: { name: 'In Review', statusCategory: { key: 'indeterminate' } },
      labels: ['DVT', 'firmware-v2.1.0'],
      description: makeAdf([
        'Hardware Rev B paired with firmware fw-v2.1.0 for DVT pilot build.',
        'KiCad ERC 0 errors and DRC 0 errors verified on 4-layer stackup.',
        'CI unit tests passed under ASan and UBSan with 0 failures.',
        '24h Modbus RS485 HIL soak test and thermal test passed at 55C ambient.',
      ]),
      attachment: [
        { filename: 'stm32h743_revB_gerber.zip' },
        { filename: 'stm32h743_revB_bom.csv' },
        { filename: 'stm32h743_revB_cpl.csv' },
        { filename: 'stm32h743_revB_schematic.pdf' },
      ],
      comment: { comments: [] },
      issuelinks: [],
      subtasks: [
        {
          key: 'HW-105',
          fields: {
            summary: 'Verify RS485 ESD clamp TVS placement',
            status: { name: 'Done', statusCategory: { key: 'done' } },
          },
        },
      ],
      ...overrides,
    },
  };
}

test('extractTextFromAdf flattens nested ADF paragraphs and handles null safely', () => {
  assert.equal(extractTextFromAdf(null), '');
  assert.equal(extractTextFromAdf('plain text'), 'plain text');
  const adf = makeAdf(['Line one', 'Line two']);
  const text = extractTextFromAdf(adf);
  assert.match(text, /Line one/);
  assert.match(text, /Line two/);
});

test('evaluateReleaseGate returns 100/100 GO when all 6 gates and 4 discipline sign-offs pass', () => {
  const issue = makeReadyIssue();
  const signoffs = {};
  for (const d of VALID_DISCIPLINES) {
    signoffs[d] = buildSignoffRecord({
      issueKey: 'HW-104',
      discipline: d,
      revisionTag: 'Rev-B / fw-v2.1.0',
      notes: 'Verified clean',
      actorName: 'Danh Le',
      actorAccountId: 'acct-1',
    });
  }

  const report = evaluateReleaseGate(issue, signoffs);
  assert.equal(report.score, 100);
  assert.equal(report.verdict, 'GO');
  assert.equal(report.hardBlockers.length, 0);
  assert.equal(report.stage, 'DVT');
  assert.ok(report.gates.every((g) => g.status === 'PASS'));
});

test('evaluateReleaseGate flags NO_GO on open blocking Jira issue and unapproved BOM substitution', () => {
  const issue = makeReadyIssue({
    comment: {
      comments: [
        {
          body: makeAdf([
            'Vendor reported buck converter IC is EOL; swapped IC with alternate MPN TPS54331 without derating review.',
          ]),
        },
      ],
    },
    issuelinks: [
      {
        type: { inward: 'is blocked by', outward: 'blocks' },
        inwardIssue: {
          key: 'HW-99',
          fields: {
            summary: '3.3V rail ripple exceeds 80mV during LTE TX burst',
            status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
            priority: { name: 'Highest' },
          },
        },
      },
    ],
  });

  const report = evaluateReleaseGate(issue, {});
  assert.equal(report.verdict, 'NO_GO');
  assert.ok(report.hardBlockers.some((b) => b.includes('HW-99')));
  assert.ok(report.hardBlockers.some((b) => b.includes('SUBSTITUTION') || b.includes('LIFECYCLE')));
  assert.ok(report.hardBlockers.some((b) => b.includes('ELECTRICAL & FIRMWARE')));
});

test('evaluateReleaseGate returns CONDITIONAL_HOLD when core dual sign-offs exist but QA/Mechanical remain open', () => {
  const issue = makeReadyIssue();
  const signoffs = {
    ELECTRICAL: buildSignoffRecord({
      issueKey: 'HW-104',
      discipline: 'ELECTRICAL',
      revisionTag: 'Rev-B',
    }),
    FIRMWARE: buildSignoffRecord({
      issueKey: 'HW-104',
      discipline: 'FIRMWARE',
      revisionTag: 'fw-v2.1.0',
    }),
  };

  const report = evaluateReleaseGate(issue, signoffs);
  assert.equal(report.verdict, 'CONDITIONAL_HOLD');
  assert.equal(report.hardBlockers.length, 0);
  assert.ok(report.score >= 85 && report.score < 100);
});

test('buildSignoffRecord rejects invalid issue keys, disciplines, and empty revisions', () => {
  assert.throws(() => buildSignoffRecord({ issueKey: 'bad-key', discipline: 'ELECTRICAL', revisionTag: 'Rev-A' }));
  assert.throws(() => buildSignoffRecord({ issueKey: 'HW-1', discipline: 'MARKETING', revisionTag: 'Rev-A' }));
  assert.throws(() => buildSignoffRecord({ issueKey: 'HW-1', discipline: 'QA', revisionTag: '' }));
});

test('evaluateProjectRelease computes rollup verdict, discipline bottlenecks, and worst-first ordering', () => {
  const ready = makeReadyIssue();
  const blocked = makeReadyIssue({
    summary: 'Power Stage Rev A EVT',
    attachment: [{ filename: 'draft_notes.txt' }],
    issuelinks: [
      {
        type: { inward: 'is blocked by' },
        inwardIssue: {
          key: 'HW-12',
          fields: { summary: 'Over-current latch', status: { name: 'To Do', statusCategory: { key: 'new' } } },
        },
      },
    ],
  });
  blocked.key = 'HW-109';

  const fullSignoffs = Object.fromEntries(
    VALID_DISCIPLINES.map((d) => [d, buildSignoffRecord({ issueKey: 'HW-104', discipline: d, revisionTag: 'Rev-B' })])
  );

  const rollup = evaluateProjectRelease(
    [
      { issue: ready, signoffs: fullSignoffs },
      { issue: blocked, signoffs: {} },
    ],
    { projectKey: 'HW', fixVersion: 'DVT-2.0' }
  );

  assert.equal(rollup.totalIssues, 2);
  assert.equal(rollup.releaseVerdict, 'NO_GO');
  assert.equal(rollup.counts.GO, 1);
  assert.equal(rollup.counts.NO_GO, 1);
  assert.equal(rollup.highestRiskIssues[0].issueKey, 'HW-109');
  assert.equal(rollup.missingDisciplineTotals.ELECTRICAL, 1);
});

test('formatFabChecklistMarkdown renders clear checklist sections for missing items', () => {
  const issue = makeReadyIssue({ attachment: [{ filename: 'stm32_bom.csv' }] });
  const report = evaluateReleaseGate(issue, {});
  const md = formatFabChecklistMarkdown(report);
  assert.match(md, /BoardGate Pre-Fab Checklist — HW-104/);
  assert.match(md, /Hard Blockers/);
  assert.match(md, /Required Next Actions/);
});
