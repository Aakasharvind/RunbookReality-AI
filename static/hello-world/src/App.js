import React, { useEffect, useState } from 'react';
import { invoke, requestJira, router } from '@forge/bridge';
import './App.css';

const stateFields = [
  ['primaryAvailable', 'Primary region', value => value ? 'Available' : 'Unavailable'],
  ['secondaryAvailable', 'Secondary region', value => value ? 'Available' : 'Unavailable'],
  ['replicaCaughtUp', 'Database replica', value => value ? 'Current' : 'Behind'],
  ['brokerAvailable', 'Kafka brokers', value => value ? 'Available' : 'Unavailable'],
  ['trafficRegion', 'Traffic routed to', value => value],
  ['pendingTransactions', 'Unreconciled transactions', value => value],
  ['consumerRunning', 'Kafka consumer', value => value ? 'Running' : 'Stopped'],
  ['consumerLag', 'Queued events', value => value],
];

function StateComparison({ initial, final }) {
  return <div className="state-table"><table><thead><tr><th>Modeled infrastructure</th><th>Before</th><th>After</th></tr></thead><tbody>{stateFields.map(([key, name, format]) => <tr key={key}><th scope="row">{name}</th><td>{format(initial[key])}</td><td>{format(final[key])}</td></tr>)}</tbody></table></div>;
}

const actionLabels = { health: 'Check health endpoint', readiness: 'Check secondary readiness', failover: 'Switch traffic', reconcile: 'Reconcile transactions', restart: 'Restart consumer', verify: 'Verify recovery', notify: 'Notify incident owner', other: 'Manual review' };

function RecoveryTimeline({ result }) {
  return <section><h2>Recovery timeline</h2><div className="timeline-summary">{['passed', 'failed', 'blocked', 'unmodeled'].map(status => <span key={status} className={`status ${status}`}>{result.timeline.filter(step => step.status === status).length} {status}</span>)}</div>
    <ol className="recovery-timeline">{result.timeline.map((step, index) => {
      const before = index ? result.timeline[index - 1].state : result.initialState;
      const changes = stateFields.filter(([key]) => before && step.state && before[key] !== step.state[key]);
      return <li key={index} className={`timeline-step ${step.status}`}><span className="step-marker" aria-label={`Step ${index + 1}`}>{index + 1}</span><div className="step-body"><div className="row"><h3>{actionLabels[step.action]}</h3><span className={`status ${step.status}`}>{step.status}</span></div><p>{step.evidence}</p><p className="muted">{step.reason}</p>{changes.length > 0 && <div className="state-changes">{changes.map(([key, label, format]) => <div key={key}><strong>{label}</strong> <span>{format(before[key])} → {format(step.state[key])}</span></div>)}</div>}</div></li>;
    })}</ol></section>;
}

function History({ entries, error, refresh }) {
  if (!entries.length && !error) return <section className="history-panel"><h2>Drill history</h2><p className="muted">Run a drill to begin tracking this runbook's readiness.</p></section>;
  return <section className="history-panel"><div className="row"><h2>Drill history</h2><button className="quiet" onClick={refresh}>Refresh history</button></div><p className="muted">Latest 30 runs · Retained for 90 days · Compare runs under matching service conditions.</p>{error && <p role="alert" className="error">{error}</p>}<div className="state-table"><table><thead><tr><th>Run / version</th><th>Scenario and conditions</th><th>Readiness</th></tr></thead><tbody>{entries.map(entry => <tr key={entry.id}><td><strong>Version {entry.version || '—'}</strong><p className="muted">{new Date(entry.timestamp).toLocaleString()}</p></td><td>{entry.scenario}<p className="muted">{entry.endpoint} · Secondary {entry.initialState.secondaryAvailable ? 'up' : 'down'} · Replica {entry.initialState.replicaCaughtUp ? 'current' : 'behind'} · Kafka {entry.initialState.brokerAvailable ? 'up' : 'down'}</p><p className="muted">{entry.initialState.pendingTransactions} transactions · {entry.initialState.consumerLag} events</p></td><td><strong>{entry.score}/100</strong><div className="history-meter"><span style={{width: `${entry.score}%`}} /></div><span className={`status ${entry.ready ? 'passed' : 'blocked'}`}>{entry.ready ? 'Ready' : 'Review'}</span></td></tr>)}</tbody></table></div></section>;
}

function App() {
  const [page, setPage] = useState(null);
  const [scenario, setScenario] = useState('primary');
  const [endpoint, setEndpoint] = useState('/actuator/health');
  const [result, setResult] = useState(null);
  const [previous, setPrevious] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [configuration, setConfiguration] = useState({ secondaryAvailable: true, replicaCaughtUp: true, brokerAvailable: true, pendingTransactions: 20, consumerLag: 150 });
  const [projectKey, setProjectKey] = useState('');
  const [ticket, setTicket] = useState(null);
  const [creating, setCreating] = useState(false);
  const [jiraError, setJiraError] = useState('');
  const update = (key, value) => setConfiguration(current => ({ ...current, [key]: value }));

  async function createTicket(event) {
    event.preventDefault();
    setCreating(true);
    setJiraError('');
    try {
      const key = projectKey.trim().toUpperCase();
      const metadata = await requestJira(`/rest/api/3/issue/createmeta/${encodeURIComponent(key)}/issuetypes`);
      if (!metadata.ok) throw new Error(`Cannot read Jira project ${key} (${metadata.status}). Verify Jira is connected and you can create issues.`);
      const types = (await metadata.json()).issueTypes || [];
      const type = types.find(item => item.name === 'Task' && !item.subtask);
      if (!type) throw new Error('Choose a Jira project that supports the Task issue type.');
      const findings = result.checks.filter(check => !check.passed);
      const paragraphs = [`Runbook: ${result.page.title} (Confluence page ${result.page.id}, version ${result.page.version})`, `Incident: ${result.scenario}; modeled readiness ${result.score}/100`, `Service model: ${stateFields.map(([field, label, format]) => `${label}: ${format(result.initialState[field])}`).join('; ')}`, ...findings.flatMap(check => [`${check.severity.toUpperCase()} — ${check.label}: ${check.reason}`, `Recommended action: ${check.fix}`, ...check.evidence.map(evidence => `Runbook evidence: ${evidence}`)]), 'Re-run the recovery drill after correcting the runbook or resolving modeled infrastructure constraints.'];
      const response = await requestJira('/rest/api/3/issue', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ fields: { project: { key }, issuetype: { id: type.id }, summary: `Runbook recovery findings: ${result.page.title}`.slice(0, 255), description: { type: 'doc', version: 1, content: paragraphs.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) } } }) });
      if (!response.ok) throw new Error(`Jira could not create a task (${response.status}). Check project permissions and required fields.`);
      setTicket(await response.json());
    } catch (err) { setJiraError(err.message || 'Jira ticket creation failed.'); }
    finally { setCreating(false); }
  }


  async function loadPage() {
    setError('');
    try { setPage(await invoke('getRunbook')); }
    catch (err) { setError(err.message || 'Could not load the runbook.'); }
  }
  async function refreshHistory() {
    setHistoryError('');
    try {
      const entries = await invoke('getHistory');
      setHistory(current => [...new Map([...current, ...entries].map(entry => [entry.id, entry])).values()].filter(entry => entry.timestamp > Date.now() - 90 * 86400000).sort((a, b) => b.timestamp - a.timestamp).slice(0, 30));
    } catch (err) { setHistoryError(err.message || 'Unable to load history.'); }
  }
  useEffect(() => { loadPage(); refreshHistory(); }, []);

  async function run(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const next = await invoke('runDrill', { scenario, endpoint, configuration });
      const candidates = result ? [{ ...result, timestamp: Date.now() }, ...history] : history;
      const comparable = candidates.find(entry => entry.scenario === next.scenario && entry.endpoint === next.endpoint && Object.keys(next.initialState).every(key => entry.initialState?.[key] === next.initialState[key]));
      setPrevious(comparable ? comparable.score : null);
      if (next.historyEntry) setHistory(current => [next.historyEntry, ...current].slice(0, 30));
      setHistoryError(next.historyWarning || '');
      setResult(next);
      setTicket(null);
      setJiraError('');
    } catch (err) { setError(err.message || 'The drill failed. Please retry.'); }
    finally { setBusy(false); }
  }

  return <main>
    <header><span className="eyebrow">INCIDENT READINESS</span><h1>Recovery drill</h1><p>Evaluate the current Confluence runbook against a simulated service configuration.</p></header>
    {error && <div role="alert" className="error">{error}{!page && <button onClick={loadPage}>Retry loading</button>}</div>}
    {!page && !error && <p role="status">Loading runbook…</p>}
    {page && <><section className="source"><div><span className="label">SOURCE RUNBOOK</span><h2>{page.title}</h2><p>Confluence page · Version {page.version || 'unknown'}</p></div><button onClick={loadPage} disabled={busy} className="quiet">Refresh</button></section>
    <form onSubmit={run} className="config"><label>Incident scenario<select value={scenario} onChange={e => setScenario(e.target.value)} disabled={busy}><option value="primary">Primary data centre outage</option><option value="consumer">Transaction consumer outage</option></select></label><label>Expected health endpoint<input value={endpoint} onChange={e => setEndpoint(e.target.value)} required disabled={busy}/></label><fieldset className="model-settings" disabled={busy || creating}><legend>Simulated infrastructure</legend><div className="model-grid">{[['secondaryAvailable','Secondary region available'], ['replicaCaughtUp','Database replica caught up'], ['brokerAvailable','Kafka brokers available']].map(([key, label]) => <label className="toggle" key={key}><input type="checkbox" checked={configuration[key]} onChange={e => update(key, e.target.checked)}/>{label}</label>)}<label>Pending transactions<input type="number" min="0" max="1000000" required value={configuration.pendingTransactions} onChange={e => update('pendingTransactions', e.target.value === '' ? '' : Number(e.target.value))}/></label><label>Kafka consumer lag (events)<input type="number" min="0" max="1000000" required value={configuration.consumerLag} onChange={e => update('consumerLag', e.target.value === '' ? '' : Number(e.target.value))}/></label></div></fieldset><button className="primary" disabled={busy || creating}>{busy ? 'Analyzing runbook…' : 'Run recovery drill'}</button></form>
    <p className="muted">The service model simulates prerequisites and state transitions. It does not access production infrastructure.</p>
    {busy && <p role="status" className="notice">Extracting documented actions with AI and evaluating recovery constraints…</p>}
    </>}
    {result && <section aria-label="Drill results" aria-live="polite"><div className="summary"><div><span className="label">MODELED READINESS</span><strong className="score">{result.score}<small>/100</small></strong><div className="readiness-meter"><span style={{ width: `${result.score}%` }} /></div>{previous !== null && <p>Previous comparable drill: {previous}/100</p>}</div><div><span className={`status ${result.ready ? 'passed' : 'blocked'}`}>{result.ready ? 'READY' : 'NEEDS REVIEW'}</span><h2>{result.scenario}</h2><p>{result.checks.filter(c => c.passed).length} of {result.checks.length} modeled checks passed</p><p>Runbook version {result.page.version || 'unknown'}</p></div></div>
    <h2>Simulated infrastructure state</h2>{result.initialState && <StateComparison initial={result.initialState} final={result.finalState}/>}<RecoveryTimeline result={result}/><h2>Recovery checks</h2><div className="checks">{result.checks.map(check => <article key={check.action}><div className="row"><h3>{check.label}</h3><span className={`status ${check.passed ? 'passed' : check.severity === 'critical' ? 'failed' : 'blocked'}`}>{check.passed ? 'Passed' : check.severity}</span></div><p>{check.reason}</p>{!check.passed && <><p className="fix">Recommended: {check.fix}</p>{check.evidence.map((e, i) => <blockquote key={i}>{e}</blockquote>)}</>}</article>)}</div>
    {!result.ready && result.checks.some(check => !check.passed) && <section className="jira-panel"><h2>Jira remediation</h2><p>Create a task containing the failed checks, source runbook evidence and recommended fixes.</p>{ticket ? <p role="status">Created <button className="quiet" onClick={() => router.open(`/browse/${ticket.key}`)}>{ticket.key}</button></p> : <form onSubmit={createTicket}><label>Jira project key<input value={projectKey} onChange={e => setProjectKey(e.target.value)} placeholder="OPS" required disabled={creating || busy}/></label><button className="primary" disabled={creating || busy}>{creating ? 'Creating Jira task…' : 'Create remediation task'}</button></form>}{jiraError && <p role="alert" className="error">{jiraError}</p>}</section>}</section>}
    {page && <History entries={history} error={historyError} refresh={refreshHistory}/>}
  </main>;
}
export default App;
