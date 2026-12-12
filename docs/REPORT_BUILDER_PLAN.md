# Report Builder — plan (for approval)

Status: **approved 12 Dec 2026. Steps 1–6 done for RMD: data list, values, screen + saving, downloads, all nine RMD formats (Power VCB, Tensile, Quality, Critical Equipment, Conversion Cost, Bearing Temperature, Delta-1, Water Filter, Motor Temperature & Current), Reports on the sidebar of every mill. Left: HSM / LSM / RMS formats when the plant sends them.**

## 1. What we are making

A **Reports** page in each mill's menu where the plant can:

1. upload its own Excel report format, or design one on a blank sheet;
2. link each cell to data (a tag, a form field, an ERP figure or a dashboard KPI), with **how** to calculate it
   (average, min, max, total, first, last …) and **over when** (an hour, a shift, the day, day N, the month, month to date);
3. pick a date → the sheet fills itself with real values;
4. download it as Excel (written into their original file, layout untouched), CSV or PDF.

A format never holds a date, so one format works for every day.

## 2. Where it comes from

Copied from the **MSP Pellet dashboard's Report Builder**: same company GitHub, deployed branch `V3`, commit
`6270fe5` (8 Dec 2026). The copy is a **fixed snapshot**; we never link to Pellet live.

| Pellet part | What we do with it |
|---|---|
| `pellet-frontend/public/report-builder/index.html` (the builder screen, about 3,000 lines) | Copy **unchanged** to `frontend/public/report-builder/` |
| `dark.css` | Copy unchanged |
| `bridge.js` (the connector between their screen and their backend) | Write **our own** `bridge.js`, using theirs as the model |
| `backend/src/reports/catalogue.ts` (the list of linkable data) | Write **our own**: our mills, our tags, our forms, ERP, KPIs |
| `backend/src/reports/engine.ts` (calculates every cell) | Copy the calculation rules (hourly figures, aggregations, entry-time rules) and add our sources |
| `backend/src/reports/store.ts` (saves formats as files, keeps versions) | Copy, with our mill on every format |
| `backend/src/reports/routes.ts` | Copy the routes we use, with our login and per-mill access |
| Pellet's 8 ready-made formats and their hand-written mappings | **Not copied** (Pellet-only); we make our own for RMD |
| Pellet's external report-server hook (`/api/reports/external/*`) | **Not copied** (never finished in Pellet, not needed) |

**Rule:** every change of ours goes in our own `bridge.js`. The one exception: Pellet's screen has three shifts
(A, B, C) written into a few places, and our mills have two (Day, Night, as the dashboard). Those few lines are edited
in the copied file, each marked `MSP edit`, and listed at the top of the file, so a newer Pellet screen can be copied over
and the marked edits made again. When Pellet later
fixes a bug in their screen, we copy the new file over and nothing of ours is lost. The snapshot's source and commit
are written at the top of each copied file and in `DEVLOG.md`.

## 3. Data you can link

| Source | What | Smallest period |
|---|---|---|
| **Influx** | Every tag of the mill seen in the last 30 days, named as the dashboard names it (RMD, HSM, LSM, RMS) | 1 hour |
| **Logbook forms** | Every form of the mill and every field in it, **numbers and text** (OK / GOOD / grade / remarks) | One entry |
| **ERP** | Every daily log-sheet figure we already fetch (production, bypass, short length, power, coal …) | 1 day |
| **Dashboard KPIs** | The figures on the dashboard cards and drill-downs, including the conversion cost table, worked out by **the same backend code** as the dashboard | 1 day |

The ERP gives one figure per day, so ERP and KPI cells can be a day, day N, a month or month to date, but not an
hour or a shift. The builder shows only the periods a source can give.

**Same number everywhere:** a KPI in a report is never recalculated separately. It calls the dashboard's own service,
so a report and the dashboard can never disagree.

## 4. Day and shift times (as the dashboard already uses)

| Mill | Day starts | Day shift | Night shift |
|---|---|---|---|
| HSM | 08:00 | 08:00–20:00 | 20:00–08:00 |
| RMD | 09:00 | 09:00–21:00 | 21:00–09:00 |
| LSM | 09:00 | 09:00–21:00 | 21:00–09:00 |
| RMS | 09:30 | 09:30–21:30 | 21:30–09:30 |

Form entries are placed by **their own date and shift** (a night entry made after midnight counts for the day before),
as Pellet does.

## 5. What we add beyond Pellet (the RMD formats need it)

| Need | Why | Pellet today |
|---|---|---|
| **Text values from forms** (OK, GOOD, FE-550D, remarks) | Critical equipment inspection, Tensile sheet, Delta-T | Numbers only |
| **"One row per entry" tables** — every entry of a form in the period, one per row, with chosen columns | Tensile sheet and Quality report list each sample; Delta-T lists each reading | Not possible |
| **Filters on a cell or table**: size, shift, stand side | Quality report is "for size X, shift Y" | Only Pellet's sample-point groups |
| **Excel's `IFERROR` and `AVERAGE`** in formulas | The Tensile sheet's formulas use them; imports must keep working | Has `IFNULL` / `AVG` only |
| **Shift pick at Generate** (optional, next to the date) | Shift-wise formats | Date only |
| **Safe CSV** — a cell starting with `=` `+` `-` `@` is written so Excel shows it as text | Stops a form remark from running as a formula in Excel | Missing |

## 6. The RMD formats (from the plant, 10 Dec 2026)

| Format | Data it needs | Where the data is | Ready? |
|---|---|---|---|
| Power Consumption VCB-1, 2, 3 (one row per day of the month) | Previous / present / actual kWh and kVAh, power factor | Forms `tmt-electrical-department/power-reading-vcb-1/2/3` | ✅ Yes |
| Water Filter Hourly Report (one column per day of the month) | Pressures, flow, back-wash time for tanks 1 and 2 | Forms `tmt-mechanical/water-filter-tank-1/2` | ✅ Yes, except **back-wash water pump** and **blower** pressure, which are not in the forms |
| Daily Tensile Sheet (one row per sample) | Size, weight, length, loads, strengths, elongation, grade, bend tests, water pressure, valves | Forms `tmt-qc-lab/new-stand-side` and `old-stand-side` | ✅ Yes (needs "one row per entry" and text values) |
| Quality Report RMD (one row per sample, for one size and shift) | Sectional weight, YS, UTS, ratio | Same QC forms | ✅ Yes (needs filters) |
| Conversion Cost Sheet | The RMD costing table | Dashboard costing (already built) | ✅ Yes |
| Delta-1 (cooling tower Delta-T) | Hot water, CT, Delta-T for 3 towers; atmosphere temp; power-pack temp and pressure | Forms `tmt-mechanical/delta-1/2/3` | ⚠️ Partly: **atmosphere temp, power-pack temp and pressure** are not in the forms |
| Motor Temperature & Current | Body temp, bearing temp DE/NDE, current for every motor, pump and blower | **No RMD form** | ❌ Needs a new form |
| Critical Equipment Inspection | Status (GOOD / OK / CHECKED …) for each item of each motor, ACB, drive, transformer | **No RMD form** | ❌ Needs a new form |
| All Bearing Temperature (PDF) | Bearing temperatures | **No RMD form**, and a PDF can't be imported | ❌ Needs a form and an Excel version |

Ready-made formats are shipped **blank** (headings and links only). The plant's own copies carry real test, power and
cost figures, so they stay out of git (`Report Builder Format.zip` is gitignored).

## 7. Safety and load

- **Per-mill access, checked on the server** for every request (data list, values, formats), not just hidden on screen.
- **Limits:** imported file size, format size, and cells per report (Pellet's cap: 25,000 values).
- **Influx:** read as hourly figures once and reused (Pellet's hour cache), through our existing Influx guard, so a
  big report can't slow the dashboard.
- **Screen:** the copied screen escapes text before showing it (checked); our bridge keeps that.
- **Formats saved as files** on the server (`backend/data/reports/`, outside git, as Pellet). When the app moves to
  MSP's own server, this folder must be copied with it — added to the move notes.

## 8. Steps — each one tested before the next

| Step | What | Done when |
|---|---|---|
| **1. Data list** | Backend catalogue for the 4 mills: Influx, forms (numbers + text), ERP, KPIs | The RMD list shows the VCB, water-filter, QC and Delta forms with all their fields, the ERP log-sheet fields and the costing rows; an HSM user gets only HSM |
| **2. Values** | The calculation engine with our day/shift times, entry lists, filters | Unit tests with hand-worked numbers pass for every aggregation, every period and each mill's day start; an ERP day figure matches the dashboard card for that day |
| **3. Screen + saving** | Copied screen + our bridge inside a Reports page per mill; save, private / shared, versions | Import an RMD format, link cells, save, reopen: layout identical; page works at 1366 and 1920 wide, light and dark, no console errors |
| **4. Downloads** | Excel into the original file, safe CSV, PDF / print | A downloaded Excel opens in Excel with the plant's layout, merges and formulas intact |
| **5. RMD ready-made formats** | The 5 ready formats from section 6, linked and shipped blank | Each generated for a past date; every value checked against the form entries / dashboard for that date (Playwright + a check list) |
| **6. Turn on** | Reports appears in the menu | All the above pass; DEVLOG and `iosense.md` updated |

The Reports menu stays hidden until step 6.

## 9. Not in version 1

Scheduling and email; server-side PDF; viewer / author / admin roles; Pellet's external report-server hook.

## 10. Open points for the plant

1. **Motor Temperature & Current** and **Critical Equipment Inspection**: the plant needs to make these RMD forms
   (we can give them a form spec, as for the HSM delay form).
2. **Delta-T**: add atmosphere temp, power-pack body temp and pressure to the `delta` forms, or drop those columns
   from the format.
3. **Water filter**: add back-wash water pump and blower pressure to a water-filter form, or drop those rows.
4. **Bearing temperature**: send the Excel format (not the PDF), and make an RMD bearing-temperature form.
