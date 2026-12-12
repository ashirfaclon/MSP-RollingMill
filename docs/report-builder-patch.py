"""
Copy the MSP Pellet dashboard's Report Builder screen into this dashboard with the marked "MSP edit" changes
(docs/REPORT_BUILDER_PLAN.md §2). Taken from Pellet branch V3, commit 6270fe5 (8 Dec 2026).

To take a newer Pellet screen (read-only — never check out or change the Pellet project):
    git -C <pellet repo> show V3:pellet-frontend/public/report-builder/index.html > /tmp/pellet-index.html
    python3 docs/report-builder-patch.py /tmp/pellet-index.html frontend/public/report-builder/index.html
Every edit asserts the text it replaces is found exactly once, so a Pellet change under one of them stops the copy
rather than half-applying it.
"""
import sys
src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()
n_edits = 0
def rep(old, new, count=1):
    global s, n_edits
    c = s.count(old)
    assert c == count, (c, old[:90])
    s = s.replace(old, new)
    n_edits += 1

HEADER = """<!--
  Report Builder screen — copied from the MSP Pellet dashboard (github Faclon-Labs-Apps-Pack/MSP-Pellet-Dashboard,
  branch V3, commit 6270fe5, 8 Dec 2026: pellet-frontend/public/report-builder/index.html). Kept as it is; everything
  that talks to our backend is in bridge.js. The only changes are marked "MSP edit" (docs/REPORT_BUILDER_PLAN.md §2):
    1. shifts: the template's own shift list (Day / Night on the rolling mills, as the dashboard) wherever Pellet wrote
       Shift A / B / C — DEF_SHIFTS, DEF_DAYSTART and SHL() below the utilities, set by bridge.js from the mill's config;
    2. the top bar's subtitle; Pellet's sample DPR button in the import dialog removed (it opens pellet rows);
    3. text values: a linked cell keeps a text value (OK, GOOD, FE-550D) — Pellet's rounding blanked it.
  To take a newer Pellet screen: copy it over and make these edits again (search "MSP edit").
-->
"""
rep('<!DOCTYPE html>\n', '<!DOCTYPE html>\n' + HEADER)
rep('<span>MSP Steel · Raigarh</span>', '<span>MSP Steel · Rolling Mills</span><!-- MSP edit -->')

# Shared helpers, right after the utilities.
rep("const H=3600000, DAY=86400000;\n",
    "const H=3600000, DAY=86400000;\n"
    "/* MSP edit: the report's shifts (bridge.js sets the mill's: Day / Night, as the dashboard), not Pellet's fixed A/B/C */\n"
    "let DEF_SHIFTS=[{k:'A',s:'06:00',e:'14:00'},{k:'B',s:'14:00',e:'22:00'},{k:'C',s:'22:00',e:'06:00'}], DEF_DAYSTART='06:00';\n"
    "const SHIFTS=()=>(typeof S!=='undefined'&&S&&S.tpl&&S.tpl.shifts)||DEF_SHIFTS;\n"
    "const SHL=k=>k==='cur'?'Selected shift':/^[A-Z]$/.test(String(k))?'Shift '+k:k+' shift';\n")

# New templates take the mill's day start and shifts.
rep("scope:brLine(),category:'Production',orientation:'mrows',dayStart:'06:00',\n  shifts:[{k:'A',s:'06:00',e:'14:00'},{k:'B',s:'14:00',e:'22:00'},{k:'C',s:'22:00',e:'06:00'}],",
    "scope:brLine(),category:'Production',orientation:'mrows',dayStart:DEF_DAYSTART/* MSP edit */,\n  shifts:clone(DEF_SHIFTS)/* MSP edit */,")

SHIFT_COLS = "...DEF_SHIFTS.map(x=>mkP(SHL(x.k),'s'+slug(x.k),'shift',{shift:x.k}))/* MSP edit */,"
rep("t.periods=[mkP('Shift A','sa','shift',{shift:'A'}),mkP('Shift B','sb','shift',{shift:'B'}),mkP('Shift C','sc','shift',{shift:'C'}),",
    "t.periods=[" + SHIFT_COLS, count=2)

# Period menu (table builder): one entry per shift of the template.
rep("['Period',[['sa','Shift A'],['sb','Shift B'],['sc','Shift C'],['scur','Selected shift'],",
    "['Period',[...SHIFTS().map(x=>['sh_'+x.k,SHL(x.k)])/* MSP edit */,['scur','Selected shift'],")
rep("const M={sa:()=>P('Shift A','sa','shift',{shift:'A'}),sb:()=>P('Shift B','sb','shift',{shift:'B'}),sc:()=>P('Shift C','sc','shift',{shift:'C'}),scur:",
    "const M={...Object.fromEntries(SHIFTS().map(x=>['sh_'+x.k,()=>P(SHL(x.k),'s'+slug(x.k),'shift',{shift:x.k})]))/* MSP edit */,scur:")
rep("return p.shift==='cur'?'scur':'s'+String(p.shift).toLowerCase();",
    "return p.shift==='cur'?'scur':'sh_'+p.shift/* MSP edit */;")
rep("selH('p','shift',p.shift,{A:'Shift A',B:'Shift B',C:'Shift C',cur:'Picked at Generate'})",
    "selH('p','shift',p.shift,{...Object.fromEntries(SHIFTS().map(x=>[x.k,SHL(x.k)])),cur:'Picked at Generate'})/* MSP edit */")

# Excel-format mode: cell periods, table columns and time rows.
rep("const PERL={day:'Report day',A:'Shift A',B:'Shift B',C:'Shift C',mtd:'Month to date'};",
    "const PERL={day:'Report day',A:'Shift A',B:'Shift B',C:'Shift C',Day:'Day shift',Night:'Night shift',mtd:'Month to date'};/* MSP edit */")
rep("col.kind==='shift'?[['A','Shift A'],['B','Shift B'],['C','Shift C']]:",
    "col.kind==='shift'?SHIFTS().map(x=>[x.k,SHL(x.k)])/* MSP edit */:")
rep("${['A','B','C'].map(s=>`<option ${s===row.shift?'selected':''}>${s}</option>`).join('')}",
    "${SHIFTS().map(x=>x.k).map(s=>`<option ${s===row.shift?'selected':''}>${s}</option>`).join('')}<!-- MSP edit -->")
rep("Object.entries({time:'A time window (from – to)',A:'Shift A',B:'Shift B',C:'Shift C',day:'The whole report day',",
    "Object.entries({time:'A time window (from – to)',...Object.fromEntries(SHIFTS().map(x=>[x.k,SHL(x.k)]))/* MSP edit */,day:'The whole report day',")
rep("const autoStep=cb=>cb.per==='time'?'time':'ABC'.includes(cb.per)&&cb.per?'shift':",
    "const autoStep=cb=>cb.per==='time'?'time':SHIFTS().some(x=>x.k===cb.per)/* MSP edit */?'shift':")
rep("if(step==='shift'&&!(cb.per&&'ABC'.includes(cb.per)))cb.per=t.shifts[0].k;",
    "if(step==='shift'&&!t.shifts.some(x=>x.k===cb.per)/* MSP edit */)cb.per=t.shifts[0].k;")

# Labels that said "Shift <key>".
rep("pad(x.row.h)+':'+pad(x.row.m)+' (Shift '+x.row.shift+')':x.row.kind==='shift'?'Shift '+x.row.key:x.col.kind==='shift'?'Shift '+x.col.key:",
    "pad(x.row.h)+':'+pad(x.row.m)+' ('+SHL(x.row.shift)+')':x.row.kind==='shift'?SHL(x.row.key):x.col.kind==='shift'?SHL(x.col.key)/* MSP edit */:")
rep("p.shift==='cur'?'Shift (picked at run)':'Shift '+p.shift+' · '", "p.shift==='cur'?'Shift (picked at run)':SHL(p.shift)/* MSP edit */+' · '")
rep("if(hasShiftCur)s+=' · Shift '+ctx.shift;", "if(hasShiftCur)s+=' · '+SHL(ctx.shift)/* MSP edit */;")
rep("if(rule==='prevshift')return 'Shift '+ctx.shift+' of '", "if(rule==='prevshift')return SHL(ctx.shift)/* MSP edit */+' of '")
rep("<small>Parameters down, periods across (Shift A/B/C, Day, MTD, last year…).",
    "<small>Parameters down, periods across (Day / Night shift, Day, MTD, last year…).<!-- MSP edit -->")

rep("periods are recognised (Shift A/B/C, FTD, MTD, CPLY, YTD, Var %…)", "periods are recognised (Day / Night shift, FTD, MTD, CPLY, YTD, Var %…)<!-- MSP edit -->")
# Pellet's sample DPR (pellet rows) is not offered on the rolling mills.
rep('<button class="btn" onclick="useSample()">Try a sample DPR format</button>', '<!-- MSP edit: Pellet sample DPR not offered -->')
# Text values (OK, GOOD, FE-550D) in a linked cell: Pellet's rounding turned them into blanks (plan §5).
rep("const rnd=(v,d)=>v==null?null:Math.round(v*10**d)/10**d", "const rnd=(v,d)=>v==null?null:typeof v==='string'?v/* MSP edit: text kept */:Math.round(v*10**d)/10**d")
open(dst, 'w', encoding='utf-8').write(s)
print('edits applied:', n_edits)
