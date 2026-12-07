from pathlib import Path
import re,json
from docx import Document
from docx.shared import Inches,Pt,RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.enum.table import WD_TABLE_ALIGNMENT,WD_CELL_VERTICAL_ALIGNMENT
from docx.opc.constants import RELATIONSHIP_TYPE as RT

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public/assets/downloads'
NAVY='0A1F44';ORANGE='C2410C';GRAY='475569'
def clean(s):
    return re.sub(r'\*\*([^*]+)\*\*',r'\1',s).replace('’',"'").replace('–','-').replace('—','-')
def sections(s):
    return {m.group(1):m.group(2).strip() for m in re.finditer(r'^## ([^\n]+)\n(.*?)(?=^## |\Z)',s,re.M|re.S)}
def lines(s): return [clean(re.sub(r'^- (?:\[ \] )?','',x)) for x in s.splitlines() if x.startswith('- ')]
def p(doc,text,style=None):
    return doc.add_paragraph(clean(text),style)
def h(doc,text):
    doc.add_heading(text,level=1)
def bullet(doc,text):
    p(doc,text,'List Bullet')
def link(par,label,url):
    rId=par.part.relate_to(url,RT.HYPERLINK,is_external=True)
    el=OxmlElement('w:hyperlink');el.set(qn('r:id'),rId)
    run=OxmlElement('w:r');pr=OxmlElement('w:rPr');co=OxmlElement('w:color');co.set(qn('w:val'),ORANGE);pr.append(co);run.append(pr)
    t=OxmlElement('w:t');t.text=label;run.append(t);el.append(run);par._p.append(el)
def shade(cell,color):
    sh=OxmlElement('w:shd');sh.set(qn('w:fill'),color);cell._tc.get_or_add_tcPr().append(sh)
manifest=[]
for src in sorted(OUT.glob('*-planning-kit.md')):
    raw=src.read_text(encoding='utf8');sec=sections(raw);title=clean(raw.splitlines()[0][2:].split(': employer')[0]);slug=src.name.replace('-planning-kit.md','')
    doc=Document();s=doc.sections[0]
    s.page_width=Inches(8.5);s.page_height=Inches(11)
    s.top_margin=Inches(.78);s.bottom_margin=Inches(.68);s.left_margin=s.right_margin=Inches(.8)
    for name in ['Normal','Title','Subtitle','Heading 1','Heading 2','List Bullet','List Number','Header','Footer']:
        st=doc.styles[name];st.font.name='Arial';st.font.color.rgb=RGBColor.from_string(NAVY if name.startswith('Heading') or name=='Title' else GRAY)
    normal=doc.styles['Normal'];normal.font.size=Pt(10.5);normal.paragraph_format.space_after=Pt(6);normal.paragraph_format.line_spacing=1.08
    for name in ['Heading 1','Heading 2']:
        doc.styles[name].font.size=Pt(14 if name=='Heading 1' else 11)
        doc.styles[name].paragraph_format.space_before=Pt(12);doc.styles[name].paragraph_format.space_after=Pt(5)
    doc.styles['Title'].font.size=Pt(25);doc.styles['Title'].paragraph_format.space_after=Pt(8)
    for border in doc.styles['Title'].element.xpath('./w:pPr/w:pBdr/w:bottom'):border.set(qn('w:val'),'nil')
    header=s.header.paragraphs[0];header.add_run('VISION PERFORMANCE INC.').bold=True;header.runs[0].font.size=Pt(9);header.runs[0].font.color.rgb=RGBColor.from_string(NAVY)
    footer=s.footer.paragraphs[0];footer.add_run('Employer planning kit   /   7 December 2026   /   v1.2').font.size=Pt(8)
    footer.add_run('   Page ')
    field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');footer._p.append(field)
    doc.core_properties.title=f'{title}: employer planning kit';doc.core_properties.author='Vision Performance Inc.';doc.core_properties.subject='Program preparation and readiness'
    doc.core_properties.comments='';doc.core_properties.last_modified_by='Vision Performance Inc.'
    # 1: Concise program brief, designed to be read before completing the worksheet.
    brand=doc.add_paragraph();brand.add_run().add_picture(str(ROOT/'public/assets/img/vpi-wordmark.png'),width=Inches(.85))
    brandshade=OxmlElement('w:shd');brandshade.set(qn('w:fill'),'00071A');brand._p.get_or_add_pPr().append(brandshade)
    p(doc,'EMPLOYER PLANNING KIT','Subtitle')
    doc.add_heading(title,0)
    r=p(doc,'Planning materials available. Service delivery in development.').runs[0];r.bold=True;r.font.color.rgb=RGBColor.from_string(ORANGE)
    p(doc,'Use this kit to prepare a clear program brief before agreeing scope, timing or fees. It is not a booking, quote, product certification or confirmation of clinical services.')
    h(doc,'Who this is for');p(doc,sec['Who this is for'])
    h(doc,'What the program would address');p(doc,sec['Purpose'])
    h(doc,'Proposed deliverables')
    for x in lines(sec['Proposed deliverables']):bullet(doc,x)
    h(doc,'How to use this kit');p(doc,'Complete the organization-level worksheet on page 2, review the readiness questions, then use page 3 to agree how outputs and next steps would be reviewed.')
    # 2: Worksheet is intentionally blank and editable.
    doc.add_page_break();doc.add_heading('Your employer program brief',0)
    p(doc,'Keep prescriptions, diagnoses, medical histories and identifiable worker health information out of this worksheet and the website contact form.')
    fields=[]
    for line in sec['Employer preparation worksheet'].splitlines():
        if line.startswith('| ') and not line.startswith('| Field') and not line.startswith('| ---'):
            fields.append(line.split('|')[1].strip())
    table=doc.add_table(rows=1,cols=2);table.alignment=WD_TABLE_ALIGNMENT.CENTER;table.autofit=False;table.columns[0].width=Inches(2.55);table.columns[1].width=Inches(4.25)
    table.rows[0].cells[0].text='Program information';table.rows[0].cells[1].text='Your response'
    for c in table.rows[0].cells:
        shade(c,NAVY)
        for run in c.paragraphs[0].runs:run.font.color.rgb=RGBColor(255,255,255);run.bold=True
    for i,label in enumerate(fields):
        row=table.add_row();row.cells[0].text=label;row.cells[1].text=' '
        for c in row.cells:
            c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.TOP
            if i%2==0:shade(c,'F5F7FA')
            for par in c.paragraphs:
                par.paragraph_format.space_after=Pt(4);par.paragraph_format.space_before=Pt(4)
                for run in par.runs:run.font.size=Pt(9.5)
    h(doc,'Before delivery can be confirmed')
    gates=lines(sec['Before delivery can be confirmed'])
    for x in gates[:3]:bullet(doc,x)
    p(doc,'A written scope, commercial terms, named delivery owner and acceptance criteria must also be agreed. Unready activities must be excluded explicitly.')
    # 3: Workflow, scope and acceptance are kept together as the decision page.
    doc.add_page_break();doc.add_heading('Agree the workflow and review',0)
    h(doc,'Proposed engagement')
    for line in sec['Proposed engagement'].splitlines():
        if re.match(r'^\d+\. ',line):p(doc,re.sub(r'^\d+\. ','',line),'List Number')
    h(doc,'Employer acceptance checklist')
    for x in lines(sec['Employer acceptance checklist']):bullet(doc,x)
    h(doc,'Reporting and scope')
    # Preserve the substantive reporting definition; avoid repeating the common boilerplate.
    p(doc,sec['Proposed reporting'].split('\n\n')[0]);p(doc,sec['Scope boundary'])
    h(doc,'Next step')
    topic={'prescription-safety-eyewear':'safety-eyewear'}.get(slug,slug)
    par=p(doc,'Start a planning enquiry: ');link(par,'Contact VPI',f'https://visionperformanceinc.ca/contact?topic={topic}')
    p(doc,'Include workforce size, work setting and the process you want to improve. Scope, readiness, fees and timing require separate confirmation.')
    p(doc,'References and further reading','Heading 2')
    refs=[('CCOHS: Eye and Face Protectors','https://www.ccohs.ca/oshanswers/prevention/ppe/glasses.html'),('CCOHS: Positioning the Monitor','https://www.ccohs.ca/oshanswers/ergonomics/office/monitor_positioning.html'),('Full reference list and editable source',f'https://visionperformanceinc.ca/assets/downloads/{slug}-planning-kit.md')]
    for label,url in refs:
        par=doc.add_paragraph();par.paragraph_format.space_after=Pt(3);link(par,label,url)
    target=OUT/f'{slug}-planning-kit-v1-2.docx';doc.save(target)
    manifest.append({'slug':slug,'docx':str(target),'pdf':str(target.with_suffix('.pdf'))})
(Path('C:/workspace/vpi-document-manifest.json')).write_text(json.dumps(manifest),encoding='utf8')
print(json.dumps(manifest))
