'use strict';
const { zipWrite } = require('./zip-write');
const zip = parts => zipWrite(Object.entries(parts).map(([name, text]) => ({ name, data: Buffer.from(text) })));
const ns = 'http://schemas.openxmlformats.org';
const rel = ns + '/officeDocument/2006/relationships';
const links = items => '<Relationships xmlns="' + ns + '/package/2006/relationships">' + items.map(([type, target], i) =>
  `<Relationship Id="r${i}" Type="${rel}/${type}" Target="${target}"/>`).join('') + '</Relationships>';
function office(main, parts) {
  const format = { word: 'wordprocessingml.document', xl: 'spreadsheetml.sheet', ppt: 'presentationml.presentation' }[main.split('/')[0]];
  return zip({
    '_rels/.rels': links([['officeDocument', main]]),
    '[Content_Types].xml': `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${main}" ContentType="application/vnd.openxmlformats-officedocument.${format}.main+xml"/></Types>`,
    ...parts,
  });
}
function word(title = '季度报告', extra = 0) {
  const p = (text, style = '') => `<w:p><w:pPr>${style}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  return office('word/document.xml', {
    'word/document.xml': `<w:document xmlns:w="${ns}/wordprocessingml/2006/main"><w:body>
      ${p(title, '<w:pStyle w:val="Heading2"/>')}${p('&lt;img src=x&gt;')}${p('one', '<w:numPr><w:numId w:val="1"/></w:numPr>')}
      <w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('合计')}</w:tc></w:tr>
      <w:tr><w:tc>${p('A')}</w:tc><w:tc>${p('B')}</w:tc></w:tr></w:tbl>${p('tail').repeat(extra)}</w:body></w:document>`,
  });
}
function workbook(name = 'Sales') {
  const schema = ns + '/spreadsheetml/2006/main';
  const sheet = rows => `<worksheet xmlns="${schema}"><sheetData>${rows}</sheetData><mergeCells count="1"><mergeCell ref="A1:B2"/></mergeCells></worksheet>`;
  return office('xl/workbook.xml', {
    'xl/workbook.xml': `<workbook xmlns="${schema}" xmlns:r="${rel}"><sheets><sheet name="${name}" sheetId="1" r:id="r0"/><sheet name="Other" sheetId="2" state="veryHidden" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': links([['worksheet','worksheets/sheet2.xml'], ['worksheet','worksheets/sheet1.xml'], ['styles','styles.xml'], ['sharedStrings','sharedStrings.xml']]),
    'xl/sharedStrings.xml': `<sst xmlns="${schema}"><si><t>Revenue</t></si></sst>`,
    'xl/styles.xml': `<styleSheet xmlns="${schema}"><numFmts count="3"><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="0.00000000%"/><numFmt numFmtId="166" formatCode="0.##%"/></numFmts>
      <cellXfs count="6"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet2.xml': sheet(`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" s="1"><v>45292</v></c>
      <c r="D1" s="2"><f>1/8</f><v>0.125</v></c><c r="E1" s="3"><v>0.456</v></c><c r="F1"><f>SUM(A9)</f><v/></c>
      <c r="G1" s="4"><v>0</v></c><c r="H1" s="5"><v>0.35</v></c><c r="I1" t="b"><f>1=1</f><v>1</v></c>
      <c r="AF1"><v>99999</v></c></row>` + Array.from({ length: 202 }, (_, i) => `<row r="${i+2}"><c r="C${i+2}"><v>${i+2}</v></c></row>`).join('')),
    'xl/worksheets/sheet1.xml': sheet('<row r="1"><c r="A1" t="inlineStr"><is><t>Hidden text</t></is></c></row>'),
  });
}
function slides(count) {
  const schema = ns + '/presentationml/2006/main', ids = Array.from({ length: count }, (_, i) => i);
  const p = text => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`;
  return office('ppt/presentation.xml', {
    'ppt/presentation.xml': `<p:presentation xmlns:p="${schema}" xmlns:r="${rel}"><p:sldIdLst>${ids.map(i => `<p:sldId id="${256+i}" r:id="r${i}"/>`).join('')}</p:sldIdLst>
      <p:extLst><p:ext uri="sections"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="Intro"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': links(ids.map(i => ['slide', `slides/slide${count-i}.xml`])),
    'ppt/notesSlides/notesSlide1.xml': '<notes>Private notes</notes>',
    ...Object.fromEntries(ids.map(i => [`ppt/slides/slide${i+1}.xml`, `<p:sld xmlns:p="${schema}" xmlns:a="${ns}/drawingml/2006/main"><p:cSld><p:spTree>
      <p:sp><p:txBody>${p('Page '+(i+1))}</p:txBody></p:sp>
      <p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody>${p('Value')}</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
      </p:spTree></p:cSld></p:sld>`])),
  });
}
module.exports = { word, workbook, slides };
