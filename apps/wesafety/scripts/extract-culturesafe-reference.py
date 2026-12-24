"""Read-only extraction of supplied formulas and EBA criteria; no survey wording imported."""
import sys, json, re, hashlib
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from openpyxl.formula.translate import Translator
NS={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
def read(path):
    z=ZipFile(path)
    strings=[''.join(x.itertext()) for x in E.fromstring(z.read('xl/sharedStrings.xml'))]
    names=[s.get('name') for s in E.fromstring(z.read('xl/workbook.xml')).findall('s:sheets/s:sheet',NS)]
    sheets={}
    for i,name in enumerate(names,1):
        rows={};shared={}
        for c in E.fromstring(z.read(f'xl/worksheets/sheet{i}.xml')).findall('.//s:c',NS):
            f=c.find('s:f',NS);v=c.find('s:v',NS)
            if f is not None and f.text:
                value='='+f.text
                if f.get('t')=='shared':shared[f.get('si')]=(c.get('r'),value)
            elif f is not None and f.get('t')=='shared':
                origin,formula=shared[f.get('si')]
                value=Translator(formula,origin=origin).translate_formula(c.get('r'))
            elif v is None: continue
            elif c.get('t')=='s': value=strings[int(v.text)]
            else:
                try: value=float(v.text)
                except: value=v.text
            rows[c.get('r')]=value
        sheets[name]=rows
    return z,strings,sheets
root=Path(sys.argv[1]);dest=Path(sys.argv[2])
wb=root/'3. Report Generator(3).xlsx';eba=root/'4. Evidence Based Assessment Form(1).xlsx'
z,strings,sheets=read(wb)
calc={k:v for k,v in sheets.items() if k not in ['Question Map','Summary of Positive Responses'] and not k.startswith('Response')}
slots={}
for role,size in [('M',135),('S',118),('W',112)]:
    row=sheets['Response ('+role+')']; keys=[]
    for n in range(1,size+1):
        q=n;col=''
        while q: q,r=divmod(q-1,26);col=chr(65+r)+col
        keys.append({'slot':n,'positive':'A' if str(row[col+'2']).lower()=='agree' else 'D'})
    slots[role.lower()]=keys
z,strings,ev=read(eba)
styles=E.fromstring(z.read('xl/styles.xml'));fonts=styles.find('s:fonts',NS);xfs=styles.find('s:cellXfs',NS)
cells=E.fromstring(z.read('xl/worksheets/sheet2.xml')).findall('.//s:c',NS)
criteria=[];current=None
for c in cells:
    addr=c.get('r');v=c.find('s:v',NS)
    if v is None or c.get('t')!='s':continue
    text=strings[int(v.text)].strip()
    if addr.startswith('B') and re.match(r'^A[1-6]D[1-4]:',text):current=text.split(':')[0]
    if current and re.match(r'^(E|H|K|N|Q)\d+$',addr) and len(text)>25 and text not in ['Verification Interview Scoring Template for Assessors']:
        color=fonts[int(xfs[int(c.get('s','0'))].get('fontId'))].find('s:color',NS)
        optional=color is not None and (color.get('theme')=='8' or color.get('rgb','').upper().endswith('0070C0'))
        criteria.append({'id':current+'-'+addr,'dimension':current,'level':{'E':1,'H':2,'K':3,'N':4,'Q':5}[addr[0]],'text':text,'type':'blue' if optional else 'black','sourceCell':addr})
out={'version':'CultureSAFE-supplied-2026-10-14','sha256':hashlib.sha256(wb.read_bytes()).hexdigest(),'ebaSha256':hashlib.sha256(eba.read_bytes()).hexdigest(),'cells':calc,'slots':slots,'criteria':criteria}
dest.write_text('window.TST_CULTURE_REFERENCE='+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';\n')
print('Extracted',len(criteria),'criteria across',len(set(c['dimension'] for c in criteria)),'dimensions;',sum(len(x) for x in calc.values()),'calculation cells; no survey wording.')
