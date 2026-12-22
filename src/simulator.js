// The simulator operates on documented actions and an explicit service model.
// A failed action does not advance the simulated service state.
const ACTIONS = ['health', 'readiness', 'failover', 'reconcile', 'restart', 'verify', 'notify', 'other'];

const REQUIRED = [
  { action: 'health', label: 'Current health endpoint', weight: 15, fix: 'Check the configured health endpoint.' },
  { action: 'readiness', label: 'Secondary region readiness', weight: 20, fix: 'Verify secondary region readiness before switching traffic.' },
  { action: 'failover', label: 'Traffic failover', weight: 15, fix: 'Document how to switch traffic to the secondary region.' },
  { action: 'reconcile', label: 'Transaction reconciliation', weight: 20, fix: 'Reconcile in-flight transactions before restarting consumers.' },
  { action: 'restart', label: 'Consumer restart', weight: 15, fix: 'Restart the consumer after failover and reconciliation.' },
  { action: 'verify', label: 'Post-recovery verification', weight: 10, fix: 'Verify recovered service and transaction processing after restart.' },
  { action: 'notify', label: 'Incident owner notification', weight: 5, fix: 'Notify the incident owner of the recovery outcome.' },
];

const SCENARIOS = {
  primary: { title: 'Primary data centre outage', requires: { failover: ['health', 'readiness'], restart: ['failover', 'reconcile'], verify: ['restart'] } },
  consumer: { title: 'Transaction consumer outage', requires: { restart: ['health', 'reconcile'], verify: ['restart'] }, omit: ['readiness', 'failover'] },
};

function simulate(steps, { scenario = 'primary', endpoint = '/actuator/health', configuration = {} } = {}) {
  const model = SCENARIOS[scenario];
  if (!model) throw new Error('Unknown incident scenario.');
  if (!/^\/[\w./-]+$/.test(endpoint)) throw new Error('Enter a valid health endpoint path.');
  const settings = { secondaryAvailable: true, replicaCaughtUp: true, brokerAvailable: true, pendingTransactions: 20, consumerLag: 150, ...configuration };
  for (const key of ['secondaryAvailable', 'replicaCaughtUp', 'brokerAvailable']) {
    if (typeof settings[key] !== 'boolean') throw new Error('Invalid availability setting.');
  }
  for (const key of ['pendingTransactions', 'consumerLag']) {
    if (!Number.isSafeInteger(settings[key]) || settings[key] < 0 || settings[key] > 1000000) throw new Error('Transaction counts must be integers from 0 to 1,000,000.');
  }
  const state = {
    primaryAvailable: scenario !== 'primary', secondaryAvailable: settings.secondaryAvailable,
    replicaCaughtUp: settings.replicaCaughtUp, brokerAvailable: settings.brokerAvailable,
    pendingTransactions: settings.pendingTransactions, consumerLag: settings.consumerLag,
    trafficRegion: scenario === 'primary' ? 'offline' : 'primary', consumerRunning: false,
    verified: false, ownerNotified: false,
  };
  const initialState = { ...state };
  const completed = new Set();
  const timeline = [];
  for (const step of steps) {
    const { action, evidence } = step;
    if (!ACTIONS.includes(action) || typeof evidence !== 'string') throw new Error('Invalid extracted recovery action.');
    const blocked = (model.requires[action] || []).filter(required => !completed.has(required));
    let reason = '';
    let status = 'passed';
    if (action === 'other') {
      status = 'unmodeled';
      reason = 'This instruction requires manual review.';
    } else if (action === 'health' && !evidence.match(/\/[\w./-]+/g)?.some(path => path === endpoint || path.replace(/[.]+$/, '') === endpoint)) {
      status = 'failed';
      reason = `Expected health endpoint ${endpoint}.`;
    } else if (blocked.length) {
      status = 'blocked';
      reason = `Missing successful prerequisite: ${blocked.join(', ')}.`;
    } else {
      // Execute only the modeled action; failed conditions leave state untouched.
      switch (action) {
        case 'readiness':
          if (!state.secondaryAvailable) reason = 'Secondary region is unavailable.';
          else if (!state.replicaCaughtUp) reason = 'Database replica is behind; catch up before redirecting traffic.';
          else reason = 'Secondary region is available and database replication is current.';
          break;
        case 'failover':
          if (!state.secondaryAvailable || !state.replicaCaughtUp) reason = 'Secondary region or database replica is not ready.';
          else { state.trafficRegion = 'secondary'; reason = 'Traffic switched to secondary region.'; }
          break;
        case 'reconcile':
          if (state.trafficRegion === 'offline') reason = 'No active region is available to reconcile transactions.';
          else if (!state.replicaCaughtUp) reason = 'Transaction records are not synchronized.';
          else { reason = `Reconciled ${state.pendingTransactions} pending transactions in the model.`; state.pendingTransactions = 0; }
          break;
        case 'restart':
          if (!state.brokerAvailable) reason = 'Kafka brokers are unavailable.';
          else if (state.pendingTransactions !== 0) reason = 'Unreconciled transactions remain.';
          else { state.consumerRunning = true; reason = 'Kafka consumer started.'; }
          break;
        case 'verify':
          if (!state.consumerRunning || state.trafficRegion === 'offline' || !state.brokerAvailable) reason = 'Recovery services are not operational.';
          else { reason = `Processed ${state.consumerLag} queued events in the model.`; state.consumerLag = 0; state.verified = true; }
          break;
        case 'notify': state.ownerNotified = true; reason = 'Incident owner notified in the model.'; break;
        default: reason = 'Health endpoint matches the service model.';
      }
      const failed = (action === 'readiness' || action === 'failover') && (!state.secondaryAvailable || !state.replicaCaughtUp)
        || action === 'reconcile' && (state.trafficRegion === 'offline' || !state.replicaCaughtUp)
        || action === 'restart' && (!state.brokerAvailable || state.pendingTransactions !== 0)
        || action === 'verify' && !state.verified;
      if (failed) status = 'failed';
      else completed.add(action);
    }
    timeline.push({ action, evidence, status, reason, state: { ...state } });
  }
  const checks = REQUIRED.filter(rule => !model.omit?.includes(rule.action)).map(rule => {
    const relevant = timeline.filter(row => row.action === rule.action);
    const problems = relevant.filter(row => row.status !== 'passed');
    const passed = completed.has(rule.action) && problems.length === 0;
    return { ...rule, passed, severity: rule.weight >= 15 ? 'critical' : 'warning', evidence: problems.map(row => row.evidence), reason: passed ? relevant.map(row => row.reason).join(' ') : problems.map(row => row.reason).join(' ') || 'Required action is absent.' };
  });
  const available = checks.reduce((sum, rule) => sum + rule.weight, 0);
  const earned = checks.reduce((sum, rule) => sum + (rule.passed ? rule.weight : 0), 0);
  return { scenario: model.title, endpoint, initialState, finalState: { ...state }, score: Math.round(100 * earned / available), checks, timeline, ready: checks.every(rule => rule.passed) && timeline.every(row => row.status === 'passed') };
}
module.exports = { ACTIONS, SCENARIOS, simulate };
