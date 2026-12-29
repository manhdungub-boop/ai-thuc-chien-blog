# Agent Runtime lease, fencing, and emergency-stop design

Status: **design only; not implemented, not deployed, and not an authorization to enable execution**.

Date: 2026-11-20  
Scope: isolated Agent Runtime Preview branch. Production Worker, DNS, D1, secrets, and public publishing remain out of scope.

## Goals

Define a recoverable single-queue execution protocol before adding a scheduler or outbound side effects. The protocol must prevent stale workers from changing task state, prevent duplicate external effects where the destination supports idempotency, and make pause/stop behavior fail closed.

## Non-goals

- This document does not add a Durable Object binding, alarm, cron, queue consumer, secret, or deploy workflow.
- It does not promise exactly-once delivery to an external system.
- It cannot retract a network request already accepted by a remote service.
- It does not authorize production publishing or Facebook access.

## Proposed durable task fields

Add fields only in a versioned SQLite migration after independent review:

- `attempt`: non-negative integer, incremented on each successful claim.
- `lease_owner`: bounded opaque executor instance identifier; never a user-supplied URL or credential.
- `lease_expires_at`: UTC epoch milliseconds; null when no active lease exists.
- `fencing_token`: monotonically increasing integer per task, incremented on every claim/reclaim.
- `cancel_requested_at`: timestamp set when the operator requests cancellation.
- `last_heartbeat_at`: timestamp updated only by the current lease holder.

The store remains the sole authority. Executor memory is disposable and never determines ownership.

## Claim and recovery protocol

1. Claim runs inside one synchronous SQLite transaction.
2. Claim is permitted only when both `AGENT_ENABLED=true` and `AGENT_PAUSED=false`, and the persistent emergency-stop control is clear.
3. Select one eligible queued task, or one running task whose lease has expired. Never claim terminal tasks.
4. Increment `attempt` and `fencing_token`; assign a fresh random `lease_owner`; set a bounded expiry; append a minimal audit event.
5. Return only task ID, allowlisted task type/payload, lease owner, fencing token, and expiry.
6. Heartbeat, completion, failure, and cancellation must compare task ID + lease owner + fencing token + unexpired lease in the same transaction. A mismatch is a stale-worker conflict and must not mutate state.
7. Expired leases may be reclaimed only by the claim transaction. A late worker cannot revive its old lease.
8. Enforce a small maximum attempt count. Exhausted tasks become terminal failed with a stable error code and audit event; no unbounded retry loop.

Lease duration, heartbeat cadence, attempt cap, and retry backoff must be selected from measured execution bounds, not guessed in production.

## Emergency stop semantics

Use two independent layers:

- **Configuration gate:** `AGENT_ENABLED=false` or `AGENT_PAUSED=true` blocks admission and new claims.
- **Persistent operator stop:** an authenticated, audited State Store control records a monotonic stop epoch and stop state. The stop operation must be idempotent and must commit before returning success.

Every claim, heartbeat, state transition, and outbound-effect authorization checks the current stop state/epoch. A worker must re-check immediately before each external side effect. On stop, the runtime stops claiming, stops scheduling, marks queued work cancelled where safe, and signals active workers to abort cancellable work.

Important limitation: a stop cannot undo an HTTP request already transmitted or a side effect already accepted by a remote service. The UI/status response must distinguish “dispatch stopped” from “all external effects confirmed stopped”. Unknown in-flight outcomes require reconciliation, never blind retry.

A resume action must require a separate explicit operator authorization, a recorded reason, and a new stop epoch. Resume must not automatically replay tasks whose external outcome is unknown.

## Circuit-breaker cancellation and operator recovery

The current consolidated Preview remediation uses terminal `cancelled` state with `circuit_breaker_paused` when the global breaker opens. This is a deliberate fail-closed fence, not an automatic retry decision:

- All leases that were `running` at the breaker transaction are revoked; late heartbeat and completion requests must conflict.
- Cancellation does not prove that a worker stopped an HTTP request already sent or that a remote service did not accept an action.
- Manual resume reopens admission only. It must not requeue or reopen breaker-cancelled tasks.
- The original idempotency key continues to identify the terminal cancelled record; repeating the same reservation returns that record and must not start a new attempt.

Before any executor is enabled, the operator recovery procedure must:

1. Keep scheduler/recovery triggers disabled while reviewing the paused queue.
2. Inspect the task record and ordered audit history, including the cancellation reason and lease generation.
3. Classify the task as read-only or side-effecting and reconcile any outbound request using its stable effect ID and destination read-after-write/idempotency evidence.
4. Leave tasks with unknown external outcomes blocked; never blindly replay them.
5. Only after reconciliation and explicit operator authorization, create a new task with a new task idempotency key. Do not mutate the terminal task or reuse its key. Side-effecting task types remain prohibited until their separate effect-ledger contract and destination allowlist are implemented.

Required regression coverage includes breaker cancellation of an unrelated in-flight task, rejection of late heartbeat/completion, manual resume without automatic requeue, and same-key reservation returning the existing terminal cancellation. This test coverage does not replace external-side-effect reconciliation or independent security review.


## External side-effect idempotency

Task-level reservation idempotency is insufficient for publishing or other remote effects. Add a separate effect ledger keyed by a stable `effect_id` derived from task ID + named action (not from mutable content).

Suggested effect states:

- `prepared`: immutable target allowlist, content digest, effect ID, and destination idempotency key recorded before the call.
- `submitted`: request sent; response not yet reconciled.
- `confirmed`: destination response or read-after-write confirms the expected effect.
- `rejected`: destination definitively rejected it.
- `unknown`: timeout, connection loss, or ambiguous response; must reconcile before retry.

For destinations supporting idempotency keys, always reuse the same destination key. For destinations without that support, use a read-before-retry reconciliation procedure and require human review when uniqueness cannot be established. Never claim exactly-once behavior across a network boundary.

Publishing additionally requires content approval/provenance, destination allowlists, immutable content digest, preview evidence, audit trail, and a tested takedown/rollback path.

## Required tests before implementation can be enabled

- Two executors race to claim one queued task: exactly one lease is issued.
- Expired lease is reclaimed with a strictly higher fencing token.
- Old owner/token cannot heartbeat, complete, fail, or cancel after reclaim.
- Expired lease cannot be renewed.
- Pause and persistent stop block admission and new claims.
- Stop racing with claim is serialized; no claim is returned after stop commits.
- Stop racing with side-effect authorization is serialized; no new authorization is issued after stop commits.
- A worker checks the stop epoch before every outbound action.
- Ambiguous external result enters `unknown`; retry is blocked until reconciliation.
- Duplicate effect submissions reuse one stable destination idempotency key.
- Attempt cap and backoff prevent infinite retry and quota exhaustion.
- Restart/redeploy preserves lease, fencing, stop, and effect-ledger state.
- All errors and audit metadata are bounded and contain no secrets or article body.

## Rollout gates

1. Independent review of this protocol and the existing State Store.
2. Implement schema migration and transaction tests on the isolated branch only.
3. Run fault-injection and concurrency tests locally.
4. Independent security review of the implementation and exact-head CI.
5. Verify Free-tier headroom and billing visibility; published quotas are not remaining quota.
6. Deploy only a separate Preview Worker with execution disabled and paused.
7. Prove operator stop and recovery in Preview before any executor is connected.
8. Treat every publishing destination as a separate approval and credential boundary.

Until all gates pass, `POST /run` remains `501 execution_not_implemented` and no autonomous execution is claimed.

## Reviewer authoring mutation lease — required cross-DO protocol (2026-12-30)

Status: **design only; not implemented or deployment-authorized**. This section addresses a race found during review of PR #430. A State Store GET followed by a Draft Store version check is not sufficient to serialize reviewer writes against Emergency Pause.

### Finding

A reviewer can read State Store version N while unpaused. If the Draft Store pre-fence then fails, State Store can commit Pause at N+1 while the Draft Store remains locally unpaused at N. The stale reviewer request can subsequently pass a Draft Store check for N and commit after the authoritative Pause. Two independent Durable Objects do not share a transaction; another State Store read before the Draft Store write does not close this check-then-write race.

### Required semantics

The API must distinguish **pause requested / draining** from **pause acknowledged / fully fenced**:

- **active**: new reviewer mutation leases may be issued.
- **pause_pending**: no new leases may be issued; existing, bounded leases may finish; the operator API must not report fully paused yet.
- **paused**: all previously issued authoring leases have expired or otherwise become unusable; no authoring write can still be authorized.
- Resume remains blocked until the Draft Store has acknowledged the matching paused control version and the independent resume gates pass.

A successful Emergency Pause response means **paused**, not merely pause_pending. If draining cannot finish before the request deadline, return a non-success/pending response with a stable operation ID; keep admission closed and let a durable alarm or later authenticated reconciliation finish the transition. Never time out and report success.

### Lease protocol

1. **Acquire in State Store.** A reviewer route requests an authoring lease from the authoritative State Store. In one synchronous SQLite transaction, State Store checks active state, current control version, per-actor/global bounds, and inserts a random lease ID with a short fixed expiry and monotonically increasing control epoch. No lease is issued in pause_pending or paused.
2. **Bounded verifiable proof.** State Store returns a narrowly scoped authenticated lease proof containing lease ID, control epoch, issued-at, expiry, and operation scope (draft_revision or evidence_review). The proof must be signed by a dedicated key not exposed to browser code, logs, task payloads, or third-party services. Draft Store verifies signature, exact scope, bounded lifetime, and expiry before mutation. The signing/verification key design and rotation must be reviewed before implementation; do not reuse Google OAuth secrets, operator bearer tokens, or the State Store service bearer.
3. **Draft Store commit.** Draft Store verifies the proof and its local pause latch/version inside the same synchronous SQLite transaction as the final write. A proof cannot authorize create, unrelated task operations, publication, or social posting. Existing reviewer session authentication remains independently mandatory.
4. **Pause closes admission first.** In one State Store transaction, Emergency Pause changes the authoring gate from active to pause_pending, increments the control epoch, and refuses all new lease acquisitions. Previously issued proofs remain usable only until their original short expiry; pause drain waits until every lease from an earlier epoch is expired. Do not extend leases during pause_pending.
5. **Drain then fence.** State Store uses a bounded durable alarm/reconciliation operation to recheck outstanding lease expiries. Once none remain, it commits paused and the final control version. Worker then applies the monotonic Draft Store Pause fence. If Draft Store synchronization fails, the overall API remains unsuccessful and State Store remains paused; retry reconciliation until both stores agree. Final acknowledgement includes both store versions.
6. **Restart and expiry.** Lease rows and pause phase are durable SQLite state. On restart, expired leases are removed or treated as expired transactionally; unexpired leases remain valid only until their recorded expiry. Alarms are re-armed from durable state. Missing alarm or storage failure fails closed and cannot reopen admission.
7. **Resume.** Resume is denied while pause_pending, while any old-epoch lease remains valid, or while Draft Store is not confirmed paused at the exact authoritative version. Resume conditionally advances State Store epoch/version; reviewer mutation admission is reopened only after the matching Draft Store unpause acknowledgement. Ambiguity leaves both authoring paths closed.

### Important limits

- This protocol does not create a distributed transaction. It provides a bounded capability window and makes pause acknowledgement wait until every previously issued capability is unusable.
- Lease TTL must be chosen from measured reviewer request bounds and maximum allowed pause latency. Do not choose or extend it without tests. A request that outlives its proof must fail and be safely retried.
- Do not release a lease early unless revocation is also verifiable by Draft Store. For the first safe implementation, expiry-only proofs are simpler: Pause drain waits until the original proof expiry. Otherwise a stale holder could continue using a proof after an uncoordinated early release.
- Clock assumptions, signature key storage, key rotation, proof replay, duplicate requests, and operation idempotency require explicit tests and independent review.
- This protocol applies only to reviewer authoring/evidence mutations. It does not authorize publication, Facebook posting, scheduler activation, or general task execution.

### Required deterministic tests

1. Reviewer obtains epoch-N proof; Draft Store pre-fence fails; Pause enters pause_pending; proof is accepted only before expiry; Pause is not acknowledged until expiry; replay after expiry is rejected.
2. Pause enters pause_pending; a concurrent new lease request is rejected in the same State Store transaction order.
3. Draft Store commit racing with proof expiry: exactly one serialized outcome; no write with an expired proof.
4. Worker restart during pause_pending: durable state is recovered, no new lease is issued, and alarm reconciliation completes Pause after expiry.
5. Alarm scheduling failure: API does not report fully paused or reopen admission; an authenticated retry can reconcile.
6. Draft Store unavailable after State Store drain: State Store remains paused; API reports sync failure; retry cannot resume or issue leases.
7. Resume racing with Pause/reconciliation: stale version cannot reopen either store.
8. Lease scope substitution, malformed signature, wrong key ID, oversized proof, future issue time, excessive TTL, duplicate lease ID, and replay are rejected.
9. Reviewer route failure after lease acquisition: proof expires naturally; no unbounded lease leak or automatic renewal.
10. Lease rows, proof fields, diagnostics, and audit metadata are bounded and contain no reviewer token, OAuth token, content body, or signing secret.

### Implementation order and release gates

1. Add state machine and schema migration in the isolated branch only; keep runtime disabled and paused.
2. Add signing/verification with a dedicated Preview-only key contract and rotation design; do not add or request secrets until code and test design have independent review.
3. Add Draft Store proof verification and commit-boundary checks.
4. Add deterministic concurrency, expiry, restart, alarm-failure, and cross-store outage tests.
5. Run exact-head CI and safe isolated Preview E2E only after an authorized least-privilege path is established.
6. Obtain independent human security review.
7. Keep PR #430 Draft/unmerged and Production unchanged until all gates pass.
