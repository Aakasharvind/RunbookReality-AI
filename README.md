# RunbookReality AI

An Atlassian Forge app for software reliability teams that extracts recovery procedures from Confluence, evaluates them against a stateful incident model, and creates evidence-backed Jira remediation tasks with user approval.

## Judge installation and quick start

1. Use the Forge installation link supplied in the Devpost submission. An administrator should install the app on a site with Confluence and Jira, connecting both products to the app. Rovo Chat should be enabled to test the optional conversational interface.
2. In Confluence, create and publish a page named **Payment Service Recovery Runbook** using the first example below.
3. Open **RunbookReality AI** from the page byline. Select **Primary data centre outage** and leave the expected endpoint `/actuator/health` and default simulated infrastructure values enabled.
4. Click **Run recovery drill**. The initial runbook is expected to receive 5/100, with missing prerequisites and blocked actions. The report includes the page version and supporting evidence.
5. In Jira, choose or create an accessible project that supports the Task issue type. Enter its project key in the drill results and click **Create remediation task**. Open the generated Jira issue.
6. Edit the Confluence page to use the corrected example and publish it. Refresh the app and run the drill again. All seven checks should pass, with 100/100 modeled readiness.
7. Scroll to **Drill history** and compare the recorded runs by version and conditions. Uncheck **Secondary region available** and rerun the same corrected runbook. The score should drop to 20/100 and traffic remains offline, 20 transactions remain unreconciled, and 150 events remain queued. Try unavailable Kafka brokers or an out-of-date database replica as additional scenarios.
8. Open Rovo Chat, select the **RunbookReality AI** agent and ask it to assess the Confluence page by numeric page ID with a secondary region unavailable. The agent invokes the same simulation engine as the Confluence panel.

### Initial runbook

1. Check the payment service health endpoint /api/v1/health.
2. Switch traffic to the secondary data centre.
3. Restart the Kafka transaction consumer.
4. Notify the incident owner.

### Corrected runbook

1. Check the payment service health endpoint /actuator/health.
2. Verify the secondary data centre is ready.
3. Switch traffic to the secondary data centre.
4. Reconcile all in-flight transactions.
5. Restart the Kafka transaction consumer.
6. Verify service health and transaction processing after recovery.
7. Notify the incident owner.

## Architecture

- **Confluence:** the Forge resolver reads a page as the current user and extracts its ADF text using the Confluence REST API.
- **AI:** Atlassian-hosted Forge LLMs extract ordered actions with exact source evidence. The backend validates the returned structure and evidence against the page text.
- **Simulation:** `src/simulator.js` evaluates a configurable payment-service model with prerequisite checks, a recovery timeline, weighted score and before/after state. It supports primary-region and Kafka-consumer outage scenarios.
- **Jira:** the Custom UI creates a Task via the authenticated Forge bridge only after the user chooses a project and clicks Create remediation task.
- **Rovo:** the `assess-runbook` action invokes the same page reader, AI extraction, and deterministic simulator as the Confluence panel.

The infrastructure is simulated. The app does not execute production recovery commands or measure actual infrastructure health. Configuration applies to the current drill; each run begins from its selected starting conditions. Confluence panel drills save a summary of the score, page version and simulated settings in Forge KVS for 90 days, with the latest 30 runs visible on the page. History is accessible only after checking the current user’s page permissions. The storage record excludes runbook text and user identifiers. The weighted score describes the model's checks, not a probability of production recovery.

## Development

Use a Forge-supported Node.js version, npm and Forge CLI. Contributors should use their own Atlassian account and Forge credentials. Keep the existing app identity in `manifest.yml` when collaborating.

```sh
npm ci
cd static/hello-world
npm ci
npm run build
cd ../..
node --test test/simulator.test.js
forge lint
forge deploy -e development
```

Install on a development site with both Confluence and Jira. When scopes change, upgrade the existing installation and approve the new permissions. For judge distribution, deploy to production, then enable external sharing from the Developer Console and supply the installation link.

## Test coverage

Run `node --test test/simulator.test.js` for validation of stale endpoints, missing prerequisites, unsafe ordering, corrected runbooks, consumer incidents, unavailable backup regions and brokers, stale replication, and modeled transaction/queue state changes.
