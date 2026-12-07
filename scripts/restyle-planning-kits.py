from pathlib import Path
from copy import deepcopy
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
import json, re
from lxml import etree
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor, Inches

ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'build/planning-kits'
WORK.mkdir(parents=True,exist_ok=True)
REFERENCE=ROOT/'brand/letterhead/Vision_Performance_Inc_Letterhead_LIGHT.docx'
OUT=ROOT/'public/assets/downloads'
FINAL=OUT
FINAL.mkdir(exist_ok=True)
NAVY='0B1F3B'; MUTED='8CA0B3'; ORANGE='C2410C'
NS={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
baseline={n:sha256(ZipFile(REFERENCE).read(n)).hexdigest() for n in ZipFile(REFERENCE).namelist()}
reference_hash=sha256(REFERENCE.read_bytes()).hexdigest()
(WORK/'reference-parts.json').write_text(json.dumps(baseline,indent=2))

def text(el): return ''.join(el.itertext()) if False else ''.join(el.xpath('.//w:t/text()'))

def normalize(el, source, target):
    # All editable body content follows the template's Aptos/navy typography.
    for p in el.xpath('.//w:p') if el.tag!=qn('w:p') else [el]:
        ps=p.find(qn('w:pPr'))
        if ps is None: ps=OxmlElement('w:pPr');p.insert(0,ps)
        sty=ps.find(qn('w:pStyle'));name=sty.get(qn('w:val')) if sty is not None else 'Normal'
        spacing=ps.find(qn('w:spacing'))
        if spacing is None:spacing=OxmlElement('w:spacing');ps.append(spacing)
        spacing.set(qn('w:after'),'100');spacing.set(qn('w:line'),'264');spacing.set(qn('w:lineRule'),'auto')
        if name.startswith('Heading'):
            spacing.set(qn('w:before'),'180');spacing.set(qn('w:after'),'70')
            if ps.find(qn('w:keepNext')) is None:ps.append(OxmlElement('w:keepNext'))
        if name=='Title':spacing.set(qn('w:before'),'0');spacing.set(qn('w:after'),'140')
        if ps.find(qn('w:widowControl')) is None:ps.append(OxmlElement('w:widowControl'))
        for r in p.xpath('.//w:r'):
            rp=r.find(qn('w:rPr'))
            if rp is None:rp=OxmlElement('w:rPr');r.insert(0,rp)
            fonts=rp.find(qn('w:rFonts'))
            if fonts is None:fonts=OxmlElement('w:rFonts');rp.insert(0,fonts)
            fonts.attrib.clear();fonts.set(qn('w:ascii'),'Aptos');fonts.set(qn('w:hAnsi'),'Aptos')
            color=rp.find(qn('w:color'))
            if color is None:color=OxmlElement('w:color');rp.append(color)
            old=color.get(qn('w:val'))
            color.set(qn('w:val'),'FFFFFF' if old=='FFFFFF' else ORANGE if p.xpath('.//w:hyperlink') or old=='C2410C' else NAVY)
            size=rp.find(qn('w:sz'))
            if size is None:size=OxmlElement('w:sz');rp.append(size)
            size.set(qn('w:val'),'52' if name=='Title' else '28' if name=='Heading1' else '22' if name=='Heading2' else '20' if el.tag==qn('w:tbl') else '21')
    for h in el.xpath('.//w:hyperlink'):
        old=h.get(qn('r:id')); rel=source.part.rels[old]
        h.set(qn('r:id'),target.part.relate_to(rel.target_ref,rel.reltype,is_external=True))
    if el.tag==qn('w:tbl'):
        # Explicit, consistent widths prevent Word expanding the table past the letterhead margins.
        pr=el.find(qn('w:tblPr'))
        tw=pr.find(qn('w:tblW'));tw.set(qn('w:type'),'dxa');tw.set(qn('w:w'),'9792')
        layout=pr.find(qn('w:tblLayout'))
        if layout is None:layout=OxmlElement('w:tblLayout');pr.append(layout)
        layout.set(qn('w:type'),'fixed')
        grid=el.find(qn('w:tblGrid'))
        for item,width in zip(grid,[3672,6120]):item.set(qn('w:w'),str(width))
        for row in el.xpath('./w:tr'):
            for cell,width in zip(row.xpath('./w:tc'),[3672,6120]):
                cell.find(qn('w:tcPr')).find(qn('w:tcW')).set(qn('w:w'),str(width))
        for fill in el.xpath('.//w:shd'):
            if fill.get(qn('w:fill'))=='0A1F44':fill.set(qn('w:fill'),NAVY)
        rows=el.xpath('./w:tr')
        for i,row in enumerate(rows):
            trpr=row.find(qn('w:trPr'))
            if trpr is None:trpr=OxmlElement('w:trPr');row.insert(0,trpr)
            trpr.append(OxmlElement('w:cantSplit'))
            if i==0:trpr.append(OxmlElement('w:tblHeader'))
            else:
                ht=OxmlElement('w:trHeight');ht.set(qn('w:val'),'650');ht.set(qn('w:hRule'),'atLeast');trpr.append(ht)
        for c in el.xpath('.//w:tc'):
            cp=c.find(qn('w:tcPr'))
            borders=OxmlElement('w:tcBorders')
            for side in ['top','left','bottom','right']:
                b=OxmlElement('w:'+side);b.set(qn('w:val'),'single');b.set(qn('w:sz'),'4');b.set(qn('w:color'),'D9E2EA');borders.append(b)
            cp.append(borders)
    return el

def add_meta(doc,index):
    p=doc.add_paragraph()
    p.paragraph_format.space_after=Pt(8)
    r=p.add_run('EMPLOYER PLANNING KIT    /    v1.3    /    '+str(index)+' OF 4')
    r.font.name='Aptos';r.font.size=Pt(9);r.font.color.rgb=RGBColor.from_string(MUTED);r.bold=True

def add_title(doc,label):
    p=doc.add_paragraph(style='Title');p.paragraph_format.space_after=Pt(8)
    p.paragraph_format.keep_with_next=True
    r=p.add_run(label);r.font.name='Aptos';r.font.size=Pt(26);r.font.color.rgb=RGBColor.from_string(NAVY)

manifest=[]
for src in sorted(OUT.glob('*-planning-kit-v1-2.docx')):
    if src.name.startswith('~$'):continue
    original=Document(src); doc=Document(REFERENCE)
    for child in list(doc._element.body):
        if child.tag!=qn('w:sectPr'):doc._element.body.remove(child)
    children=list(original._element.body)
    # Existing content stays intact, while four deliberate page patterns avoid crowding the stationery.
    idx_title=next(i for i,c in enumerate(children) if text(c)=='Your employer program brief')
    idx_ready=next(i for i,c in enumerate(children) if text(c)=='Before delivery can be confirmed')
    idx_engage=next(i for i,c in enumerate(children) if text(c)=='Proposed engagement')
    idx_accept=next(i for i,c in enumerate(children) if text(c)=='Employer acceptance checklist')
    idx_oldreview=next(i for i,c in enumerate(children) if text(c)=='Agree the workflow and review')
    page_groups=[children[2:idx_title],children[idx_title:idx_ready],children[idx_ready:idx_oldreview]+children[idx_engage:idx_accept],children[idx_accept:]]
    for page_no,group in enumerate(page_groups,1):
        if page_no>1:doc.add_page_break()
        add_meta(doc,page_no)
        if page_no==3:add_title(doc,'Confirm readiness and workflow')
        if page_no==4:add_title(doc,'Review outputs and next steps')
        for child in group:
            if child.tag==qn('w:sectPr') or child.xpath('.//w:br[@w:type="page"]'):continue
            el=normalize(deepcopy(child),original,doc)
            for t in el.xpath('.//w:t'):
                if t.text and 'then use page 3' in t.text:t.text=t.text.replace('then use page 3','then use pages 3 and 4')
            doc._element.body.insert(len(doc._element.body)-1,el)
    doc.core_properties.title=original.core_properties.title
    doc.core_properties.author='Vision Performance Inc.'
    doc.core_properties.last_modified_by='Vision Performance Inc.'
    doc.core_properties.subject='Employer program preparation and readiness, VPI letterhead edition'
    doc.core_properties.comments=''
    target=FINAL/src.name.replace('v1-2','v1-3')
    temp=WORK/(target.stem+'-working.docx');doc.save(temp)
    # Copy only intended editable parts back into the untouched original template package.
    allowed={'word/document.xml','word/_rels/document.xml.rels','docProps/core.xml'}
    with ZipFile(REFERENCE) as ref,ZipFile(temp) as edit,ZipFile(target,'w',ZIP_DEFLATED) as output:
        for n in ref.namelist():output.writestr(n,edit.read(n) if n in allowed else ref.read(n))
    with ZipFile(target) as final:
        for n,digest in baseline.items():
            if n not in allowed:assert sha256(final.read(n)).hexdigest()==digest,n
        assert not any('[RECIPIENT' in final.read(n).decode('utf8','ignore') for n in ['word/document.xml'])
    original_strings=[text(c) for c in children if text(c).strip() and c.tag!=qn('w:sectPr')]
    output_text=' '.join(p.text for p in Document(target).paragraphs)
    # Content coverage includes all paragraphs and cells, excluding old branding and reflowed instructions/title.
    for value in original_strings:
        if value in ['EMPLOYER PLANNING KIT','Agree the workflow and review'] or 'then use page 3' in value:continue
        assert value in ''.join(Document(target)._element.body.xpath('.//w:t/text()')),value
    manifest.append({'slug':src.name.replace('-planning-kit-v1-2.docx',''),'docx':str(target),'pdf':str(target.with_suffix('.pdf'))})
assert sha256(REFERENCE.read_bytes()).hexdigest()==reference_hash
(WORK/'manifest.json').write_text(json.dumps(manifest,indent=2))
print(json.dumps(manifest))
