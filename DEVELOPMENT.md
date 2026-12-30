# ClipMentor Development

[English overview](README.md) · [中文介绍](README_ZH.md)

## Repository and Requirements

This is the ClipMentor fork of OpenChatCut. Use **Node.js 24.x** and npm, matching [package.json](package.json) and [.nvmrc](.nvmrc). Source and configuration locations are indexed in [config/README.md](config/README.md).

```bash
git clone https://github.com/bobwongagi-code/ClipMentor.git
cd ClipMentor
npm ci
cp .env.example .env.local
npm run dev:isolated -- --no-open
```

The isolated web-development entry avoids the desktop Whisper preparation hook. Open the local address printed by the terminal; Vite defaults to port 5199. Service credentials are optional until a task needs that service. Configure only the required providers using [.env.example](.env.example), and do not put credentials into project files or Git.

Existing package names, storage paths and environment variables still use `openchatcut` and `OPENCHATCUT_*`. Keep these names for compatibility with saved projects. Development profiles are isolated per checkout by default; `npm run dev:shared` intentionally uses the legacy shared development store.

## Web and Desktop Preparation

The development launcher selects the profile and executes the child from the same source checkout, even when invoked from another directory. Its startup record shows the checkout, parent commit and clean/dirty state. A dirty checkout is not an exact committed version; use the reviewed source rather than manually maintaining a second active copy.

At this source revision, the `predev` and `prebuild` scripts include `sync:whisper-cli`. Therefore `npm run dev` and `npm run build` may download or prepare the desktop transcription runtime. The `dev:isolated` and `dev:shared` entries do not have that Whisper hook. Check the scripts in the revision you are running rather than assuming every web command has identical preparation.

Desktop development and packaging use the existing Electron and Whisper preparation paths. On macOS, source preparation can require CMake and a compiler toolchain. A prebuilt CLI supplied through `OPENCHATCUT_WHISPER_CLI` must match the target OS, architecture and required adjacent libraries.

Cloud transcription, review and voice services are separate configurations. A successful web build does not establish native offline transcription, installer readiness or successful video production.

## Production workflow

Start the editor backend as above. In a second terminal, follow the [web workspace guide](web/README.md) to install the separate frontend and start its development server. The default loopback proxy connects port 5174 to 5199. Use a fresh task for the complete workflow. Demo mode only exercises the UI.

1. **Intake and source analysis.** The workspace sends the reference video, product image, collaboration poster and optional sales screenshot to the backend. [The V2 blueprint stage](server/clipmentor/stage-v2-blueprint.ts) prepares a [source dossier](server/clipmentor/v2-source-dossier.ts). It checks the media hash and clock, runs transcript retrieval or transcription alongside frame sampling and viewing-media preparation, then adds action frames. Sentence times, frame IDs and product evidence stay tied to the source. Frame sheets and asset checks can run in the background.
2. **Blueprint and review.** The [generator](server/clipmentor/v2-blueprint-generator.ts) uses viewing notes to select teaching points, drafts the lesson, polishes eligible groups and reviews the result. Retain the bilingual evidence checks in [value decisions](server/clipmentor/v2-value-decisions.ts). `protectsDraft` guards against losing supported teaching points during revision. For a storyboard, `applyStoryboardReview` requires a matching review for each shot and its frame IDs. Missing, conflicting or unsupported evidence blocks approval. In the workspace, submit feedback on a group or the whole lesson and confirm the current blueprint before editing the video.
3. **Narration and timing.** A replay window selects the source evidence. It does not set the narration duration. [Copy validation](server/clipmentor/v2-copy-validation.ts) uses a window-sensitive minimum, a separate word limit and caption constraints. The edit uses measured voice duration. Keep the approved wording, source quotes and picture ranges distinct when diagnosing a timing issue.
4. **Director Plan and timeline.** The [planner](server/clipmentor/director-planner.ts) proposes beats, cue phrases and focus areas from each unit’s own frames. The [solver](server/clipmentor/director-plan-solver.ts) fits them to the voice track, preferring unique word anchors, then phrase position or uniform timing. [Timeline assembly](server/clipmentor/production-v2-assembly.ts) renders motion and freezes, paired frames or `spotlight_zoom` as a push or cropped detail card. Check the plan summary for degraded units, static holds and estimated label timing. The second ending reuses the shared body only after its blueprint and audio digests match.
5. **Preview and delivery.** Check both `new_contact` and `existing_partner` in the [production panel](web/src/pages/ProductionPanel.tsx). Test feedback against the current render and verify that an unreviewed draft download stays separate from the final download. Watch each export through and check speech and captions before accepting it.

### Provider routing

The [blueprint request router](server/clipmentor/v2-model-request.ts) requires `ROOTIFY_GATEWAY_API_KEY`. Gemini uses `gemini-3.8-flash`. [Astra credentials](server/astra-credentials.ts) default to `gpt-6.3-astra`. See [workspace settings](web/README.md#local-astra-standby) for local and managed configuration.

| Stage | Default primary | Standby |
| --- | --- | --- |
| Source viewing notes | Gemini only | None |
| Draft and review | Gemini | Astra when configured |
| Copy polish | Astra when configured, otherwise Gemini | Gemini when Astra is primary |
| Director planner | Gemini with the gateway credential | Configured Astra after an unsuccessful Gemini attempt |

For `DRAFT`, `POLISH` and `REVIEW`, `CLIPMENTOR_STAGE_MODEL_<STAGE>` selects `gemini` or `astra`. `CLIPMENTOR_STAGE_FALLBACK_<STAGE>` selects the alternative or `none`. An incomplete Astra key/base pair fails configuration. When retries are allowed, an open circuit or an eligible transport, response or validation failure can switch providers within the same stage deadline. Check the stage trace for the provider, reason and outcome. Cancellation stops the attempt.

The director planner runs separately from these overrides. Without a usable gateway credential it uses the task’s configured author model directly, with no Astra retry on that path. With a gateway credential it can try Astra once after Gemini fails, including an invalid proposal. If a proposal is unavailable, the solver can produce a degraded plan from valid local inputs. Missing required source or voice bindings still block the edit.

### Planning and review references

- [Bundled workflow](src/agent/skills/clipmentor/SKILL.md): task selection, planning, execution and review responsibilities.
- [Planning and teaching units](src/agent/skills/clipmentor/references/planning.md): product reasoning, source playback, explanation windows and picture tasks.
- [Delivery checklist](src/agent/skills/clipmentor/references/delivery-checklist.md): actual deliverable checks.
- [Review boundaries](src/agent/skills/clipmentor/references/review-boundaries.md): content approval, measured audio/picture fit and final acceptance.
- [Analysis contracts](src/clipmentor/README.md): engineering interfaces and dated implementation records.

Keep original playback, evidence samples and explanation ranges distinct. Review results bind to the current source and manuscript; a saved historical approval cannot authorize changed content. Code checks and frame sampling do not replace watching and listening to the finished video.

Task records should identify the planner, executor, source, output scope, preserved content and permitted budget. Use configured services only within the task's authorization. Do not make paid analysis, voice, review or rendering requests to validate a documentation-only change.

## Export and Reference Comparison

### Local director audit

Use the [director audit utility](server/clipmentor/preview-director-audit.ts) with the audit JSON, saved production task and exported MP4 from the same version. Run from the repository root with FFmpeg on `PATH`. Choose the matching arm explicitly and use a separate output directory for each version.

```bash
npx tsx server/clipmentor/preview-director-audit.ts \
  "$AUDIT_JSON" "$TASK_JSON" "$EXPORTED_MP4" "$OUTPUT_DIR" existing_partner
```

Use `new_contact` for the other ending. The utility reads the saved edit plan first, then the selected arm’s archived plan if needed. Inspect `preview-frames.jpg` alongside `preview-director-audit.json` for teaching frames, motion and cue timing. These local samples help diagnose the edit. They cannot certify continuous playback or grant approval.

### Saved visual comparisons

When a saved preview review contains frozen visual criteria, the paid request and ordinary receipt reads return saved judgments promptly with `visual_comparison.status=deferred`, without extracting frames. The production worker then automatically performs a separate zero-provider `read` with `includeVisualEvidence:true` to return an internal, local HTML link pairing the frozen reference with hash-checked actual export frames.

Each bound unit and native text instance is sampled; more than 64 distinct export frames or 128 comparison pairs reports an uncollected comparison rather than dropping units.

Local extraction failures preserve the saved model judgment. A reread can add blockers if evidence is invalidated. Local images cannot upgrade the verdict.

Local extraction has a 90-second deadline, is cached by export/input/manifest/version identity, and makes no provider request.

Concurrent identical reads share extraction; local processing failures are held for 30 seconds to avoid repeated polling work. Cancellation removes only that requester; shared extraction stops when no requester remains.

Legacy receipts without a frozen export locator remain uncollected; no historical filename is guessed. Missing media or extraction failure does not rewrite the independent verdict.

`collected` means evidence exists. Open the comparison to inspect fonts, shadows, backing and stage identity. Watch the video to judge motion and timing.

## Verification

Run these checks from the repository root. `npm test` runs the package pretest and test suites. Read the preparation notes above before building.

```bash
npm test
npm run lint
npm run build
```

### Focused ClipMentor checks

| What changed | Root command |
| --- | --- |
| Hard-coded source facts or timing boundaries | `npm run verify:clipmentor-project-facts` |
| Dependency boundaries and V2 isolation | `npm run verify:clipmentor-architecture` |
| Transcription and saved ASR reads | `npm run verify:clipmentor-asr` |
| Source observations, blueprint, video input and transitions | `npm run verify:clipmentor-analysis` |
| Blueprint validation, production gate and copy review | `npm run verify:clipmentor-blueprint` |
| V2 generation, Director Plan, editing, task recovery and delivery | `npm run verify:clipmentor-production` |
| Preview evidence, timeline checks and revisions | `npm run verify:clipmentor-preview-review` |
| Governed calls and saved-response recovery | `npm run verify:clipmentor-external-calls` |

Use the production wrapper to isolate the data directory. For browser and HTTP integration tests, follow the [web test instructions](web/README.md#tests). After the checks pass, a human reviewer still needs to assess the language, lesson and exported videos.

## External Call Status and Recovery

Use the existing governed call records rather than resubmitting an uncertain operation. `server/clipmentor/external-call.ts` defines request classes/deadlines and persists identity, raw responses and parsed results below the active `runtimeProfile().rootDir`; ASR, source observation and copy review keep their task records in their corresponding `clipmentor-*` subdirectories. Read the recorded `deadline_at`, status and failure class; elapsed waiting alone does not prove non-delivery.

`npm run report:clipmentor-calls -- [runtime-directory]` is the existing read-only, zero-network summary. It diagnoses governed calls; it does not recover a transcript or approve output. Source observations have `read_clipmentor_source_video`; previews use the existing review tool's read action. ASR uses `read_clipmentor_analysis(view="source_asr", assetId, operationId)`, including before analysis exists. The existing authenticated HTTP endpoint accepts explicit `action:"read"`; it never falls through to submission, reserves an operation, imports text or grants approval. Current source bytes and saved project/request identity must match. Legacy records without that identity remain unverifiable; pending/missing/stale/malformed records are not permission to resubmit. Only a bound saved result can use local raw-response recovery, preserving original records and consumed attempts. Do not call the submission action as a status probe.

Unknown outcomes require result lookup; local parsing/format failures require local repair; configuration errors require configuration repair. Recovery preserves input identity, original judgments and consumed attempts. Confirmed zero-submission preparation recovery is distinct from a provider resubmission; a new provider request requires the current task's applicable authorization. Keep credentials/raw diagnostics internal.

## Related Projects

- **Flayr** develops product-to-content reasoning, shooting directions, proposed new scripts and feedback on creator submissions.
- **ClipMentor** produces explained reference videos, source storyboards and editable lessons.
- **Business and operations tools** supply product/cooperation context, data signals and communication decisions.

Exchange files, source times and versions without treating shared context as approval to send messages or process unrelated media. ClipMentor can take a direct task; it does not require a Flayr run.

## Editor Foundation and Data

ClipMentor inherits OpenChatCut's multitrack timeline, media tools, Agent integration, preview and export foundations. External-agent integration is documented in the shipped [editor skill](skills/openchatcut/SKILL.md). Existing MCP and runtime names remain compatible with upstream; this documentation does not rename them.

Local project storage and server-side credentials do not make connected model/media services offline. Internal source videos, production projects, local credentials and private runtime receipts do not belong in documentation examples.

## Attribution

See [CLIPMENTOR.md](CLIPMENTOR.md), [LICENSE](LICENSE), [Agent Skills notices](src/agent/skills/NOTICE.md) and [font licenses](assets/fonts/LICENSES.md). Upstream documentation and installers belong to [OpenChatCut](https://github.com/0xsline/OpenChatCut), not this fork.

For repository history, see [CHANGELOG.md](CHANGELOG.md). Documentation changes do not constitute an application release, installer publication or deployment.
