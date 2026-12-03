# Agent Runtime state store — architecture decision

Status: **The Agent Runtime implementation is under review in PR #415. A one-shot Preview E2E deployment was reported for an earlier PR head and was restored to disabled/paused settings; deployment of the current PR head is not confirmed. The checked-in source/configuration remains fail-closed, and no 24/7 service is claimed.**

Date: 2026-11-20

## Decision

Use one isolated, SQLite-backed Cloudflare Durable Object as the coordination authority for the Preview Agent Runtime, provided the account remains on the Workers Free plan and the design is validated locally. A previous one-shot Preview E2E was reported against an earlier PR head; that does not establish that the current PR head is deployed.

The first iteration uses one stable logical object (for example, \`agent-runtime-global\`) so task admissions, idempotency reservations, daily counters, and in-flight counts are serialized through one strongly consistent authority. This is intentionally a low-volume single-queue design, not a horizontal high-throughput architecture. A single global object is a throughput bottleneck by design; shard only if measured workload later requires it and a safe global-quota design is established.

Do not use Workers KV for admission counters: its eventual-consistency behavior is unsuitable as the sole authority for atomic quota reservations. Do not use process memory or per-Worker instance maps for durable state.

## Why SQLite-backed Durable Objects

Cloudflare's current Durable Objects pricing documentation (last updated 2026-11-13) states that SQLite-backed Durable Objects are available on Workers Free. Published Free allowances include 100,000 Durable Object requests/day (alarm invocations count as requests), 13,000 GB-s/day, 5 million SQL rows read/day, 100,000 SQL rows written/day, and 5 GB of SQL storage. Each SQLite-backed `setAlarm()` is one SQL row write; deletes also count as row writes. Daily limits reset at 00:00 UTC and exceeding a Free limit causes further operations of that type to fail. These are platform ceilings, not evidence that this Cloudflare account is on Free or has remaining headroom. No paid upgrade or overage is authorized.

Official references:
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/

## Transaction boundary

A single admission operation performs the following in one synchronous SQLite transaction:

1. Validate the allowlisted task contract before persistence.
2. Look up the idempotency key. If already reserved with the same type and payload hash, return the existing task without incrementing counters; a different payload returns a conflict.
3. Read the current UTC day bucket and daily accepted count.
4. Derive the current in-flight count from durable task rows in \`queued\` or \`running\`.
5. Check the daily, concurrency, and serialized-payload limits.
6. Insert the task reservation, increment the daily accepted count, and append a non-sensitive audit event.
7. Commit all changes together; an exception rolls back all writes.

Use Durable Object SQLite \`transactionSync(callback)\`; do not issue SQL \`BEGIN\` or \`SAVEPOINT\` statements through \`sql.exec()\`. The callback must remain synchronous. SQL parameters are bound; caller strings are never interpolated into SQL.

## Implemented schema

- `runtime_meta`: schema version.
- `daily_usage`: UTC day primary key and accepted count.
- `tasks`: opaque task ID, unique idempotency key, allowlisted type, validated minimal payload JSON, payload hash/size, state, timestamps, bounded attempt count, maximum attempts, lease generation/owner/expiry/absolute expiry, next retry time, bounded error codes, and an optional strict-schema review result JSON field capped at 4 KiB.
- `audit_events`: event ID, task ID, event type, timestamp, and non-sensitive metadata only.
- `runtime_control` and `runtime_control_audit`: durable fail-closed pause state and operator action audit.
- `runtime_control_rate_limit`: persistent per-actor control mutation window and request count.
- `oidc_jti_replay`: SHA-256 hashes of consumed GitHub OIDC `jti` values, retained until 24 hours after JWT expiry, with atomic single-use enforcement.

Schema migrations v1-to-v6 are transactional and preserve existing task and daily-usage rows. Constraints include a unique idempotency key, CHECK constraints for task state/type and bounded lease fields, bounded payload size, and bounded audit metadata. No credentials, bearer tokens, article body contents, or personal data are stored in audit rows.

## State transitions

- `queued -> running` occurs only through an atomic claim while `AGENT_ENABLED=true` and `AGENT_PAUSED=false`; generic `/transition` cannot bypass lease ownership. `queued -> cancelled` remains available while paused for operator cleanup.
- Claim increments the attempt count and lease generation and assigns an opaque lease owner. Heartbeat and completion require the current owner/generation and an unexpired lease; stale owners are rejected by fencing checks.
- A lease has a five-minute initial duration, a 15-minute maximum individual extension, and a 30-minute absolute lifetime. Heartbeat and completion may finish an already-owned in-flight task while admission is paused; new claims and recovery are blocked while paused.
- Expired-lease recovery is bounded: it requeues before the attempt ceiling with a bounded retry delay, or marks the task failed at the ceiling. An operator-invoked `POST /recover` remains available; a separate recovery-only Durable Object alarm can perform the same bounded lease recovery when explicitly enabled. The alarm is disabled in Preview config and does not dispatch queued tasks.
- Repeating the same terminal completion for the same lease generation is idempotent; attempting to reopen or change a terminal state is rejected.
- In-flight count is derived from durable task rows; terminal transitions do not decrement a separate counter.

The Worker source contains an opt-in `scheduled()` handler for one bounded queue-dispatch tick. It accepts only the exact 30-minute cron string, requires `AGENT_SCHEDULER_ENABLED=true`, `AGENT_RECOVERY_ALARM_ENABLED=true`, `AGENT_ENABLED=true`, `AGENT_PAUSED=false`, and a valid operator bearer, then reuses the authenticated dispatcher with a hard-coded batch size of one. No task is admitted by the scheduler, no retry loop is started, and no publishing or external write handler is available. **The checked-in `wrangler.preview.jsonc` does not declare any Cron trigger**, so this handler is dormant in the current Preview configuration. It has not been deployed or enabled.

## Retention and budgets

- Enforced code ceilings and defaults: 100 task reservations/day, 5 in-flight tasks, and 8 KiB per serialized task request. These are internal guardrails, not measured account quota.
- Terminal task rows are retained for 30 days; audit and daily-usage rows are retained for 90 days. Idempotency protection is bounded by the 30-day task retention.
- Admission, claim, heartbeat, recovery and terminal completion update task rows and append audit events in the same SQLite transaction. Heartbeats add two row writes apiece; actual heartbeat cadence and recovery rates must be measured before any live Preview binding.
- These internal limits are conservative guardrails, not evidence of remaining account quota or guaranteed availability.
- Hypothetical scheduler budget model (code-only, not measured or configured): if a `*/30 * * * *` Cron trigger were added later, it would produce 48 Worker Cron invocations/day. Each tick is hard-bounded to one task; a non-empty tick can issue one `/claim-next`, one `/complete`, and up to seven `/heartbeat` Durable Object requests if the review runs for the full 15-minute Cron wall-time window (heartbeats are every two minutes). Each heartbeat writes the task row and one audit row. A task claim may set one shared recovery alarm; `setAlarm()` consumes one SQL row write and each alarm invocation consumes one Durable Object request. Because the current alarm schedule rechecks active leases at five-minute intervals while the lease is renewed, a full 15-minute review can produce up to four alarm invocations (at approximately minutes 5, 10, 15, and 20, with the final one recovering the expired lease). A deliberately conservative envelope is therefore up to 624 DO requests/day for 48 full-duration task ticks (48 × [claim + completion + 7 heartbeats + 4 alarms]), before manual/operator traffic, retries, or other account workloads. Heartbeats add up to 672 SQL row writes/day; alarm set/re-arm/clear operations can add up to 240 more, plus task/audit/retention writes. Fast reviews incur no heartbeat writes. Cloudflare documents a 10 ms CPU limit per Workers Free Cron invocation and a 15-minute Cron wall-time limit; the task-review path has not been measured against the CPU ceiling. Published limits are not account headroom. The scheduled dispatcher requires the recovery alarm gate, so a scheduled task could not run without lease recovery enabled. **No Cron trigger is currently declared in `wrangler.preview.jsonc`; this budget is a hypothetical future scenario, not current scheduled usage.** No scheduler is enabled until the account plan/remaining quota and actual CPU/SQL usage are independently verified.
- The Worker also exposes operator-authenticated `POST /internal/enqueue` for bounded, idempotent admission of one to five validated tasks; it only reserves queue entries and does not execute them. `POST /internal/dispatch` is a separate bounded operator action.
- The State Store exposes authenticated `/claim-next`, which atomically selects the oldest due queued task and grants a fenced lease. Operator `POST /internal/dispatch` retains a hard maximum batch of five. The scheduled handler reuses this same path but hard-caps itself at one task per 30-minute tick. All review handlers remain read-only; no publishing/write handlers are wired.
- A bounded lease-recovery alarm handler is now implemented in the isolated source branch. It is gated by `AGENT_RECOVERY_ALARM_ENABLED=true`, the existing outer enabled/unpaused flags, and the durable pause control. The checked-in Preview value is `false`. The handler uses one shared alarm with a five-minute minimum cadence, processes at most five expired leases per invocation, audits each recovery, and clears itself while disabled or paused. It only requeues/fails expired leases; it does not claim or execute queued tasks. This is not a scheduler or 24/7 execution path. It has not been deployed or enabled.

## Failure behavior

- Missing binding, SQL error, transaction failure, unsupported schema version, invalid limit configuration, or exhausted storage: reject; never fall back to memory.
- Duplicate idempotency key: return the original reservation; do not create a second task.
- Daily limit reached, concurrency full, or payload too large: reject with a stable machine-readable reason.
- Store failure must never be represented as successful acceptance.
- Keep \`AGENT_ENABLED=false\` and \`AGENT_PAUSED=true\` until all independent gates pass.

## OIDC replay ledger — internal primitive only

Schema v5 adds `POST /oidc/replay/consume` inside the State Store. It is protected by the existing distinct Worker-to-State-Store bearer and is not bridged through the Worker. The request accepts only a bounded `jti` and decimal Unix-seconds `expiresAt`; unknown fields, malformed identifiers, expired tokens, and expiries more than 11 minutes ahead are rejected. The store hashes `jti` with SHA-256, checks and inserts the digest in one synchronous SQLite transaction, and returns conflict for duplicate consumption. Expired ledger rows are deleted in batches of at most 100 per call; a consumed digest is retained until 24 hours after JWT expiry.

This internal endpoint is only the replay-ledger primitive; it does not verify JWT signatures, fetch JWKS, validate claims, or authorize Pause/Resume by itself. `src/github-oidc-verify.mjs` remains an offline verifier that accepts caller-supplied JWKS and is not the verifier used by the active Worker route. The active path is implemented separately by `src/github-oidc-authorize.mjs`: it verifies GitHub Actions OIDC tokens through the trusted-JWKS verifier, checks the configured repository/workflow/ref/audience/actor claims, then consumes the token `jti` through the dedicated State Store client before returning an authenticated identity. The Worker uses this path for the dedicated `POST /internal/oidc/pause` endpoint and the separately pinned one-shot, read-only Preview task endpoint. It does **not** authorize general-purpose Resume, recovery, publishing, or arbitrary task execution. The one-shot endpoint may invoke only the dedicated transactional start gate, which can release the fresh initial Pause or the same actor's prior one-shot cleanup Pause; it cannot clear an operator or circuit-breaker Pause. This path is operational only in the dedicated Preview environment when `AGENT_OIDC_ENABLED=true` and all exact claim restrictions and bindings are configured. Verification and replay consumption both fail closed; if either the trusted-JWKS verifier or replay store is unavailable, the action must not proceed.

## One-shot OIDC run fencing — PR #415 follow-up

These changes are source-only on the PR #415 feature branch; the exact current commit is shown by the PR head. They have not been deployed to Preview or Production.

- The one-shot OIDC route uses a dedicated transactional State Store start gate. It may resume only the fresh initial version-0 Pause with no control audit, or a prior one-shot cleanup Pause recorded by the same trusted GitHub Actions actor. An already-unpaused state is accepted only when no other OIDC one-shot is active. Any operator or circuit-breaker Pause blocks the start with `oidc_run_blocked_by_existing_pause`; an operator may explicitly Resume it through the separately authenticated control route.
- The start transaction checks the observed control version, pause provenance, active-run audit and per-actor rate limit atomically. Repeating the same request ID is idempotent; a different one-shot cannot overlap an active OIDC run. Cleanup reads the current durable control: if already paused, it only synchronizes the Draft Store and preserves the existing pause audit; otherwise it issues a version-checked Pause. A newer operator/circuit-breaker Pause is never overwritten.
- The one-shot path has a 14-second overall deadline, including its initial control read. Durable `/reserve`, `/claim`, `/heartbeat`, and `/complete` operations accept a bounded `deadlineAt` and reject expired writes inside the SQLite transaction. Each OIDC write also uses a per-call deadline no later than 2.5 seconds, shorter than its 3-second client timeout.
- State Store reads/writes are bounded (default 4 seconds; OIDC writes 3 seconds and persistence verification reads 2 seconds). Draft Store pre-fence/synchronization calls are bounded to 2.5 seconds. Cooperative adapter cancellation has a 2.5-second cleanup grace; if an adapter ignores cancellation, the route fails closed and the durable deadline prevents late task writes. This does not claim the platform forcibly terminates every read-only operation.
- Regression coverage was added for expired reserve/claim/heartbeat/complete writes, fresh/previous-one-shot start eligibility, operator/circuit-breaker pause preservation, overlapping-run rejection, idempotent start retry, and adapters that ignore cancellation. The exact-head workflow test run and independent review remain release gates.

## Operational control-plane gaps

- The State Store `POST /recover` route remains behind the dedicated Worker-to-DO internal bearer. The Worker source now contains an operator-authenticated `POST /internal/recover` bridge that injects a configured service actor and server-generated request ID, forwards only the dedicated internal credential, and returns a minimized task projection. The State Store validates the actor/request ID, applies a per-actor 10-per-60-second rate limit using the durable control-rate table, and records both fields in the recovery audit event. This bridge is implemented in source and covered by isolated Worker tests, but it is not operationally available until the dedicated Preview Worker is deployed with its Preview-only binding and secrets.
- Runtime flags (`AGENT_ENABLED` and `AGENT_PAUSED`) remain fail-closed startup/configuration gates. In addition, the Worker source exposes authenticated dynamic control routes: `POST /internal/control/pause` and `POST /internal/control/resume` behind the operator bearer, plus `POST /internal/oidc/pause` behind GitHub Actions OIDC when `AGENT_OIDC_ENABLED` is true. These routes use durable version-checked control state, synchronize the Draft Store fence, and Pause cancels/fences active leases; they do not require a configuration deployment to request an emergency Pause. These routes are only operational where the dedicated Worker, bindings, and secrets are deployed and enabled. Do not claim an active kill switch for an environment where those prerequisites are absent.
- The dedicated Preview Google login-start endpoint is additionally protected upstream by a Cloudflare Access self-hosted application on the exact `/auth/google/start` path, with an owner-only Allow policy. This is account-side configuration (not versioned in the Worker repository) and must be verified before enabling reviewer authentication. The policy is on the Preview hostname only; do not copy it to Production without a separate release review.
- There is no operator UI, browser session, MFA, or per-human identity provider. The recovery bridge uses a configured service actor and a shared operator bearer; its audit identity is therefore a service identity, not proof of which human initiated the action. The bridge has a durable per-actor rate limit, but pause/resume and recovery share the same actor bucket. Do not expose the internal State Store token to a browser.
- Before any task execution, independently review the shared rate-limit semantics, service-actor audit limitation, recovery bridge, explicit pause/resume behavior, and rollback path. Add a human-bound operator identity/MFA or an equivalent trusted administrative boundary before broader operational use. Until those gates pass, keep the Runtime disabled and unbound.
## Not approved by this ADR

- No Durable Object namespace/binding or migration is added to the validation-only `wrangler.jsonc`. A separate `wrangler.preview.jsonc` declares one SQLite `AgentStateStore` binding and its initial migration, with both runtime gates closed. A one-shot Preview E2E deployment and restoration to disabled/paused settings were reported for an earlier PR head; the current PR head deployment has not been independently confirmed. Secrets, account identifiers, production routes, and schedules remain absent.
- No Cloudflare Agent Runtime deployment, secret configuration, alarm activation, Cron Trigger, queue consumer, or public endpoint is enabled. The `scheduled()` handler exists in source, but no Cron expression/trigger is declared in the current Preview config and the handler remains gated off.
- Only the bounded, operator-triggered, synchronous read-only review path exists in source; it has no publishing or other external write side effects. No automatic background execution, backup/restore promise, or 24/7 claim is authorized.
- No Production Worker, DNS, D1, or live data is changed.

## Implementation gates

1. Complete independent source/security review and retain passing Miniflare/workerd evidence for schema migration, rollback, distinct operator/internal auth, concurrent claims, fencing, pause, heartbeat, retry bounds, and restart persistence.
2. Review Free-plan request and SQL-row budgets against actual expected workload, including heartbeat audit writes.
3. Integrate the Worker-to-State-Store call path through the fixed DO identity and dedicated internal token in a separate Runtime Preview config; do not change this unbound shell config.
4. Deploy only after Preview-only permissions and Free-plan headroom are verified; keep the runtime disabled and paused.
5. Add task handlers only after independent review of read-only scope, side-effect idempotency, kill switch, monitoring, and rollback.
