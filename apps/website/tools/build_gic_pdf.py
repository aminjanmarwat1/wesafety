from html.parser import HTMLParser
from html import escape
from pathlib import Path
import re,unicodedata
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,Table,TableStyle,Image,KeepTogether,HRFlowable
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.utils import ImageReader
ROOT=Path(__file__).resolve().parents[1];DIST=ROOT/'dist'
FONT='/usr/share/fonts/truetype/dejavu/'
for name,file in [('TST','DejaVuSans.ttf'),('TSTBold','DejaVuSans-Bold.ttf')]:pdfmetrics.registerFont(TTFont(name,FONT+file))
pdfmetrics.registerFontFamily('TST',normal='TST',bold='TSTBold',italic='TST',boldItalic='TSTBold')
NAVY=colors.HexColor('#143f61');TEAL=colors.HexColor('#078b9f');INK=colors.HexColor('#254459');PALE=colors.HexColor('#eef4f7')
class Node:
 def __init__(self,tag='root',attrs=None):self.tag=tag;self.attrs=dict(attrs or []);self.children=[]
 def text(self):return ' '.join(c.text() if isinstance(c,Node) else c for c in self.children)
 def all(self,tag):
  out=[]
  for c in self.children:
   if isinstance(c,Node):
    if c.tag==tag:out.append(c)
    out+=c.all(tag)
  return out
class Parser(HTMLParser):
 def __init__(self):super().__init__();self.root=Node();self.stack=[self.root]
 def handle_starttag(self,t,a):
  n=Node(t,a);self.stack[-1].children.append(n)
  if t not in ['img','br','hr','input','meta','link','base','source','wbr']:self.stack.append(n)
 def handle_endtag(self,t):
  for i in range(len(self.stack)-1,0,-1):
   if self.stack[i].tag==t:self.stack=self.stack[:i];break
 def handle_data(self,s):self.stack[-1].children.append(s)
def clean(s):return re.sub(r'\s+',' ',unicodedata.normalize('NFC',s)).strip()
def inline(n):
 if isinstance(n,str):return escape(unicodedata.normalize('NFC',n))
 if n.tag in ['script','style','svg','button','select']:return ''
 s=''.join(inline(c) for c in n.children)
 if n.tag=='br':return '<br/>'
 if n.tag in ['b','strong']:return '<b>'+s+'</b>'
 if n.tag=='a':
  href=n.attrs.get('href','')
  if href.startswith('/'):href='https://tst-safety-solutions.hushedsugar.chatgpt.site'+href
  return '<a href="'+escape(href,quote=True)+'" color="#087b91">'+s+'</a> ' if href.startswith(('http','mailto:')) else s
 return s
styles={
 'body':ParagraphStyle('body',fontName='TST',fontSize=9,leading=13,textColor=INK,spaceAfter=6),
 'h1':ParagraphStyle('h1',fontName='TSTBold',fontSize=23,leading=29,textColor=NAVY,spaceBefore=12,spaceAfter=14,keepWithNext=True),
 'h2':ParagraphStyle('h2',fontName='TSTBold',fontSize=15,leading=21,textColor=NAVY,spaceBefore=14,spaceAfter=10,keepWithNext=True),
 'h3':ParagraphStyle('h3',fontName='TSTBold',fontSize=10.5,leading=16,textColor=NAVY,spaceBefore=8,spaceAfter=6,keepWithNext=True),
 'h4':ParagraphStyle('h4',fontName='TSTBold',fontSize=9.5,leading=14,textColor=NAVY,spaceBefore=8,spaceAfter=5,keepWithNext=True),
 'cell':ParagraphStyle('cell',fontName='TST',fontSize=8,leading=12,textColor=INK),
 'th':ParagraphStyle('th',fontName='TSTBold',fontSize=8,leading=12,textColor=colors.white),
 'bullet':ParagraphStyle('bullet',fontName='TST',fontSize=9,leading=13,textColor=INK,leftIndent=12,firstLineIndent=-9,spaceAfter=5),
}
WIDTH=491.28
BLOCK={'section','div','article','aside','h1','h2','h3','h4','p','ul','ol','li','dl','dt','dd','table','details','summary','figure','nav','form'}
def hasblock(n):return any(isinstance(c,Node) and (c.tag in BLOCK or hasblock(c)) for c in n.children)
def para(s,style='body'):return Paragraph(s,styles[style])
def visit(n,out):
 if isinstance(n,str):
  if clean(n):out.append(para(escape(clean(n))))
  return
 cls=n.attrs.get('class','')
 if n.tag in ['script','style','svg','button','nav','dialog','select','input'] or any(c in cls.split() for c in ['tst-brochure-pair','toast']):return
 if n.tag=='img':return
 if n.tag in ['h1','h2','h3','h4','p','summary','dt','dd']:
  s=inline(n)
  if clean(n.text()):out.append(para(s,n.tag if n.tag.startswith('h') and n.tag in styles else 'h4' if n.tag in ['summary','dt'] else 'body'))
  return
 if n.tag=='li':
  out.append(para('• '+inline(n),'bullet'));return
 if n.tag=='table':
  rows=n.all('tr');data=[];widths=None
  for r in rows:
   cells=[c for c in r.children if isinstance(c,Node) and c.tag in ['th','td']]
   data.append([para(inline(c),'th' if c.tag=='th' else 'cell') for c in cells])
  if not data:return
  count=max(map(len,data));data=[r+['']*(count-len(r)) for r in data]
  t=Table(data,colWidths=[WIDTH/count]*count,repeatRows=1,hAlign='LEFT')
  t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('BACKGROUND',(0,0),(-1,0),NAVY),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,PALE]),('GRID',(0,0),(-1,-1),.4,colors.HexColor('#cfdee6')),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),9),('BOTTOMPADDING',(0,0),(-1,-1),9)]))
  out.extend([Spacer(1,5),t,Spacer(1,10)]);return
 if not hasblock(n):
  s=clean(n.text())
  if s and not re.fullmatch(r'[\d\s↓↗→]+',s):out.append(para(inline(n)))
  return
 # Group inline text fragments, rather than producing a paragraph per span.
 pending=[]
 def flush():
  if pending:
   txt=''.join(inline(c) for c in pending)
   if clean(re.sub('<[^>]*>','',txt)):out.append(para(txt))
   pending.clear()
 for c in n.children:
  if isinstance(c,Node) and (c.tag in BLOCK or hasblock(c)):
   flush();visit(c,out)
  elif isinstance(c,Node) and c.tag in ['script','style','svg','button','select','img']:continue
  else:pending.append(c)
 flush()
def decorate(canvas,doc):
 canvas.saveState();w,h=doc.pagesize
 canvas.setStrokeColor(TEAL);canvas.setLineWidth(2);canvas.line(52,h-36,w-52,h-36)
 canvas.setFont('TSTBold',8);canvas.setFillColor(NAVY);canvas.drawString(52,h-27,'TST EDUCATION  |  NEBOSH GIC')
 canvas.setFont('TST',7);canvas.setFillColor(INK);canvas.drawString(52,29,'WhatsApp / Zalo: +84 779 018 334  |  sales@tst.edu.vn')
 canvas.drawRightString(w-52,29,str(doc.page));canvas.restoreState()
for lang in ['vi','en']:
 parser=Parser();parser.feed((DIST/'brochures'/f'global-5-{lang}.html').read_text());main=parser.root.all('main')[0]
 # Brand masthead precedes all unchanged source content.
 logos=[]
 for src,width in [('assets/brand/tst-education-transparent.png',75),('assets/logos/nebosh-learning-partner-1401.png',132)]:
  p=DIST/src;im=ImageReader(str(p));iw,ih=im.getSize();logos.append(Image(str(p),width=width,height=width*ih/iw))
 mast=Table([[logos[0],logos[1]]],colWidths=[WIDTH-150,150]);mast.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'MIDDLE'),('ALIGN',(1,0),(1,0),'RIGHT'),('BOTTOMPADDING',(0,0),(-1,-1),18)]))
 story=[mast,para('HỒ SƠ CHƯƠNG TRÌNH · BẢN ĐẦY ĐỦ' if lang=='vi' else 'PROGRAMME PROSPECTUS · COMPLETE EDITION','h4')]
 visit(main,story)
 dest=DIST/'brochures'/f'TST_NEBOSH_GIC_{lang.upper()}.pdf'
 doc=SimpleDocTemplate(str(dest),pagesize=(595.28,841.89),rightMargin=52,leftMargin=52,topMargin=52,bottomMargin=50,title='NEBOSH GIC | TST Education',author='TST Education',pageCompression=1)
 doc.build(story,onFirstPage=decorate,onLaterPages=decorate)
 print(dest)
