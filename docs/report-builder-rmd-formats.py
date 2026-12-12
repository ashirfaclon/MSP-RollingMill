"""
RMD ready-made report formats (docs/REPORT_BUILDER_PLAN.md step 5; the user, 12 Dec 2026: "build the formats which have
no blockers"). Reads the plant's own Excel formats (Report Builder Format Forms & Dashboard.zip — gitignored, they carry
real figures) and writes, for each format with no blocker:

  frontend/public/report-builder/defaults/rmd/<id>.xlsx   the plant's layout, BLANK: every reading, figure, name and
                                                           date taken out (asserted below), the plant's yellow
                                                           "where the data comes from" notes removed
  frontend/public/report-builder/defaults/rmd/<id>.json   which cell reads which source (bridge.js applies it)

Usage (from the repo root, with the zip unpacked anywhere):
    python3 docs/report-builder-rmd-formats.py "<unpacked>/Report Builder Format"

Formats: Power Consumption VCB-1,2,3 (a month, a row per day), Daily Tensile Sheet and Quality Report RMD (a row per
QC sample, by size and shift), Critical Equipment Inspection (the day's last status of each item), Conversion Cost
Sheet (the dashboard's costing table, month to date). Delta-1 and Water Filter wait for missing form fields; Motor
Temperature & Current and Bearing Temperature for their forms / an Excel copy.
"""
import copy
import datetime
import json
import os
import sys

import openpyxl
from openpyxl.utils import get_column_letter

SRC = sys.argv[1]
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
}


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
            if label not in ('EQUIPMENT NAME',):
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
    # One index of every mill's ready-made formats (defaults/index.json), this script's own list replaced.
    index_file = os.path.join(OUT, '..', 'index.json')
    index = json.load(open(index_file)) if os.path.exists(index_file) else {}
    index['rmd'] = ['rmd_power_vcb', 'rmd_tensile', 'rmd_quality', 'rmd_critical_equipment', 'rmd_conversion_cost']
    with open(index_file, 'w') as f:
        json.dump(index, f, indent=1)
