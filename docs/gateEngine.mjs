/**
 * BoardGate Deterministic Hardware & Firmware Release Gate Engine.
 * Pure ES module with zero external dependencies so it runs identically
 * inside Atlassian Forge Node.js 22.x and local CI verification suites.
 */

export const VALID_DISCIPLINES = Object.freeze([
  'ELECTRICAL',
  'FIRMWARE',
  'MECHANICAL',
  'QA',
]);

const DONE_CATEGORIES = new Set(['done', 'complete', 'completed', 'closed', 'resolved']);

const REVISION_PATTERNS = [
  /\brev(?:ision)?[\s._-]*([a-z]\d*|\d+(?:\.\d+)+)\b/i,
  /\bhw[\s._-]*v?(\d+(?:\.\d+)+)\b/i,
  /\bfw[\s._-]*v?(\d+\.\d+\.\d+(?:-[\w.]+)?)\b/i,
  /\bv(\d+\.\d+\.\d+)\b/i,
];

const STAGE_PATTERN = /\b(EVT|DVT|PVT|MP|PROTO|NPI)\b/i;

const ARTIFACT_CHECKS = [
  { id: 'gerber', label: 'Gerber / ODB++ Fabrication Package', regex: /(gerber|odb\+\+|\.gbr|\.gtl|\.gbl|fab[_-]?pack)/i },
  { id: 'bom', label: 'Bill of Materials (BOM)', regex: /((?:^|[\s._/-])bom(?:$|[\s._/-])|bill[\s_-]+of[\s_-]+materials|parts[\s_-]?list)/i },
  { id: 'cpl', label: 'Pick-and-Place / CPL Coordinates', regex: /((?:^|[\s._/-])cpl(?:$|[\s._/-])|pick[\s_-]*and[\s_-]*place|pos(?:ition)?[\s_-]?file|centroid)/i },
  { id: 'schematic', label: 'Schematic / Architecture PDF', regex: /(schematic|\.kicad_sch|\.schdoc|wiring[\s_-]*diagram|pinout)/i },
];

const BOM_RISK_PATTERNS = [
  { code: 'SUBSTITUTION', label: 'Unapproved part substitution / alternate MPN', regex: /\b(substitut(?:e|ion)|alternate\s+(?:part|mpn|ic)|swap(?:ped)?\s+(?:ic|mosfet|ldo|reg|mcu)|replace(?:d)?\s+with)\b/i },
  { code: 'LIFECYCLE', label: 'EOL / NRND / obsolete component alert', regex: /\b(eol|nrnd|obsolete|end[\s-]of[\s-]life|out[\s-]of[\s-]stock|lead[\s-]time\s+risk)\b/i },
  { code: 'POPULATION', label: 'DNI / DNP population ambiguity', regex: /\b(dni|dnp|do\s+not\s+(?:install|populate))\b/i },
  { code: 'ELECTRICAL_RATING', label: 'Voltage, current, or thermal derating change', regex: /\b(derat(?:e|ing)|over[\s-]?temp|thermal\s+limit|voltage\s+rating|margin\s+drop)\b/i },
];

const BOM_MITIGATION_PATTERN = /\b(bom[\s_-]*(?:approved|verified|locked|signed)|substitution\s+approved|alternate\s+qualified|derating\s+verified|dnp\s+confirmed)\b/i;

const VERIFICATION_PATTERNS = [
  { id: 'drc_erc', label: 'ERC / DRC zero-error check', regex: /\b(drc|erc)\b.{0,30}\b(0\s*errors?|zero\s*errors?|pass(?:ed)?|clean)\b|\b(pass(?:ed)?|clean)\b.{0,20}\b(drc|erc)\b/i },
  { id: 'firmware_ci', label: 'Firmware CI / Sanitizer / Unit Tests', regex: /\b(unit\s*tests?|pytest|ctest|asan|ubsan|clang-tidy|cppcheck|ci\s+pass(?:ed)?|tests?\s+pass(?:ed)?|0\s+failures?)\b/i },
  { id: 'bench_hil', label: 'Bench / HIL / Modbus / Protocol Validation', regex: /\b(hil|hardware[\s-]in[\s-]the[\s-]loop|oscilloscope|logic\s+analyzer|bring[\s-]?up\s+pass|soak\s+test|burn[\s-]?in|modbus|rs485|can\s+bus)\b/i },
  { id: 'safety_emc', label: 'Thermal / Power / EMC Safety Check', regex: /\b(thermal\s+(?:pass|ok|test)|emc|esd|isolation\s+test|hipot|power\s+rail\s+verified)\b/i },
];

/**
 * Recursively converts Atlassian Document Format (ADF) JSON or plain text into clean searchable text.
 */
export function extractTextFromAdf(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map(extractTextFromAdf).filter(Boolean).join('\n');
  }
  if (typeof node === 'object') {
    const parts = [];
    if (typeof node.text === 'string') {
      parts.push(node.text);
    }
    if (node.attrs && typeof node.attrs.text === 'string') {
      parts.push(node.attrs.text);
    }
    if (node.attrs && typeof node.attrs.url === 'string') {
      parts.push(node.attrs.url);
    }
    if (Array.isArray(node.content)) {
      const childText = node.content.map(extractTextFromAdf).filter(Boolean).join(
        node.type === 'paragraph' || node.type === 'heading' ? ' ' : '\n'
      );
      if (childText) parts.push(childText);
    }
    return parts.join(' ').trim();
  }
  return '';
}

function isStatusDone(statusObj) {
  if (!statusObj) return false;
  const cat = String(statusObj.statusCategory?.key || statusObj.statusCategory?.name || '').toLowerCase();
  const name = String(statusObj.name || '').toLowerCase();
  return DONE_CATEGORIES.has(cat) || DONE_CATEGORIES.has(name);
}

/**
 * Normalizes sign-off inputs and rejects invalid disciplines or empty revision tags.
 */
export function buildSignoffRecord({ issueKey, discipline, revisionTag, notes = '', actorName = 'Engineer', actorAccountId = 'unknown', timestamp = new Date().toISOString() }) {
  const cleanKey = String(issueKey || '').trim().toUpperCase();
  const cleanDiscipline = String(discipline || '').trim().toUpperCase();
  const cleanRevision = String(revisionTag || '').trim();
  const cleanNotes = String(notes || '').trim().slice(0, 500);

  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(cleanKey)) {
    throw new Error(`Invalid Jira issue key: "${issueKey}"`);
  }
  if (!VALID_DISCIPLINES.includes(cleanDiscipline)) {
    throw new Error(`Invalid discipline "${discipline}". Expected one of: ${VALID_DISCIPLINES.join(', ')}`);
  }
  if (!cleanRevision || cleanRevision.length < 2 || cleanRevision.length > 64) {
    throw new Error('revisionTag must be between 2 and 64 characters.');
  }

  return {
    issueKey: cleanKey,
    discipline: cleanDiscipline,
    revisionTag: cleanRevision,
    notes: cleanNotes,
    actorName: String(actorName || 'Engineer').trim(),
    actorAccountId: String(actorAccountId || 'unknown').trim(),
    signedAt: timestamp,
  };
}

/**
 * Evaluates a single Jira issue + stored BoardGate sign-offs across 6 deterministic engineering gates.
 */
export function evaluateReleaseGate(issue, signoffsMap = {}) {
  if (!issue || !issue.key || !issue.fields) {
    throw new Error('Malformed Jira issue payload: missing key or fields.');
  }

  const fields = issue.fields;
  const summary = String(fields.summary || '');
  const descriptionText = extractTextFromAdf(fields.description);
  const labels = Array.isArray(fields.labels) ? fields.labels.map(String) : [];
  const comments = Array.isArray(fields.comment?.comments)
    ? fields.comment.comments.map((c) => extractTextFromAdf(c.body)).filter(Boolean)
    : [];
  const attachments = Array.isArray(fields.attachment)
    ? fields.attachment.map((a) => String(a.filename || '')).filter(Boolean)
    : [];

  const fullCorpus = [summary, descriptionText, labels.join(' '), comments.join('\n'), attachments.join(' ')].join('\n');

  // Gate 1: Revision & Build Stage Traceability (15 pts)
  const detectedRevisions = [];
  for (const rx of REVISION_PATTERNS) {
    const m = fullCorpus.match(rx);
    if (m) detectedRevisions.push(m[0].trim());
  }
  const uniqueRevisions = [...new Set(detectedRevisions)];
  const stageMatch = fullCorpus.match(STAGE_PATTERN);
  const stage = stageMatch ? stageMatch[1].toUpperCase() : null;

  let gate1Score = 0;
  let gate1Status = 'FAIL';
  if (uniqueRevisions.length > 0 && stage) {
    gate1Score = 15;
    gate1Status = 'PASS';
  } else if (uniqueRevisions.length > 0 || stage) {
    gate1Score = 8;
    gate1Status = 'WARN';
  }

  // Gate 2: Manufacturing & Design Artifacts (20 pts)
  const artifactCorpus = [attachments.join('\n'), descriptionText, comments.join('\n')].join('\n');
  const foundArtifacts = [];
  const missingArtifacts = [];
  for (const check of ARTIFACT_CHECKS) {
    if (check.regex.test(artifactCorpus)) {
      foundArtifacts.push(check.label);
    } else {
      missingArtifacts.push(check.label);
    }
  }
  const gate2Score = Math.round((foundArtifacts.length / ARTIFACT_CHECKS.length) * 20);
  const gate2Status = foundArtifacts.length === ARTIFACT_CHECKS.length
    ? 'PASS'
    : foundArtifacts.length >= 2 ? 'WARN' : 'FAIL';

  // Gate 3: BOM & Part Substitution Drift Audit (15 pts)
  const bomAlerts = [];
  for (const p of BOM_RISK_PATTERNS) {
    if (p.regex.test(fullCorpus)) {
      bomAlerts.push({ code: p.code, label: p.label });
    }
  }
  const bomMitigated = BOM_MITIGATION_PATTERN.test(fullCorpus) || Boolean(signoffsMap.ELECTRICAL);
  let gate3Score = 15;
  let gate3Status = 'PASS';
  if (bomAlerts.length > 0 && !bomMitigated) {
    gate3Score = 0;
    gate3Status = 'FAIL';
  } else if (bomAlerts.length > 0 && bomMitigated) {
    gate3Score = 12;
    gate3Status = 'WARN';
  }

  // Gate 4: Blocking Dependencies & Unfinished Subtasks (20 pts)
  const openBlockers = [];
  const issueLinks = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
  for (const link of issueLinks) {
    const inwardLabel = String(link.type?.inward || '').toLowerCase();
    if (link.inwardIssue && inwardLabel.includes('block')) {
      const done = isStatusDone(link.inwardIssue.fields?.status);
      if (!done) {
        openBlockers.push({
          key: link.inwardIssue.key,
          summary: link.inwardIssue.fields?.summary || 'Blocking issue',
          status: link.inwardIssue.fields?.status?.name || 'Open',
          priority: link.inwardIssue.fields?.priority?.name || 'Medium',
          kind: 'BLOCKER_LINK',
        });
      }
    }
  }

  const subtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
  for (const st of subtasks) {
    if (!isStatusDone(st.fields?.status)) {
      openBlockers.push({
        key: st.key,
        summary: st.fields?.summary || 'Open subtask',
        status: st.fields?.status?.name || 'Open',
        priority: st.fields?.priority?.name || 'Medium',
        kind: 'OPEN_SUBTASK',
      });
    }
  }

  const hardLinkBlockers = openBlockers.filter((b) => b.kind === 'BLOCKER_LINK');
  let gate4Score = 20;
  let gate4Status = 'PASS';
  if (hardLinkBlockers.length > 0) {
    gate4Score = 0;
    gate4Status = 'FAIL';
  } else if (openBlockers.length > 0) {
    gate4Score = Math.max(4, 20 - openBlockers.length * 6);
    gate4Status = 'WARN';
  }

  // Gate 5: Verification & Safety Evidence (15 pts)
  const matchedVerifications = [];
  const missingVerifications = [];
  for (const v of VERIFICATION_PATTERNS) {
    if (v.regex.test(fullCorpus)) {
      matchedVerifications.push(v.label);
    } else {
      missingVerifications.push(v.label);
    }
  }
  let gate5Score = 0;
  let gate5Status = 'FAIL';
  if (matchedVerifications.length >= 3) {
    gate5Score = 15;
    gate5Status = 'PASS';
  } else if (matchedVerifications.length >= 1) {
    gate5Score = matchedVerifications.length * 5;
    gate5Status = 'WARN';
  }

  // Gate 6: Multi-Discipline Sign-Offs (15 pts)
  const completedDisciplines = VALID_DISCIPLINES.filter((d) => Boolean(signoffsMap[d]));
  const missingDisciplines = VALID_DISCIPLINES.filter((d) => !signoffsMap[d]);
  const hasCoreDualSignoff = Boolean(signoffsMap.ELECTRICAL) && Boolean(signoffsMap.FIRMWARE);
  const gate6Score = Math.round((completedDisciplines.length / VALID_DISCIPLINES.length) * 15);
  const gate6Status = completedDisciplines.length === VALID_DISCIPLINES.length
    ? 'PASS'
    : hasCoreDualSignoff ? 'WARN' : 'FAIL';

  const gates = [
    {
      id: 'revision_traceability',
      name: 'Revision & Build Stage',
      status: gate1Status,
      score: gate1Score,
      maxScore: 15,
      detail: uniqueRevisions.length || stage
        ? `Detected ${uniqueRevisions.join(', ') || 'no rev'} (${stage || 'no build stage'}).`
        : 'Missing hardware/firmware revision tag and EVT/DVT/PVT stage.',
    },
    {
      id: 'fab_artifacts',
      name: 'Fab & Design Artifacts',
      status: gate2Status,
      score: gate2Score,
      maxScore: 20,
      detail: `${foundArtifacts.length}/${ARTIFACT_CHECKS.length} artifact types present${missingArtifacts.length ? `; missing: ${missingArtifacts.join(', ')}` : ''}.`,
      found: foundArtifacts,
      missing: missingArtifacts,
    },
    {
      id: 'bom_drift',
      name: 'BOM & Substitution Drift',
      status: gate3Status,
      score: gate3Score,
      maxScore: 15,
      detail: bomAlerts.length === 0
        ? 'No unapproved BOM substitutions or EOL risks detected.'
        : bomMitigated
          ? `${bomAlerts.length} BOM risk flag(s) detected and mitigated by engineering sign-off.`
          : `${bomAlerts.length} unapproved BOM risk flag(s): ${bomAlerts.map((a) => a.label).join('; ')}.`,
      alerts: bomAlerts,
    },
    {
      id: 'blocker_chain',
      name: 'Blockers & Subtasks',
      status: gate4Status,
      score: gate4Score,
      maxScore: 20,
      detail: openBlockers.length === 0
        ? 'Zero open blocking issues or subtasks.'
        : `${openBlockers.length} open item(s): ${openBlockers.map((b) => `${b.key} (${b.status})`).join(', ')}.`,
      openBlockers,
    },
    {
      id: 'verification_evidence',
      name: 'Verification & Safety Proof',
      status: gate5Status,
      score: gate5Score,
      maxScore: 15,
      detail: matchedVerifications.length
        ? `Evidence found: ${matchedVerifications.join(', ')}.`
        : 'No ERC/DRC, CI unit-test, HIL bench, or thermal/EMC evidence referenced.',
      matched: matchedVerifications,
      missing: missingVerifications,
    },
    {
      id: 'discipline_signoffs',
      name: 'Discipline Sign-Offs',
      status: gate6Status,
      score: gate6Score,
      maxScore: 15,
      detail: `${completedDisciplines.length}/${VALID_DISCIPLINES.length} signed (${completedDisciplines.join(', ') || 'none'}). Missing: ${missingDisciplines.join(', ') || 'none'}.`,
      completed: completedDisciplines,
      missing: missingDisciplines,
    },
  ];

  const totalScore = gates.reduce((acc, g) => acc + g.score, 0);

  const hardBlockers = [];
  if (hardLinkBlockers.length > 0) {
    hardBlockers.push(`Open blocking Jira issue(s): ${hardLinkBlockers.map((b) => b.key).join(', ')}`);
  }
  if (gate3Status === 'FAIL') {
    hardBlockers.push(`Unapproved BOM/part drift: ${bomAlerts.map((a) => a.code).join(', ')}`);
  }
  if (foundArtifacts.length < 2) {
    hardBlockers.push(`Incomplete fab package (${foundArtifacts.length}/${ARTIFACT_CHECKS.length} core artifacts)`);
  }
  if (!hasCoreDualSignoff) {
    const need = ['ELECTRICAL', 'FIRMWARE'].filter((d) => !signoffsMap[d]);
    hardBlockers.push(`Missing mandatory core sign-off: ${need.join(' & ')}`);
  }

  let verdict = 'GO';
  if (hardBlockers.length > 0 || totalScore < 65) {
    verdict = 'NO_GO';
  } else if (totalScore < 85 || gates.some((g) => g.status !== 'PASS')) {
    verdict = 'CONDITIONAL_HOLD';
  }

  const nextActions = buildNextActions({
    issueKey: issue.key,
    uniqueRevisions,
    stage,
    missingArtifacts,
    bomAlerts,
    bomMitigated,
    openBlockers,
    matchedVerifications,
    missingDisciplines,
  });

  return {
    issueKey: issue.key,
    summary,
    issueStatus: fields.status?.name || 'Unknown',
    stage,
    revisions: uniqueRevisions,
    score: totalScore,
    maxScore: 100,
    verdict,
    hardBlockers,
    gates,
    signoffs: signoffsMap,
    nextActions,
    evaluatedAt: new Date().toISOString(),
  };
}

function buildNextActions({
  issueKey,
  uniqueRevisions,
  stage,
  missingArtifacts,
  bomAlerts,
  bomMitigated,
  openBlockers,
  matchedVerifications,
  missingDisciplines,
}) {
  const actions = [];
  for (const b of openBlockers.filter((x) => x.kind === 'BLOCKER_LINK')) {
    actions.push(`Resolve blocking ticket ${b.key} ("${b.summary}") before releasing ${issueKey}.`);
  }
  if (bomAlerts.length > 0 && !bomMitigated) {
    actions.push(`Review BOM risk (${bomAlerts.map((a) => a.code).join(', ')}) and record ELECTRICAL approval or explicit BOM sign-off comment.`);
  }
  if (missingArtifacts.length > 0) {
    actions.push(`Attach or link missing manufacturing deliverables: ${missingArtifacts.join(', ')}.`);
  }
  if (!uniqueRevisions.length || !stage) {
    actions.push('Add explicit hardware/firmware revision (for example, Rev B / v1.2.0) and build stage (EVT/DVT/PVT/MP).');
  }
  if (matchedVerifications.length < 2) {
    actions.push('Post verification evidence (ERC/DRC zero errors, CI unit/sanitizer pass, HIL bench or thermal test).');
  }
  if (missingDisciplines.length > 0) {
    actions.push(`Collect remaining discipline sign-off(s): ${missingDisciplines.join(', ')}.`);
  }
  return actions;
}

/**
 * Aggregates release readiness across multiple Jira issues in a project or fixVersion.
 */
export function evaluateProjectRelease(issuesWithSignoffs, { projectKey, fixVersion = null }) {
  const reports = issuesWithSignoffs.map(({ issue, signoffs }) =>
    evaluateReleaseGate(issue, signoffs || {})
  );

  const counts = { GO: 0, CONDITIONAL_HOLD: 0, NO_GO: 0 };
  const missingDisciplineTotals = { ELECTRICAL: 0, FIRMWARE: 0, MECHANICAL: 0, QA: 0 };

  for (const r of reports) {
    counts[r.verdict] = (counts[r.verdict] || 0) + 1;
    const g6 = r.gates.find((g) => g.id === 'discipline_signoffs');
    for (const d of (g6?.missing || [])) {
      missingDisciplineTotals[d] = (missingDisciplineTotals[d] || 0) + 1;
    }
  }

  const avgScore = reports.length
    ? Math.round(reports.reduce((s, r) => s + r.score, 0) / reports.length)
    : 0;

  let releaseVerdict = 'GO';
  if (reports.length === 0 || counts.NO_GO > 0) {
    releaseVerdict = 'NO_GO';
  } else if (counts.CONDITIONAL_HOLD > 0) {
    releaseVerdict = 'CONDITIONAL_HOLD';
  }

  const sortedRisk = [...reports].sort((a, b) => a.score - b.score);

  return {
    projectKey: String(projectKey || '').toUpperCase(),
    fixVersion: fixVersion || 'ALL_OPEN',
    totalIssues: reports.length,
    averageScore: avgScore,
    releaseVerdict,
    counts,
    missingDisciplineTotals,
    highestRiskIssues: sortedRisk.slice(0, 8).map((r) => ({
      issueKey: r.issueKey,
      summary: r.summary,
      score: r.score,
      verdict: r.verdict,
      hardBlockers: r.hardBlockers,
    })),
    evaluatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a concise markdown pre-fabrication handoff checklist from an audit report.
 */
export function formatFabChecklistMarkdown(report) {
  const lines = [
    `## BoardGate Pre-Fab Checklist — ${report.issueKey}`,
    `**Verdict:** ${report.verdict} (${report.score}/100) | **Stage:** ${report.stage || 'Unspecified'} | **Revisions:** ${report.revisions.join(', ') || 'Unspecified'}`,
    '',
    '### Gate Status',
    ...report.gates.map((g) => `- [${g.status === 'PASS' ? 'x' : ' '}] **${g.name}** (${g.score}/${g.maxScore} — ${g.status}): ${g.detail}`),
  ];

  if (report.hardBlockers.length > 0) {
    lines.push('', '### Hard Blockers (Must Clear Before Fab)');
    for (const hb of report.hardBlockers) {
      lines.push(`- ${hb}`);
    }
  }

  if (report.nextActions.length > 0) {
    lines.push('', '### Required Next Actions');
    for (const act of report.nextActions) {
      lines.push(`- [ ] ${act}`);
    }
  } else if (report.verdict === 'GO') {
    lines.push('', 'All release gates passed. Issue is cleared for fabrication and firmware release.');
  } else {
    lines.push('', 'No hard blockers remain. Confirm mitigated warning items before releasing to fabrication.');
  }

  return lines.join('\n');
}
