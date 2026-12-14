# 04 Devpost English draft — NOT ready to submit

Project title: Context Checkpoint (working name)
Tagline: Know when your agent is working from stale context.
Category: Apps for Software Teams.
Bonus category: Best app with Atlassian MCP — ONLY if actually verified. Best Agents — ONLY if eligible functionality exists and is tested.

## Inspiration
Coding agents can receive rich context when a work item is handed off, but requirements and dependencies can change while work is in progress. We want developers and agents to be able to check whether selected task context still matches what they started with.

## What it does (draft; keep only implemented features)
Context Checkpoint is a Forge app for Jira. It lets a user capture a personal checkpoint of selected task fields and direct dependencies and re-check that context later. Changes are identified by deterministic fingerprints. When a source cannot be verified, the app reports uncertainty rather than declaring the context unchanged. [If verified: A read-only MCP tool exposes the same check to authorized agents.]

## How we built it (draft)
Jira issue panel, Forge functions, Jira REST APIs invoked under the user's permissions, Forge-hosted storage, and a deterministic comparison engine. [List the actual runtime, manifest modules, permissions, and dependency versions after implementation.] We do not claim semantic equivalence or automatic merge enforcement.

## Challenges / Accomplishments / What we learned
[Fill with actual integration blockers, measured scenario results and fixes. Do not invent metrics, adopters, customer quotes or functionality. Explicitly mark test fixtures as synthetic.]

## Testing instructions
[Production installation link]
[Required Jira product and account permissions; setup steps; exact create/link/change/check walkthrough; test data; expected output; optional Rovo Studio/admin setup for MCP; troubleshooting and limitations.]

## Submission checklist
- Confirm real region and age eligibility and official rules, prize paperwork requirements; no identity misrepresentation.
- Production deployment and supported sharing link tested on authorized second site; no expiring developer credential needed by judges.
- Actual app works as described; documentation in English, public YouTube video <5 minutes (no unlicensed music or footage); video URL checked.
- Category, required technology explanation, verified bonus materials, test data, scope and constraints, dependency licenses, AI-assistance log.
- No secrets, personal info, misleading claims, or unsupported bonuses. Source repository link if required/appropriate; public release only with owner's permission.
- Submit Devpost form before internal 12-21 target; verify submission confirmation and keep evidence.
