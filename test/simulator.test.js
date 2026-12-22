const test = require('node:test');
const assert = require('node:assert/strict');
const { simulate } = require('../src/simulator');
const step = (action, evidence = action) => ({ action, evidence });
const healthy = [step('health', 'Check /actuator/health'), step('readiness'), step('failover'), step('reconcile'), step('restart'), step('verify'), step('notify')];

test('old health endpoint and missing prerequisites block recovery', () => {
  const result = simulate([step('health', 'Check /api/v1/health'), step('failover'), step('restart'), step('notify')]);
  assert.equal(result.score, 5);
  assert.equal(result.timeline[1].status, 'blocked');
  assert.equal(result.ready, false);
});
test('corrected runbook succeeds', () => {
  const result = simulate(healthy);
  assert.equal(result.score, 100);
  assert.equal(result.ready, true);
});
test('unsafe ordering is detected even if prerequisite appears later', () => {
  const result = simulate([healthy[0], healthy[1], healthy[2], healthy[4], healthy[3], healthy[5], healthy[6]]);
  assert.equal(result.timeline[3].status, 'blocked');
  assert.equal(result.ready, false);
});
test('consumer scenario has different requirements', () => {
  const result = simulate([healthy[0], healthy[3], healthy[4], healthy[5], healthy[6]], { scenario: 'consumer' });
  assert.equal(result.score, 100);
});
test('configuration changes endpoint validation', () => {
  assert.equal(simulate(healthy, { endpoint: '/healthz' }).checks[0].passed, false);
});

test('health endpoint followed by sentence punctuation passes', () => {
  const steps = [step('health', 'Check the payment service health endpoint /actuator/health.'), ...healthy.slice(1)];
  assert.equal(simulate(steps).score, 100);
  assert.equal(simulate(steps, { endpoint: '/actuator' }).checks[0].passed, false);
});

test('unavailable secondary blocks failover and leaves consumer stopped', () => {
  const result = simulate(healthy, { configuration: { secondaryAvailable: false } });
  assert.equal(result.timeline[1].status, 'failed');
  assert.equal(result.finalState.trafficRegion, 'offline');
  assert.equal(result.finalState.consumerRunning, false);
  assert.equal(result.finalState.pendingTransactions, 20);
});
test('healthy simulated recovery reconciles transactions and drains lag', () => {
  const result = simulate(healthy, { configuration: { pendingTransactions: 78, consumerLag: 321 } });
  assert.equal(result.initialState.pendingTransactions, 78);
  assert.equal(result.timeline[3].state.pendingTransactions, 0);
  assert.equal(result.finalState.consumerLag, 0);
  assert.equal(result.finalState.trafficRegion, 'secondary');
});
test('unavailable broker blocks restart and leaves events queued', () => {
  const result = simulate(healthy, { configuration: { brokerAvailable: false } });
  assert.equal(result.timeline[4].status, 'failed');
  assert.equal(result.finalState.consumerLag, 150);
});
test('replication lag prevents failover even when secondary is available', () => {
  const result = simulate(healthy, { configuration: { replicaCaughtUp: false } });
  assert.equal(result.timeline[1].status, 'failed');
  assert.equal(result.finalState.trafficRegion, 'offline');
});
