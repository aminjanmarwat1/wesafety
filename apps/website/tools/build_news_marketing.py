from pathlib import Path
import json,re
ROOT=Path(__file__).resolve().parents[1]
routes=json.loads((ROOT/'dist/seo-route-map.js').read_text().removeprefix('const SEO_ROUTES=').rstrip().rstrip(';'))
def route(hash):
 return next(r['path'] for r in routes if r['hash']==hash)
service_info={
 'software':('Phần mềm HSE','Phần mềm WeSafety','/software/','Thiết lập luồng công việc, trách nhiệm và cách theo dõi dữ liệu trên WeSafety theo phạm vi doanh nghiệp thống nhất.'),
 'learning':('eLearning doanh nghiệp','eLearning doanh nghiệp','/learning/','Lựa chọn khóa HSE đóng gói sẵn, tổ chức LMS riêng cho doanh nghiệp và thống nhất cách giao khóa, theo dõi kết quả, hỗ trợ người học.'),
 'studio':('Phát triển nội dung số','Phát triển nội dung số theo yêu cầu','/studio/','Rà soát tài liệu nguồn, thiết kế kịch bản, duyệt bài mẫu và phát triển khóa eLearning theo mục tiêu học tập của doanh nghiệp.'),
 'outsourcing':('Dịch vụ nhân sự EHS','Dịch vụ nhân sự EHS','/outsourcing/','Trao đổi mô hình thuê phần mềm và chuyển giao, hỗ trợ định kỳ mỗi tuần hoặc phối hợp toàn thời gian cùng đội HSE của doanh nghiệp.'),
 'consulting':('Tư vấn HSEQ','Dịch vụ tư vấn HSEQ','/consulting/','Xác định phạm vi khảo sát, bằng chứng cần xem xét, đầu ra tư vấn và cách theo dõi kế hoạch cải thiện phù hợp với hoạt động của doanh nghiệp.'),
 'short-courses':('Đào tạo HSE','Khóa học ngắn eLearning','/short-courses/','Chọn chủ đề học ngắn phù hợp nhu cầu ôn tập, xem mục tiêu, thời lượng và cách đánh giá trước khi giao cho người học.'),
 'global-courses':('Khóa học quốc tế','Các chương trình quốc tế','/global-courses/','Đối chiếu đúng tên chương trình, điều kiện đầu vào, thời lượng, đánh giá và tổ chức cấp bằng trước khi chọn lộ trình học tập.')}
output=[]
for i,line in enumerate((ROOT/'content/news/marketing-50.txt').read_text().splitlines(),1):
 fields=line.split('|');assert len(fields)==12,(i,len(fields))
 slug,title,key,intro,h1,p1,h2,p2,check,measure,fq,fa=fields
 if key.startswith('training:'):
  id=key.split(':')[1];url=route('#training?course='+id);info=('Đào tạo HSE','Chương trình đào tạo liên quan',url,'Xem nội dung, đầu vào, thời lượng và cách đánh giá của khóa học. TST trao đổi nhu cầu của nhóm học và phạm vi thực hành trước khi xác nhận kế hoạch tổ chức.')
 elif key.startswith('global:'):
  id=key.split(':')[1];id=id if id.startswith('global-') else 'global-'+id
  url=route('#global-courses?course='+id);info=('Khóa học quốc tế','Chương trình quốc tế liên quan',url,'Xem chương trình đầy đủ trên website TST để đối chiếu điều kiện tham gia, lịch học, đánh giá và bằng được cấp. Lịch triển khai và các khoản phí cần được xác nhận cho kỳ đăng ký cụ thể.')
 elif key.startswith('consulting/'):
  url='/'+key+'/';assert any(r['path']==url for r in routes),url
  info=('Tư vấn HSEQ','Dịch vụ tư vấn liên quan',url,service_info['consulting'][3])
 else:info=service_info[key]
 category,label,url,scope=info
 checklist=check.split(';');assert len(checklist)==6
 meta=(intro.split('. ')[0]+'.')
 if len(meta)>160:meta=meta[:157].rsplit(' ',1)[0]+'…'
 # A specific enquiry brief connects each topic to a reviewable service scope.
 brief='Khi trao đổi với TST về chủ đề “'+title.rstrip('?')+'”, hãy chuẩn bị thông tin về công việc hoặc nhóm người học, vấn đề cần giải quyết và thời điểm mong muốn triển khai. '+scope+' Hai bên cần thống nhất trách nhiệm, đầu ra và phạm vi hỗ trợ trong đề xuất; không mặc định mọi hạng mục đều nằm trong cùng một gói.'
 article={'slug':slug,'title':title,'language':'vi','category':category,'service':url,'serviceLabel':label,'image':{'software':'systems.webp','outsourcing':'safety-assurance.webp','learning':'learning.webp','studio':'systems.webp'}.get(key,'leadership.webp' if key.startswith('global') else 'safety-assurance.webp'),'excerpt':intro,'meta':meta,'sections':[[h1,p1],[h2,p2],['Những thông tin cần chuẩn bị','<ul>'+''.join('<li>'+x+'</li>' for x in checklist)+'</ul>'],['Theo dõi kết quả như thế nào?',measure],['Trao đổi phương án triển khai với TST',brief]],'faq':[[fq,fa]],'datePublished':'2026-10-28','author':'TST Education','relatedServices':[{'label':label,'href':url},{'label':'Trao đổi nhu cầu với TST','href':'/contact/?service='+slug}],'wordCount':len(re.sub('<[^>]*>',' ',intro+' '+p1+' '+p2+' '+check+' '+measure+' '+brief+' '+fq+' '+fa).split())}
 output.append(article)
assert len(output)==3 and len({a['slug'] for a in output})==3
(ROOT/'content/news/marketing-50.json').write_text(json.dumps(output,ensure_ascii=False,indent=2))
(ROOT/'dist/news-marketing-data.js').write_text('const TST_MARKETING_NEWS='+json.dumps(output,ensure_ascii=False)+';\n')
print('Generated',len(output),'Vietnamese articles;',sum(a['wordCount'] for a in output),'words; range',min(a['wordCount'] for a in output),max(a['wordCount'] for a in output))
