'use strict';
// Makes the sample files of the check package from invented text, each with its own secret word: Word, Excel, PDF and a
// recording (spoken by the voice of Windows). Nothing here comes from a real document.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');

const SECRETS = { word: '蓝色灯塔 58', excel: '雨后松针 24', pdf: 'MAPLE-731', sound: '纸风车 96' };
const FILES = { word: '验收样例-文档.docx', excel: '验收样例-表格.xlsx', pdf: '验收样例-页面.pdf', sound: '验收样例-录音.wav' };
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const x = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const part = (name, text) => ({ name, data: Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + text) });
const types = overrides => part('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
  + overrides.map(([p, kind]) => `<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`).join('') + '</Types>');
const rels = (name, list) => part(name, '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('') + '</Relationships>');

function docx(zip) {
  const lines = ['如意验收样例（内容是编出来的）', '小林把阳台的花换了新土，下午浇了两次水。', '这份文件的暗号是 ' + SECRETS.word + '。'];
  return zip([types([['word/document.xml', 'wordprocessingml.document.main']]), rels('_rels/.rels', [['officeDocument', 'word/document.xml']]),
    part('word/document.xml', `<w:document xmlns:w="${W}"><w:body>${lines.map(l => `<w:p><w:r><w:t>${x(l)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`)]);
}
function xlsx(zip) {
  const rows = [['品名', '数量'], ['铅笔', '12'], ['本子', '7'], ['暗号', SECRETS.excel]];
  return zip([types([['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet']]),
    rels('_rels/.rels', [['officeDocument', 'xl/workbook.xml']]), rels('xl/_rels/workbook.xml.rels', [['worksheet', 'worksheets/sheet1.xml']]),
    part('xl/workbook.xml', `<workbook xmlns="${S}" xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    part('xl/worksheets/sheet1.xml', `<worksheet xmlns="${S}"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => `<c r="${'AB'[j]}${i + 1}" t="inlineStr"><is><t>${x(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`)]);
}
// A one-page PDF with the text in Helvetica, which has no Chinese letters: its secret is in Latin letters.
function pdf() {
  const stream = `BT /F1 16 Tf 40 700 Td (Ruyi check sample. Invented text.) Tj 0 -28 Td (Secret word: ${SECRETS.pdf}) Tj ET\n`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}endstream`];
  let out = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
// The recording: invented sentences spoken one after another until the wanted length, the secret word at the start and near the end.
function sound(file, seconds) {
  const sentences = ['这是如意的验收录音，内容是编出来的。', `这段录音的暗号是${SECRETS.sound}。`, '早上的市场很热闹，摊子上摆着青菜和豆腐。', '下午起了一阵风，院子里的树叶落了一层。', '晚上我们把窗户关好，泡了一壶茶。'];
  const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = @($s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'zh*' })[0]
if (-not $v) { throw 'no Chinese voice' }
$s.SelectVoice($v.VoiceInfo.Name)
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($env:RUYI_SOUND_FILE, $f)
$lines = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:RUYI_SOUND_TEXT)) -split "\`n"
$enough = [double]$env:RUYI_SOUND_SECONDS
$s.Speak($lines[0]); $s.Speak($lines[1])
$clock = 0.0; $i = 2
while ($clock -lt $enough) { $b = New-Object System.Speech.Synthesis.PromptBuilder; $b.AppendText($lines[2 + ($i % 3)]); $b.AppendBreak([TimeSpan]::FromMilliseconds(800)); $s.Speak($b); $i++; $clock = ((Get-Item -LiteralPath $env:RUYI_SOUND_FILE).Length - 44) / 32000.0 }
$s.Speak($lines[1]); $s.Dispose()`;
  const made = cp.spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 300000, env: { ...process.env, RUYI_SOUND_FILE: file, RUYI_SOUND_SECONDS: String(seconds), RUYI_SOUND_TEXT: Buffer.from(sentences.join('\n')).toString('base64') } });
  return made.status === 0 && fs.existsSync(file) && fs.statSync(file).size > 1000;
}

// zip: the writer of the server (lib/server-internals), so no second one is written here.
function makeSamples(folder, zip, { soundSeconds = 300 } = {}) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, FILES.word), docx(zip));
  fs.writeFileSync(path.join(folder, FILES.excel), xlsx(zip));
  fs.writeFileSync(path.join(folder, FILES.pdf), pdf());
  const spoken = soundSeconds > 0 && sound(path.join(folder, FILES.sound), soundSeconds);
  fs.writeFileSync(path.join(folder, 'samples.json'), JSON.stringify({ secrets: SECRETS, files: FILES }, null, 1) + '\n');
  return { secrets: SECRETS, files: FILES, sound: spoken };
}

module.exports = { makeSamples, SECRETS, FILES };
