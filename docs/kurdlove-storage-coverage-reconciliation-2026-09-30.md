# A06: Storage And Server Evidence Reconciliation

Date: 2026-09-30. Scope: the current A06 remainder in the single locked `PLAN.md`.
This is an evidence reconciliation, not another plan or a new product scan.
No application tests were rerun, and no network request, account, SQL, deployment,
worker execution, schedule, feature flag, administrator or production change occurred.

## Evidence Readback

The nine saved result files below were parsed locally. Their recorded check counts
and PASS entries agree. These are historical results, not fresh runtime passes.

| Saved result | Recorded passing checks |
| --- | --- |
| [Profile media](verification/a06-private-media-2026-09-28/http-post-activation.json) | 154/154 |
| [Ordinary attachments](verification/a06-attachments-2026-09-28/http-after-pass.json) | 68/68 |
| [AI media](verification/a06-synthetic-media-2026-09-29/http-aftertest.json) | 65/65 |
| [AI sharing](verification/a06-synthetic-sharing-2026-09-29/http/results.json) | 116/116 |
| [Ordinary sharing](verification/a06-ordinary-sharing-2026-09-29/http/results.json) | 134/134 |
| [Uncached link lifetime](verification/a06-signed-link-lifetime-2026-09-30/uncached-http-results.json) | 22/22 |
| [Cached link lifetime](verification/a06-signed-link-lifetime-2026-09-30/cached-http-results.json) | 18/18 |
| [Privileged media functions](verification/a06-privileged-media-rpc-2026-09-30/http-results.json) | 95/95 |
| [Deployed workers v2, denied access](verification/c05-worker-deploy-2026-09-30/http-results.json) | 15/15 |

The [last saved staging metadata](verification/c05-worker-deploy-2026-09-30/after-state.json)
records eight private buckets, explicit MIME lists, 10 MiB limits, no cron jobs,
no worker heartbeat rows and six draft retention rules. Configuration is not a
substitute for authorization tests against actual files. It was not read remotely again.

## Eight-Bucket Coverage

| Bucket | Evidence retained | Boundary not established by that evidence |
| --- | --- | --- |
| `profile-photos` | Profile access, owner/viewer separation, legacy/V2 paths, variants, approval, rejection, blocking, expiry and downloaded bytes; issued-link lifetime and cache observations above | Successful administrator moderation belongs to C03; native rendering/cache belongs to T08/T19/T20. Do not restart delivered profile authorization tests. |
| `message-media` | Ordinary attachment references, account separation and blocks; AI image and valid WAV bytes; unauthorized signing/download denials | Physical recording/playback and process recovery remain native tests, not another backend image test. |
| `reports-media` | Ordinary evidence upload, ownership/reference guards, metadata and file-read denials | Successful access/review by the existing administrator is C03. Reporter read denial is documented policy, not an upload failure. |
| `event-media` | Ordinary and AI sharing tests download real event-cover PNG bytes for authorized previews | Direct signing/download across private, hidden, blocked, deleted and non-approved parent/asset states is not established by preview disappearance alone. Only this uncovered file-access boundary remains A06. |
| `post-media` | Earlier live lifecycle uploads/links an asset; later reports, reactions and child-read proofs cover content rows | Actual-file signing/download for the remaining audience, parent/asset status and ownership boundaries is not established by the retained row tests. |
| `story-media` | Earlier live lifecycle upload/publication and reactions; later content/report visibility tests | Actual-file signing/download for expiry, audience, blocking and parent/asset status boundaries is not established by those row tests. |
| `service-media` | Earlier live lifecycle upload/gallery; later sharing and reaction tests cover service references and visibility | Actual-file access for provider/gallery/listing visibility, ownership, blocked users and parent/asset status remains distinct from a canonical shared reference. |
| `verification-media` | Earlier lifecycle documents upload/submission/admin approval and another user's metadata/file-read denial; local recovery and picker ownership are delivered | Do not repeat that successful journey. Anonymous/signing/forged-reference boundaries are not individually evidenced by the retained lifecycle report; reconcile these within A06. Current successful admin evidence access remains C03. |

Earlier lifecycle evidence: [August live concurrency/lifecycle report](active-write-concurrency-report-2026-08-02.md).
The current source [full lifecycle probe](../scripts/supabase-target-full-lifecycle-smoke.cjs)
contains uploads for all of these surfaces and a verification download denial;
source presence is not proof that every current source assertion ran in August.
The historical report is retained at its original scope and environment, not
relabeled as a September staging result. No broad lifecycle rerun is requested.

The sharing probes explicitly limit file traffic to `profile-photos`, `event-media`
and `message-media`: [ordinary probe](../scripts/a06-stage-ordinary-sharing-check.cjs)
and [AI probe](../scripts/a06-stage-synthetic-sharing-check.cjs). A service/post
preview or a row with a media ID is not evidence of downloading a service/post file.
The [report-policy aftertest](kurdlove-report-policy-edges-2026-09-29.md) explicitly
created no Storage objects. Its private verification and expired-story row checks
remain valid but do not close the file-access boundaries above.

## Superseded Remainders

- The preflight's two pending chat migrations and chat runtime tests are superseded
  by [chat activation and 59/59 checks](kurdlove-staging-chat-contracts-2026-09-28.md).
- Older media/attachment reports' AI media and sharing remainder is superseded by
  the AI media, AI sharing and ordinary sharing deliveries above.
- Reports, reaction values/targets/concurrency, identity locks, RSVP capacity and
  ordinary/AI child-read boundaries are delivered in the corresponding A06 evidence
  already linked in `PLAN.md`. Old generic paragraphs do not reopen them.
- Old issued-link uncertainty is narrowed by the cached/uncached lifetime results.
  Already downloaded copies are not claimed immediately revocable.
- Fifteen named privileged media RPCs and both deployed workers' unauthorized access
  checks are delivered. Successful admin actions remain C03; successful worker
  execution, scheduling and heartbeat remain C05; alarm receipt/restore is H08.
- The missing worker-heartbeat code and pending two-worker deployment are superseded
  by the local fix and approved v2 staging deployment. Do not redeploy or rerun the
  negative suite merely because an older report mentions them.

## Bounded Handoff

A06 stays DELLEVERT. Its next action is the uncovered **direct content-file access**
boundary across posts, stories, events and services, grouped as one focused check.
Reuse earlier positive upload/preview and row-access evidence. Read the current
policy/source and saved baseline, then test only missing file-level cases with
ordinary disposable accounts, real small files, independent readback and exact cleanup.
Verification-file signing/reference gaps follow within the same A06 boundary.
No defect is claimed until reproduced. Any needed SQL activation still requires
the existing exact H03 approval; this reconciliation authorizes no activation.

No new task IDs, milestones, acceptance requirements or scope-lock changes were added.
The existing C03/C05/H01/H08/native boundaries remain in their own plan rows.
The known inaccessible `tmp/font-diagnostics` directories encountered during a
historical evidence lookup remain C04; their contents are not claimed reviewed.
