"""
RMD ready-made report formats (docs/REPORT_BUILDER_PLAN.md step 5; the user, 12 Dec 2026: "build the formats which have
no blockers"). Reads the plant's own Excel formats (Report Builder Format Forms & Dashboard.zip — gitignored, they carry
real figures) and writes, for each format with no blocker:

  frontend/public/report-builder/defaults/rmd/<id>.xlsx   the plant's layout, BLANK: every reading, figure, name and
                                                           date taken out (asserted below), the plant's yellow
                                                           "where the data comes from" notes removed
  frontend/public/report-builder/defaults/rmd/<id>.json   which cell reads which source (bridge.js applies it)

Usage (from the repo root, with the zip unpacked anywhere; the Bearing Temperature sheet came on its own, 12 Dec 2026):
    python3 docs/report-builder-rmd-formats.py "<unpacked>/Report Builder Format" Bearing_Temperature_Sheet.xlsx \
        Motor_Temperature_Current.xlsx
  (the Bearing and the plant's updated Motor sheets came on their own, 12 Dec 2026). RMD_FORM_FIELDS: each form's
  fields as its newest entry lists them, in order, keyed by the Electrical form's name / the Mechanical form's tag (the Motor forms' fields are read in that order).

Formats: Power Consumption VCB-1,2,3 (a month, a row per day), Daily Tensile Sheet and Quality Report RMD (a row per
QC sample, by size and shift), Critical Equipment Inspection (the day's last status of each item), Conversion Cost
Sheet (the dashboard's costing table, month to date), Bearing Temperature (the day's or a shift's last reading of each
bearing and oil tank), Delta-1 (a row per round of the cooling tower readings), Water Filter (the month, a column per
day), Motor Temperature & Current (the day's or a shift's last reading of each motor).
"""
import copy
import datetime
import json
import os
import sys

import openpyxl
from openpyxl.utils import get_column_letter

SRC = sys.argv[1]
BEARING_XLSX = sys.argv[2] if len(sys.argv) > 2 else None
MOTOR_XLSX = sys.argv[3] if len(sys.argv) > 3 else None
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'frontend', 'public', 'report-builder', 'defaults', 'rmd')
os.makedirs(OUT, exist_ok=True)

QC_FORMS = ['tmt-qc-lab_new-stand-side', 'tmt-qc-lab_old-stand-side']
VCB = lambda n: f'tmt-electrical-department_power-reading-vcb-{n}'


def key(r, c):
    """Template cell key: sheet 0, zero-based row and column."""
    return f'0|{r - 1},{c - 1}'


def col(letter):
    return openpyxl.utils.column_index_from_string(letter)


def drop_note(ws, letter):
    """The plant's yellow side note ("Forms Electrical (Rolling Mill Division) TMT"): not part of the report."""
    for m in list(ws.merged_cells.ranges):
        if m.min_col == col(letter) and m.max_col == col(letter):
            ws.unmerge_cells(str(m))
    for row in ws.iter_rows(min_col=col(letter), max_col=col(letter)):
        for c in row:
            c.value = None
            c.fill = openpyxl.styles.PatternFill(fill_type=None)


def copy_row_style(ws, src_row, dst_row, last_col):
    for c in range(1, last_col + 1):
        s, d = ws.cell(src_row, c), ws.cell(dst_row, c)
        d._style = copy.copy(s._style)
    ws.row_dimensions[dst_row].height = ws.row_dimensions[src_row].height


def assert_blank(ws, allowed_numbers=()):
    """No plant figure, reading or date left: numbers only where listed (serial numbers), no dates at all."""
    for row in ws.iter_rows():
        for c in row:
            v = c.value
            if isinstance(v, (datetime.date, datetime.datetime)):
                raise SystemExit(f'{ws.title}!{c.coordinate}: a date is left in the blank format')
            if isinstance(v, (int, float)) and c.coordinate not in allowed_numbers:
                raise SystemExit(f'{ws.title}!{c.coordinate}: a figure is left in the blank format')


def save(fid, wb, spec):
    # No person's name from the plant's file (author, last saved by) goes into the shipped copy.
    p = wb.properties
    p.creator = p.lastModifiedBy = 'MSP Rolling Mill dashboard'
    p.title = p.subject = p.description = p.keywords = p.category = None
    wb.save(os.path.join(OUT, f'{fid}.xlsx'))
    with open(os.path.join(OUT, f'{fid}.json'), 'w') as f:
        json.dump({'id': fid, 'file': f'{fid}.xlsx', **spec}, f, indent=1)
    print('wrote', fid, len(spec.get('cellBinds', {})), 'linked cells', len(spec.get('msp', {}).get('lists', [])), 'lists')


# --------------------------------------------------------------------------- Power Consumption VCB-1, 2, 3

def power_vcb():
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Electrical', 'Power Consumption VCB-1,2,3 TMT.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'Y')
    ws['C1'] = 'RMD DAILY ENERGY CONSUMPTION FOR THE MONTH OF'
    binds = {}
    # Each VCB: date, previous kWh, present kWh, actual kWh, previous kVAh, present kVAh, actual kVAh, power factor.
    blocks = [(1, 'A'), (2, 'I'), (3, 'Q')]
    for n, first in blocks:
        c0 = col(first)
        L = lambda i: get_column_letter(c0 + i)
        for day in range(1, 32):
            r = 4 + day
            for i in range(0, 8):
                ws.cell(r, c0 + i).value = None
            # The day's first previous reading and last present reading; actual = present − previous, as the sheet.
            for i, field, agg in [(1, f'previous-kwh-vcb-{n}', 'first'), (2, f'present-kwh-vcb-{n}', 'last'),
                                  (4, f'previous-kvah-vcb-{n}', 'first'), (5, f'present-kvah-vcb-{n}', 'last')]:
                binds[key(r, c0 + i)] = {'type': 'lab', 'form': VCB(n), 'field': field, 'group': None, 'agg': agg, 'per': 'dom', 'dom': day}
            ws[f'{L(3)}{r}'] = f'=IFERROR(IF({L(1)}{r}>0,IF({L(2)}{r}>0,{L(2)}{r}-{L(1)}{r},""),""),"")'
            ws[f'{L(6)}{r}'] = f'=IFERROR(IF({L(4)}{r}>0,IF({L(5)}{r}>0,{L(5)}{r}-{L(4)}{r},""),""),"")'
            ws[f'{L(7)}{r}'] = f'=IFERROR(IF({L(6)}{r}>0,{L(3)}{r}/{L(6)}{r},""),"")'
    assert_blank(ws)
    save('rmd_power_vcb', wb, {
        'name': 'Power Consumption VCB-1, 2, 3 TMT', 'category': 'Electrical',
        'description': 'The month, a row per day: each VCB\'s previous and present kWh / kVAh from the Power Reading VCB forms; actual and power factor by the sheet\'s formulas.',
        'cellBinds': binds,
        'msp': {
            'texts': [{'s': 0, 'r': 0, 'c': 2, 'text': 'RMD DAILY ENERGY CONSUMPTION FOR THE MONTH OF {MONTH}'}],
            'dayDates': [{'s': 0, 'r1': 4, 'c': col(first) - 1} for _, first in blocks],
        },
    })


# --------------------------------------------------------------------------- QC lists: tensile and quality report

LIST_ROWS = 50


def tensile():
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Quality', 'Daily Tensile Sheet.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'U')
    ws['A4'] = 'Date:-'
    ws['O4'] = 'Size:-'
    ws['R4'] = 'Shift:-'
    first = 7
    for i in range(LIST_ROWS):
        r = first + i
        if r > 8:
            copy_row_style(ws, 8, r, 20)
        for c in range(1, 21):
            ws.cell(r, c).value = None
        # The sheet's own formulas; a row with no sample stays blank (IFERROR around the two that had none).
        ws[f'E{r}'] = f'=IFERROR(C{r}/D{r},"")'
        ws[f'F{r}'] = f'=IFERROR(IF(E{r}>0,E{r}/0.00785,""),"")'
        ws[f'H{r}'] = f'=IFERROR((G{r}*1000)/F{r},"")'
        ws[f'J{r}'] = f'=IFERROR((I{r}*1000)/F{r},"")'
        ws[f'K{r}'] = f'=IFERROR(IF(F{r}>0,5.65*SQRT(F{r}),""),"")'
        ws[f'M{r}'] = f'=IFERROR(((L{r}-K{r})*100)/K{r},"")'
        ws[f'Q{r}'] = f'=IFERROR(J{r}/H{r},"")'
    assert_blank(ws)
    cols = [{'c': 0, 'kind': 'sr'}] + [{'c': col(L) - 1, 'field': f} for L, f in [
        ('B', 'size-mm'), ('C', 'weight-g'), ('D', 'length-mm'), ('G', 'yield-load-kn'), ('I', 'uts-load-kn'),
        ('L', 'final-gauge-length-mm'), ('N', 'grade'), ('O', 'bend-test'), ('P', 'rebend-test'),
        ('R', 'water-pressure-kg-cm'), ('S', 'no-of-control-valve-open'), ('T', 'remarks')]]
    save('rmd_tensile', wb, {
        'name': 'Daily Tensile Report', 'category': 'Quality',
        'description': 'A row per tensile sample of the day (QC lab, new and old stand side), for one size and shift if picked; strengths, elongation and ratio by the sheet\'s formulas.',
        'cellBinds': {},
        'msp': {
            'filters': ['shift', 'size'],
            'texts': [{'s': 0, 'r': 3, 'c': 0, 'text': 'Date:- {date}'}, {'s': 0, 'r': 3, 'c': 14, 'text': 'Size:-{size}'},
                      {'s': 0, 'r': 3, 'c': 17, 'text': 'Shift:- {shift}'}],
            'lists': [{'s': 0, 'r1': first - 1, 'rows': LIST_ROWS, 'forms': QC_FORMS, 'sizeField': 'size-mm', 'cols': cols}],
        },
    })


def quality():
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Quality', 'Quality Report RMD.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'H')
    ws['A4'] = 'Date:-'
    ws['A5'] = 'Size:-'
    ws['D5'] = 'Shift:-'
    first = 7
    for i in range(LIST_ROWS):
        r = first + i
        if r > 8:
            copy_row_style(ws, 8, r, 7)
        for c in range(1, 8):
            ws.cell(r, c).value = None
    assert_blank(ws)
    cols = [{'c': 0, 'kind': 'sr'}, {'c': 1, 'kind': 'date'}] + [{'c': col(L) - 1, 'field': f} for L, f in [
        ('C', 'sectional-weight-kg-m'), ('D', 'yield-strength-n-mm'), ('E', 'ultimate-tensile-stremgth-n-mm'), ('F', 'ratio'), ('G', 'remarks')]]
    save('rmd_quality', wb, {
        'name': 'Quality Report RMD', 'category': 'Quality',
        'description': 'A row per QC sample of the day for one size and shift: sectional weight, yield and tensile strength, ratio (QC lab, new and old stand side).',
        'cellBinds': {},
        'msp': {
            'filters': ['shift', 'size'],
            'texts': [{'s': 0, 'r': 3, 'c': 0, 'text': 'Date:- {date}'}, {'s': 0, 'r': 4, 'c': 0, 'text': 'Size:- {size}'},
                      {'s': 0, 'r': 4, 'c': 3, 'text': 'Shift:- {shift}'}],
            'lists': [{'s': 0, 'r1': first - 1, 'rows': LIST_ROWS, 'forms': QC_FORMS, 'sizeField': 'size-mm', 'cols': cols}],
        },
    })


# --------------------------------------------------------------------------- Critical Equipment Inspection

# Section title on the sheet → its form and the prefix of its fields.
SECTIONS = {
    '2000HP SLP MOTOR & LRS-1': ('2000hp-slp-motor-and-lrs-1', ['2000hp-slp-motor-lrs-1-', '2000hp-slip-motor-lrs-1-']),
    '1250HP SLP MOTOR & LRS-2': ('1250-hp-slp-motor-and-lrs-2', ['1250hp-slip-motor-lrs-2-']),
    '800HP SLP MOTOR & LRS-3': ('800hp-slp-motor-and-lrs-3', ['800hp-slip-motor-lrs-3-']),
    'DC CONTINUOUS DRIVE- 1 TO 6': ('dc-continuous-drive-1-to-6', ['dc-motor-drives-1-']),
    'DC CONTINUOUS DRIVE- 1 TO 8': ('dc-continuous-drive-1-to-8', ['new-dc-motor-drives-1-']),
    'DC CONTINUOUS DRIVE- PINCH': ('dc-continuous-drive-pinch', ['dc-continous-drive-pinch-']),
    'DC CONTINUOUS SHEAR - 1 TO 2': ('dc-continuous-shear-1-to-2', ['dc-continous-shear-1-']),
    '5000AMP ACB- ROUGHING-1': ('5000amp-acb-roughing-1', ['5000amp-acb-roughing-1-']),
    '2000AMP ACB- ROUGHING-2': ('2000amp-acb-roughing-2', ['2000amp-acb-roughing-2-']),
    '1250AMP ACB- INTER': ('1250amp-acb-inter', ['1250amp-acb-inter-2-']),
    'TAIL BREAKER 1 TO 2': ('tail-breaker-1-and-2', ['tail-breaker-1-']),
    '3 MVA TRANSFORMER - 1 NO': ('transformer', ['3-mva-1-status-']),
    '3 MVA TRANSFORMER - 2 NO': ('transformer', ['3-mva-2-status-']),
    '4.5 MVA TRANSFORMER - 2 NO': ('transformer', ['4-5-mva-1-status-']),
}
# An item's name on the sheet → the field endings the forms use for it.
ITEM = {
    'SLIP RING': ['slip-ring'], 'CARBON BRUSH': ['carbon-brush'], 'OIL LEVEL': ['oil-level'], 'GREASE': ['grease'],
    'SOUND': ['sound'], 'EARTHING': ['earthing'], 'VIBRATION': ['vibration'], 'WATER LEVEL': ['water-level'],
    'FINGER CONTACT': ['finger-contact'], 'RELAYS SETTING': ['relays-setting'], 'HEALTHY CONDITION': ['healthy-condition'],
    'AMPS. IN': ['amps-in', 'amp-in'], 'AMPS. IL': ['amp-il', 'amps-il'], 'VOLTS IN NO LOAD': ['volit-in-no-load', 'volts-in-no-load'],
    'VOLTS IN LOAD': ['volit-load', 'volts-in-load'], 'INDICATOR': ['indicators', 'indicator'], 'INDICATIONS': ['indicator'],
    'RESET': ['reset'], 'CLEANING': ['cleaning'], 'SOLENOID COIL': ['solenoid-coil'], 'WINDING TEMP': ['winding-temp'],
    'OIL TEMP': ['oil-temp'], 'SILICA GEL': ['silica-gel'], 'LEAKAGE': ['leakage'],
    # Added to the forms on 12 Dec 2026 (the drives' forms call their L/A "remote-l-r").
    'REMOTE L/A': ['remote-l-a', 'remote-l-r'], 'REMOTE L/R': ['remote-l-r', 'remote-l-a'],
}
# On the plant's sheet but not wanted in the report (the user, 12 Dec 2026: SEC AMPS "not needed in the report").
DROPPED_ITEMS = {'SEC AMPS'}


def critical(fields_of):
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Electrical', 'CRITICAL EQUIPMENT INSPECTION.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'L')
    for a in ['B2', 'D2', 'F2']:
        ws[a] = None
    binds, missing = {}, []
    titles = {}
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.strip() in SECTIONS:
                titles[(c.row, c.column)] = c.value.strip()
    for (r0, c0), title in titles.items():
        form, prefixes = SECTIONS[title]
        r = r0 + 1
        while True:
            name = ws.cell(r, c0).value
            if name is None or (isinstance(name, str) and name.strip() in SECTIONS):
                break
            label = str(name).strip().upper()
            status = ws.cell(r, c0 + 1)
            if label in DROPPED_ITEMS:
                ws.cell(r, c0).value = None
                status.value = None
            elif label not in ('EQUIPMENT NAME',):
                status.value = None
                want = [p + e for p in prefixes for e in ITEM.get(label, [])]
                hit = next((f for f in want if f in fields_of.get(form, [])), None)
                if hit:
                    binds[key(r, c0 + 1)] = {'type': 'lab', 'form': f'tmt-electrical-department_{form}', 'field': hit, 'group': None, 'agg': 'last', 'per': 'day'}
                else:
                    missing.append(f'{title} · {label}')
            r += 1
    # The status cells held the plant's Google-Sheets look-ups: none is kept.
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.startswith('='):
                c.value = None
    # The shift the inspection was filed in: the day's last entry of the first motor's form.
    binds[key(2, 6)] = {'type': 'lab', 'form': 'tmt-electrical-department_2000hp-slp-motor-and-lrs-1', 'field': 'shift', 'group': None, 'agg': 'last', 'per': 'day'}
    assert_blank(ws)
    save('rmd_critical_equipment', wb, {
        'name': 'Critical Equipment Inspection', 'category': 'Electrical',
        'description': 'The day\'s last status of every item of the slip-ring motors, ACBs, DC drives, shear, tail breaker and transformers (TMT Electrical forms).',
        'cellBinds': binds,
        'msp': {'texts': [{'s': 0, 'r': 1, 'c': 1, 'text': '{date}'}], 'unlinked': missing},
    })
    if missing:
        print('  no form field for:', '; '.join(missing))


# --------------------------------------------------------------------------- Bearing Temperature

MECH = lambda f: f'tmt-mechanical_{f}'
# Top half: Flywheel C/D, Reduction gear E/F, Pinion gear G(:H)/I(:J), D side then ND side; bearing 1 has no "-bN" in
# the form's field names. A bearing the sheet leaves without a flywheel / pinion (merged blank) has none in the form.
TOP = [  # (first row, form, bearings, which parts each bearing has)
    (7, '20-inch-r-stand', [('', 'frp'), ('-b2', 'rp'), ('-b3', 'rp')]),
    (10, '16-inch-r-stand', [('', 'frp'), ('-b2', 'rp'), ('-b3', 'rp')]),
    # Intermill bearings 1-3 have a second pinion gear: the sheet's otherwise merged H (D side) and J (ND side).
    (13, 'intermill', [('', 'frps'), ('-b2', 'rps'), ('-b3', 'rps'), ('-b4', 'r'), ('-b5', 'r')]),
]
TOP_COLS = {'f': ('flywheel', 'C', 'D'), 'r': ('reduction-gear', 'E', 'F'), 'p': ('pinion-gear', 'G', 'I'), 's': ('pinion-gear-set-2', 'H', 'J')}
# The oil tank list (Stand Name G, Temperature I:J) -> the Oil Tank Temperature form.
OIL = {20: '20-r-stand-c', 21: '16-r-stand-c', 22: 'intermill-c', 23: 'new-continuous-stand-1-2-c',
       24: 'new-continuous-stand-3-4-c', 25: 'new-continuous-stand-5-6-c', 26: 'new-continuous-stand-7-8-c',
       27: 'old-continuous-stand-1-2-c', 28: 'old-continuous-stand-3-4-c', 29: 'old-continuous-stand-5-6-c'}


def bearing(fields_of):
    wb = openpyxl.load_workbook(BEARING_XLSX)
    ws = wb.worksheets[0]
    binds, missing = {}, []

    def bind(r, c, form, field):
        if field not in fields_of.get(f'tmt-mechanical/{form}', []):
            missing.append(f'{form} · {field}')
            return
        ws.cell(r, c).value = None
        binds[key(r, c)] = {'type': 'lab', 'form': MECH(form), 'field': field, 'group': None, 'agg': 'last', 'per': 'day'}

    for r0, form, bearings in TOP:
        for i, (b, parts) in enumerate(bearings):
            for p in parts:
                part, d, nd = TOP_COLS[p]
                bind(r0 + i, col(d), form, f'{part}{b}-d-side-c')
                bind(r0 + i, col(nd), form, f'{part}{b}-nd-side-c')
    # Bottom half: each continuous stand has bearings 1 and 2 (two rows): Reduction gear C/D, Pinion gear E/F.
    for kind, n_stands, r0 in [('old', 6, 20), ('new', 8, 32)]:
        form = f'{kind}-continuous-stand'
        for n in range(1, n_stands + 1):
            for i, b in enumerate(['', '-b2']):
                r = r0 + 2 * (n - 1) + i
                for part, d, nd in [('reduction-gear', 'C', 'D'), ('pinion-gear', 'E', 'F')]:
                    bind(r, col(d), form, f'{kind}-c-stand-{n}-{part}{b}-d-side-c')
                    bind(r, col(nd), form, f'{kind}-c-stand-{n}-{part}{b}-nd-side-c')
    for r, field in OIL.items():
        bind(r, col('I'), 'oil-tank-temperature', field)
    # Header: the time and size of the 20" R-stand reading (the first stand on the sheet).
    bind(4, col('H'), '20-inch-r-stand', 'time')
    bind(4, col('J'), '20-inch-r-stand', 'size-1-mm')
    if missing:
        raise SystemExit('Bearing Temperature: no form field for ' + '; '.join(missing))
    for a in ['B4', 'E4']:
        ws[a] = None
    assert_blank(ws, allowed_numbers={f'B{r}' for r in range(7, 48)})
    save('rmd_bearing', wb, {
        'name': 'Bearing Temperature', 'category': 'Mechanical',
        'description': 'Every bearing\'s D / ND side temperature of the R-stands, intermill (both pinion gears) and continuous stands, and each oil tank: the day\'s last reading, or the picked shift\'s (TMT Mechanical forms).',
        'cellBinds': binds,
        'msp': {'filters': ['shift'], 'texts': [{'s': 0, 'r': 3, 'c': 1, 'text': '{shift}'}, {'s': 0, 'r': 3, 'c': 4, 'text': '{date}'}]},
    })


# --------------------------------------------------------------------------- Delta-1 (cooling tower Delta-T)

def thin_box(ws, r, c1, c2):
    side = openpyxl.styles.Side(style='thin', color='999999')
    for c in range(c1, c2 + 1):
        cell = ws.cell(r, c)
        cell.border = openpyxl.styles.Border(left=side, right=side, top=side, bottom=side)
        cell.alignment = openpyxl.styles.Alignment(horizontal='center', vertical='center')


DELTA_ROWS = 30


def delta(fields_of):
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Mechanical', 'Delta - 1.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'S')
    first = 4
    for i in range(DELTA_ROWS):
        thin_box(ws, first + i, 1, 18)
    thin_box(ws, 2, 18, 18)
    D = lambda n: f'tmt-mechanical_delta-{n}'
    PP = 'tmt-mechanical_power-pack'
    # Columns: Date, Time, Size 1, Size 2, Atm temp, then Hot water / CT (cold water) / Delta T per cooling tower,
    # power pack body temp / pressure, Responsible (checked by), Remark.
    cols = [{'c': 0, 'kind': 'date'}, {'c': 1, 'kind': 'time'}, {'c': 2, 'field': 'size-1-mm'}, {'c': 3, 'field': 'size-2-mm'},
            {'c': 4, 'form': D(1), 'field': 'atmosphere-temperature-c'}]
    for n in (1, 2, 3):
        c0 = 5 + 3 * (n - 1)
        cols += [{'c': c0, 'form': D(n), 'field': 'hot-water-c'}, {'c': c0 + 1, 'form': D(n), 'field': 'cold-water-c'},
                 {'c': c0 + 2, 'form': D(n), 'field': f'delta-t-{n}'}]
    cols += [{'c': 14, 'form': PP, 'field': 'body-temperatue-c'}, {'c': 15, 'form': PP, 'field': 'pressure-bar'},
             {'c': 16, 'field': 'checked-by'}, {'c': 17, 'field': 'remarks'}]
    for x in cols:
        if 'form' in x:
            assert x['field'] in fields_of.get('tmt-mechanical/' + x['form'].split('_', 1)[1], []), x
    assert_blank(ws)
    save('rmd_delta', wb, {
        'name': 'Delta-1 (Cooling Tower Delta-T)', 'category': 'Mechanical',
        'description': 'A row per round of readings of the day: the 3 cooling towers\' hot water, CT and Delta-T, atmosphere temperature (Delta-1 form) and the power pack (Power Pack form). Readings under an hour apart share a row.',
        'cellBinds': {},
        'msp': {
            'texts': [{'s': 0, 'r': 1, 'c': 17, 'text': '{date}'}],
            'lists': [{'s': 0, 'r1': first - 1, 'rows': DELTA_ROWS, 'join': 60,
                       'forms': [D(1), D(2), D(3), PP], 'cols': cols}],
        },
    })


# --------------------------------------------------------------------------- Water Filter (daily report of the month)

def water_filter(fields_of):
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Mechanical', 'WATER FILTER HOURLY REPORT.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'U')
    for extra in wb.worksheets[1:]:
        wb.remove(extra)  # the plant's two empty sheets
    T = lambda n: f'water-filter-tank-{n}'
    rows_of = lambda n: [f'service-in-no-0{n}-kg-cm', f'service-out-no-0{n}-kg-cm', f'air-release-valve-no-0{n}-kg-cm',
                         f'back-wash-in-no-0{n}-kg-cm', f'back-wash-out-no-0{n}-kg-cm', f'air-sc-no-0{n}-kg-cm',
                         f'rinse-no-0{n}-kg-cm', f'air-reciever-tank-no-{n}-kg-cm', f'back-wash-time-of-filter-no-0{n}-hour']
    # (first row of tank 1, header row, first day, last day, first date column): days 1–15 on top, 16–31 below.
    blocks = [(5, 3, 1, 15), (36, 34, 16, 31)]
    binds = {}
    texts, day_dates = [], []
    for r1, hdr, d1, d2 in blocks:
        lines = [(r1 + i, T(1), f) for i, f in enumerate(rows_of(1))]
        lines += [(r1 + 10 + i, T(2), f) for i, f in enumerate(rows_of(2))]
        # Back-wash water pump and blower: listed once under both tanks; their boxes are in Tank-1's form.
        lines += [(r1 + 19, T(1), 'back-wash-water-pump-pressure-kg-cm'), (r1 + 20, T(1), 'blower-pressure-kg-cm')]
        for r, form, field in lines:
            assert field in fields_of.get(f'tmt-mechanical/{form}', []), (form, field)
            for day in range(d1, d2 + 1):
                c = col('D') + day - d1
                ws.cell(r, c).value = None
                binds[key(r, c)] = {'type': 'lab', 'form': f'tmt-mechanical_{form}', 'field': field, 'group': None, 'agg': 'last', 'per': 'dom', 'dom': day}
        for day in range(d1, d2 + 1):
            ws.cell(hdr, col('D') + day - d1).value = None
        day_dates.append({'s': 0, 'r': hdr - 1, 'c1': col('D') - 1, 'd1': d1, 'd2': d2})
        ws.cell(hdr - 1, 2).value = None
        texts.append({'s': 0, 'r': hdr - 2, 'c': 1, 'text': '{MONTH}'})
    assert_blank(ws, allowed_numbers={f'A{r}' for r in range(5, 57)})
    save('rmd_water_filter', wb, {
        'name': 'Water Filter Daily Report', 'category': 'Mechanical',
        'description': 'The month, a column per day: each day\'s last reading of both water filter tanks, the back-wash water pump and the blower (Water Filter Tank-1 / Tank-2 forms).',
        'cellBinds': binds,
        'msp': {'texts': texts, 'dayDates': day_dates},
    })


# --------------------------------------------------------------------------- Motor Temperature & Current

# (column of the machine names, first value column, rows, form): each machine = body temp, bearing DE, bearing NDE
# (current is gone from these forms, the plant's sheet: "Remove This field").
MOTOR_SECTIONS = [('A', 'B', range(6, 20), 'ytable'), ('A', 'B', range(22, 40), 'pump-house'),
                  ('I', 'J', range(6, 18), 'old-continuous-stand'), ('I', 'J', range(20, 36), 'new-continuous-stand'),
                  ('I', 'J', range(38, 48), 'shriji-system'), ('I', 'J', range(50, 60), 'vega-system')]
TEXT_FIELDS = {'date', 'time', 'shift', 'unit-1', 'unit-2', 'remarks'}


def motor(fields_of):
    wb = openpyxl.load_workbook(MOTOR_XLSX)
    ws = wb.worksheets[0]
    drop_note(ws, 'N')
    for row in ws.iter_rows():
        for c in row:
            v = c.value
            if isinstance(v, str) and (v.startswith('=') or 'remove this field' in v.lower()):
                c.value = None
    # The CURRENT heading over the machines whose current is gone (all but the roughing stands, rows 46 / 49).
    for row in ws.iter_rows(min_col=col('E'), max_col=col('M')):
        for c in row:
            if isinstance(c.value, str) and c.value.strip() == 'CURRENT' and not (c.column == col('E') and c.row >= 46):
                c.value = None
    binds = {}
    E = lambda f: f'tmt-electrical-department_{f}'

    def bind(r, c, form, field):
        assert field in fields_of.get(form, []), (form, field)
        binds[key(r, c)] = {'type': 'lab', 'form': E(form), 'field': field, 'group': None, 'agg': 'last', 'per': 'day'}

    pairs = []
    for name_col, first_col, rows, form in MOTOR_SECTIONS:
        names = [(r, ws[f'{name_col}{r}'].value) for r in rows if ws[f'{name_col}{r}'].value]
        flds = [f for f in fields_of[form] if f not in TEXT_FIELDS]
        groups = [flds[i:i + 3] for i in range(0, len(flds), 3)]
        assert len(groups) == len(names) and all(len(g) == 3 for g in groups), (form, len(groups), len(names))
        for (r, name), (body, de, nde) in zip(names, groups):
            assert 'body-temp' in body and de.split('-')[-1] in ('de',) or '-de' in de and '-nde' not in de, (form, de)
            assert '-nde' in nde, (form, nde)
            for i, f in enumerate((body, de, nde)):
                bind(r, col(first_col) + i, form, f)
            pairs.append(f'{name.strip()} = {body}')
    # Roughing stands: body, bearing DE / NDE, current, oil pump NDE, oil pump body (oil pump DE removed: blank).
    for r, form, n in [(47, '20-r-stand', 1), (50, '16-r-stand', 2)]:
        for c, f in [('B', f'roughing-{n}-body-temp'), ('C', f'roughing-{n}-body-bearning-temp-de'),
                     ('D', f'roughing-{n}-body-bearning-temp-nde'), ('E', f'roughing-{n}-current'),
                     ('F', f'roughing-{n}-oil-pump-nde'), ('G', f'roughing-{n}-oil-pump-body')]:
            bind(r, col(c), form, f)
    # Header: time and unit 1 of the YTABLE reading; unit 2 of the 20 R/Stand's (only the R/Stand forms keep unit 2).
    bind(4, col('B'), 'ytable', 'time')
    bind(2, col('D'), 'ytable', 'unit-1')
    bind(3, col('D'), '20-r-stand', 'unit-2')
    assert_blank(ws)
    save('rmd_motor', wb, {
        'name': 'Motor Temperature & Current', 'category': 'Electrical',
        'description': 'Every motor, pump and blower\'s body and bearing DE / NDE temperature (current and oil pump readings for the roughing stands): the day\'s last reading, or the picked shift\'s (TMT Electrical forms).',
        'cellBinds': binds,
        'msp': {'filters': ['shift'], 'texts': [{'s': 0, 'r': 1, 'c': 1, 'text': '{date}'}, {'s': 0, 'r': 2, 'c': 1, 'text': '{shift}'}]},
    })
    print('  ' + '\n  '.join(pairs))


# --------------------------------------------------------------------------- Conversion Cost Sheet

COST_ROWS = {8: 'missRoll', 9: 'endCut', 10: 'chipOff', 11: 'burningLoss', 12: 'shortLength', 13: 'power', 14: 'roll', 15: 'store',
             16: 'branding', 17: 'salary', 18: 'contractor', 19: 'loading', 20: 'coal', 21: 'pci', 22: 'reheating', 23: 'salesCommission'}
LOSSES = {'missRoll', 'endCut', 'chipOff', 'burningLoss', 'shortLength'}
OFFLINE_ONLY = {'coal', 'pci', 'reheating'}


def conversion():
    wb = openpyxl.load_workbook(os.path.join(SRC, 'Production', 'Conversion_Cost_Sheet.xlsx'))
    ws = wb.worksheets[0]
    drop_note(ws, 'L')
    ws['A1'] = 'CONVERSION COST -'
    ws['B4'] = None
    ws['B20'] = 'Coal Consumption'
    for r in range(5, 25):
        for c in range(3, 12):
            if not isinstance(ws.cell(r, c), openpyxl.cell.cell.MergedCell):
                ws.cell(r, c).value = None
    tag = lambda f: f'kpi.RMD.costing.all.{f}'
    bind = lambda f: {'type': 'tag', 'tag': tag(f), 'agg': 'avg', 'per': 'mtd'}
    binds = {}
    # As the dashboard's costing table on each tab (RmdCosting.tsx): the Mt, % and Cost/Mt columns of Online (C–E),
    # Offline (F–H) and Online + Offline (I–K); a row of the other rolling only is blank there.
    for colname, (m, p, cost) in {'online': ('C', 'D', 'E'), 'offline': ('F', 'G', 'H'), 'all': ('I', 'J', 'K')}.items():
        binds[key(5, col(m))] = bind(f'{colname}_billetMt')
        binds[key(6, col(m))] = bind(f'{colname}_productionMt')
        for r, line in COST_ROWS.items():
            if (colname == 'online' and line in OFFLINE_ONLY) or (colname == 'offline' and line == 'salary'):
                continue
            if line != 'salesCommission':
                binds[key(r, col(m))] = bind(f'{colname}_{line}_mt')
            if line in LOSSES:
                # The dashboard's % as it is (0.29 = 0.29 %): the cell shows it with a % sign, not as a fraction.
                binds[key(r, col(p))] = bind(f'{colname}_{line}_pct')
                ws.cell(r, col(p)).number_format = '0.00"%"'
            binds[key(r, col(cost))] = bind(f'{colname}_{line}_rsPerMt')
        binds[key(24, col(cost))] = bind(f'{colname}_conversionPerMt')
    assert_blank(ws, allowed_numbers={f'A{r}' for r in range(8, 25)})
    save('rmd_conversion_cost', wb, {
        'name': 'Conversion Cost Sheet', 'category': 'Production',
        'description': 'The month to date as the dashboard\'s RMD costing table: Online, Offline and both — losses, power, the month\'s costs and the conversion cost.',
        'cellBinds': binds,
        'msp': {'texts': [{'s': 0, 'r': 0, 'c': 0, 'text': 'CONVERSION COST - {month}'}, {'s': 0, 'r': 3, 'c': 1, 'text': '{month}'},
                          {'s': 0, 'r': 19, 'c': 1, 'text': 'Coal Consumption @{v:kpi.RMD.costing.all.offline_coal_kgPerMt|2} kg'}]},
    })


if __name__ == '__main__':
    fields_of = json.loads(os.environ.get('RMD_FORM_FIELDS', '{}'))
    power_vcb()
    tensile()
    quality()
    critical(fields_of)
    conversion()
    if BEARING_XLSX:
        bearing(fields_of)
    delta(fields_of)
    water_filter(fields_of)
    if MOTOR_XLSX:
        motor(fields_of)
    # One index of every mill's ready-made formats (defaults/index.json), this script's own list replaced.
    index_file = os.path.join(OUT, '..', 'index.json')
    index = json.load(open(index_file)) if os.path.exists(index_file) else {}
    index['rmd'] = ['rmd_power_vcb', 'rmd_tensile', 'rmd_quality', 'rmd_critical_equipment', 'rmd_conversion_cost']
    for extra in ['rmd_bearing', 'rmd_delta', 'rmd_water_filter', 'rmd_motor']:
        if os.path.exists(os.path.join(OUT, f'{extra}.json')):
            index['rmd'].append(extra)
    with open(index_file, 'w') as f:
        json.dump(index, f, indent=1)
