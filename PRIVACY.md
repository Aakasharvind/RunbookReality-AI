# RunbookReality AI privacy policy

Effective December 22, 2026.

RunbookReality AI is an Atlassian Forge application developed by the RunbookReality AI hackathon team to assess documented incident recovery procedures.

## Information processed

When a user opens or runs a drill, the app accesses the selected Confluence page using the current user's Atlassian permissions. It processes page identifiers, titles, versions and content, together with the selected simulated infrastructure configuration. The app uses Atlassian-hosted Forge LLMs to extract documented recovery actions. Rovo conversations may invoke the same assessment workflow. Users should use runbooks appropriate for AI processing and avoid including credentials or sensitive personal information.

## Information stored and shared

The app stores Confluence panel drill summaries in Atlassian Forge Key-Value Storage. Summaries include the page identifier, page version, simulation settings, date, score and check counts. Records have a 90-day expiry. The history does not intentionally store runbook text, account identifiers or user names. Access to a page's history requires access to the corresponding Confluence page.

When a user explicitly creates a remediation task, the app sends the selected report's findings, runbook evidence, page information and recommendations to the Jira project chosen by that user. Jira stores that task under the organization's Jira access and retention settings. The app does not automatically publish remediation tasks.

The app uses Atlassian Forge, Confluence, Jira, Forge LLMs and Rovo. The current application does not send runbook content to an independent third-party service operated by the development team. Atlassian's processing is subject to its applicable terms and privacy policy (https://www.atlassian.com/legal/privacy-policy).

## Security and usage

The app uses Atlassian-managed authentication and storage, checks the user's Confluence access, and makes Jira requests using the current user's permissions. Infrastructure conditions are simulated. The application does not connect to live databases, Kafka clusters or data centres or execute recovery commands.

## Questions and requests

Contact the RunbookReality AI development team using the customer support contact shown on the Forge app installation page for privacy questions or requests concerning app data.
