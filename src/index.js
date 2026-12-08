import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import {
  buildSignoffRecord,
  evaluateProjectRelease,
  evaluateReleaseGate,
  formatFabChecklistMarkdown,
} from './engine/gateEngine.mjs';

const ISSUE_FIELDS = 'summary,description,status,labels,comment,attachment,issuelinks,subtasks,priority,fixVersions';

function signoffStorageKey(issueKey) {
  return `boardgate:signoffs:${String(issueKey).trim().toUpperCase()}`;
}

function validateIssueKey(issueKey) {
  const clean = String(issueKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(clean)) {
    throw new Error(`Invalid Jira issue key "${issueKey}". Expected format like HW-104.`);
  }
  return clean;
}

function validateProjectKey(projectKey) {
  const clean = String(projectKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{0,15}$/.test(clean)) {
    throw new Error(`Invalid Jira project key "${projectKey}".`);
  }
  return clean;
}

function sanitizeJqlString(value) {
  return String(value || '').replace(/["\\]/g, '').trim().slice(0, 80);
}

async function fetchJiraIssue(issueKey) {
  const cleanKey = validateIssueKey(issueKey);
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${cleanKey}?fields=${ISSUE_FIELDS}`, {
      headers: { Accept: 'application/json' },
    });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira API returned ${res.status} for ${cleanKey}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchCurrentUser() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { displayName: 'Jira Engineer', accountId: 'unknown' };
    const me = await res.json();
    return {
      displayName: me.displayName || 'Jira Engineer',
      accountId: me.accountId || 'unknown',
    };
  } catch {
    return { displayName: 'Jira Engineer', accountId: 'unknown' };
  }
}

async function loadSignoffs(issueKey) {
  const key = signoffStorageKey(issueKey);
  const data = await kvs.get(key);
  return data && typeof data === 'object' ? data : {};
}

async function saveSignoff(issueKey, record) {
  const key = signoffStorageKey(issueKey);
  const current = await loadSignoffs(issueKey);
  const updated = { ...current, [record.discipline]: record };
  await kvs.set(key, updated);
  return updated;
}

async function postSignoffComment(issueKey, record, updatedReport) {
  const cleanKey = validateIssueKey(issueKey);
  const textLines = [
    `[BoardGate Sign-Off] ${record.discipline} approved by ${record.actorName}`,
    `Revision: ${record.revisionTag} | Recorded: ${record.signedAt}`,
    record.notes ? `Evidence: ${record.notes}` : null,
    `Updated Release Readiness: ${updatedReport.verdict} (${updatedReport.score}/100)`,
  ].filter(Boolean);

  const adfBody = {
    body: {
      type: 'doc',
      version: 1,
      content: textLines.map((line) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line }],
      })),
    },
  };

  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${cleanKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(adfBody),
  });

  return res.ok;
}

async function runSingleIssueAudit(issueKey) {
  const cleanKey = validateIssueKey(issueKey);
  const [issue, signoffs] = await Promise.all([
    fetchJiraIssue(cleanKey),
    loadSignoffs(cleanKey),
  ]);
  return evaluateReleaseGate(issue, signoffs);
}

async function runProjectBlockerInspection(projectKey, fixVersion) {
  const cleanProject = validateProjectKey(projectKey);
  const clauses = [`project = "${cleanProject}"`, 'statusCategory != Done'];
  if (fixVersion && String(fixVersion).trim()) {
    clauses.push(`fixVersion = "${sanitizeJqlString(fixVersion)}"`);
  }
  const jql = `${clauses.join(' AND ')} ORDER BY priority DESC, updated DESC`;

  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jql,
      maxResults: 25,
      fields: ISSUE_FIELDS.split(','),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira JQL search failed (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = await res.json();
  const issues = Array.isArray(data.issues) ? data.issues : [];
  const issuesWithSignoffs = await Promise.all(
    issues.map(async (issue) => ({
      issue,
      signoffs: await loadSignoffs(issue.key),
    }))
  );

  return evaluateProjectRelease(issuesWithSignoffs, {
    projectKey: cleanProject,
    fixVersion: fixVersion || null,
  });
}

async function executeSignoff({ issueKey, discipline, revisionTag, notes }) {
  const cleanKey = validateIssueKey(issueKey);
  const me = await fetchCurrentUser();
  const record = buildSignoffRecord({
    issueKey: cleanKey,
    discipline,
    revisionTag,
    notes,
    actorName: me.displayName,
    actorAccountId: me.accountId,
  });

  const signoffs = await saveSignoff(cleanKey, record);
  const issue = await fetchJiraIssue(cleanKey);
  const report = evaluateReleaseGate(issue, signoffs);
  const commentPosted = await postSignoffComment(cleanKey, record, report);

  return {
    recorded: record,
    commentPosted,
    updatedReport: report,
  };
}

// --- Forge UI Kit Issue Panel Resolver ---
const resolver = new Resolver();

resolver.define('getIssueAudit', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Could not determine Jira issue key from panel context.');
  }
  const report = await runSingleIssueAudit(issueKey);
  return {
    report,
    checklistMarkdown: formatFabChecklistMarkdown(report),
  };
});

resolver.define('recordSignoff', async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  const result = await executeSignoff({
    issueKey,
    discipline: payload?.discipline,
    revisionTag: payload?.revisionTag,
    notes: payload?.notes,
  });
  return {
    ...result,
    checklistMarkdown: formatFabChecklistMarkdown(result.updatedReport),
  };
});

export const panelHandler = resolver.getDefinitions();

// --- Forge Action Handlers (Exposed to both Rovo Agent & Rovo MCP Server) ---
function resolveIssueKey(payload) {
  return (
    payload?.issueKey ||
    payload?.context?.jira?.issueKey ||
    payload?.context?.extension?.issue?.key ||
    ''
  );
}

function resolveProjectKey(payload) {
  if (payload?.projectKey) return payload.projectKey;
  if (payload?.context?.jira?.projectKey) return payload.context.jira.projectKey;
  const issueKey = resolveIssueKey(payload);
  return issueKey.includes('-') ? issueKey.split('-')[0] : '';
}

export async function auditReleaseGateAction(payload) {
  return runSingleIssueAudit(resolveIssueKey(payload));
}

export async function inspectEcoBlockersAction(payload) {
  const projectKey = resolveProjectKey(payload);
  const fixVersion = payload?.fixVersion || null;
  return runProjectBlockerInspection(projectKey, fixVersion);
}

export async function recordGateSignoffAction(payload) {
  return executeSignoff({
    issueKey: resolveIssueKey(payload),
    discipline: payload?.discipline,
    revisionTag: payload?.revisionTag,
    notes: payload?.notes || '',
  });
}

export async function generateFabChecklistAction(payload) {
  const report = await runSingleIssueAudit(resolveIssueKey(payload));
  return {
    issueKey: report.issueKey,
    verdict: report.verdict,
    score: report.score,
    hardBlockers: report.hardBlockers,
    checklistMarkdown: formatFabChecklistMarkdown(report),
  };
}
