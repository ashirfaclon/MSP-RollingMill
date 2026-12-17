# Development log — MSP Rolling Mill dashboard

**Read this first in every new session, and add to it before the session ends.** It is the memory
of the project: what was built, what was decided and by whom, and what is still open. Newest entries
at the bottom of each section. `git log` has the detail of every change; this file has the why.

---

## 1. The project in short

Dashboards for MSP Steel, Raigarh — four rolling mills: **HSM** (hot strip mill), **RMD** (TMT bars),
**LSM** (light structure mill), **RMS** (rolling mill structure). Each mill has screens:
Visualization, Asset Health, Condition Analytics, Alerts. Built by Faclon on the IOsense platform.

- `backend/` — Fastify + TypeScript API (`npm run dev`, port 8521 locally; tests `npx vitest run`).
- `frontend/` — Next.js static site (`npx next dev -p 8520`; e2e `PW_PORT=8520 npx playwright test`).
- Data: ERP (Oracle, synced into `backend/data/*.json`), plant historian (Influx), IOsense logbook
  forms (insight `INS_353018753af1`), MID vibration forms. Every IOsense call is listed in `iosense.md`.
- The user explains things in plain words and wants answers in plain words (no jargon).

## 2. Standing rules (from the user — keep them)

- Real data only. No source → **NA**, never a sample figure. No health score anywhere.
- A KPI with no entry in the period shows the **last entry, dated**.
- Dashboard opens on the **previous plant day**. Plant days: HSM 08:00, RMD 09:00, LSM 09:00, RMS 09:30 IST.
- Plan gap = production − plan. Specific energy = power ÷ ERP production.
- Production plans are entered and edited **on the dashboard** (logbook Production Plan form).
- HSM has no ERP PM.
- Commit or push only when the user asks. Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never delete a file that git does not track — move it to a backup instead (34 plant files were
  lost on 19 Nov 2026 this way).

## 3. History by phase (git log has every commit)

| When | What |
|---|---|
| 28 Sep – 7 Oct | HSM Visualization, live data (ERP, historian), separate backend, static frontend, IOsense SSO |
| 9 – 13 Oct | RMD, LSM, RMS wired from the ERP log sheets; stock by the plant's stock query; power; plans |
| 15 – 23 Oct | Asset Health for RMD, HSM, LSM, RMS from logbook forms; RMD Condition Analytics; mill MPS, chemistry |
| 26 – 31 Oct | Condition Analytics for all mills; MID vibration; ERP PM; CA inputs and plan popups saved to the logbook; process twins; last-entry rule; sample data removed |
| 6 Nov | Code audit (was in `docs/`, removed 19 Nov; still in git history at commit before `2523a55`) |
| 11 – 13 Nov | RMD issue-log points (section 4) |
| 19 Nov | Plant Settings screen (limits); Alerts page and alert settings (section 5); repo cleanup |

## 4. RMD issue log (from the plant, via the user) — status on 21 Nov 2026

Sources given: the issue log points, `Management Dash (1).xlsx` (which Zoho KPIs Faclon can give:
FACLON = YES / NO / Calculated) and `TMT_Online_and_Offline_.pdf` (the Zoho TMT dashboard, a
reference for the KPIs only — its data is to be ignored).

| # | Point | Status | Notes |
|---|---|---|---|
| 1 | **TPH** = Input (MT) ÷ adjusted running hours; adjusted = double-stand h + single-stand h ÷ 2; MILL_SINGLE_STAND from the ERP | **Done** 13 Nov (`d6168c0`) | Visualization and Condition Analytics. We read MILL_SINGLE_STAND as **minutes already inside ACTUAL_RUNNING_HRS** (from the data: 5–50 per entry), so adjusted = ACTUAL_RUNNING_HRS − MILL_SINGLE_STAND ÷ 120. **To confirm with the plant.** |
| 2 | **Mill mimic**: PR1 before FS, PR1 before CS, M/S → MPS, RPM | **Done** 11 Nov (`f2b9bb6`), labels 21 Nov | Line 1: PR1 → FS → PR2 → TB1 → TB2. Line 2: PR1 → CS → PR2 → TB1 → TB2 — line 2's rolls renamed 21 Nov from the tag names (PR pre / PR post / TB 1 / TB 2) to match line 1 and the plant's wording. |
| 3 | **Bearing graph** like the reference; remove stand-wise selection; all bearings in one graph | **Done** 11 Nov (`c452fb4`) | The per-stand selection is gone; the chart shows every stand. The **All / Roughing / Route** dropdown stays on purpose — that is what the plant wanted kept (the user, 21 Nov). |
| 4 | **Online / Offline switch** on the dashboard | **Done** 13 Nov (`40c1389`) | Top bar: Both / Online / Offline. Online = RO001, Offline = RO002 (TRAN_COLUMN_NAME1). Production, prime, input, losses, yield, TPH, power (ERP TOTAL_POWER_CONSUMPTION) per rolling. |
| 5 | **Online and Offline KPIs shown separately, like Zoho** | **Done for what the plant asked** 21 Nov | One rolling at a time with the switch. The plant then asked for **Rolling in Casting, Rolling in Delivery and Plant Efficiency** ("not added yet") — added 21 Nov as RMD headline cards from the ERP log sheet (section 4a). The other Zoho KPIs the ERP holds (availability, breakdown h, coal, yield excl. S/L …) are **not** to be added until the plant asks (the user, 21 Nov). |
| 6 | Fetch MILL_SINGLE_STAND; Online (RO001) / Offline (RO002) production with S-length and production only | **Done** 13 Nov | Prime + SL (PRODUCT_PRIME_SLENGTH_MT) and Prime (FINISH_PRODUCT_PRIME_MT) per rolling. |
| 7 | Production plan: "consider only the data available in the ERP and provide an option to edit it" | **Done** 13 Nov (`b55931f`) | Agreed with the plant (via the user): the plan is filled on our dashboard, separately for Online and Offline — not taken from the ERP. Actuals are ERP only. |

### 4a. Zoho KPIs the plant now wants (21 Nov 2026)

We had added only the Zoho KPIs already on our dashboard. The plant then said: "Rolling on Casting,
Delivery, and Efficiency KPIs have not been added yet" — so those Zoho KPIs are to be added.

Finding (read-only ERP query, 21 Nov): the RMD log sheet (ATTR_TRAN_DATA_BODY, USER_CODE FA-SKJ, per
entry, Online RO001 / Offline RO002) already holds them as filled fields, every entry since Sep 2026:
ROLLING_IN_TOTAL_PERCENTAGE, ROLLING_IN_DELIVERY_PRCNT, PLANT_EFFICIENCY, PLANT_PERFORMANCE,
PLANT_AVAILABILITY, CASTING_RATE_MTHRS, DELIVERY_RATE_MTHRS, ROLLING_RATE_MTHRS, MILL_TOTAL_BREAKDOWN_HRS
(and MILL_BKDN_IN_MIN_* by cause), COAL_CONSUMPTION_KGMT, YIELD_PERCENT_EXCL_SLENGTH / INCL_SHORTLENGTH,
PRODUCTION_TARGET, POWER_KWHMT, *_PERCENTAGE for each loss. So the "FACLON = NO" items in
Management Dash (1).xlsx mostly do have an ERP source.

Decided with the user (21 Nov 2026):
- **The ERP is the source of truth.** Zoho's PDF / sheet numbers are a reference for which KPIs to
  show, never for the figures (the plant: "Data you can ignore it"). So the ERP's own fields are used
  as they are, even where Zoho's numbers differ.
- **The production plan is NOT taken from the ERP** (PRODUCTION_TARGET is ignored for the plan): the
  plant types it on the dashboard, separately for Online and Offline — already built (`b55931f`).
- Rolling in Casting % = ROLLING_IN_TOTAL_PERCENTAGE (the only casting-related percentage field).

Built 21 Nov 2026: the ERP sync pulls ROLLING_IN_TOTAL_PERCENTAGE, ROLLING_IN_DELIVERY_PRCNT,
PLANT_EFFICIENCY, PRODUCTION_TARGET (`RMD_ROLLING_FIELDS`, `backend/src/integrations/erp/cache.ts`).
`/api/rmd/production` gives rollingInCastingPct, rollingInDeliveryPct, plantEfficiencyPct, targetMt per
period and rolling: the two rolling % are each entry's figure, over several entries averaged weighted by
INPUT_MT; efficiency = Σ Prime + SL ÷ Σ PRODUCTION_TARGET (one entry = the ERP's PLANT_EFFICIENCY).
RMD headline strip is now 12 cards, two rows of six; the three cards open one drill-down (per day / week /
month, bars, source and formula). Test: `frontend/src/tests/rmd-performance.e2e.spec.ts`.

## 5. Settings and alerts (replicating the CPP dashboard's system)

Guide: `SETTINGS_AND_ALERTS_REPLICATION.md` (from the CPP developer). Plan agreed with the user:

| Step | What | Status |
|---|---|---|
| 1 | Fix the shared IOsense login (audit S-01 / S-07) | **Deferred** by the user; needed before go-live |
| 2 | Settings screen: every limit editable, readings coloured by them | **Done** 19 Nov (`2d8c53a`) |
| 3 | Alerts page: limits crossed, data checks (not filled, typing slip, can't read) | **Done** 19 Nov (`119f13b`) |
| 4 | Alert settings (on/off, readings in a row, deadband, severity, messages from) | **Done** 19 Nov (`119f13b`); per-alert "repeat" dropped 21 Nov (the contact list's timings replace it) |
| 5 | Alert sender — its own deployment; memory of what was sent kept in IOsense | **Built 21 Nov, not committed, not deployed** (see below) |
| 6 | n8n webhook + recipients | Received 21 Nov: `SMS-ALERTS.md` (the Melt Shop's working system — escalation matrix of SMS / WhatsApp / email per level; payload with `smsTo` / `whatsappTo` / `emailTo`, subject, 7-line body) and the n8n URLs, path `msp/rmsalerts` (prod `/webhook/`, test `/webhook-test/`). Build to match that payload |
| 7–9 | Full tests, go-live one mill at a time (LSM / RMS first — fresh data), docs | Open |

**User's answers, 21 Nov:** the `rmsalerts` n8n workflow already exists (built like the SMS one); ONE
webhook for all four mills, each message names its **department** (HSM / RMD / LSM / RMS); **one contact
list per mill**; data checks are **never** sent.

**What was built 21 Nov (step 5 + the recipients part of 6):**
- Settings → new tab **Escalation matrix** (renamed from "Who is told" by the user, 21 Nov) (`frontend/src/components/settings/ContactSettings.tsx`): per mill, up to
  10 levels, each with "every N minutes" and SMS / WhatsApp / email (switch + comma list), and the switch
  **One message per crossing** (on by default = level 1 told once). Stored in the settings document under
  `alerts.<mill>.escalation`, saved whole through `POST /api/settings/:mill/alerts` (`escalation` in the
  body); checked by `backend/src/modules/alerts/escalation.ts` (phones normalised, a channel on with nobody refused).
- "Messages from" is critical or warning only; data checks never send (also enforced in the sender).
- The sender: `backend/src/modules/alerts/sender/` — `main.ts` (loop + health page), `decide.ts` (what is
  news), `message.ts` (SMS-ALERTS.md payload + `department`), `deliver.ts` (outbox, retries 1/2/4…30 min,
  gives up after 24 h), `webhook.ts` (X-Alert-Token, `/webhook-test/` rehearsal copy), `state.ts` (memory),
  `status.ts` (the Alerts page banner: running or not). It runs `millAlerts` itself (the same checker as the
  page) with the PAT — no dashboard login involved, so the S-01 shared-login problem doesn't silence it.
- Memory in IOsense, logbook insight: tag `rolling-mill-alerts/sender` (one row, updated in place, at least
  every 30 min) and `rolling-mill-alerts/sent` (one row per message sent = the alert history). Memory older
  than 6 h is not trusted (looks afresh quietly) so a long outage never floods old alerts.
- Run: `npm --prefix backend run alerts` (local) / `alerts:prod` (built, `dist/alert-sender.js`). Env in
  `backend/.env.example` (ALERT_*). **Run exactly one sender.**
- Tested: unit tests (`backend/test/unit/alert-sender.test.ts`, 18) + Playwright `alerts.e2e.spec.ts`; and a
  live run on real IOsense data with a local catcher instead of n8n and test memory tags: 5 real RMD oil-tank
  alerts sent once each (main + rehearsal, token attached), nothing repeated; after a restart it read its
  memory back (17 crossings) and sent nothing. Test rows deleted after.
- **Not done yet:** nothing posted to the real n8n URL; not committed; not deployed; no contacts entered;
  `ALERT_WEBHOOK_SECRET` must be agreed with whoever owns the n8n workflow.

Decisions: limits the plant didn't give are standard placeholders until the plant types its own (no
labels for this on screen any more: 23 Nov); everything lives in one IOsense document (tag
`rolling-mill-settings/settings`, newest row wins); data checks show on screen but send no message by
default. Code: `backend/src/config/limits.ts`, `backend/src/modules/settings`, `backend/src/modules/alerts`,
`frontend/src/components/settings`, `frontend/src/components/alerts`.

## 6. Known issues

- 44 Playwright tests fail (21 Nov) — old tests for UI that was since removed (audit T-01). Not rewritten yet; the RMD twin tests were brought up to date 21 Nov.
- The live electricity-meter (EMS) test fails: IOsense returns an empty meter list (since 19 Nov).
- `frontend/tools/mimic-render/render.cjs` has 4 lint errors (old helper script).
- **Logbook forms appear only after their first entry** (the user, 25 Nov 2026): a new form has no tag and no
  fields in the insight until someone submits an entry — there is nothing else to read its definition from. If a
  named form cannot be found, ask the user to submit a test entry, then take the field names from it (test entries
  are left out of the dashboard).
- GitHub token is stored in plain text in the git remote URL — the user should replace it.
- Branch `feature/hsm-condition-report` (local only, not on GitHub): an unmerged HSM monthly
  condition report (Excel download). The user said to leave it.

## 7. Session log

- **19 Nov 2026** — Settings screen; Alerts page and alert settings; one live save tested and reset
  for each; repo cleanup (Excel/zip/png files deleted for good, `reports/` and `docs/` removed).
- **21 Nov 2026** — Reviewed the RMD issue log against the code (section 4). Started this log. Added
  Rolling in Casting / Delivery / Plant Efficiency to RMD (ERP); line-2 mimic labels PR1 / PR2 / TB1 / TB2.
  Alerts paused until the RMD points are finished (the user). Next: back to alerts step 5.
  Committed `e8de662`. Then: a Full screen button, the last control at the right of the top bar
  (`frontend/src/components/shell/FullscreenButton.tsx`; Esc leaves it; hidden where unsupported).
  Themed scrollbars everywhere, dark and light (`--sb-thumb` tokens and one rule in `styles/theme.css`).
  Top bar: RMD Rolling (Both / Online / Offline) and the Asset Health drive group are dropdowns now, like
  Mill (one shared `components/shell/Picker.tsx`); the drive group sits in the row of controls (after
  Rolling, before Duration), not beside the title. On narrower screens the controls wrap under the title
  together, as one row. Test: `frontend/src/tests/topbar.e2e.spec.ts`.
  MSP Steel's logo in the sidebar (was an "MSP" text badge): the user's `frontend/public/msp-logo.png`
  (447 × 447, white background) cropped to its lettering as `msp-logo-wordmark.png`, on a white tile so
  the navy shows on the dark rail; smaller when the sidebar is collapsed.
  Later 21 Nov: the user gave `SMS-ALERTS.md` + the n8n `rmsalerts` URLs; built the alert sender and the
  Escalation matrix tab (section 5). Work on `main`, uncommitted (the HSM branch is untouched).
  Sender deployed by the user 21 Nov (`3318c69`), running and primed (17 standing alerts adopted quietly) but
  with **0 receivers**: `ALERT_WEBHOOK_URL` / `ALERT_WEBHOOK_SECRET` still to be set on its deployment.
  `a0c478f`: `alerts:prod` now builds first (the first deploy failed with MODULE_NOT_FOUND).
- **22 Nov 2026** — Live end-to-end test passed on RMD: n8n's Webhook node was GET and the live link 404'd
  (21 Nov's 14 messages were given up after 24 h); fixed by the user (POST, active). Oil-tank min 35 → 45 at
  18:02 UTC: 5 raised alerts delivered at 18:04, then L1 + L2 reminders every minute, all accepted
  (RMD: one message per crossing OFF, every 1 min — the user accepts the volume). Open: RMD phone number has
  no +91; HSM / LSM / RMS have no contacts; ALERT_WEBHOOK_SECRET not confirmed; the Alerts page should say per
  row whether a message was sent.
- **23 Nov 2026** — HSM shift setup checklist: the user asked for the shift's own start and end time.
  Two time boxes after Shift (`Shift start time`, `Shift end time`, HH:MM 24 h), filled with HSM's usual
  Day 08:00–20:00 / Night 20:00–08:00 until typed; the backend checks them (`checklist.store.ts`). The
  logbook form Shift Setup Checklist itself still needs these two fields added (spec for the logbook builder).
  The old checklist browser test was pointed at the panel-header buttons (moved 31 Oct). Committed 23 Nov.
- **23 Nov 2026** — Settings → Limits: the "Where it comes from" column (Plant / placeholder, basis) is gone;
  the dashboard is in UAT and those labels were not wanted. What is left is who changed a limit and when
  ("Set by … · date", Reset), shown under the limit's name only when it was changed. The table is just
  Limit / Min / Max. Committed 23 Nov.
- **23 Nov 2026** — Management Dash All.xlsx, LSM sheet, the 8 "Online" KPIs (read-only ERP query). The
  LSM log sheet (FA-LP-P) already holds 7 of them: PLANT_AVAILABILITY, PLANT_PERFORMANCE, PLANT_EFFICIENCY,
  ROLLING_PERCENTAGE_CASTING, ROLLING_PERCENTAGE_DELIVERY, YIELD_PERCENTAGE (prime = PRODUTION_MT ÷ INPUT_MT,
  same as our Mass yield), TOTAL_PROD_YEILD (prime + short length). No mill breakdown-hours field (only
  SMS_BREAKDOWN_HOURS, DELAY_HRS). The sheet's filter "P11P" is RMS's mark (division RS, L5P); every LSM
  entry is P6P (LS, L7P), so LSM has no Online / Offline split in the ERP.
  **Built (user: show them as plain LSM figures; rename Mass yield → Prime yield + add Yield with non-prime):**
  synced fields LSM_KPI_FIELDS (`cache.ts`); `lsm/production.service.ts` — one entry = the ERP's figure; several =
  weighted (availability & efficiency by run + delay h, performance by run h, rolling by billet input), so
  efficiency over a period still = availability × performance. LSM Visualization: a 6-card top row (Production,
  Prime yield, Yield with non-prime, Power, Specific energy, Finished stock) and a "Mill performance" row of five,
  one drawer (`view="performance"`). Checked 1–8 Oct by hand against the ERP rows. ERP rolling in delivery is 0 on
  13 Sep, 4 Oct and 14 Oct (-0001) though the mill ran — shown as the ERP has it (told the user). The old test
  "LSM / RMS visualization … every figure NA" in rolling-mill.spec.ts was already failing (RMS too); not fixed.
  Committed 23 Nov.
  Layout (same day): the user rejected the second row of five big cards. The five are now one slim band
  (`.rm-perf`, visualization.css) under the six headline cards: a title and five small clickable figures.
  LSM Breakdown (h) = Σ DELAY_HRS (the user, 23 Nov 2026); drawer column "Breakdown (h)".
  Then (same day) the band was dropped: LSM's twelve figures are one grid of six per row, as RMD's
  (`rm-strip--six`) — row 1 the headline figures, row 2 availability, performance, efficiency, rolling in
  casting / delivery, breakdown.
- **23 Nov 2026** — HSM.xlsx, "CRITICAL PARAMETER → VISUALIZATION" (7 rows), read-only ERP check. All on the
  HSM log sheet (MP/S1/PRLOG/L6P), split by head TRAN_COLUMN_NAME1 ST001 Online / ST002 Offline:
  TOTAL_CAST_QTY, PRODUCTION_MT, DELIVERY_QTY, PRIME_MT, ROLLING_PERCENTAGE_DELIVERY (= INPUT_MT ÷ DELIVERY_QTY),
  ROLLING_PERCENTAGE_CASTING (= INPUT_MT ÷ TOTAL_CAST_QTY), cold power = ST002 POWER_CONSUMPTION_IN_KWH (and
  _KWH_MT = kWh ÷ PRODUCTION_MT). Our HSM sync has no mode and none of cast / delivery / rolling % / power yet.
  Recent ST002 entries are all 1.25 MT in, 1.21 MT out, ~770 kWh (≈630 kWh/MT) — told the user.
  **Built (same day).** User's rules: the two rolling % are ONLINE only (Offline's 100 % is filler, never counted);
  the five existing HSM cards never change with the switch; Online = five + Online set, Offline = five + Offline
  set, Both = five + both; cold power as kWh and kWh/MT. Layout was left to me (see memory decide-ui-yourself):
  Both adds Online + Offline (12 cards, six per row); Online / Offline have 11, so Production spans two columns.
  Backend: LOG_FIELDS + TOTAL_CAST_QTY / DELIVERY_QTY / POWER_CONSUMPTION_IN_KWH, row `mode` (HSM_MODE_CODES),
  `hsm/rolling.service.ts`, GET /api/hsm/rolling?mode=. Rolling % = Σ INPUT ÷ Σ CAST (÷ Σ DELIVERY) over Online.
  Frontend: HsmRollingCards + HsmRollingDrawer, KpiStrip (six per row), the Rolling picker on HSM Visualization
  (shares `rmdMode`). Tests: hsm-rolling.test.ts (4), hsm-rolling.e2e.spec.ts (1–18 Nov, checked by hand).
  Old test "root redirects to HSM Visualization…" (rolling-mill.spec.ts): card list brought up to date, but it
  still fails further down on the mill mimic's zone buttons — stale from before today, not fixed. Committed 23 Nov.
- **23 Nov 2026 — end of day, all of the above committed and pushed to main.** Also in the commit: the plant's
  sheets (HSM.xlsx, Management Dash All.xlsx), the updated HSM Checklists Form Spec.xlsx and the sample screens
  (HSM Shift Timing - Sample Screens.html). Open:
  - LSM: rolling in delivery is 0 in the ERP on 13 Sep, 4 Oct, 14 Oct (-0001) though the mill ran — ask the plant.
  - HSM: recent Offline (ST002) entries identical every day (1.25 MT, ~770 kWh) — ask the plant before trusting cold power.
  - HSM ERP log sheet has no entries after 18 Nov.
  - LSM sheet: pump house form and bearing temperature & lubrication form not compared yet.
  - Old browser tests still failing from before today (rolling-mill.spec.ts: HSM home screen mill-mimic zones, HSM
    asset health, RMD visualization; ~12 LSM / RMS tests in wiring.e2e.spec.ts that expect removed panels).
  - Shift setup checklist: the logbook form itself still needs the two time fields (spec xlsx given to the user).

- **24 Nov 2026** — **Production by shift → "Production vs plan", whole day only, all four mills** (the user):
  a compliance KPI — the plant day's output against the day's target, compliance %, plan chip, Edit plan,
  running rate and plan gap. No Day / Night breakdown, no By shift / Whole day toggle, no flip card; the
  drill-downs show only the whole-day table. User's answers: the plant still types **Day + Night** targets in
  Edit plan (the panel shows their total); running rate and plan gap stay.
  **Backup of the shift-wise version: `archive/shift-breakdown/`** — ShiftBars.tsx, ShiftProduction.tsx (HSM),
  RmdShiftProduction.tsx (RMD / LSM / RMS), ShiftPlanDrawer.tsx, RmdPlanDrawer.tsx and the two test files as they
  were at commit `f1222fd`, with a README on how to restore (`git checkout f1222fd -- <files>`). Not built from
  there. Left live so a restore needs nothing else: the backend's per-shift figures (/api/hsm/plan `actualByShift`,
  shift-split.ts; /api/{rmd,lsm,rms}/plan `totals.shifts`) and the flip-card CSS (`.rm-flip*`).
  Tests: wiring.e2e.spec.ts (HSM / LSM / RMS production vs plan, running rate) and rolling-mill.spec.ts rewritten
  for whole day; the RMS test now uses the plan as saved (435.46 MT a day → 5,225.5 MT for 1–12 Oct).
  Still failing from before (not this change): rolling-mill.spec.ts "root redirects…" (mill mimic zones), "RMD
  visualization…" (card list); wiring "RMD: running rate opens its drill-down" (table header); LSM / RMS
  condition analytics. Committed 24 Nov.
- **24 Nov 2026** — Production vs plan redesigned (the user rejected the first cut: one thin bar in a tall empty
  box, compliance the smallest figure, a pointless "Whole day" label, two plan numbers unexplained, figures in
  four corners). Now built around compliance: the big headline % beside one thick bar with the target marked;
  under it a **daily compliance strip** (one column per day against a 100 % line; a one-day period shows the 7
  days up to it, the day outlined — `usePlanTrend.ts`); at the foot four equal cells: Actual, Target, Plan gap,
  Running rate. A line explains when the target (days with production entered) differs from the period's plan
  chip. No plan: compliance NA, empty track, "fill it in with Edit plan", no strip. Styles `.rm-pvp*`
  (visualization.css). Same tests pass; the 3 old failures unchanged. Committed 24 Nov.
  Note reworded in plain words (the user didn't follow "Target is for the days with production entered"):
  "23 Nov not entered in ERP yet — compared up to 22 Nov" (several: "21 Nov – 23 Nov …"; gaps in the middle:
  "N days not entered in ERP yet — compared over the days entered"). No "no plan" note while loading.
- **24 Nov 2026** — HSM Visualization, Rolling switch: **Online or Offline shows only that rolling's row of six**
  (Online: Production, Cast qty, Delivery, Prime qty, Rolling w.r.t. casting / delivery; Offline: Production, Cast
  qty, Delivery, Prime qty, Cold power, Cold power per tonne). The five headline cards (Production, Mass yield,
  Power, Specific energy, Finished stock) show only under Both. Panels below unchanged (the user). `KpiStrip.tsx`;
  the double-width first card (`.rm-strip--lead-wide`) is gone. hsm-rolling.e2e.spec.ts updated, passes.
  Committed 24 Nov.
- **24 Nov 2026** — **Numbers: up to 2 decimals everywhere, only as many as needed** (the user): 8,511.43, 92.3, 100,
  Plan 9,638.64 MT — nothing rounded to a whole number any more (plan chip, target, kWh included, the user).
  One rule in `lib/num.ts` (`decimals()`, `num()`, `fixed()`; `dp` above 2 still allowed — chemistry 0.075) and
  DrillChart `fmtNum`; the hand-rolled formatters (production card, sparkline, twin readings, CA costing, tank
  litres, HSM rolling cards) use it. Backend already rounds to 2 or finer. Old browser tests that expected the
  1-decimal text: some numbers updated in hsm-rolling / production / rolling-mill / wiring specs, not re-run.
  **All 58 failing browser tests are recorded in `frontend/src/tests/KNOWN_FAILURES.md`** (reason, expected vs
  shown) instead of being fixed now (the user). When something breaks: a failure not on that list is new.
  Fix a screen's listed tests when that screen is next worked on, and delete their rows.
- **24 Nov 2026** — RMD 22 Nov Online / Offline checked against the ERP: L4P26N22-0002 RO001 Online 316.85,
  -0001 RO002 Offline 140.39 — the dashboard matches the ERP; nothing swapped here (the user's other source
  may differ; the entries were last edited in the ERP on 23 Nov). User said ignore.
- **24 Nov 2026** — **RMD prime yield** (the user): FINISH_PRODUCT_PRIME_MT ÷ INPUT_MT × 100 (`primeYieldPct`,
  rmd/production.service.ts), follows the Rolling switch. Shown in the Mass yield card as a pair, Prime + SL |
  Prime, so the strip keeps two rows of six; the yield drill-down ("Yield · ERP log sheet") has both, per day.
  22 Nov: 451.08 ÷ 472.69 = 95.43 %. Committed 24 Nov.
- **24 Nov 2026** — **RMD Coal consumption** (the user): kg per MT of Prime + SL, **Offline tab only** (hidden under
  Both and Online). ERP: COAL_CONSUMPTION_KGMT and TOTAL_COAL_CONSUMPTION, filled on Offline (RO002) entries only
  (0 on Online); KGMT = TOTAL × 1000 ÷ PRODUCT_PRIME_SLENGTH_MT on all 58 Offline entries checked (Sep–Nov).
  Over several days: Σ coal ÷ Σ Prime + SL of the Offline entries (`coal()` in rmd/production.service.ts; an entry
  without TOTAL uses KGMT × Prime + SL). 21–22 Nov: 18.5 + 13.2 MT ÷ 338.02 = 93.78 kg/MT. Card after Specific
  energy, drill-down "Coal consumption · ERP log sheet". Under Offline the two Mill MPS cards share one (Mill 1 |
  Mill 2) so the strip stays two rows of six. Test rmd-coal.test.ts (4). Committed 24 Nov.
- **24 Nov 2026** — **HSM Production card: Influx = production in the working hours** from the Shift Setup Checklist
  (the user). Each entry's Shift start → end time is a window of its plant date (a time before 08:00 is the next
  calendar day; an end at or before the start is the next day). Day + Night entries: both windows added, the gap
  left out. A day with no checklist times: NA (not the full day). Counter ticks less noise, summed inside the
  windows (`hsm/working-hours.ts`; `PRODUCTION_WORKING_SPEC` — only the /api/hsm/production route reads the
  checklist; power, plan and running rate still use the full plant day). Card: ERP | Influx (working hours), the
  delta only when every day has both; "no shift times in the checklist" / "shift times on N of M days". Drill-down:
  Influx · working hours column and each day's hours ("Night 21:00–08:00"). Only 1 Nov has times so far: 189.71
  of the day's 193.04 MT. Tests working-hours.test.ts (6). Committed 24 Nov.
- **24 Nov 2026** — **LSM finished stock: paver blocks removed** (the user). "Other" held one item, PAVER BLOCK
  (9" × 5" × 4"), filed under division LS and held in pieces: 7,000 read as 7,000 MT, doubling LSM's stock
  (14,254.76 → 7,254.76 MT). Rule in `lsm/stock.service.ts` (LSM and RMS): an item whose name gives no section and
  nothing saying steel (MS, steel, angle, channel, beam, joist, round, flat, bar, TMT) is not finished stock; a steel
  item with no readable size still goes to Other. RMS, RMD and HSM checked: no such items. Test in lsm-stock.test.ts.
  The user asked that data oddities like this be caught while developing (memory: sanity-check-data). Committed 24 Nov.
- **25 Nov 2026** — **Production vs plan strip broke on long periods** (the user, angry: RMD Current Year drew 329
  day-bars at ~5 px each, ran out of the panel over Finished stock and made the whole page scroll sideways; never
  tested beyond 23 days). Fixed in `ShiftBars.tsx` (`stripBars`): by day up to 31 days, by week up to 183, by month
  beyond (never more than ~31 bars; a bar = Σ output ÷ Σ plan over its days with both); starts at the first bar with
  a plan (no empty stubs); title Daily / Weekly / Monthly compliance; CSS: bars share the width, min-width 0, the
  strip is clipped to the panel. The note now says what is compared whenever it is not the whole period:
  "Plan starts 1 Apr · 23 Nov – 24 Nov not entered in ERP yet — compared 1 Apr to 22 Nov", "Plan ends 31 Oct …",
  "Plan covers 1 Oct – 31 Oct …" (HSM: "has no counter data yet"). Checked on all four mills × 1 day, 8 days,
  month, quarter, year × 1920 and 1366 wide: no page overflow, strip inside the panel. Committed 25 Nov.

- **25 Nov 2026** — **LSM Breakdown: its own drill-down** (the user: no combined chart — "make separate for all",
  Breakdown first, then the others). The Breakdown card opens "Breakdown · ERP log sheet": a column chart of
  DELAY_HRS per day / week / month, stats Breakdown and Running hours, table Period | Breakdown (h) | Running (h)
  (`LsmProductionDrawer.tsx` view `breakdown`). The other five still share "Mill performance" — next: one each.
  Checked day / quarter / year at 1920 and 1366 (no overflow). The LSM KPI test's numbers moved to 2 decimals
  and it passes (removed from KNOWN_FAILURES.md). Committed 25 Nov.
- **25 Nov 2026** — **LSM: every performance KPI has its own drill-down** (the user). Availability, Performance,
  Efficiency, Rolling in casting and Rolling in delivery each open "<KPI> · ERP log sheet": one line, a 100 %
  reference, and in the table the figures it is worked out from (availability: running and breakdown hours;
  performance: running hours; efficiency: availability and performance; rolling: billet input), with its own source
  and formula (`LsmProductionDrawer.tsx`, views = the KPI keys; the shared "Mill performance" view is gone).
  Checked all six × day / quarter / year × 1920 / 1366: one series each, no overflow. LSM KPI test updated, passes.
  Committed 25 Nov.

- **25 Nov 2026** — **HSM operating figures from the ERP log sheet** (performance.xlsx "ISSUE LOG", the user). Defective =
  ROLLING_DEFECT_MT (the user), end cut ENDCUT_MT, strip finish end cut / reject REJECT_MT, miss-roll MISSROLL_MT,
  yield = production ÷ billet input (the ERP's YIELD_PERCENTAGE is a fraction on 210 of 275 entries, a % on the
  rest — not used), CCM bypass CCM_BY_PASSMT, HSM bypass HSM_BYPASS_MT (cast = input + the bypasses on all 275),
  breakdown DELAY_HRS (as LSM; SMS_BREAKDOWN_HOURS filled once). Dropped by the user: Strip Mill Power kWh and
  HSM Power kWh/MT. /api/hsm/logsheet takes `mode`; Material & operating balance follows the Rolling switch
  (stores check only under Both); under it four buttons — Defective, CCM bypass, HSM bypass, Breakdown — each its
  own drill-down (`LogMetricDrawer.tsx`). API checked against the ERP rows (Online Jun–Nov: defective 187.42,
  end cut 439.14, reject 74.08, miss-roll 115.96, CCM 1,081.45, HSM 1,899.16 MT, breakdown 74.73 h; Offline:
  bypasses and breakdown always 0). Screen check blocked: Influx (10.135.80.145) jammed again — not accepting
  connections, so the browser's connections to the backend sat waiting and nothing loaded. Committed 25 Nov. Screen check done after the Influx guard (below): 1 day / year × Online / Offline / Both × 1920 / 1366,
  no overflow, drill-downs open; fixed "NAMT" → NA, and billet / coil counts kept whole ("60,619.6 coils").
- **25 Nov 2026** — **Influx guard** (the user; Influx jammed twice in a day). Root cause on our side: every query
  built a new Influx client, so connections were never reused (hundreds per backend); identical queries ran once per
  screen; nothing capped how many ran; each waited 2–3 min while Influx was down, and the browser's few connections
  to the backend sat waiting on them, so even ERP figures stopped loading. Fixed in `integrations/influx.ts` (every
  Influx query goes through `collect`): one client and one keep-alive pool per server (≤ 6 sockets); ≤ 4 queries at
  a time per server, the rest queue and give up after 20 s; identical queries share one answer, in flight and for
  30 s; after 3 failures in a row the server is left alone for 30 s (queries fail at once — each screen shows its
  "historian unreachable" message — then one query tries again); no query waits more than 45 s. RMD mill speed: the
  latest reading from the period's last day only (was a scan of the whole period). Tests influx-guard.test.ts (3).
  Live: our backend held a steady 4 Influx connections while all four mills loaded on Current Year (was 109 in two
  minutes before); everything loaded. Not done: cancelling a query when the viewer leaves; pre-summarised data for
  long periods (the Influx owner); server-side query limits (the Influx owner — other apps on this server hold
  hundreds of connections too). Committed 25 Nov.

- **25 Nov 2026** — **HSM corrections** (the user, furious): (1) CCM bypass and HSM bypass were shown under Offline —
  the sheet marks them ONLINE: now only under Online and Both. (2) Breakdown was inside the panel while LSM has it as
  a card: now **its own card** in HSM's strip in every mode, own drill-down (LogMetricDrawer), out of the panel.
  To keep rows full, cold power's two cards are one (kWh | kWh/MT): Both 12 cards (6 + 6), Online 7 in one row
  (`rm-strip--seven`, figure scales with the screen so value + unit stay inside), Offline 6. Panel's operating
  figures are one compact line like Billets (Defective · CCM bypass · HSM bypass; Offline: Defective only).
  Plan-panel foot figures scale on narrow screens. Checked 1 day / year × 3 modes × 1920 / 1366: full rows, no
  figure outside its card, no overflow. hsm-rolling test updated, passes. A stray `}` in visualization.css gave a
  500 for a minute during this — fixed. Rule saved: memory kpi-consistency-ui. Committed and pushed 25 Nov.
- **25 Nov 2026** — **Shift Setup Checklist, end-to-end check** (the user): three test entries saved through the
  dashboard (2 Feb Day 07:15–15:45; 10 Nov Day 09:30–14:00 and Night 23:30–05:45, in-charge "TEST ENTRY - delete"),
  read back from the IOsense logbook with both shift times as typed. Working-hours Influx for 10 Nov: the dashboard
  showed both windows and 61.94 MT on the Production card; an independent Influx sum of Total_Production_Ton
  increases over 09:30–14:00 (0) and 23:30–05:45 across midnight (61.94) matched exactly. The three test entries
  were then deleted by ID; the logbook is back to its 4 real entries (1 Nov Night, 7 Nov Night, 18 Nov Day, 24 Nov
  Day) and 10 Nov is NA again. No code change.
- **25 Nov 2026** — **RMD Asset Health opens on drive group "All"** (the user; was Route). `RmdAssetHealth.tsx`.
  Checked day / month / year × 1920 / 1366: six cards, no overflow. Its browser test updated for the default, run hours
  87.75 h and the limits wording; still fails further on (an old drive-group button row) — kept in KNOWN_FAILURES.md.
- **25 Nov 2026** — **Settings → Alerts dropdowns showed a value twice** ("On, On, Off", "Warning, Critical, Warning"):
  the "follow the default" entry was labelled with the default's value. Now each value once; the default's value
  stands for "follow the default" and shows in grey while followed (like the grey standard values in the boxes),
  "Standard setting: …" on hover (`AlertSettings.tsx`, settings.css). "(default)" as text was tried and dropped — it
  was cut off in the narrow boxes. All 198 dropdowns on every screen, settings tab, Edit plan and checklist of all four
  mills scanned: no repeated entries. Not committed.
- **25 Nov 2026** — **LSM: the section rolled each day** (the user). The ERP's production receipts (PROD_TRAN, DIV 'LS',
  finished items 'F…', not cancelled) name the section of every item; Σ of the non-defective items = the log sheet's
  PRODUTION_MT on 229 of 234 days (Apr–Nov). Synced as `receipts` in erp-lsm-production.json; `sections` per period
  (by section, named as Finished stock by size via `sectionLabelOf`, largest first, defective left out). LSM
  Production drill-down: column "Section rolled" — one section: its name; several: each with its MT; more than 3
  (a week, a month): the 3 largest and "+N more", all on hover. Production stays exactly as the ERP has it (the user:
  "follow ERP as it is" — the 5 mismatching days are left as they are: 27 Apr, 16 May, 14 Oct saved twice; 8 Jun,
  21 Jun two different entries — for the plant to correct). Checked 1 day / 10 days / month / year × 1366 / 1920:
  nothing scrolls sideways. Test in lsm-production.test.ts. Not committed.
- **25 Nov 2026** — **HSM, RMD and RMS: the size / section rolled** (the user, after LSM). Same ERP source (PROD_TRAN
  finished receipts, `pullReceipts` in sync.ts); each receipt's voucher is the REF_VRNO of one log-sheet entry, which
  gives its rolling (HSM ST001 / ST002, RMD RO001 / RO002), so HSM and RMD follow the Rolling switch. Checked against
  the log sheet: HSM receipts = PRODUCTION_MT on every entry (166 Online, 109 Offline); RMD receipts (miss roll left
  out) = Prime on 226 of 281 entries — never Prime + SL, so RMD shows "Size rolled (of Prime)"; RMS = PRODUCTION_MT on
  231 of 233 days. Names as each mill's Finished stock by size (`stripLabelOf`, `barLabelOf`, sections). Shared cell
  `drill/SectionsCell.tsx`, shared sum `shared/sections.ts`. Where: HSM Both — Production card drill-down, column
  "Size rolled"; HSM Online / Offline — own table "Size rolled by period" (the main table is already wide); RMD —
  Production drill-down column; RMS — own table "Section rolled by period". Checked 1 day → year × 1366 / 1920: RMS and
  the new HSM table don't scroll sideways; HSM Online main table unchanged (its old 168 px). Unit test
  sections-rolled.test.ts; 247 backend tests pass. The LSM and RMS production browser tests had old 1-decimal figures —
  updated (RMS also loses the removed Order allocation line, gains a section check); both pass, taken off
  KNOWN_FAILURES.md. Not committed.
- **25 Nov 2026** — **LSM: CCM bypass and LSM bypass** (the user: "same as HSM"). ERP log sheet FA-LP-P fields
  `CCM_BY_PASS_MT`, `LSM_BY_PASS_MT` (already synced, not shown until now); filled on every entry since Apr; the ERP's
  own bypass % is of INPUT_MT on all 240 entries; TOTAL_CAST_QTY = INPUT_MT + CCM + LSM + END_CRACK_BY_PASS_CCM_MT
  bypass on every entry (end-crack left out, as on HSM). **Defective left out** (the user): LSM's log sheet has no
  defective field — every ERP form searched; only HSM (S1) and RMS (RS) have one. (Defective items received into
  stores exist in PROD_TRAN, ~0.5–0.9 % of rolled — offered, not wanted.) Shown as HSM's: a line under the Material
  balance (CCM bypass · LSM bypass), each opening its own drill-down (column chart, bypass beside billet input,
  source). No Online/Offline split on LSM, so always shown. Checked day / month / year × 1366 / 1920: matches the ERP
  (21 Nov 7.44 / 20.76; 1–23 Nov 199.18 / 321.24), no overflow, no console errors. LSM browser test extended
  (1–8 Oct 56.16 / 50.23), passes. Not committed.
- **26 Nov 2026** — **Foot of the Material & operating balance redone, all four mills** (the user: the two thin
  left-hugging lines — Billets, then the bypasses — were bad UI). Now one strip of equal tiles across the panel,
  label over figure like the KPI cards, hairline between tiles, each a button with a chevron to its drill-down:
  HSM Billets in · Coils out · Defective · CCM bypass · HSM bypass (Offline: no bypasses), LSM Billets in · CCM
  bypass · LSM bypass, RMD / RMS Billets in (a lone tile keeps a tile's width). Billets tiles open the balance
  drill-down. Shared `production/BalanceStats.tsx`; old `.rm-mb-pieces`, `.rmd-mb-pieces`, `.rm-mb-ops` styles
  removed. Checked 1 day / year × 4 mills × 1366 / 1920: no overflow, no console errors. Tests pointed at the new
  strip: hsm-rolling, LSM and RMS production pass; three others touching it fail earlier on old known failures
  (KNOWN_FAILURES.md). Not committed.
- **25 Nov 2026** — **ERP auto-sync switched on, every 15 min** (the user: RMS 24 Nov was in the ERP but not on the
  dashboard — nothing synced automatically; `ERP_SYNC_INTERVAL_MINUTES` was unset, default 0 = off, and no cron job
  existed for this project). Interval chosen for the mill supervisors: log sheets are filled ~2× a day per mill, so
  a shift entry shows within 15 min; a sync is ~22 s, read-only. Set `ERP_SYNC_INTERVAL_MINUTES=15` in
  `backend/.env` (machine-local, not in git — **set it again on any other server**). Uses the existing in-service
  scheduler (`backend/src/jobs/scheduler.ts`: child process, no overlap, 10-min kill, sync at boot then every
  interval); caches are swapped in whole and re-read by mtime, so no restart and no half-written data; a failed
  sync (ERP / VPN down) keeps the last good data. Tested at a 1-min interval (the user): syncs at 17:50:37, 17:51:37,
  17:52:37 IST, all ok (~21–22 s each); then set back to 15 and restarted — boot sync ok.
- **25 Nov 2026** — **Sync ERP button + each mill's last ERP fetch, top bar of every screen** (the user: fetch the
  ERP on demand, and show when it was last fetched). Asked first: anyone signed in may press it; one press syncs
  **all four mills**; **ERP PM split one file per mill** (`erp-pm-<mill>.json`) so a mill's data sits in its own
  files, ready for per-mill access later. Backend: `jobs/erp-sync-runner.ts` — the one run, shared by the schedule
  and the button (never two at once; a press while one runs joins it; a press within 60 s of the last run is
  refused 429 so the ERP cannot be hammered; the schedule ignores that rest); `GET /api/erp/sync` (running?, last
  attempt, each mill's last fetch = the OLDEST of its own files, so a part that failed shows the mill older, auto
  interval) and `POST /api/erp/sync` (202; 503 when the ERP is not configured). PM: `readErpPm(env, mill)` reads
  the mill's file, falling back to the old one-file `erp-pm.json` until the first per-mill sync (live, right
  after deploy). Checked the split against the old file: equipment, due dates, breakdowns, work orders equal for
  all four mills, no rows of another mill; the old file moved to the scratchpad backup. Frontend: `ErpSyncButton`
  (before Settings) — "Sync ERP" over this mill's time (`18:17 · 25 Nov`, IST), spinner + "Syncing…" while it
  runs, "Failed · <time>" in amber when the last run failed after this mill's fetch, a short refusal ("Wait a
  minute") with the reason in the tooltip; when any mill's fetch time moves (button, schedule or someone else),
  every open screen reloads (`reloadAllData`). Pinned to Reset's height so the row's centres stay level. Checked:
  4 mills + Alerts × 1366 / 1920, both themes — one row (RMD Asset Health, the busiest bar, included), no page
  scroll; a real press: Syncing… → 18:16 → 18:17, production reloaded, no console errors. Tests: unit
  erp-sync-state.test.ts (4), route tests (sign-in needed, state shape), topbar.e2e "Sync ERP" (mocked: failed run,
  refused press, one row); 288 backend unit tests pass, topbar e2e 3/3. A stray `backend/[object Object].tmp`
  (the old dev server ran a sync mid-edit) moved to the backup. Not committed.
- **25 Nov 2026** — **HSM Asset Health: "Bearing temp" renamed "Motor temp"** (the user) — the readings are the DC
  motors' own DE / NDE temperatures (Mill Load Log Sheet). HSM only: KPI card, drill-down stat "Hottest motor" and
  formula, Condition trends title "Motor temp · °C" and its empty texts, panel sub "Every machine and every motor",
  and the Settings / alert limit label "DC motor temperature (DE / NDE)" (limit id `motor-bearing-temp` kept, so
  saved limits and alert history carry over). `BearingTrendAll` takes `what="Motor"`; RMD, LSM, RMS keep Bearing
  temp (their readings are bearings). Checked 1366 / 1920, card, drill-down, RMD unchanged, no console errors;
  288 backend unit tests pass; rolling-mill.spec HSM asset test updated (still stops earlier on its known heading
  failure, KNOWN_FAILURES.md). Not committed.
- **25 Nov 2026** — **HSM Asset Health: Bearing temp and Oil temp cards** (the user) from the new logbook form
  **HSM → HSM Mechanical → Bearing Temperature Details** (`hsm-mechanical/bearing-temperature-details`; found only
  after the user filed a test entry — see Known issues). One entry = one round of the whole mill: reduction-cum-pinion
  gearbox bearings D / ND side of RM 1–5, VE 1 N-OS / OS, FM 1–6; lubrication tanks 1–4 (tank 1 R1 & R2, 2 R3–R5,
  3 F1–F3, 4 F4–F6, from the plant's sheet); section rolling. Agreed with the user: tanks 1–2 roughing, 3–4
  finishing; VE 1 = vertical edger, roughing; limits and alerts like the other mills. Cards (6 now, one row):
  Vibration · **Bearing temp** · Motor temp · Motor current · **Oil temp** · Run hours — the hottest bearing side /
  tank at each one's latest reading in the period for the drive group, with where and when; last-entry fallback;
  each opens a drill-down (table per stand / tank with reading time and section, LimitsNote, source, formula; oil
  also a trend). Condition trends gains a Bearing temp chart. Limits `gearbox-bearing-temp` and `oil-temp`, max 65 °C
  (`plant`: the form prints T < 65 °C), editable in Settings; alert readings + a "not filled" check (2 days) for the
  form. The form's own averages are not used. Backend `modules/hsm/bearing-temp.service.ts`, `GET /api/hsm/bearing-temp`;
  frontend `asset/HsmGearTemps.tsx`. The form holds only the test entry (left out), so both cards read "No entries
  recorded yet" until the plant files a real one — read live from the logbook, it shows within a minute, no sync.
  Checked: 1366 / 1920 × Today / Yesterday / Current Month / Current Year, one row, no page scroll; filled state
  tested with readings in the form's shape (test only, never on the dashboard): Finishing 68 °C FM 6 · D side amber,
  Roughing 52 °C green, All, both drill-downs. Tests: unit hsm-bearing-temp.test.ts (4), 292 backend unit pass;
  new hsm-gear-temps.e2e.spec.ts (2) pass; rolling-mill HSM asset test updated to six cards (still stops on its known
  heading failure). Two unrelated failures added to KNOWN_FAILURES.md (RMD settings: the live bearing minimum was
  cleared; escalation test predates the one-value dropdowns). Not committed.
- **25 Nov 2026** — **HSM Visualization: Mill power and Hot billet (heater)** (the user) from the new logbook form
  **HSM → Electrical HSM → Billet Heater Performance & Mill Power** (`electrical-hsm/billet-heater-performance-mill-power`,
  found after the user's test entry). One entry a day: hot billet / cold billet / mill power, each MT, kWh, kWh/MT.
  Agreed: on Visualization, under **Both** only, beside Specific energy (kept), no limits or alerts. "HOT BILLET PRD.
  (Running with Heater) (MT)" is named **Hot billet (heater)** on the card (the full name in its drill-down).
  Mill power = Σ mill-power kWh ÷ Σ mill-power MT over the period (one day = the form's own kWh/MT; without kWh and
  MT, the mean of the form's kWh/MT); Hot billet = Σ hot-billet MT. Both now 14 cards, two rows of seven: Production ·
  Mass yield · Power · Specific energy · Mill power · Hot billet (heater) · Finished stock / the seven rolling cards;
  Online (7) and Offline (6) unchanged. Drill-downs per day / week / month: chart, table (mill: kWh/MT, kWh, MT;
  hot: hot and cold billet MT and kWh/MT), source, formula. Backend `modules/hsm/heater-power.service.ts`,
  `GET /api/hsm/heater-power?from&to&grain`; frontend `production/HsmHeaterPowerCards.tsx`. Only the test entry so
  far (left out): both cards read "No entries recorded yet" until a real day is filed (read live). Checked 1366 /
  1920 × Today / Yesterday / Current Month / Current Year: two rows, nothing spills, no page scroll, no console
  errors; filled state tested with figures in the form's shape (test only): 53 000 kWh ÷ 500 MT = 106 kWh/MT,
  400 MT. Caught and fixed a duplicate "Mill power" stat in the drill-down (now Mill energy, kWh). Tests: unit
  hsm-heater-power.test.ts (3), 295 backend unit pass; new hsm-heater-power.e2e.spec.ts (2) pass; hsm-rolling test
  updated and passes (off KNOWN_FAILURES.md). Not committed.
- **25 Nov 2026** — **RMD Plant efficiency switched to the ERP's own figure** (the user, from the plant's sheet:
  ATTR_TRAN_DATA_HEAD, TRAN_COLUMN_NAME1 RO001 Online / RO002 Offline, ATTR value PLANT_EFFICIENCY — the same
  source and filter we already read). Checked all 621 RMD entries (30 Nov 2025 – 24 Nov 2026): the ERP's
  PLANT_EFFICIENCY = PLANT_PERFORMANCE × PLANT_AVAILABILITY ÷ 100 on 620; performance = production ÷ target. We
  had computed Σ production ÷ Σ target — right only with no breakdown (availability 100 %), so 69 Online entries
  read high (19 Nov Online: ERP 123.28 %, ours 141.51 %). Now each entry's PLANT_EFFICIENCY, over a period weighted
  by PRODUCTION_TARGET (one entry = the ERP's figure). 1–24 Nov: Online 142.47 → 141.27, Offline 107.21 (same),
  Both 128.07 → 127.36. (LSM already used the ERP's figure, weighted by running + delay hours.) Drill-down formula
  and source updated; unit test for the breakdown case; rmd-performance e2e pins 19 Nov Online = 123.28 %; 296
  backend unit pass. **ERP data for the plant to check:** 40 entries above 180 % (to 456 %), mostly Offline with
  a target far below production (Sep Offline target 32 MT vs 72–146 MT made); 2 Aug Offline L4P26802-0002 has
  efficiency 0 and no availability. Shown as the ERP has them. Not committed.
- **25 Nov 2026** — **RMD Offline: Rolling in casting removed** (the user). Online and Both keep it; Rolling in
  delivery and Plant efficiency stay under Offline. Its slot goes back to Mill MPS: Offline shows Mill 1 MPS and
  Mill 2 MPS as two cards again (the combined "Mill MPS" card, made only to fit Coal consumption, is removed from
  RmdMillSpeedCard) — Offline stays twelve cards, two rows of six. Checked 1366 / 1920 × Today → Current Year: two
  rows, nothing spills, no page scroll, no console errors; rmd-performance e2e asserts it (2 pass). Not committed.
- **25 Nov 2026** — **RMD Breakdown card** (the user, from the plant's sheet; Online, Offline, Both). ERP log sheet
  FA-SKJ, seven fields in minutes: MILL_BKDN_IN_MIN_MECHANICAL / _ELECTRICAL / _PROCESS / _RM / _POWEROTHERS,
  MILL_SINGLE_STAND, MILL_1_12__STAND (now synced). The ERP's own MILL_TOTAL_BREAKDOWN_HRS adds only the first five;
  **the user chose the sheet: all seven**. Card = Σ minutes ÷ 60 (total from minutes, not rounded parts); a negative
  entry left out (12 Apr 2026 Offline mill 1½ = −1). Opens like Finished stock: total, then each cause, largest
  first, hours / minutes / share, source, formula (`rmd/RmdBreakdownCard.tsx`). Only Online entries have breakdowns;
  Offline reads 0 h. Checked against the ERP: Oct 1.92 h, 1–24 Nov 3.25 h, Apr–Nov 38.33 h (Online). To keep two
  rows of six, Mill 1 / Mill 2 MPS are one card again under every rolling ("Mill MPS", Mill 1 | Mill 2, no
  sparklines). Unit tests (298 pass); rmd-performance e2e has a Breakdown test (1.92 h, 7 rows, two rows at 1366 /
  1920) and passes. Old wiring.e2e RMD failures not re-triaged (the user: skip); none name the merged MPS cards.
  KNOWN_FAILURES.md line numbers are stale — match by test name. Not committed.
- **25 Nov 2026** — **RMD balance strip: CCM bypass, RMD bypass, Short length** (the user, the plant's sheet). ERP log
  sheet fields (now synced): CCM_BYPASS_MT (Online and Both — hidden under Offline as the sheet says; only 1 Offline
  entry ever has any), MILL_BYPASS_MT = "Bypass RMD" (Online only in practice), FINISH_PRODUCT_SLENGTH_MT = short length
  (both rollings; Prime + SL = Prime + it on 578 of 621; SHORTLENGTH_CUT is always 0, not used). Σ per period for the
  Rolling chosen. Tiles after Billets in in the shared BalanceStats strip, each opening its own per-day drill-down
  (chart, table with billet input, source) — RmdProductionDrawer views ccmBypassMt / millBypassMt / shortLengthMt.
  Matches the ERP: 1–24 Nov Online 359.54 / 128.36 / 57.80 MT, Offline short length 71.09, Both 128.89. Checked
  1366 / 1920 × Today → Current Year: one row, nothing spills, no page scroll, no console errors (rmd-performance e2e,
  passes); unit test; 299 backend unit pass. Not committed.
- **25 Nov 2026** — **RMD Running rate replaced by TPH = the ERP's delivery rate** (the user, the plant's sheet:
  DELIVERY_RATE_MTHRS, Online / Offline / Both; now synced). Everywhere RMD shows it: Visualization footer ("TPH ·
  delivery rate"), Condition Analytics "Actual rate", CA costing hours and the daily running-rate limit text. One
  entry = the ERP's figure; a week / month = its entries' rates weighted by ACTUAL_RUNNING_HRS — **the user: show the
  ERP exactly as it is, leave nothing out, so wrong entries show and get fixed.** Was billet input ÷ adjusted running
  hours (single stand at half) — that logic and its tests removed. ERP slip to fix: **7 Nov 2026 Online L4P26N07-0001
  has 260 running hours** (others 8–16 h) → ERP rate 1.13 TPH, pulls Nov Online to 12.85 TPH (≈25 without it).
  Checked: API = ERP (7 Nov 1.13, 24 Nov 24.9, Nov Online 12.85, Offline 15.21); rmd-performance e2e (footer, drill,
  Condition Analytics, 1366 / 1920); unit tests (298 pass). Not committed.
- **25 Nov 2026** — **RMD bearing forms: several bearings per gearbox** (the plant's sheet `Bearing_Temperature_ Forms
  And Issue log.xlsx`; forms 20" / 16" R stand, Intermill, OC, NC). "Done" = the bearing-1 fields we already read;
  added: reduction gear and pinion gear bearings 2–3 (R stands), reduction gear 2–5, pinion gear 2–3 and a second
  pinion set 1–3 (Intermill), bearing 2 (each OC / NC stand). `-b2` … `-b5` in a field is the BEARING NUMBER, not a
  stand. `bearingOf` now reads all of them (points "Reduction gear B3 ND side", "Pinion gear set 2 B2 D side";
  bearing 1 keeps its old name) — all 5 forms: 0 unread temperature fields; card, drill table, limits and alerts
  follow. **In progress, not committed:** Condition trends bar chart (RmdBearingBars) shows every bearing as its own
  bar, grouped by part and numbered B1… under the axis — correct but a long scroll (All: 110 bars, 2 940 px);
  proposed to the user instead: one bar per gearbox at its hottest bearing with a tick per bearing — AWAITING THE
  USER'S ANSWER. Drill-down trend (BearingTrendAll): a stand with more than 6 lines draws one small chart per part
  on one °C scale, colour per bearing number, shared legend, a part opens full width. Seen working on real entries
  at 1366; 1920 and the automated test still to do. 304 backend unit pass.
- **25 Nov 2026** — **RMD bearing charts settled** (follows the entry above). Condition trends bar chart: **a bar per
  bearing**, grouped by gearbox in the part's colour, DE solid / NDE hatched, each pair numbered B1 … B5 under the
  axis, wider gap between gearboxes, 4th colour for Pinion gear set 2. A one-bar-per-gearbox version (hottest bearing
  + a dot per bearing) was built and **turned down by the user — do not bring it back**. All view is long (24 Nov: 110
  bars, 2 940 px, scrolls inside the panel as before); Roughing / Route shorten it. Drill-down trend: per-part small
  charts as described above. rmd-bearings.e2e.spec.ts passes at 1366 / 1920, no console errors. Not committed.
- **25 Nov 2026** — **RMS Production: actual, prime and defective** (the user: prime as its own figure, and see that
  actual = prime + defective). The card was and is the ERP's PRODUCTION_MT — the ACTUAL production, not prime. Now two
  cards (option 2 of three the user weighed — not one card with three sections, not three cards):
  **Production · Actual** with "Defective x MT · y %" under the figure; **Production · Prime** (PRIME_MT1 + PRIME_MT2)
  with "x % of actual" under it — actual = prime + defective reads across the two, prime shown once. Defective = DEFECTIVE_CUTMT1/2 +
  ROLLING_DEFECT_MT1/2 (each entry fills the …1 or …2 set; now synced). Strip: six cards. Drill-down: Actual / Prime /
  Defective columns, series and stats. ERP check, all 422 entries: prime + defective = actual on 401; 10 early entries
  (30 Nov – Dec 2025) do not add up and 11 have no prime — shown as filed, so a long period's parts can fall short of
  the actual (2026: 141,833 + 3,632 vs 148,659 MT). Card CSS: a five-card strip's period sits under the label; on
  six-card strips (RMS, RMD, LSM, HSM Offline) the figure scales 16–30 px with the screen (22 px at 1366) so six-digit
  year totals fit; the defective line's share wraps to a second line on a narrow card. rms-prime.e2e.spec.ts (1366 / 1920 × day, month, year: one
  row, nothing cut off) and the RMS wiring test pass; 305 backend unit pass. Not committed.
- **25 Nov 2026** — **RMS Finished stock by size: Prime and Defective** (the user, as HSM's prime / subprime). Each
  section's bar: prime (amber) then defective (violet); tabs All / Prime / Defective; the drill-down marks each SKU's
  grade and splits the section. Defective = the ERP's "… DEFECTIVE" items (item class FGD, 20 items); prime = the
  rest. 24 Nov: 4,211.95 MT = 3,568.53 prime + 643.42 defective. RMD and LSM panels unchanged (no tabs).
  **Repairable — asked for, NOT FOUND in the ERP:** no item, class, group, stock type / flag / attribute marks it.
  Candidates put to the user: godown WPYRDP (RMS finished goods outside FGYRDP, ~288 MT) or the "Sp. Length" items
  (class FSSL). Waiting for the plant to say how repairable is booked. rms-stock-grades.e2e.spec.ts passes
  (1366 / 1920; grades add up to the total). Not committed.
- **25 Nov 2026** — **RMS: Rolling in casting and Rolling in delivery** (Management Dash All.xlsx, sheet RMS, rows 43–44
  "On Line Rolling % (Delivery / Casting)"). ERP log sheet fields ROLLING_PERCENTAGE_DELIVERY and
  ROLLING_PERCENATGE_CASTING (the ERP's spelling; now synced), filled on 420 of 422 entries; every RMS entry is
  TRAN_COLUMN_NAME1 = P11P (Online), so no Online / Offline split. They are billet input ÷ DELIVERY_QTY / TOTAL_CAST_QTY
  × 100 (414 / 415 entries reproduce). One entry = the ERP's figure; a period = weighted by billet input, as RMD / LSM.
  Named as RMD's. Cards after the two production cards; RMS strip now eight cards, two rows of four (Actual · Prime ·
  Rolling in casting · Rolling in delivery / Mass yield · Power · Specific energy · Finished stock); a four-card
  strip's period sits under the label (only RMS uses it). Own drill-down (both lines, table with billet input,
  source). Checked: 22 Nov 95.12 / 97.02 = the ERP; 1–24 Nov 88.82 / 94.60. ERP slips shown as filed: 19 Jul 2026
  delivery 47.85 / casting 44.89; a casting entry of 0.93 % (Feb 2026). rms-prime.e2e (1366 / 1920 × day / month /
  year: two rows, nothing cut off) and the RMS wiring test pass; 306 backend unit pass. Not committed.
- **25 Nov 2026** — **RMS: Prime yield card; Repairable searched for — not in the ERP.** Mass yield was and is on the
  ACTUAL production (PRODUCTION_MT ÷ billet input = the ERP's PRODUCTION_PERCENTAGE: 22 Nov 92.57 %). New card **Prime
  yield** = Σ prime ÷ Σ billet input over the entries with prime filled (22 Nov 91.12 %; 2026 so far 90.95 % against mass
  yield 94.47 %); in the production drill-down too. The user wants it to become (prime + repairable) ÷ billet input —
  **Repairable (Management Dash All.xlsx, RMS row 49, "attr_tran_data_head") is in no ERP field, item or yard**: searched
  every RS log-sheet attribute (95 codes), every form's attributes, ATTR_MAST, item names / classes / groups, stock type /
  flag / attribute, and the entry's item lines (billets from WPYRDP "WIP YARD"; prime and defective into FGYRDP "FG-YARD";
  end cut, miss-roll, reject, burning loss into BPYRDP "BY PRODUCTS YARD"). Asked the user for the field name, item code
  or a voucher where repairable was booked. RMS strip now nine cards (rm-strip--nine: a 20-column grid, five across —
  Actual, Prime, Mass yield, Prime yield, Finished stock — then four wider: Rolling in casting / delivery, Power,
  Specific energy; both rows full). The Actual card's defective line is violet, as defective stock. rms-prime.e2e
  (1366 / 1920 × day / month / year: two full rows, nothing cut off) and the RMS wiring test pass; 307 backend unit
  pass. Not committed.
- **26 Nov 2026** — **RMD Plant efficiency: the plant's own formula, worked out here** (the user; replaces the ERP's
  PLANT_EFFICIENCY of 25 Nov). Performance = actual ÷ the DASHBOARD's production plan × 100 (Production Plan form, per
  date and rolling — a Prime + SL plan, used for both); availability = (ACTUAL_RUNNING_HRS − breakdown) ÷
  ACTUAL_RUNNING_HRS × 100, breakdown = the Breakdown card's seven items; efficiency = performance × availability ÷ 100.
  Two efficiencies — Prime + SL (PRODUCT_PRIME_SLENGTH_MT) and Prime (FINISH_PRODUCT_PRIME_MT) — in one card as Mass
  yield's pair. Only dates with both a plan and an ERP entry; over several dates MT and hours summed first, formula once.
  The user asked for Target ÷ Actual; confirmed Actual ÷ Target (and ÷ 100 on the product). RMD only for now (LSM, RMS,
  HSM still show the ERP's efficiency). The production route now reads the saved plan (savedPlanDays) and passes it to
  rmdProduction; plantEfficiency() in production.service. Own drill-down: plan, Prime + SL, Prime, running, breakdown,
  performance, availability, both efficiencies; the rolling drill-down no longer carries efficiency. Checked: 19 Nov
  Online 101.69 % × 85.18 % = 86.62 % (Prime 85.78 %). Note: Nov Online availability 99.35 % includes the 7 Nov entry's
  260 running hours (ERP slip). Also fixed a chart colour that did not exist (--s-ok → --s-prod) here and on RMS's
  Rolling in casting line (grey since 25 Nov). Tests: unit (3 new; 309 pass), rmd-performance e2e (5 pass — the TPH
  test needed 30 s on its later waits). Not committed.
- **26 Nov 2026** — **Chart colours that did not exist** (the user spotted RMS Defective with no legend swatch). Two
  series named undefined theme colours and drew grey: RMS production Defective (`--s-reject` → `--violet`, defective's
  colour on the card and in the stock panel) and RMD CCM bypass (`--s-hold` → `--s-pred`). RMS's Mass yield line shared
  Prime's teal → `--cat-5` (pink). New guard: frontend `src/lib/chart-tokens.unit.test.ts` fails when any component's
  `token: '--…'` is not defined in styles/theme.css. Not committed.
- **26 Nov 2026** — Known, not from today's work: frontend unit tests `src/components/twin/twin.unit.test.ts` → 2 fail
  (route: "the 01:38 case …", "trace: selecting PRI …") with today's changes stashed too — the RMD mimic tests predate the
  line-2 PR1 / PR2 mimic change. Not looked into.
- **26 Nov 2026** — **RMD availability corrected: running hours already exclude the stops** (the user). In the log
  sheet SCHEDULE_HRS − TOTAL_CCM_BD_IN_HRS = AVAILABLE_HOURS (301 / 301) and AVAILABLE_HOURS − the five mill categories =
  ACTUAL_RUNNING_HRS (155 / 164), so "(running − breakdown) ÷ running" took the breakdown off twice. Now **availability =
  running ÷ (running + breakdown + CCM breakdown) × 100** — breakdown = the Breakdown card's SEVEN items (the user chose
  seven over five, knowing single stand / mill 1½ time is also inside running hours), CCM breakdown = TOTAL_CCM_BD_IN_HRS
  (now synced; Online only, 301 entries). RMD only — the other mills are not touched (the user). Drill-down gains a CCM
  breakdown column; its formula line reads the same. 19 Nov Online: 9.58 ÷ (9.58 + 1.42) = 87.09 % → efficiency 88.56 %
  (Prime 87.71 %); 23 Nov Online, a caster stop: 7.75 ÷ (7.75 + 0 + 3.17) = 70.97 % → 58.10 %; Nov Both 82.40 % / 81.24 %.
  For HSM / LSM / RMS (when asked): HSM and RMS have prime, LSM does not; breakdown is one DELAY_HRS / DELAY_HOURS total;
  HSM's plan is whole-mill (no Online / Offline split); RMS has no November plan. 310 backend unit pass; rmd-performance
  e2e passes. Not committed.
- **26 Nov 2026** — **RMD Billets in now says it is from Influx** (the user: Influx was down, Billets in showed NA, and
  nothing told the user it isn't an ERP figure — it looks like a dashboard bug). Billets in is the only figure in the
  RMD balance strip read from Influx (BILLET_COUNT); it used to open the ERP Material balance drill-down. Now the tile
  opens the Influx billet infeed drill-down (`RmdBilletsDrawer`: Data source = Influx, tag BILLET_COUNT), its tooltip
  says "from the Influx plant counters (not the ERP)", and when Influx is not answering the tile shows "Influx not
  answering" under NA (`BalanceStats` `note`) and the drill-down opens with a warning box: "Influx (the plant counters)
  is not answering … ERP figures are not affected." HSM / LSM / RMS Billets in are ERP (INPUT_PCS) — unchanged.
  Why Influx was down (26 Nov): 10.135.80.145:8086 accepted connections but answered nothing; ~290 open connections
  from this machine — 198 from another project's backend (repos/bda1f68a…), 62 + 32 from two others; ours held 6
  (the 25 Nov guard). Not touched — not ours. e2e: rmd-performance "Billets in says it is from Influx" + balance strip
  pass. Not committed.
- **26 Nov 2026** — **RMD Offline plant efficiency: breakdown hours never count** (the user). `plantEfficiency` adds back
  only the Online entries' stops (the seven Breakdown items + TOTAL_CCM_BD_IN_HRS); an Offline entry's are ignored, so
  Offline availability = 100 % and Offline efficiency = performance (made ÷ plan) — not stuck at 100 %. Under Both the
  Offline entries' stops don't count either. New `effBreakdownHrs` (the breakdown the efficiency used) feeds the
  drill-down's Breakdown column. Today's figures don't move: every Offline entry this year has all breakdown fields 0.
  Verified Current Week Offline (23–25 Nov; 26 Nov not filed): Prime + SL 148.46 + 118.02 + 194.72 = 461.2, Prime
  450.81 MT against 3 × 178.32 = 534.96 MT (Nov Offline plan 5,350 MT ÷ 30, form) → 86.21 % / 84.27 %, availability
  100 % — raw ERP rows, plan form, API and screen agree. Flag for the plant: Oct Offline efficiency 247 % — only a few
  Oct days have an Offline plan and it is small (964 MT). Also fixed the stale card check in rmd-performance e2e (the
  pair card has no "%"). Unit 17 / 17 (rmd-production), rmd-performance e2e 7 / 7. Not committed.
- **26 Nov 2026** — **All our services stopped on the user's request, until they ask to start again**: pm2 93 (deployed backend, PORT 9020) and 94 (alert sender) `pm2 stop`ped — restart with `pm2 start 93 94`; dev backend (8521) and dev dashboard (8520) stopped. No public URL for this app found in nginx. Port 9692 (MSP Steel Logbook, another project) was stopped by mistake for ~3 min and restarted with the same command.
- **26 Nov 2026** — **Services started again** (the user): pm2 94 alerts, dev 8520 / 8521 at once; pm2 93 (deployed backend) could not — while ours was stopped, AI Studio Manager deployed "Sumitomo Analytics App" (b9c2fcd4) at 10:56 on the same port 9020 (its database.json lists both on 9020). After the user undeployed Sumitomo, 9020 was free and pm2 93 started; the user confirmed data on 8520 and the deployed URL. Watch: a Sumitomo redeploy may take 9020 again — one of the two needs another port in AI Studio Manager.
- **26 Nov 2026** — **RMS power from the updated form; specific energy on prime; Power factor card** (the user). The
  RMS Daily Power Consumption Record now has, once a day: VCB-1 and VCB-2 actual kWh / kVAh, `total-actual-kwh`
  (the form's sum), `total-hsm-share-kwh`, `total-crusher-kwh`, `total-colony-kwh`, and `total-rms-actual-power-kwh`
  (= total − the three, the form's own figure). Built: Power consumption = RMS's own power, note "x % of total drawn";
  Specific energy = RMS power ÷ PRIME production (PRIME_MT1 + 2), summed over the days with both (was actual
  production over all days), note "per MT of prime" — RMS only, the other mills still divide by actual; new Power factor
  card (kWh ÷ kVAh, both meters; each meter under it) → RMS strip is ten cards, two rows of five (`rm-strip--ten`).
  One drill-down, three views switched at the top (`RmsPowerDrawer`): Power sharing (stacked RMS / HSM share /
  Crusher / Colony), VCB-1 vs VCB-2, Power factor. Old-form entries (to 22 Nov: VCB-1 only, no sharing) count as the
  meter reading they are — own colour "VCB-1 reading · not shared out", never called RMS power; their power factor
  is kWh ÷ kVAh (matches the form's own box). The "test entry" rule now reads every remarks box, so the user's 26 Nov
  test entry (17 kWh) is left out as before; a blank old-style 26 Nov entry (0 kWh) is still in the logbook. Backend
  `power.service.ts` (`rmsRead`, `rmsSplitOf`, `paired`), contract `RmsPowerSplit`. Real data 1–22 Nov: 200,212 kWh,
  PF 0.92, specific energy 39.87 kWh/MT prime. Sanity flags: power is filed on only 13 of 22 days; 21 Nov PF 0.745.
  The new form's screens were checked with a stubbed API reply in the e2e only (no real new-form entry exists yet).
  Tests: power unit 12 / 12, rms-power e2e 2 / 2, rms-prime e2e passes. CA page's RMS specific energy follows (same
  report). Not committed.
- **26 Nov 2026** — **LSM Finished stock by size: MC 150 and MC 300 removed** (the user) — `LSM_NOT_SHOWN` in
  `lsm/stock.service.ts`; out of the list and the total (7,073.41 → 7,015.13 MT at 26 Nov). RMS keeps its own. Unit
  test added. Wiring e2e has ~15 old failures in LSM / RMS tests (plan, asset health, order allocation, counts) —
  not from this change; KNOWN_FAILURES.md line numbers are stale.
- **26 Nov 2026** — **RMS rolling % now matches the plant's casting sheet** (the user gave "Casting Sheet November 26.xls", Production_Report: AD = U ÷ P, AE = U ÷ K, Total row = ΣU ÷ ΣP, ΣU ÷ ΣK). Was: the ERP's per-entry % averaged weighted by input → 1–25 Nov showed 94.65 / 89.01 against the sheet's 95.68 / 93.07. Now `rollingPct`: Σ billet input ÷ Σ DELIVERY_QTY / Σ TOTAL_CAST_QTY × 100 over the entries with both (newly synced); a day with two entries is the same sum (11 Nov 94.06 / 92.17 as the sheet). Billet input = INPUT_MT1 + INPUT_MT2, else INPUT_MT (4 of 423 entries put it there: 20 Feb, 4–5 Jul, 15 Nov — they read 0 input before, so mass yield / billet input for those days change too). ERP typing slip flagged: 15 Nov ROLLING_PERCENATGE_CASTING 0.931 (should be 93.10) — no longer used. Result: all 25 days and the total match the sheet; 15 and 24 Nov differ by 0.01 only because the ERP stores tonnes to 2 dp, the sheet to 3. Drill-down shows Cast / Delivery / Billet input per period. RMD and LSM rolling % still average the ERP's % (not asked). Unit + e2e (rms-rolling-sheet, rms-prime, rms-power) pass. Not committed.
- **26 Nov 2026** — **RMD and LSM rolling % over several entries: tonnes first too** (the user: "make its logic the same"
  as RMS / HSM). Their log sheets have no cast / delivery tonnes (LSM has TOTAL_CAST_QTY, but its stored casting % equals
  input ÷ cast on only 36 of 57 entries), so each entry's tonnes are read back from its own figures:
  Σ INPUT_MT ÷ Σ (INPUT_MT ÷ %) × 100. One entry = the ERP's % exactly; a blank / 0 % or no input is left out of both
  sides (LSM: 6 delivery % left at 0). Typing slip counted as filed, for the plant: RMD 30 Nov 2025 delivery 5,089 % /
  casting 1,448 %. 1–25 Nov: RMD 95.50 → 95.37 / 92.37 → 92.02; LSM 96.28 → 96.11 / 94.49 → 94.20. `rollingPct` in
  rmd / lsm production.service; drill-down formulas updated. LSM availability / performance / efficiency are still
  weighted averages (availability = run ÷ (run + delay) and efficiency = A × P hold on 57 / 57 entries; performance
  matches no formula — ask the plant). Unit 315 / 315. The plant's "Casting Sheet November 26.xls" is kept out of git
  (plant data) — local only.
- **27 Nov 2026** — **RMD plant efficiency drill-down now explains each rolling's rule** (the user: the Offline Formula box still showed the breakdown-hours availability). Formula box per tab: Online — availability = running ÷ (running + breakdown + CCM breakdown); Offline — "Availability = 100 (breakdown hours are not counted for Offline)"; Both — adds "Breakdown and CCM breakdown hours: Online entries only". On Offline the availability line, the Running / Breakdown / CCM breakdown columns and their ERP fields in Data source are not shown (they don't feed its figure). e2e asserts the formula on all three tabs (25 Nov: Online 79.15 / 78.40, Offline 109.20 / 106.75, Both 92.78 / 91.33); rmd-performance 8 / 8. Lesson saved: a calculation change updates every explanation on every tab in the same change. Not committed.
- **27 Nov 2026** — **Influx historians moved: new address and key** (the user). Old 10.135.80.145 answered but rejected the key ("unauthorized") after its 26 Nov jam; now `INFLUX_*` and `EMS_INFLUX_*` point at 10.135.20.130:8086, same org for both, buckets MSPRAIGARH / EMS Data, one shared key. Set in backend/.env (old file backed up in the scratchpad) and, by the user, in the deployed config (pm2 136 / 137 restarted 06:37 UTC with it). Checked with the backend's own client: process historian live (10 measurements in the last 15 min; TMT-RMD BILLET_COUNT 591 at 06:39 UTC), EMS live (ems_power). Deployed server and alert sender hold open connections to the new host, no errors in their logs. Watch: project bda1f68a already holds 16 connections to the new host (it held 198 on the old one when it jammed).
- **27 Nov 2026** — **Per-mill access, step 1: learn the IOsense role at sign-in; data session no longer replaced by sign-ins** (the user: show each person only their mill, from their IOsense role). Found: IOsense profiles have no designation; IOsense roles (Sub User Management) are the mechanism — `GET /api/account/my-permissions` gives a sub-user's roleID, `PUT /api/account/subuser/fetchRole/1/100` (main account only) lists roles with names and members. Our service login (…90f9) has no roles / sub-users; the only person signing in so far (…1f82, 289 times) is the user's main account, which holds the plant users. Built: on sign-in the backend asks IOsense (with the person's own session, not kept) and logs "IOsense role at sign-in" — isSubUser, roleId, and for the main account its roles (id, name, members). Fixed a shared-session risk: every sign-in used to replace the server's single IOsense session with the person's, so a sub-user with fewer permissions could turn logbook figures off for everyone; now data always uses IOSENSE_BEARER / IOSENSE_PAT when set (deployed login checked: reads plan 670, RMS power 15, HSM power 152 entries). Tests: sso-session.test.ts (5), api route test fake IOsense counts only exchanges; unit 320 / 320. Next: user opens the dashboard once from the main account and once from the HSM user; read the deployed log; then build the mill filter + server-side enforcement.
- **27 Nov 2026** — **Per-mill access: findings, then PAUSED by the user** ("continue it later"). From the deployed log (44e651d, user opened the dashboard from the main account and from an HSM user): main account …1f82 has 11 IOsense roles; all 40 rolling-mill people are in one role, "Rolling Mill Dashboards" (6acdcd79…) — the HSM user too — so the role cannot tell HSM from RMD. The SSO exchange returns the main account's userId even for a sub-user. Open choice when resumed: separate per-mill IOsense roles, or a person → mills mapping in the dashboard's Settings (needs the person's email from getUserDetails). The sign-in role logging and the "data always on the server's own token" fix stay live.
- **27 Nov 2026** — **HSM Defective %** (the user). Balance-strip Defective tile now reads "12.31 MT · 7.96 %", the %
  beside the MT at the same size (user: just "%", bigger). % = Σ ROLLING_DEFECT_MT ÷ Σ PRODUCTION_MT × 100 — the ERP's
  own ROLLING_DEFECT_PERCENTAGE rule (82 of 88 entries with a defect; ÷ input only 31), tonnes first over a period.
  Drill-down: "Defective %" stat, Defective (%) column, formula line. Checks: 26 Oct Both 7.96 / Online 8.29, Oct 0.64,
  year 292.52 MT · 0.75 %; one row at 1366 / 1920, no spill. `BalanceStats` gains `pct`. Influx was jammed again
  (CPP-MSP-Dashboard ~3,000 connections to 10.135.20.130), so HSM Influx-backed calls time out locally — not from this
  change. e2e hsm-defective-pct passes. Not committed.
- **27 Nov 2026** — **HSM CCM bypass and HSM bypass show their % too** (the user), beside the MT like Defective:
  "1,932.66 MT · 4.23 %". % = Σ bypass ÷ Σ TOTAL_CAST_QTY × 100 — the ERP's own CCM_BYPASS_PERCENTAGE (312 / 323
  entries) and HSM_BYPASS_PERCENTAGE (218 / 224) rule; ÷ delivery only 124 / 323. `castMt` (TOTAL_CAST_QTY, already
  synced) added to the HSM log-sheet periods; the bypass drill-downs now read against Total cast (was billet input),
  with the % stat, column and formula. Checks: 26 Oct Online 0.51 / 3 = the ERP's stored 0.505 / 3; Both 0.49 / 2.88;
  year 4.23 / 6.89. The user asked whether the ERP has separate % entries: yes — ROLLING_DEFECT_PERCENTAGE,
  DEFECTIVE_C_PERCENTAGE (for DEFECTIVE_MT, not the tile's field), CCM_BYPASS_PERCENTAGE, HSM_BYPASS_PERCENTAGE. Not
  used directly: a % can't be added up over days, and some stored values are typing slips (May 2026: CCM 37.06 / 51.32
  / 100 for 5.30 / 3.77 / 4.23; HSM 62.94 / 92.93 / 100 for 9.00 / 13.25 / 6.27). Unit 320 / 320; e2e
  hsm-defective-pct passes. Not committed.
- **27 Nov 2026** — **HSM Defective / CCM bypass / HSM bypass %: now the ERP's own figures** (the user: "show from ERP
  instead of self calculating"). Synced ROLLING_DEFECT_PERCENTAGE, CCM_BYPASS_PERCENTAGE, HSM_BYPASS_PERCENTAGE; one entry
  shows its % as filed; several entries (a week, or Online + Offline on a day) — each % weighted by what it is a % of
  (PRODUCTION_MT; TOTAL_CAST_QTY), since the ERP has no combined figure. `rollingDefectPct` / `ccmBypassPct` /
  `hsmBypassPct` on the HSM log-sheet periods; drill-down formula "… = the ERP's <FIELD> of each entry, as filed;
  several entries: weighted by …", Data source lists the % field. Same as the tonnes figure on normal days (26 Oct Online
  8.29 / 0.51 / 3; Both 7.96 / 0.49 / 2.88; Oct 0.64 → 0.65). Typing slips now show: May 2026 Online CCM bypass 15.17 %,
  HSM bypass 26.96 % (entries filed as 37 / 51 / 100 % and 63 / 93 / 100 %) — for the plant to correct. Unit 323 / 323
  (erp-kpis +3); e2e hsm-defective-pct passes. Not committed.
- **27 Nov 2026** — HSM % follow-up: the user kept the ERP's % weighted by tonnes for several days (option 1, not tonnes
  first — typing slips like May 2026 show in totals, for the plant to correct). The RMS casting sheet confirms the plant
  totals a bypass % as Σ bypass ÷ Σ cast (O34 / S34 = 2.73 / 4.20 %) = daily % weighted by cast; a plain average gives
  2.67 / 4.22. Rolling split checked on all three tabs (Feb 2026): Online defective 1.04 %, CCM 7.28 %, HSM 10.03 %;
  Offline defective 23.97 % (bypasses not shown — Online figures); Both 1.64 / 7.11 / 9.8. e2e covers Offline too.
- **27 Nov 2026** — **All our services stopped on the user's request, until they ask to start again**: pm2 143 (deployed backend, PORT 9020, …-894fcffa) and 144 (alert sender, PORT 9028, …-212bd7a9) `pm2 stop`ped; dev dashboard 8520 and dev backend 8521 stopped. Restart: `pm2 start 143 144` (check 9020 is still free first — on 26 Nov another deployment took it while ours was stopped), dev: `npm run dev` in backend/, `npx next dev -p 8520` in frontend/.
- **27 Nov 2026** — Deployed backend (pm2 143, 9020) and alert sender (144, 9028) started again on the user's request; both healthy. They run 46c08a0 — the HSM bypass % commit e50939a is pushed but needs a redeploy (backend + frontend) in AI Studio Manager. Dev servers 8520 / 8521 still off.
- **27 Nov 2026** — **RMD: availability = actual hours ÷ available hours; no rolling % or TPH under Both** (the user).
  (1) Plant efficiency's availability = Σ ACTUAL_RUNNING_HRS ÷ Σ AVAILABLE_HOURS × 100 (fields confirmed by the user), the
  same rule on Online, Offline and Both (was running ÷ (running + 7 breakdown items + CCM breakdown), Offline fixed at
  100); hours added first over several days, exact hours divided, only the result rounded; entries without available
  hours left out. AVAILABLE_HOURS now synced (`RMD_AVAILABILITY_FIELDS`). Period fields `effRunningHrs` / `availableHrs`
  replace `effBreakdownHrs` / `ccmBreakdownHrs`. Drill-down: Actual hours / Available hours columns on every tab, the
  availability line on every tab, formula "Availability = Actual hours ÷ Available hours × 100", source ACTUAL_RUNNING_HRS
  + AVAILABLE_HOURS. Real data: 25 Nov availability 100 on all tabs (actual = available); Nov Online 519.25 / 521.5 h =
  99.57 %, Offline 100 %, Both 99.71 % — efficiency ≈ performance now; CCM breakdown no longer lowers it (25 Nov Online
  was 86.64 % with 1.58 h CCM). (2) Under Both: no Rolling in casting / delivery cards (strip = ten cards, two rows of five,
  `rmd-strip--ten`) and no TPH · delivery rate in the Production vs plan panel (three equal figures). Online and
  Offline unchanged. (3) % for CCM bypass / RMD bypass / Short length: dropped by the user for now (RMD has no CCM
  bypass % in the ERP — all 56 FA-SKJ fields checked; RMD bypass % = MILL_BYPASS_PERCENTAGE, short length % =
  FINISH_PRODUCT_SLENGTHPERCENT, both ÷ INPUT_MT, for when it comes back). Flag: the saved RMD plan for 25 Nov changed
  since 26 Nov (Online 240.72 → 166.66, Offline 178.32 → 113.32 MT), so performance now reads ~148 % — someone re-saved
  the November plan. Unit 323 / 323; e2e (rmd-performance: Both cards, efficiency on all three tabs against the API,
  TPH under Both) pass 6 / 6 (dev servers run briefly, then off again); rolling-mill RMS card list updated to its 10 cards. Committed.
- **27 Nov 2026** — **Per-mill access by IOsense role — built** (the user: roles assigned in IOsense; A–D and edge cases
  agreed). `backend/src/modules/auth/access.ts`: role ID → mills — HSM 6b0948ae…, RMD 6b094dc9…, LSM 6b094b69…, RMS
  6b0950e7… (one mill), All Access 6ae08f11… (every mill); matched by ID (renames are fine; a re-created role needs its new
  ID). MSP's main account (organisation in FULL_ACCESS_ORGANISATIONS, default 5b0d386f…) and FULL_ACCESS_EMAILS (default
  mspsteel@ycp.com, the master login — every mill even if IOsense gives it no role) see every mill; another organisation's
  main account or any other role → refused "No mill is assigned to your IOsense role — contact your admin". Outsiders are
  not blocked from opening (user: "let it be"). IOsense not answering at sign-in → refused "Could not check your access".
  Sign-in: my-permissions + getUserDetails with the person's own session; the session carries sid, email, mills; the
  person's IOsense session kept in memory per sid so GET /api/auth/session re-reads the role on every open / refresh —
  a changed role re-issues the session (same end time), no mill left → 403 no_mill_access, IOsense down on refresh → keep.
  Server enforcement (plugins/auth): `millOfPath` — /api/<mill>/…, /api/{mid,pm,ca,settings,alerts}/<mill>,
  /api/forms/{plan,ca}/<mill>, /api/forms/hsm/…, equipment hsm-/rmd- — another mill's request → 403 mill_forbidden; ERP
  sync / sources / health shared. "Changed by" on plans, settings, contacts, checklists = the person's email (sub-users
  share the main account's user ID). Screens: mill menu lists only their mills; `/` lands on their first mill; another
  mill's link goes to their own (AppShell); "No access" screen for no-mill. Sessions from before this deploy carry no mill
  list and keep every mill until they end (≤ 12 h). Tests: route tests (HSM user refused RMD data/settings/alerts/forms,
  All Access / main / master login, other-org main and Forms role refused, IOsense down, role moved on refresh) — unit
  325 / 325; e2e mill-access (RMD user lands on RMD, menu shows only RMD, HSM link → RMD; no-mill screen) passes. Committed.
- **27 Nov 2026** — Mill menu: a person with one mill sees a plain "Mill RMD" label, no dropdown (the user: "why give a dropdown if they can't see someone else's?"); All Access / main / master keep the dropdown of four. e2e mill-access updated, passes. Committed.
- **28 Nov 2026** — "Sign-in service could not be reached" for every user (tmtqclab@msp.com reported): our deployed backend (…-894fcffa) and alert sender (…-212bd7a9) were **undeployed in AI Studio Manager on 27 Nov at 13:00 UTC (18:30 IST)** ("Node.js service undeployed successfully" in its deployment logs); only the frontend stayed deployed, so every sign-in failed to reach the backend. Port 9020 now belongs to "MSP Steel – SID – Prod" (aad7940e). Per-mill access itself worked before that: the live log shows HSM, RMD, LSM, RMS users and mspsteel@ycp.com signed in with the right mills (17:46–18:12 IST). Fix: redeploy both in AI Studio Manager (it gives the backend a free port). No alert messages are sent while the alert sender is undeployed.
- **28 Nov 2026** — Redeployed by the user from the existing entries: backend …-894fcffa now on PORT 9022 (pm2 175), alert sender …-212bd7a9 on 9026 (pm2 176), both 25eefd1; public health 200, /api/auth/sso answers (a dummy token is refused as "link used"), alert sender ticking with 1 receiver, no error.
- **28 Nov 2026** — **Repo clean-up** (the user: "too much mess", "clean up files not needed", "don't break anything").
  Root now: README, CLAUDE, DEVLOG, iosense.md, backend/, frontend/, docs/. Moved (git mv, history kept): the six
  handover / spec notes, the TMT Online/Offline PDF and the HSM shift-timing sample page → `docs/`; the plant's
  spreadsheets (Management Dash ×3, HSM, performance, bearing log, plan / checklist form specs, and the untracked Casting
  Sheet November 26) → `docs/plant-sheets/`. Code comments and iosense.md now point at docs/…. `archive/shift-breakdown/`
  (the old per-shift production view) removed from the tree — in git at commit f1222fd, comments say so. Removed as
  unused (nothing imports them): SourceTable, FreeStockCard, ProductionWithoutOrderCard, StockSplitLegend, FlowArrow,
  StackBar, useHsmMimic, lib/time, and the Next.js starter icons (file / globe / next / vercel / window.svg). Kept: the
  twin sprites (built by name in twinArt.tsx) and tools/mimic-render (draws them). Out of the repo folder, not deleted:
  the two sheets holding the shared password (Untitled spreadsheet (1).xlsx, Rolling Mill Users - Roles.xlsx) and the
  stale backend/.env.deploy (old Influx address) → ~/msp-private/ (owner-only); old test screenshots and design-tool
  scratch → scratchpad backup/repo-cleanup-28nov. Checked: frontend + backend type-check, `next build` (static export)
  succeeds, backend build, unit 325 / 325.
- **28 Nov 2026** — Influx (10.135.20.130) jammed again ~30 min after the user redeployed: 844 connections from a
  developer copy of the CPP dashboard (`workspace/bda1f68a-…-demopowerplant/backend`, tsx, started 05:35 UTC); ours 6 + 6.
  Reported, not touched (hands off other apps).
- **28 Nov 2026** — "Sign-in service could not be reached" screen (user screenshot). Cause: Ubuntu automatic updates
  (unattended-upgrades, 06:47 UTC) restarted the server's whole pm2 service → all 66 apps restarted, ours included
  (backend rebuilds on start, back ~06:47:41). One sign-in at 06:47:41 hit the gap and got 502; every other sign-in
  today answered 200. Not a code bug. Possible fix offered (not built): dashboard retries sign-in for ~20 s on 502/503/504
  or no answer before showing the message. Server update settings are IT's (not touched).
- **7 Dec 2026** — **HSM Asset Health: hydraulic power packs and pump house** (the user, from the plant's
  `docs/plant-sheets/PENDING HSM.xlsx`, sheets MEDIA CHECKLIST and PUMP HOUSE CHECK LIST). Agreed: four cards —
  **Lowest tank oil level** (%), **Highest pack oil temp** (°C; the sheet says "lower", the user chose highest:
  overheating is the risk), **Lowest system pressure** (bar), **Pump house 0–4 bar sum** (pumps 1, 2, 3, 8, 9, 10 —
  the sheet's SUM; cooling-tower pumps 4, 5, 6, 7, 11, 12 recorded only); oil level in %; once a day; no limits or
  alerts yet. Each pack card = the lowest / highest over the drive group's packs at their latest reading of the
  period (Roughing HP, Roughing LP, Vertical Edger = roughing; Finishing LP, HP 1, HP 2 = finishing; Auxiliary: no
  pack); the pump card = the period's latest entry, whole mill in every group; last-entry fallback as the other
  cards. A second row of four under the six condition cards. Drill-downs: each pack's readings + remark and each
  day's figures; each pump (mill / cooling tower) and each day's sum. Backend `modules/hsm/hydraulics.service.ts`,
  `GET /api/hsm/hydraulics`; fields found by name with spaces / units ignored; "test" in a remark / Checked By left
  out. Frontend `asset/HsmHydraulics.tsx`. Form config for the logbook builder:
  `docs/plant-sheets/HSM Hydraulics Form Spec.xlsx` — HSM Mechanical → "Media System Daily Checklist" (26 fields)
  and "Pump House Checklist" (16 fields). **Connected** the same day after the user built both forms and filed one
  test entry each: tags `hsm-mechanical/media-system-daily-checklist` and `hsm-mechanical/pump-house-checklist`; the
  logbook sends fields under their names as typed ("Date", "Roughing HP Tank Oil Level (%)") — the Date read was
  fixed for that. Read with the test marker ignored (check only): all six packs' level / temp / pressure and all 12
  pumps read, mill sum 3.2 + 3.4 + 2.9 + 3.1 + 3.3 + 3.6 = 19.5 bar, cooling tower left out. On the dashboard both
  test entries are left out ("test" in Checked By), so the cards read "No entries recorded yet" until a real day is
  filed (read live, shows within a minute). Checked: unit hsm-hydraulics.test.ts (5, field names as the real
  entries); e2e hsm-hydraulics.e2e.spec.ts (2) — real forms: four cards one row at 1366 / 1920 × Today / Current
  Year, no page scroll, no console errors; mocked filled case: figures, groups, both drill-downs. Committed.
- **7 Dec 2026** — **HSM costing = the plant's own conversion cost sheet** (the user: "this sheet is what they
  actually follow"; `docs/2026 Costing - SEP26 (1).xlsx`). Agreed (all six "yes"): on HSM only, the CA inputs and
  everything built on them are gone — Output opportunity, Cost variance, Yield material loss, Output margin, the old
  Conversion cost, Matched-run performance, Costing & impact, the old Edit inputs (other mills keep them; old HSM CA
  entries left in the logbook). In their place: cards **Conversion cost** (= the sheet's Total variable cost), **Power
  cost**, **Total expenses** (₹ per MT of production) beside Actual rate and Specific energy (five, one row); a
  **Conversion cost** panel laid out as the sheet (billets and losses, power, other costs, totals, capex shown but not
  added); a month-by-month drill-down; **Edit costing** — the month's rates, side trimming MT, power ₹/kWh, spares &
  stores, roll, salary, contract workers, recoiler MT and rate, capex (an unsaved month opens on the month before's
  figures), saved by the dashboard to logbook tag `ca-inputs/hsm-costing` (no form to build). Quantities: ERP log sheet
  — production, burning loss, miss roll, end cut, reject (Sep 2026 checked: 5292.1 / 72.07 / 32.52 / 93.8 / 25.53, the
  sheet's exactly); power MT and kWh from the Billet Heater & Mill Power form (from 25 Nov; earlier months "not
  filled", power left out and flagged). The sheet's three slips fixed: side trimming % ÷ total billet (sheet ÷ 2800),
  reject's ₹ in the ₹ total (sheet stops at F9), recoiler ₹/MT ÷ production (sheet ÷ MT recoiled). "Power online
  rolling" (empty) left out. Part month: ERP / form quantities for its days, the month's rates, typed MT and ₹ by the
  share of days; several months: ₹ and MT added. Power per MT ÷ the form's mill power MT (the tonnes its kWh are for;
  the sheet's = production) — found on the year view: ÷ the whole year's production gave 3.92 kWh/MT; conversion
  cost = the rest ÷ production + power ₹/MT. Whole mill on every tab. Sep 2026 worked by the code from the sheet's
  figures matched every row of the sheet but the three agreed fixes (checked locally; the figures are not kept in
  git). Backend `modules/hsm/costing.service.ts` (`GET /api/hsm/costing`), `forms-db/costing.store.ts`
  (`GET/POST /api/forms/hsm/costing` — HSM-only by the access rule); frontend `condition/HsmCosting.tsx`. Checked: unit
  hsm-costing.test.ts (8, made-up figures worked by hand from the sheet's formulas); e2e hsm-costing.e2e.spec.ts (2) —
  real: five cards one row, panel, old costing gone, 1366 / 1920 × Today / Current Year, no console errors; a made-up
  filled month (hsm-costing-sample.json): cards, table, drill-down, Edit costing. wiring.e2e: HSM CA card list and the
  HSM CA-inputs case updated for this change only. The user: September NOT saved to the logbook; the costing sheet
  and its figures stay out of git (`.gitignore`; tests use made-up numbers). No month's costing saved yet — the cards
  read "Costing not filled". Not committed.
- **7 Dec 2026** — **RMD costing = the plant's own conversion cost sheet** (the user: "as done for HSM, same for RMD";
  `docs/Conversion_Cost_July26.xlsx`, kept out of git like the HSM sheet). Agreed (all eight "yes"): on RMD the CA
  inputs and everything on them are gone (Output opportunity, Cost variance, Yield material loss, Output margin,
  Matched-run, Costing & impact, old Edit inputs); LSM / RMS keep theirs. The sheet's three columns are the tabs —
  Online, Offline, Both (Online + Offline). Cards Actual rate · Specific energy · **Conversion cost** (every row added,
  the sheet's row 23) · **Power cost** · **Losses cost** (₹ per MT of finish production, Prime + SL); the sheet as a
  table for the tab; month-by-month drill-down; **Edit costing** (shared with HSM now — `condition/CostingInputs.tsx`),
  saved by the dashboard to `ca-inputs/rmd-costing`. Rows: miss roll, end cut, chip off (scrap rate), burning loss,
  short length — ERP MT of the rolling × the typed rate of that rolling, % ÷ billet consumption (the sheet's note);
  power = typed kWh/MT per rolling × ₹/kWh (no Online / Offline meter split, no July power); roll, store, branding,
  contractor, loading contractor — the month's ₹ split by production (as the sheet); salary Online only; coal, PCI,
  re-heating Offline only (as the sheet); sales commission / Bandhan ₹/MT on all production (the sheet left it off
  Online — a slip). Running hours / sequence gaps / idle / delivery rate rows left out (not costs). ERP as filed:
  July production exact, a few losses 1–2 MT and short length off the sheet's. Checked locally (not in git): July's
  sheet quantities + the rates behind its figures reproduce every Online and Offline row; the sheet's hand-typed
  Online + Offline column is slightly off its own two columns — the dashboard adds them exactly. Backend
  `modules/rmd/costing.service.ts` (`GET /api/rmd/costing`), `forms-db/costing.store.ts` now one store for both mills,
  access rule: `/api/forms/rmd/…` is RMD-only. Checked: unit rmd-costing.test.ts (7, made-up figures by hand) +
  hsm-costing (8); e2e rmd-costing.e2e.spec.ts (2) — real: five cards one row on Online / Offline / Both, 1366 / 1920
  × Today / Current Year, no console errors (the Specific energy card sits 1 px off by rounding — allowed); made-up
  month: each tab its column, drill-down, Edit costing; hsm-costing e2e still passes. wiring.e2e: RMD CA card list
  updated; the CA-inputs-saved case moved to LSM (still its known number-format failure, KNOWN_FAILURES.md); RMD's
  actual-rate line is its old known failure. Not committed.
- **8 Dec 2026** — **RMD Condition Analytics: no Actual rate under Both** (the user). Online and Offline keep the card
  (delivery rate, TPH); Both shows Specific energy · Conversion cost · Power cost · Losses cost, four across one row
  (`ah-strip--four`); the rate is not fetched there and its drill-down can't open. Same rule as the TPH footer on
  Visualization (0473ade). Checked: rmd-costing.e2e (cards per tab, one row, 1366 / 1920 × Today / Current Year;
  filled month); wiring.e2e RMD CA test now expects no Actual rate under Both and passes — off KNOWN_FAILURES.md.
- **8 Dec 2026** — **RMD Offline: Rolling in casting gone from the drill-down too** (the plant, via the user, with a
  screenshot of 1 Dec Offline: "only Rolling in Delivery should remain in the Offline section"). The card went on 25 Nov,
  but the Rolling in delivery card opens the shared "Rolling in casting and delivery" drill-down, which still showed
  casting (stat, chart bars, table column, ROLLING_IN_TOTAL_PERCENTAGE source and formula) under Offline. Now under
  Offline it is "Rolling in delivery · ERP log sheet": delivery only, everywhere in it; the card's hover label says
  delivery only. Online unchanged (both); Both has neither card (27 Nov). Checked: rmd-performance e2e — Offline drill-down
  has no "Rolling in casting" text and no ROLLING_IN_TOTAL_PERCENTAGE; passes.
- **8 Dec 2026** — **RMD bypass and Short length show their % too** (the user: "add percentage for Short Length and
  Mill Bypass", RMD only; CCM bypass stays MT only). Visualization → Material & operating balance tiles now read
  "128.36 MT · 1.34 %", like HSM's bypass tiles. % = Σ MT ÷ Σ INPUT_MT × 100 (tonnes first, never an average of daily %)
  — the ERP's own rule: its stored MILL_BYPASS_PERCENTAGE = MILL_BYPASS_MT ÷ INPUT_MT on 241 / 243 entries,
  FINISH_PRODUCT_SLENGTHPERCENT = FINISH_PRODUCT_SLENGTH_MT ÷ INPUT_MT on 605 / 615 (read-only ERP check). Worked in the
  frontend from the MT already in the report (`balancePct` in RmdProductionDrawer.tsx). Each tile's drill-down: a "% "
  stat, a % column per period and in the total, and the formula. All three Rolling tabs (Offline: RMD bypass is 0, shows
  "0 MT · 0 %"). Checked 1–24 Nov against the ERP cache: Online 2.05 / 0.92 %, Offline 0 / 2.15 %, Both 1.34 / 1.34 %.
  rmd-performance e2e balance-strip test extended (every tab × Today → Current Year × 1366 / 1920: one row, nothing
  spills; the % figures; drill-downs) — passes. Not committed.
- **8 Dec 2026** — **RMS Specific energy back on production** (the plant, via the user: "it will be production basis —
  power kWh ÷ production"; screenshot of 3 Dec showing 76.68 on prime). RMS power ÷ ERP PRODUCTION_MT (the Production
  card's figure; was PRIME_MT1 + 2 since 26 Nov), still over the days with both (RMS power isn't filed every day) — as
  every other mill now. `rmsPowerReport` uses `rmsProductionByDay`; contract `basis: 'prime'` → `paired: true`. Card
  note "per MT of prime" gone; drill-down: "Production (ERP)" stat / column, source PRODUCTION_MT, formula. Same
  report feeds Condition Analytics. 3 Dec: 21,600.5 ÷ 285 = 75.79 (was 76.68); 23 Nov–6 Dec 339,988.5 ÷ 5,199.83 = 65.38.
  Also (every drill-down chart): a lone point made a lone y-axis tick at its raw value ("76.6790912318069" on the
  plant's screen) — a fractional tick is now rounded to 2 places, whole ticks keep Highcharts' labels (DrillChart).
  rms-power e2e rewritten for the new rule (the old test read the old form to 22 Nov, since back-filled), 2 / 2; power
  unit 12 / 12. **Flags for the plant:** (1) the RMS power entry of 28 Nov had blank previous readings (RMS power
  −6,478) — the plant has since fixed it (26,652 now); (2) **17 Nov VCB-2**: previous 59,917,535, present 16,693
  (meter changed / reset?) → VCB-2 actual −59,900,842 kWh, so any RMS power or specific energy period with 17 Nov is
  hugely negative (e.g. Current Year). The plant needs to correct that entry (VCB-2 actual for the day). Not committed.
- **9 Dec 2026** — **HSM Breakdown split by department** (the user: the card is the ERP's one DELAY_HRS total — no
  department in it; a read-only ERP check confirms L6P has only DELAY_HRS, SMS_BREAKDOWN_HOURS (filled once),
  NET_RUNNING_HRS). Plan agreed: a daily logbook checklist, three departments as the plant gave them — Electrical,
  Mechanical, Operation (outside causes under Operation with a remark) — the card stays on the ERP; the drill-down shows
  the split. Form spec for the user to build: `docs/plant-sheets/HSM Delay Hours Form Spec.xlsx` (Date, Electrical /
  Mechanical / Operation Delay (hrs), Remarks, Filled By; one entry a day; hours as decimals; "test" in Remarks).
  Built ahead of the form: backend `hsm/delays.service.ts` (`toDelayDay`, `delayDays` — one per date, the latest filed;
  test entries out; fields by name as the hydraulics checklists, whose `bare` / `field` / `text` / `isTest` are now
  exported), `GET /api/hsm/delays`, contract `HsmDelayDay` / `HsmDelaysReport`. Frontend `drill/HsmBreakdownSplit.tsx`
  in the Breakdown drill-down under Online and Both (the checklist has no rolling; Offline keeps the plain ERP view):
  stats, stacked columns per department + "Not split yet" (= ERP − the three; below 0 shown in amber in the table, not
  drawn), table with Production, sources (ERP + Logbook) and formula. The user built the form
  (HSM Checklists → HSM Delay Hours (Department wise), tag `hsm-checklists/hsm-delay-hours-department-wise`) and filed a
  test entry (8 Dec: 1.5 / 0.75 / 2.33 h, "test" — read correctly, left out as a test). Field names exactly as the spec.
  Tests: hsm-delays unit 4 / 4; hsm-breakdown-split e2e 2 / 2 (real ERP 5–7 Dec with a made-up checklist reply; and live
  against the real form — answers, no warning, 0 days split); hsm-rolling e2e passes. Not committed.
- **9 Dec 2026** — **RMD Finished stock: the plant's miss roll items added** (the plant's list: MISS ROLL TMT BAR 8 / 10 /
  12 / 16 / 20 / 25 / 32 MM, F01140200007, …0001 – …0006, "please add in finished stock"; they were left out on the
  plant's word of 16 Oct). `MISS_ROLL_CODES` in `rmd/stock.service.ts`: each its own row "Miss roll 8 mm" (key
  `miss-8`, `missRoll: true`) after the bars, counted in `totalMt`, and `missRollMt` apart. Any other miss roll item
  stays out — F01140300021 "MISS ROLL TMT BAR" (no size) holds 71.90 MT (8 Dec): ask the plant. Panel: miss roll rows
  after the bars (each group largest first), violet bar, legend "TMT bar / Miss roll". Card: note "incl. 102.63 MT miss
  roll"; its drill-down: "Of which miss roll" stat, Sizes "7 + miss roll", rows after the bars, formula line. 8 Dec:
  bars 1,858.95 + miss roll 102.63 = 1,961.58 MT. Tests: rmd-stock unit 7 / 7 (a miss roll not on the list and the
  unsized one stay out); rmd-stock-miss-roll e2e (1366 / 1920, real ERP) and rms-stock-grades e2e pass. Not committed.
- **9 Dec 2026** — **HSM costing: Capex (recoiler units) removed** (the user). The row ("Typed · not in the totals")
  is gone from the Conversion cost panel, its box from Edit costing, and `capexRs` from the inputs, the saved-form keys
  and the totals (`capexRs` / `capexPerMt`). It was never in any total, so no figure changes; a month saved earlier
  with a capex value just ignores it. Fixture and tests updated: hsm-costing unit 8 / 8; hsm-costing e2e 2 / 2 (now also
  checks "Capex" appears nowhere on the sheet or in Edit costing). Note for the user: no HSM costing month is saved
  yet (Sep–Dec 2026 all missing), so the three cost cards and the sheet's ₹ show NA on the real screen until a month is
  filled in Edit costing. Not committed.
- **9 Dec 2026** — **RMD motor current and RPM: every stored reading (~10 s), lighter on Influx** (the plant: "data is
  minute-wise — show it every second"). Checked: Influx stores these tags about every 10 s (L1 S1 current and speed,
  10–11 s apart), so per-second readings don't exist; per-second would be a data-logger change (IT; 10× data in the
  shared Influx). Looked at the Pellet app (deployed branch V3, read only): it also never goes below 1 min (500-point
  cap, `fn: last`), refreshes live every 60 s, and reads only the new tail of growing windows (its historian hit 95 %
  CPU on 28 Nov). Built: `GET /api/rmd/motors` (`rmd/motors.service.ts`) — every stored reading of a drive group's
  current or RPM over the last 15 / 60 min, or 360 min for one drive (≈2,160 readings), not averaged; gaps over a
  minute drawn as gaps; usual spacing reported; shared 5 s per URL; read through a new tail cache
  (`shared/tail-cache.ts`: first call reads the window, later calls only the last 10 min, whole window again every
  30 min; unit-tested to equal a full read). Live query (`rmdLive`, polled every 5 s server-side) now searches the last
  15 min instead of 6 h (the 6 h only when nothing came in 15 min, to say when the feed last wrote). UI: Asset Health →
  Motor current drill-down opens on "1 h" — Window 15 min / 1 h / 6 h / Period, Reading Current / RPM (Period = the
  old per-minute while-running health view, current only); stats latest (with seconds), highest, lowest, "every 10 s
  as stored"; refreshes every 10 s (as do the mill-flow drawer and the Asset Health live values, were 30 s); chart tooltips show seconds for second-stamped points (DrillChart). Real data
  checked: 1 h 352 readings, 6 h 2,123–2,124. Tests: rmd-motors unit 4 / 4; rmd-motor-readings e2e passes; wiring
  e2e "motor current and run hours" — motor-current part passes (opens Period), still fails on the old Run hours
  "87.8" text (KNOWN_FAILURES updated). Not committed.
- **9 Dec 2026** — **HSM delay checklist: "Others" department; hydraulics confirmed read-only** (the user). The user
  added "Other Delay (hrs)" to the form; read as `otherHrs` ("Others", fourth column and stack in the Breakdown
  drill-down, in Not split yet's sum); an entry filed without the box reads blank, never 0. Form spec updated (7
  fields; outside causes now under Others). First real entry: 8 Dec, Electrical 0.9 h = the ERP's DELAY_HRS 0.9 →
  Not split yet 0. Hydraulics (Media System and Pump House checklists): the dashboard only reads them
  (`fetchFormEntries`; nothing written) — the only entries so far are the 7 Dec test ones ("test" in Checked By, left
  out), so the four cards have nothing to show until the plant files real entries. Tests: hsm-delays unit 5 / 5;
  hsm-breakdown-split e2e 2 / 2 (the live one now checks the real 8 Dec entry). Not committed.
- **9 Dec 2026** — **RMD costing follows the plant's annotated sheet** ("RMD Costing Sheet.xlsx", repo root, now
  gitignored — it holds the plant's ₹; no plant figures here). Rules from the plant's notes and the user's answers:
  billet consumption = finish (Prime + SL) + miss roll + end cut + chip off + burning loss; each loss % = MT ÷ billet ×
  100 and ₹/MT = MT × its own rate ÷ billet (was ÷ production, one scrap rate for three rows); power kWh/MT from the
  dashboard (`rmdErpPowerReport`, now exported — Specific energy per rolling) × ₹/kWh (typed kWh/MT boxes gone); coal =
  the dashboard's coal MT (ERP, Offline) × ₹ per MT of coal ÷ Offline production, kg/MT as the dashboard's (Offline
  production also on the Both column); roll, store, branding, contractor, loading contractor, salary (Online only),
  PCI and re-heating (Offline only) typed ₹ — the plant asked for roll / store / branding to be typed (their figures
  matched no ERP query, incl. branding's item list); sales commission ₹/MT on all production (the plant confirmed,
  after their sheet left Online blank); one rate per item for both rollings; running-hours rows stay out. Conversion
  cost = the rows' ₹/MT added (losses ÷ billet, power ÷ its MT, the rest ÷ production), as the sheet's row 23. Inputs
  re-keyed (`missRollRate` … `shortLengthRate`, `coalRate`; per-rolling rates, `kwhPerMt*`, `coalRs` gone);
  `costingStore` gained a legacy-key fallback, so the month the plant already saved (November) keeps its rates and ₹ —
  only the new coal rate is empty, so it shows "not filled" until that is typed. Checked locally (not kept) with the
  plant's July sheet: every row matches but three of the sheet's own inconsistencies (a rounded typed loading figure,
  a combined kWh/MT that isn't the mix of its two columns, Online sales commission — confirmed). Tests (made-up
  figures): rmd-costing unit 9 / 9; rmd-costing e2e 2 / 2 (fixture regenerated from the backend). Then (the user:
  "anything not in the sheet should not be in the conversion cost table"): the table is the sheet's — Particular · Mt ·
  % · Cost/Mt, the sheet's row names; power's kWh/MT and the month's ₹ in the Mt column and coal's kg/MT in its name
  ("Coal Consumption @… kg"), as the sheet; rate and ₹ columns, subtotal rows, section headings and source tags gone; a
  row of the other rolling only is blank on that tab (as the sheet). Cards and drill-down unchanged. Not committed.
- **9 Dec 2026** — **RMD miss roll inside each size row** (the plant: "remove the separate rows; miss roll under 8 mm …
  32 mm"). `stockBySize` puts each listed miss roll item in its size's row (no `miss-N` rows) and gives it apart per
  row (`missRollMt`; the report's total `missRollMt` = their sum). Panel: one bar per size — TMT bar amber, miss roll
  the violet end, hover "TMT bar … · Miss roll …", legend; a size's SKU drill-down lists the miss roll item with an "Of
  which miss roll" stat; the card's drill-down: seven sizes with an "Of which miss roll (MT)" column. The total rounds
  per size now (1,961.57 at 8 Dec, was 1,961.58 over 14 rows). Tests: rmd-stock unit 7 / 7; rmd-stock-miss-roll and
  rms-stock-grades e2e pass. Not committed.
- **9 Dec 2026** — **RMD sales commission: one rate for Online, one for Offline** (the user) — two boxes in Edit
  costing (`salesCommissionOnlinePerMt`, `salesCommissionOfflinePerMt`), each × its rolling's production; Both = ₹
  added ÷ all production. A month saved with the single rate fills both from it (legacy key). Tests: rmd-costing unit
  9 / 9, e2e 2 / 2 (fixture regenerated). Not committed.
- **10 Dec 2026** — **RMD stock: miss roll shown as TMT bar; RMD finishing order** (the user). Finished stock by
  size: one yellow bar per size, no legend, no miss roll tooltip or "of which miss roll" in either drill-down, and the
  card's "incl. … MT miss roll" note gone — the seven listed miss roll items still count in their size and the total
  (backend unchanged, `missRollMt` still reported but not shown). Mill mimic / every RMD station list: finishing
  order now PR1, PR2, FS, TB1, TB2 on line 1 and PR1, PR2, CS, TB1, TB2 on line 2 (`RMD_STATIONS` in
  historian/tags.ts; twinFixtures to match) — runs now chain S8 → PR1 → PR2 → FS …, so in the crossover fixture PR1
  (not FS) is the finishing machine with nothing running into it. Tests: twin unit 12 / 12 (two updated to the new
  chain), backend unit 317 / 317, twin e2e 20 / 20, rmd-stock-miss-roll e2e passes.
- **10 Dec 2026** — **Report Builder: studied Pellet's, plan written** (the user: "replicate Pellet's report builder";
  answers: copy Pellet's screen as-is, all our data sources, no scheduling in v1, formats saved as files like Pellet).
  Source: MSP Pellet dashboard, branch V3, commit 6270fe5 (read-only via `git show`). Plan for approval in
  `docs/REPORT_BUILDER_PLAN.md`: copied screen never edited (our changes in our own bridge.js), our catalogue (Influx,
  forms incl. text, ERP daily, dashboard KPIs through the dashboard's own services), each mill's day/shift times, and
  additions the RMD formats need (text values, one-row-per-entry tables, filters, IFERROR/AVERAGE, safe CSV). The
  plant's 9 RMD formats (`Report Builder Format.zip`, gitignored — real figures) checked against the logbook: VCB
  power, water filter, tensile, quality report and conversion cost are ready; Delta-T and water filter miss a few
  fields; motor temperature & current, critical equipment inspection and bearing temperature have no RMD form yet.
  Nothing built.
- **12 Dec 2026** — **RMD PM on time: 7 days to close a PM in the ERP** (the user: the ERP entry is made days after
  the work, so by the due-date rule every PM looks late). RMD only (`PM_GRACE_DAYS` in pm.service; HSM, LSM, RMS keep
  the strict rule). Due Mon 7 Dec: closed up to Mon 14 Dec = on time, from 15 Dec late; inside its 7 days a PM counts
  once done (on time) and is **pending** (not counted) until then; not done after 7 days = late ("Not done"). ERP pull
  adds `doneWithin7Days` per due date (`ACTION_VRDATE ≤ FROM_DATE + 7`); a file synced before it falls back to the
  strict count until the next sync. Report: `pm.graceDays`, `pm.pending`, `months[].pending`; RMD drill-down gains a
  Pending stat and column and the new formula line; the card says "n PM pending, still within 7 days" when nothing can
  be judged yet. Real ERP (synced 12 Dec): Dec 1–12 4.7% → 99.73% (28 pending), Nov 1.2% → 24.73%, Sep–Oct 0% (not
  done in the ERP). Tests: pm-grace unit 6 / 6, erp-sync-state 4 / 4 (its date moved past the window),
  rmd-pm-grace e2e passes. Not committed. Report Builder on hold (plan in docs/REPORT_BUILDER_PLAN.md, the plant
  told which RMD formats lack forms).
- **12 Dec 2026** — **RMD Plant efficiency: one value** (the plant: "remove the Prime entry … only the value"). Card on
  Online, Offline and Both: the Prime + SL efficiency alone, no "Prime + SL" / "Prime" pair (last-entry fallback too).
  Drill-down: Prime efficiency series, stat and column and the Prime (MT) column removed; "Efficiency · Prime + SL" →
  "Plant efficiency", "Prime + SL (MT)" → "Actual production (MT)", formula adds "Actual production = Prime + Short
  length (MT)", FINISH_PRODUCT_PRIME_MT dropped from the source. Backend unchanged (`primeEfficiencyPct` still sent,
  not shown). Mass yield keeps its two values (not asked). Tests: rmd-performance e2e (the two plant-efficiency tests,
  every rolling, a day and a month) pass. Not committed.
- **12 Dec 2026** — **Report Builder, steps 1–2: backend built** (the user: "start building the report builder";
  shifts "the same as on our dashboard"). `backend/src/modules/reports/`, ported from the Pellet builder (V3, 6270fe5):
  `mills.ts` (day start and Day / Night shifts as plantDay.ts — HSM 08:00, RMD / LSM 09:00, RMS 09:30; form prefixes per
  mill; "quality-reports/" taken as LSM's), `catalogue.ts` (Influx series of the week via one last() read, kept a day;
  forms found by 3-day logbook scans — one 30-day read stops at 10,000 entries — remembered in
  `data/reports/form-tags.json`; numeric AND text fields; ERP log-sheet fields per rolling; dashboard KPI figures),
  `sources.ts` (ERP per plant day: quantity summed, % averaged; KPIs = the dashboard's own report totals —
  rmdProduction with the saved plan, power reports, logSheetReport, hsmRolling, lsm / rms production), `engine.ts`
  (Pellet's hourly-statistics rules through our Influx guard; a form entry placed by its Date's plant day, then its time /
  shift; test entries dropped; ERP and KPI whole days only), `store.ts` (templates as files in
  `data/reports/<mill>/templates`, versions, private / shared), `reports.routes.ts` at `/api/reports/<mill>/…`
  (config, catalogue, values, templates, runs; 8 MB / 20 MB body limits on values / templates); `millOfPath` covers
  `reports`, so per-mill access applies. Real data (8 Dec): ERP input 280.11 MT and mass yield 96.36 % equal the
  dashboard's; RMD catalogue 842 sources (178 Influx, 484 form fields in 31 forms, 84 ERP, 96 KPI); first build ~18 s
  (form scan), then cached. The QC lab form has no entry dated 8 Dec (the plant filed 6, 7 and 9 Dec). Tests: reports
  unit 18 / 18. Screen (copied builder + our bridge + Reports page) next. Not committed.
- **12 Dec 2026** — **Report Builder, steps 3–4: the screen** (the user: "continue building the screen").
  `frontend/public/report-builder/index.html` = Pellet's builder screen (V3, 6270fe5) with 23 edits marked
  "MSP edit", applied by `docs/report-builder-patch.py` (each asserts its text once; re-run it on a newer Pellet
  screen): shifts from the template (Day / Night from the mill's config) wherever Pellet wrote A / B / C, a text value
  kept in a linked cell (Pellet's rounding blanked it), Pellet's sample DPR button removed. `dark.css` copied.
  `bridge.js` is ours: /api/reports/<mill>, the mill's day start and shifts, ERP and Dashboard KPI groups in the source
  list, CSV cells starting = + - @ written as text (numbers left alone), library / save / Generate → Excel / the
  Excel-style cell editor / blank overrides / decimals kept from Pellet's bridge; Pellet's hand-mapped plant formats
  left out. Engine: a text column asked for an average gives its last entry. Page: `components/reports/ReportsScreen`
  (frame + `window.__reportsBridge` carrying the session), screen `reports` for every mill, hidden from the sidebar
  (HIDDEN_SCREENS) until step 6 — open at /<mill>/reports; no Duration / Rolling pickers on it. Test format
  `src/tests/fixtures/report-format-test.xlsx` (made up). Tests: reports unit 18 / 18, sso-session 5 / 5,
  reports e2e passes (both widths; exact-layout import; ERP, KPI, VCB form and QC grade cells for 7 Dec = the API's;
  the sheet's own formula; Excel download carries C4; save; HSM library doesn't show it; CSV rule). Still to build:
  "one row per entry" tables and size / shift filters (plan §5, for the tensile and quality formats), then the RMD
  formats. Not committed.
- **12 Dec 2026** — **Report Builder: the five RMD formats with no blocker** (the user: "build the formats which have no
  blockers"). Ready-made in RMD's library: Power Consumption VCB-1, 2, 3 (the month, a row per day: first previous /
  last present kWh and kVAh per VCB form, actual and power factor by the sheet's formulas, the day's date in each DATE
  column, "FOR THE MONTH OF <MONTH-YYYY>"), Daily Tensile Report and Quality Report RMD (a row per QC sample, both stand
  sides; Generate asks Shift (Day / Night / both) and Size; header Date / Size / Shift filled), Critical Equipment
  Inspection (the day's last status of each item from the 11 TMT Electrical forms, the shift it was filed in; no form
  field for drives' / ACBs' REMOTE L/A, transformers' SEC AMPS, tail breaker's REMOTE L/R, nor TIME — those stay
  blank), Conversion Cost Sheet (month to date, every cell the dashboard's costing table: Mt / % / Cost/Mt per
  Online, Offline, both; % shown with a % sign, not as a fraction; the coal row named with its kg/MT).
  `docs/report-builder-rmd-formats.py` makes them from the plant's zip (local, gitignored): blank copies in
  `frontend/public/report-builder/defaults/rmd/` (every figure, date, name and the plant's yellow notes removed —
  asserted; author fields reset) + a JSON per format of which cell reads what; `defaults/index.json` lists each
  mill's. The QC lab's shifts run 08:00–20:00 (seen in its entries: 08:00 slots marked Day, 20:00 Night), so a sample
  list is by the plant's own date + shift marking, the clock only ordering it; an entry marked Day timed before 09:00
  is that morning. Backend: `POST /api/reports/<mill>/rows` (entries of forms for a date / shift / size, 500 at most),
  date / time / shift listed as text fields, RMD costing as a dashboard source
  (`kpi.RMD.costing.all.<col>_<row>_<mt|pct|rsPerMt>`). Bridge: ready-made formats loaded per mill (a saved copy
  replaces one; deleting it restores it), header texts ({date} {month} {MONTH} {size} {shift} {v:id}), day dates,
  sample lists, Excel's IFERROR / AVERAGE, the preview drawn down to a list's last row. Tests: reports unit 18 / 18,
  reports-formats unit 6 / 6, reports e2e and reports-formats e2e pass (each format for a real day against the API;
  tensile Excel carries the samples). Not committed.
- **12 Dec 2026** — **Reports on the sidebar** (the user: "add reports to the sidebar"): `HIDDEN_SCREENS` empty, so
  every mill's sidebar lists Reports after Alerts. reports e2e updated (the link is there) and passes.
- **12 Dec 2026** — **Report Builder: what the plant still owes (checked against the real forms).** Delta-1: only
  "Atmosphere Temperature" is missing — add it to TMT Mechanical → Delta-1 (one outdoor reading for all 3 towers);
  power-pack body temp / pressure come from the existing `tmt-mechanical/power-pack` form (the plant's "Twin Channel
  Power Pack"), ours to link. Water Filter: "Back-wash Water Pump Pressure" and "Blower Pressure" missing — add to
  Water Filter Tank-1 (listed once under both tanks). Motor Temperature & Current (Electrical): the plant made
  `tmt-electrical-department/ytable` (15 machines × body / bearing DE / NDE / current; matches the Excel's YTABLE
  sheet; test entry seen); the Excel reads 7 more sheets with no form yet — Old Continuous Stand, New Continuous
  Stand, Pump House, Shriji System, Vega System, 20 R/Stand, 16 R/Stand (the TMT Mechanical forms of those names
  hold gearbox temps, not motor readings). Bearing Temperature: Excel copy still needed. HSM / LSM / RMS formats not
  received. Note: form temperature fields without "-c" in the name get no °C unit in the catalogue — fix when
  building the Motor report.
- **12 Dec 2026** — **Bearing Temperature Excel received** (`Bearing_Temperature_Sheet.xlsx`, repo root, gitignored).
  Every cell has a form: 20" / 16" R-stand (3 bearings), Intermill 12" (5), Old C/Stand 1–6 and New C/Stand 1–8
  (2 each) from the TMT Mechanical stand forms; the oil temperature list from `tmt-mechanical/oil-tank-temperature`.
  No blocker. **Built** (the user: "build the bearing temperature report"): ready-made `rmd_bearing` in RMD's
  library, 176 linked cells — each bearing's D / ND side (Intermill bearings 1–3 also their second pinion gear, the
  sheet's H / J columns), each oil tank, header date / shift / time (clock only) / size. Each cell = the day's last
  reading; Generate asks Shift and a picked shift reads that shift's last reading instead (bridge: a format with the
  Shift choice turns its whole-day cells to the shift). Real data 12 Dec fills; the Oil Tank Temperature form has no
  entry since 20 Nov, so that column is blank until the plant fills it. Test: reports-bearing e2e passes. Not committed.
- **12 Dec 2026** — **Motor Temperature & Current: all 8 forms there** (the plant: the 7 forms already existed, test
  entries made): `tmt-electrical-department/` old-continuous-stand, new-continuous-stand, pump-house, shriji-system,
  vega-system, 20-r-stand, 16-r-stand (+ ytable) — every machine of the Excel has body / DE / NDE / current. Open: the
  Excel's one "Motor Oil" box per roughing stand vs the forms' three (oil pump DE / NDE / body) — asked the plant.
  Shriji form's first machine is named "pre-pinch-vega" (copied from Vega); map it as Pre Pinch Shriji. On hold (the
  user: "hold this"); not built.
- **12 Dec 2026** — **RMD forms re-checked after the plant's changes** (newest entry of each form, test entries
  included): Delta-1 now has `atmosphere-temperature-c` ✅; Water Filter Tank-1 has `back-wash-water-pump-pressure-kg-cm`
  and `blower-pressure-kg-cm` ✅ but its `flow-reading-no-01-m-hr` was removed (Tank-2 still has its own) — asked the
  plant. Motor forms: current removed from ytable, old / new continuous stand, pump house, shriji, vega (the user: no
  current shown there); 20 / 16 R-stand keep current, lost oil-pump-de (left: oil-pump-nde, oil-pump-body — "Motor Oil"
  still to be told); ytable lost unit-2. Critical Equipment: ACB / drive / tail breaker forms now have remote-l-a /
  remote-l-r (to link); transformers still no SEC AMPS. VCB forms: only old `*-kawh-*` fields gone, the report's
  kwh / kvah fields are there. Plant test entries carry remarks "test", so reports skip them (as designed).
- **12 Dec 2026** — Water Filter: the user — Tank-1 "flow reading will not be there" (that row stays blank).
- **12 Dec 2026** — **Motor Temperature Excel updated by the plant** (`Motor_Temperature_Current.xlsx`, repo root,
  gitignored). A column inserted after E (right block now I-M); "Remove This field" written in every CURRENT box except
  Roughing Stand 1 / 2 (matches the forms). Roughing rows: "Motor Oil" replaced by OIL PUMP NDE (F), OIL PUMP BODY (G),
  OIL PUMP DE (H, marked remove) — so both remaining oil readings show. No RMD blocker left except the transformers'
  SEC AMPS (no form box; stays blank). Not built yet.
- **12 Dec 2026** — **All RMD reports built** (the user: SEC AMPS "not needed in the report"; "start building remaining
  reports and finish"). New ready-made formats in RMD's library: **Delta-1** (`rmd_delta`: a row per round — entries
  of Delta-1/2/3 and Power Pack under 60 min apart share a row, a form already in the row starts the next; date, time,
  sizes, atm temp, each tower's hot water / CT / Delta-T, power pack body temp / pressure, checked by, remarks),
  **Water Filter Daily Report** (`rmd_water_filter`: the month, a column per day — days 1–15 top, 16–31 below; each
  day's last reading of both tanks, pump and blower from Tank-1's form; Tank-1 flow reading gone, as decided),
  **Motor Temperature & Current** (`rmd_motor`, from the plant's updated sheet: 80 machines' body / DE / NDE in the
  order of each form's fields; roughing stands also current and oil pump NDE / body; the CURRENT headings and
  "Remove This field" notes over the current-less machines removed; Generate asks Shift, like Bearing; Unit 1 / 2 = the
  forms' unit texts, unit 2 from 20 R/Stand). **Critical Equipment**: Remote L/A / L/R linked (8 cells; blank until the
  plant fills them), SEC AMPS rows removed. Bridge: day dates along a row (`dayDates` with c1 / d1 / d2); a joined list
  (`lists[].join` minutes, cols may name their `form`). Generator: Mechanical forms' fields keyed by full tag (Old / New
  Continuous Stand exist under both departments); RMD_FORM_FIELDS = each form's newest entry's fields. Tests: reports,
  reports-formats, reports-bearing, reports-rmd-remaining e2e all pass against 12 Dec data. Not committed.
- **12 Dec 2026** — **Better loaders everywhere** (the user: the Reports loader "is very ugly"; "do this for all loaders …
  take reference from pellet"). From MSP Pellet (V3, read-only): skeleton rows shaped like the table + a 2 px running
  bar along the top. Now: **Reports** opens on the library's shape in grey (top bar, 8 cards) with a running bar and
  the 4 steps it is on, each ticking off (Mill settings → Data sources → Ready-made → Saved); "can take up to half a
  minute" only after 6 s; an error keeps the shape and says nothing is lost, with Try again; the busy pill restyled
  (spinner, theme colours) and a running bar on top while plant data is read. **App opening**: MSP logo tile, name,
  running bar, "Signing you in with IOsense" (was a ring + "Loading…"). **Alerts** tables and **HSM / RMD conversion
  cost**: `SkeletonTable` (new, visualization/) rows until the first answer (were blank / "Loading…"). KPI notes
  (Production, Yield) and the motor current drawer: a text bar instead of "Loading…". Shared CSS in theme.css
  (`.skel-table`, `.load-bar`). Test: loaders e2e (server slowed on purpose; screenshots) passes; reports, alerts, auth
  e2e pass except 2 already in KNOWN_FAILURES. Not committed.
- **12 Dec 2026** — **RMD live current and speed alerts** (the plant: alerts on the Mill Mimic's live Load and RPM; limits
  they can set; the user: "build the rmd alerts with defaults"). The first sheet sent (Alerts Rolling Mill Division.xlsx)
  was wrong; built from "Electrical Alerts RPM And Current.xlsx" (repo root, gitignored): the 24 Mill Mimic machines,
  each an armature current max (A) and a speed max (rpm), "above" only. `config/limits.ts`: `RMD_LIVE_MACHINES` →
  48 limits in two new groups, "Armature current (live)" / "Motor speed (live)" (approval plant, editable in Settings →
  Limits). `alerts/readings.ts`: `liveRmd` reads, for machines with a limit set only, a 1-minute mean of running status,
  current and speed over the last 6 h (LIVE_HOURS) in one Flux query (~0.4 s), minutes run in full only (a stopped drive
  reads a few A / 0 rpm); stamped IST. Alerts: shipped 2 readings (= minutes) in a row (LIVE_SUSTAIN_MINUTES — a billet's
  bite is a moment), editable per rule; message "Line 1 · S1: armature current 812 A, above the max of 736 A (since 12 Dec
  14:05)"; rules named "Line 1 · S1 — armature current / — speed"; historian down = a data row (source:live). Checked
  against 2 days of real data: highest 1-min means ~345 A / under every rpm max — no alert in normal running (L1 S5–S8,
  L2 S5–S6 did not run). Billet temperature not built: the corrected sheet has only current and RPM. A cleared live alert
  shows for the 6 h window only. Tests: alerts unit (+5), settings unit updated, rmd-live-alerts e2e; alerts e2e passes
  except the known escalation one. Not committed.
- **12 Dec 2026** — **LSM conversion cost panel, as HSM and RMD** (the user: "build the lsm conversion cost panel like rmd and
  hsm"; agreed: 1 replace LSM's CA costing, 2 fill November from the plant's sheet). Sheet `EBIDITA & CONVERSION COST NOV
  LSM.xls` (repo root, gitignored): its current column is November 2026 — ERP production and every loss matched it
  exactly; its "F. End Cut" = the ERP's REJECT_MT. LSM Condition Analytics (`condition/LsmConditionAnalytics.tsx`, own
  screen now; RMS keeps the CA screen): Actual rate · Specific energy · **Conversion cost · Power cost · Losses cost**
  (₹/MT, one row), the sheet as a table (billet and losses, power, other costs, Conversion cost, Total expenses),
  month-by-month drill-down, **Edit costing** (18 fields) → logbook tag `ca-inputs/lsm-costing`. Backend
  `modules/lsm/costing.service.ts` (`GET /api/lsm/costing`), store `GET/POST /api/forms/lsm/costing` (LSM-only by the
  access rule). Rows: billet + burning loss, short length, end cut, miss roll, F. end cut (ERP MT × typed ₹/MT); power =
  Daily Power Consumption Record kWh × ₹/kWh; spares, roll, salary, contract, admin / corporate, H.O., logistic &
  freight, aux power, local admin, automobile (typed ₹, by share of days); sales commission ₹/MT × production; every
  ₹/MT ÷ production; Conversion cost = all but the billet (the sheet's Total Expenses − billet rate). Not shown: the
  sheet's selling price / EBITDA / depreciation / interest (option 1 chosen). Checked locally (not in git): the sheet's
  rates and quantities through the code reproduce every row, conversion and total expenses exactly. November saved
  from the sheet (as asked); the dashboard's November is a little lower: the power form has 29 of 30 November days
  (fewer kWh than the sheet) — flagged on the panel. Power gaps counted to yesterday; a multi-month period with an unsaved month
  shows every ₹ NA, the power row too. Tests: unit lsm-costing (6, made-up figures); e2e lsm-costing (2: both widths ×
  Today / Current Year; November against the API, Edit costing save caught); wiring: the old CA cases moved LSM → RMS;
  the sidebar test now expects Reports (from this morning). Unrelated, not fixed: wiring "LSM management KPIs" (newer
  ERP data, 96.52 vs 96.63). Not committed.
- **12 Dec 2026** — **RMS conversion cost panel, as HSM, RMD and LSM** (the user: "build rms conversion cost panel like rmd
  hsm and lsm"; agreed: 1 replace RMS's CA costing, 2 admin / admin electrical / H.O. / logistic / automobile / spares are
  ₹ per MT, salary / contract / roll ₹ for the month, 3 power = the dashboard's RMS power, 4 ERP losses as entered,
  5 fill November from the sheet with its slips fixed, 6 the bad power entry used as is). Sheet `Cost Sheet RMS
  Main.xlsx` (repo root, gitignored): titled Oct'26 but its production and billet consumed are ERP's November exactly.
  Its slips (not carried): spares typed in the rate column and never multiplied; the per-MT costs typed in the ₹ column;
  sales commission left out of the ₹ total. Its losses spread the whole billet − production gap (the ERP's own loss
  fields are used). Rows: billet, burning loss, end cut, F. end cut (REJECT_MT), miss roll — no short length; power;
  spares, salary, contract, roll, admin, admin / corporate electrical, H.O., logistic, automobile, sales commission.
  **Shared now**: `modules/ca/sheet-costing.ts` (rows, totals, month adding, the period report) for LSM and RMS; contracts
  `SheetCosting*`; frontend `SheetCosting.tsx` + per-mill `LsmCosting.tsx` / `RmsCosting.tsx` configs and one screen
  `SheetMillConditionAnalytics` (LSM and RMS). The CA inputs costing is gone from every mill: `FormMillConditionAnalytics`,
  `CaCosting`, `CaInputs`, `caConfig` removed (git history keeps them; the backend CA service stays — the daily-figure
  alerts use it); `useLastRateDate` moved to its own file. RMS store `ca-inputs/rms-costing` (`GET/POST
  /api/forms/rms/costing`, RMS-only), report `GET /api/rms/costing`. Checked locally (not in git): the sheet's rates and
  quantities through the code give each per-MT row the sheet meant (slips fixed). November saved; **RMS power has a
  bad entry on 17 Nov (VCB-2 about −59.9 million kWh)** — used as is (the user), so November's power, conversion and RMS
  Specific energy read negative until the plant corrects it. Our RMS power (VCB-1 + VCB-2 − shares) is also well below
  the sheet's kWh — the plant to say what their figure includes. Tests: unit rms-costing (5, made-up), lsm-costing still
  6 / 6; e2e sheet-costing (LSM + RMS, 4 pass); wiring: RMS condition analytics card list updated (now passes — off
  KNOWN_FAILURES with the old LSM row), the CA inputs tests removed. Not committed.
- **14 Dec 2026** — **Report Builder user guide** for the plant (the user: "a simple guidebook to setting up a report
  format … for someone not tech savvy"; they cannot open claude.ai links, so files): `docs/guides/Report_Builder_Guide.html`
  (one file, screenshots inside) and `.pdf` (A4, 20 pages). 12 steps (import → keep exact layout → link a box → Calculate /
  Over → a whole column → check / unlink → name, Shared, Save → Library → Generate → download), a "which value to pick"
  table, ready-made formats, a problems table, a one-box reminder. Screenshots from the real RMD screen with a made-up
  sample sheet (not a plant format); a temporary Playwright script took them and was moved out of the repo. Found while
  writing: (1) **"Keep my exact Excel layout" is offered only when the sheet has 3+ merged boxes or 2+ sheets** —
  otherwise the import goes straight to "Detect & map" (the guide says: merge the title and a heading in Excel, import
  again); (2) on import the builder auto-links boxes by their labels and can guess wrong (the sample's empty Unit box
  got the power factor) — the guide says to check and Unlink. Form list refreshes every 6 h, fields every 10 min.
  Committed (28c2721).
- **14 Dec 2026** — **HSM live alerts: roll force, motor current, finishing stand temperature** (plant sheet `ISSUE HSM.xlsx`,
  repo root, gitignored; the user: the one HSM temperature in the historian is the finishing stand; roll force and current
  alert **above** the plant's numbers; RM temperature, F6 temperature and billet heater exit temperature ignored — not in
  the historian or any form). Limits (`config/limits.ts` HSM_LIVE_STANDS, approval plant): roll force R1–R5 345 t, F1–F2
  310 t, F3–F6 345 t; motor current R1–R2 756 A, R3–R4 1040 A, R5 1170 A, F1–F2 1450 A, F3–F6 2160 A; finishing stand
  min 930 °C. Groups "Roll force (live)", "Motor current (live)", "Billet temperature (live)". Reader `liveHsm`
  (alerts/readings.ts), last 6 h like RMD: force and current = **each minute's peak** (the limits sit near pass peaks — R2
  peaked 348 t on 11–14 Dec while a minute's mean never passed ~220 t), raise on 1 minute; temperature
  (`HSM_FINISHING_TEMP`, Finishing Mill · General · Billet_Temperature) = each minute's median of readings above 600 °C
  (it rests near 250 °C with no billet; a billet reads ~910–980 °C), raise after 2 minutes. `LIVE_IDS_OF` per mill,
  `liveSustainOf`; alert wording from the group ("R2: roll force 352 t, above the max of 345 t (since 14 Dec 14:05)").
  Checked on real data (replayed 14 Dec 02:00 UTC: R1 current worst 846 A, finishing stand worst 915 °C). **R1 current
  756 A will alert often**: R1 runs ~675 A and peaked 1,062 A (over 756 A in ~640 minutes of 11–14 Dec) — the plant's
  number, kept as given. Tests: unit alerts +4 (31 pass), settings 13 pass; e2e hsm-live-alerts (Settings tables and
  Alerts rules). Needs a backend + alert sender redeploy. Committed (28ec3b8).
- **14 Dec 2026** — **LSM Sections rolled** (the user: build the section part; agreed it cannot be live). New panel on LSM
  Visualization under Production vs plan / Finished stock: left "Last section entered" (section, billet, date · shift; "Last
  entry · <date>" in amber when it is before the period, e.g. Today before the sheet is filled), right every run of the
  period, newest first (Date · Shift · Section · Billet), scrolling inside the panel; a line under it says it is filled
  after the run, not the section rolling now. Source: LSM Production Sheet (`section`, `billet-size`, `date`, `shift`,
  `start-time` only to place an entry with no shift). A run = back-to-back entries of one date and shift with the same
  section and billet; ordered by date, Day then Night, then the order filed — the typed times are often slips (4 Dec: a DAY
  entry at 03:00, a NIGHT one 13:00 → 23:00), which first mixed Day and Night rows; no section or a "test" remark left out.
  Drill-down (title, last section or a row): the period's runs with the Data source and Formula boxes, as every panel
  (the user, 14 Dec 2026: missed at first). Names as Finished stock by size
  (MC125X65 → MC 125×65, 110X110MM → 110×110 mm). Real data: entries since 2 Sep 2026, 18 sections, sections do change
  within a shift (11 Dec Day: A 65×65×6 then A 65×65×8). Backend `modules/lsm/sections.service.ts`, `GET
  /api/lsm/sections`, contract `LsmSectionsReport`; frontend `components/lsm/LsmSections.tsx` + `lsm.css`. Tests: unit
  lsm-sections (3, made-up); e2e lsm-sections (Today, 1–14 Dec, Current Year × 1366 / 1920, against the API, no
  overflow). Committed (8484540, drill-down 0582662).
- **15 Dec 2026** — **HSM Finished stock drill-down: Received = the day's production** (the plant, via the user: "quantity
  received should be the same number as that day's production"). Cause: Received was Σ QTYRECD of every ledger entry, so it
  also counted **M2M item-to-item transfers** (stock moved from one size code to another — in and out the same day, no new
  steel) and sales returns: 6 Dec production 107.5 MT showed Received 314.9 (207.3 M2M). Now per day (`StockReport.daily`:
  `producedMt` / `dispatchedMt` / `otherMt` / `stockMt`): Received = PROD receipts, Issued = SALE issues, a new column
  **Transfers & returns** = the net of every other entry (M2M in − out, SRET, ISTI/ADJI), signed, "—" when 0; stock at
  end unchanged (adds up: day before + Received − Issued ± Transfers & returns). Formula and Data source boxes say so.
  Checked on real data: Received = the ERP log-sheet production (Production card, ERP figure — not INFLUX) every day since
  1 Apr 2026 but 27 May (89.51 vs 89.50, inside ERP); balance never breaks; 6 Dec 107.54 = Production card. Over Current
  Year Transfers & returns is −550 MT net (more moved out of the counted finished items than in). Files:
  `contracts/erp.ts`, `modules/hsm/erp-kpis.service.ts` (stockReport), `components/drill/StockDrawer.tsx`; wiring e2e header
  updated. Temporary e2e (6 Dec vs the Production card, 1–14 Dec, Current Year, Today × 1366 / 1920, no overflow) passed and
  was moved out. The user had not asked for a change at first — I started one and reverted; made after "ok make the
  change". Needs a backend + frontend redeploy. Committed 15 Dec.
- **16 Dec 2026** — **RMD Edit costing: three plant issues** (the plant, via the user: "fix all three"). (1) **Sales
  commission** "enter 500, it changes to 100; enter 0, 500 still shows": saving worked — Edit costing has an Online and an
  Offline box (saved Dec: Online 0, Offline 500), and the Both column's Cost/Mt is the commission spread over both
  productions (≈232), not a typed rate. The sheet's Mt cell on that row now shows the rate typed: `₹500/MT`; on Both
  `Online ₹0/MT · Offline ₹500/MT` (— when no month is filled); Cost/Mt unchanged. (2) **Coal**: the row is just "Coal
  Consumption" — no "@… kg". (3) **Rates "not updating"** (burning loss saved 3 times on 16 Dec 08:52–09:06; 35,000 kept):
  right after a save the logbook can still return the entry as it was, so the reloaded screen showed the old figures and
  the plant saved again. `costing.store.ts` now remembers each month it has just saved and returns those figures until
  the logbook's entry is at least as new (10 min at most) — all four mills' costing. Save message "The costing now shows
  it." Formula lines updated (sales commission's Mt column; coal no kg/MT). Tests: unit costing-just-saved (2, stubbed
  logbook), rmd-costing 9; e2e rmd-costing (sample: rates on each tab, coal name; real: every tab × Today / Current Year ×
  1366 / 1920) pass; real Dec checked on each tab. Needs a backend + frontend redeploy. Committed 16 Dec.
- **17 Dec 2026** — **Report Builder Save / Save as / Delete failed on the live dashboard** (the plant: "save and save AS
  not working", toast "Not saved: Failed to fetch", RMD and HSM). Cause: the backend's CORS allowed only GET, POST,
  OPTIONS; the builder saves a report with PUT and deletes with DELETE, and on the live site the frontend and backend are
  different origins, so the browser's preflight was refused and the save never sent (live logs 17 Dec: OPTIONS
  `/api/reports/rmd/templates/t_…` answered 204, no PUT ever followed; no PUT/DELETE in any kept log). Never seen in
  testing because dev is one origin. Fix: `plugins/security.ts` methods + PUT, DELETE (only the builder's template save and
  delete use them). Test: api.test CORS — a PUT and a DELETE preflight from the frontend origin list the method (fails on
  the old setting). Needs a backend redeploy. Committed 17 Dec. Note: the dev copy's "VCB-1 Daily Power Register"
  (rmd/t_rs0v0p, no owner) is from my own 15 Dec walkthrough script, not the user's — the user's report was never saved.
- **17 Dec 2026** — **Mill access: "Rolling Mill Dashboards" replaces "All Access"** (the user: "Replace All Access role with
  Rolling Mill Dashboards"). `auth/access.ts` ROLE_MILLS: role 6acdcd79… (Rolling Mill Dashboards, the old shared role) now
  opens every mill; All Access (6ae08f11…) is out and opens no mill — no sign-in with it in the kept live logs. HSM / RMD /
  LSM / RMS roles, the main account and mspsteel@ycp.com unchanged. Test: api.test access — Rolling Mill Dashboards every
  mill, All Access refused (40 pass). Needs a backend redeploy. Committed 17 Dec.
- **17 Dec 2026** — **RMD bearings: continuous stands by rolling size** (the plant's "Rolling Mill Division" sheet: only
  stands 1 … n of a line run at a size, the rest must show NA, never 0; the user: do it on the dashboard, not the form).
  Table in `config/equipment.ts` RMD_STANDS_BY_SIZE: Old Continuous reads its Size 1 — 8 mm OC 1–6, 10 mm OC 1–4, 12 mm
  OC 1–2; New Continuous reads its Size 2 — 10 mm NC 1–8, 12 mm 1–6, 16 mm 1–4, 20 mm 1–2. `rmd/asset.service.ts`
  (standsRun, notRunningField): a stand not running at the entry's size is left out of the readings, hottest, trend,
  history, last-entry date and the alert checker; `notRunning` (contract RmdBearingGroup) lists them for the latest
  entry. UI: Condition trends chart shows the stand with "NA · Not running at 10 mm" (no bars); the Bearing temp
  drill-down has an NA row per stand in stand order, and the rule in its Source/Formula box. A size not in the table
  (blank, or 20 MM typed on the Old line as on 24 Nov) counts every stand, as before. Real data 12 Dec: OC Size 1 =
  10 MM, OC 5–6 typed 0 → NA; lowest reading now 45 °C, not 0. The form is unchanged. Tests: rmd-asset unit (+3),
  e2e rmd-bearings NA test (1 day / month / year, 1366 and 1920; pass). Needs backend + frontend redeploy. Committed 17 Dec.
