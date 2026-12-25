# python -I -B reader-speed.py <old reader> <new reader>: one paragraph-heavy Word file, about 8 MB of XML
import sys, time, zipfile, os, tempfile, subprocess, json
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
p='<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr>'+''.join(f'<w:r><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="21"/></w:rPr><w:t>合同条款第{i}项 1,200 元</w:t></w:r>' for i in range(6))+'</w:p>'
xml=f'<w:document xmlns:w="{W}"><w:body>'+p*(7_900_000//len(p.encode()))+'</w:body></w:document>'
f=os.path.join(tempfile.mkdtemp(),'big.docx')
with zipfile.ZipFile(f,'w',zipfile.ZIP_DEFLATED) as z: z.writestr('word/document.xml',xml)
for r in sys.argv[1:]:
    t=time.process_time(); s=time.time(); out=subprocess.run([sys.executable,'-I','-B','-X','utf8','-c','import sys,time,runpy;sys.argv=sys.argv[1:]\ntry: runpy.run_path(sys.argv[0],run_name="__main__")\nexcept SystemExit: pass\nsys.stderr.write(str(time.process_time()))',r,'--search','{"seconds":60}'],input=json.dumps([[f,1]]).encode(),capture_output=True)
    print(os.path.basename(r),'processor',out.stderr.decode()[-8:],'s, wall',round(time.time()-s,1),'s, characters',len(json.loads(out.stdout)['text']) if out.stdout else out.stderr[-300:])
