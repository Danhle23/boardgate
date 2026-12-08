import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const DISCIPLINE_OPTIONS = [
  { label: 'Electrical (Schematic / BOM / Power)', value: 'ELECTRICAL' },
  { label: 'Firmware (C/C++ / RTOS / CI)', value: 'FIRMWARE' },
  { label: 'Mechanical (Enclosure / Thermal)', value: 'MECHANICAL' },
  { label: 'QA / Manufacturing (PCBA / EMC)', value: 'QA' },
];

function verdictAppearance(verdict) {
  if (verdict === 'GO') return 'success';
  if (verdict === 'CONDITIONAL_HOLD') return 'moved';
  return 'removed';
}

function gateAppearance(status) {
  if (status === 'PASS') return 'success';
  if (status === 'WARN') return 'moved';
  return 'removed';
}

const App = () => {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);
  const [checklist, setChecklist] = useState('');
  const [showChecklist, setShowChecklist] = useState(false);

  const [discipline, setDiscipline] = useState(DISCIPLINE_OPTIONS[0]);
  const [revisionTag, setRevisionTag] = useState('');
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState(null);

  const loadAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getIssueAudit');
      setReport(data.report);
      setChecklist(data.checklistMarkdown || '');
      if (!revisionTag && data.report?.revisions?.length) {
        setRevisionTag(data.report.revisions[0]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to run BoardGate audit on this issue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit();
  }, []);

  const handleRecordSignoff = async () => {
    if (!revisionTag.trim()) {
      setError('Enter a verified hardware revision or firmware tag before recording sign-off.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await invoke('recordSignoff', {
        issueKey: report.issueKey,
        discipline: discipline.value,
        revisionTag: revisionTag.trim(),
        notes: notes.trim(),
      });
      setReport(result.updatedReport);
      setChecklist(result.checklistMarkdown || '');
      setNotes('');
      setFeedback(
        `${result.recorded.discipline} sign-off recorded for ${result.recorded.revisionTag}.`
      );
    } catch (err) {
      setError(err?.message || 'Failed to record discipline sign-off.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Running deterministic 6-gate hardware & firmware audit...</Text>
      </Inline>
    );
  }

  return (
    <Stack space="space.200">
      {error && (
        <SectionMessage appearance="error" title="BoardGate Error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {feedback && (
        <SectionMessage appearance="confirmation" title="Sign-Off Recorded">
          <Text>{feedback}</Text>
        </SectionMessage>
      )}

      {report && (
        <>
          <Inline spread="space-between" alignBlock="center">
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Heading size="medium">
                  Readiness: {report.score}/{report.maxScore}
                </Heading>
                <Lozenge appearance={verdictAppearance(report.verdict)} isBold>
                  {report.verdict}
                </Lozenge>
              </Inline>
              <Text>
                Stage: <Strong>{report.stage || 'Unspecified'}</Strong> | Revisions:{' '}
                <Strong>{report.revisions.length ? report.revisions.join(', ') : 'None detected'}</Strong>
              </Text>
            </Stack>
            <Inline space="space.100">
              <Button appearance="subtle" onClick={() => setShowChecklist(!showChecklist)}>
                {showChecklist ? 'Hide Checklist' : 'Fab Checklist'}
              </Button>
              <Button appearance="default" onClick={loadAudit}>
                Re-run Audit
              </Button>
            </Inline>
          </Inline>

          {report.hardBlockers.length > 0 ? (
            <SectionMessage appearance="error" title="Hard Blockers Preventing Fabrication / Release">
              <Stack space="space.050">
                {report.hardBlockers.map((hb, idx) => (
                  <Text key={idx}>• {hb}</Text>
                ))}
              </Stack>
            </SectionMessage>
          ) : report.verdict === 'CONDITIONAL_HOLD' ? (
            <SectionMessage appearance="warning" title="Conditional Hold">
              <Text>Core gates pass, but remaining warnings or secondary sign-offs require attention.</Text>
            </SectionMessage>
          ) : (
            <SectionMessage appearance="confirmation" title="Cleared for Release">
              <Text>All 6 engineering gates and discipline sign-offs passed.</Text>
            </SectionMessage>
          )}

          <Stack space="space.100">
            <Heading size="small">Engineering Gate Breakdown</Heading>
            {report.gates.map((gate) => (
              <Box key={gate.id} padding="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Text>
                    <Strong>{gate.name}</Strong>
                  </Text>
                  <Inline space="space.100" alignBlock="center">
                    <Text>
                      {gate.score}/{gate.maxScore}
                    </Text>
                    <Lozenge appearance={gateAppearance(gate.status)}>{gate.status}</Lozenge>
                  </Inline>
                </Inline>
                <Text>{gate.detail}</Text>
              </Box>
            ))}
          </Stack>

          <Stack space="space.100">
            <Heading size="small">Record Discipline Sign-Off</Heading>
            <Label labelFor="boardgate-discipline">Engineering Discipline</Label>
            <Select
              id="boardgate-discipline"
              name="discipline"
              options={DISCIPLINE_OPTIONS}
              value={discipline}
              onChange={(opt) => opt && setDiscipline(opt)}
            />
            <Label labelFor="boardgate-revision">Verified Revision Tag</Label>
            <Textfield
              id="boardgate-revision"
              name="revisionTag"
              placeholder="Revision tag (e.g., Rev-B / fw-v1.4.2)"
              value={revisionTag}
              onChange={(e) => setRevisionTag(typeof e === 'string' ? e : e?.target?.value ?? '')}
            />
            <Label labelFor="boardgate-notes">Verification Evidence (Optional)</Label>
            <Textfield
              id="boardgate-notes"
              name="notes"
              placeholder="Evidence note (e.g., KiCad DRC 0 errors, HIL soak 24h pass)"
              value={notes}
              onChange={(e) => setNotes(typeof e === 'string' ? e : e?.target?.value ?? '')}
            />
            <Button
              appearance="primary"
              isDisabled={submitting}
              onClick={handleRecordSignoff}
            >
              {submitting ? 'Recording...' : `Sign Off as ${discipline.value}`}
            </Button>
          </Stack>

          {showChecklist && checklist && (
            <Stack space="space.100">
              <Heading size="small">Pre-Fabrication Handoff Checklist</Heading>
              <CodeBlock language="markdown" text={checklist} />
            </Stack>
          )}
        </>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
