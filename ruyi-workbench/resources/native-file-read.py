"""Read-only native document worker. Stdlib OOXML/ODF; optional pdfplumber/Pillow. No MCP/UI."""
import base64
import datetime
from decimal import Decimal, ROUND_HALF_UP, localcontext
import hashlib
import io
import json
import logging
import math
import os
import posixpath
import re
import sys
import textwrap
import time
import warnings
import zipfile
import xml.etree.ElementTree as ET

MAX_ENTRY = 8 * 1024 * 1024
MAX_XML = 24 * 1024 * 1024
MAX_IMAGE = 4 * 1024 * 1024
MAX_BATCH_IMAGE_WIRE_BYTES = 12 * 1024 * 1024
MAX_DOCUMENT = 50 * 1024 * 1024
MAX_PROJECTION_CHARS = 40000
MAX_PAGES = 256
OFFICE_EXTENSIONS = {'.docx', '.docm', '.dotx', '.pptx', '.pptm', '.xlsx', '.xlsm', '.odt', '.ods', '.odp'}


def image_block(data, name):
    if len(data) > MAX_IMAGE:
        raise ValueError("image exceeds 4MB")
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        mime = 'image/png'
    elif data.startswith(b'\xff\xd8\xff'):
        mime = 'image/jpeg'
    elif data[:6] in (b'GIF87a', b'GIF89a'):
        mime = 'image/gif'
    elif data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        mime = 'image/webp'
    else:
        from PIL import Image
        with Image.open(io.BytesIO(data)) as im:
            im.thumbnail((1600, 1600))
            out = io.BytesIO()
            im.convert('RGB').save(out, format='PNG')
            data = out.getvalue()
            mime = 'image/png'
        if len(data) > MAX_IMAGE:
            raise ValueError('converted image exceeds 4MB')
    return {'name': name, 'mimeType': mime, 'data': base64.b64encode(data).decode('ascii')}


def text_window(value, opts):
    start, limit = opts['offset'], opts['limit']
    piece = value[start:start + limit]
    result = {'content': piece, 'totalChars': len(value), 'truncated': start + len(piece) < len(value)}
    if result['truncated']:
        result['nextOffset'] = start + len(piece)
    return result


W_NS = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
ODF_TEXT_NS = '{urn:oasis:names:tc:opendocument:xmlns:text:1.0}'
ODF_OFFICE_NS = '{urn:oasis:names:tc:opendocument:xmlns:office:1.0}'


def ooxml_hidden_parts(names):
    """只看部件名(不读字节、不扣预算)就能认定的隐藏层:
    宏(vbaProject.bin)、嵌入对象(*/embeddings/*)、批注(comments*.xml / ppt/comments/* / xl/threadedComments/*)、
    ActiveX(word/activeX/*)、词汇表正文(word/glossary/document.xml —— AutoText 正文既不抽取也读不到)。
    不复述 customXml:实测 52% 的真实 docx 都带参考文献源(customXml/item1.xml = <b:Sources/>),
    其中就包括工作台自己 write_document 产出的文件 —— 把它当隐藏层会直接把「写完就能读回」打断。
    """
    found = set()
    for name in names:
        lower = name.lower()
        base = lower.rsplit('/', 1)[-1]
        if lower.endswith('/'):
            continue
        if base == 'vbaproject.bin':
            found.add('macros')
        elif '/embeddings/' in lower:
            found.add('embedded-objects')
        elif base == 'comments.xml' or re.fullmatch(r'comments\d+\.xml', base) or lower.startswith('ppt/comments/') or lower.startswith('xl/threadedcomments/'):
            found.add('comments')
        elif '/activex/' in lower:
            found.add('activex')
        elif lower.startswith('xl/revisions/'):
            found.add('tracked-changes')
        elif lower == 'word/glossary/document.xml':
            found.add('glossary')
    return sorted(found)


def ooxml_structure_layers(root, ext):
    """修订/批注是靠【解析出来的元素】认的,不是靠 local name:WordprocessingML 的 {@w}ins / {@w}del
    才是修订,DrawingML 的自定义几何里也有 <a:moveTo>/<a:lnTo>(那是画路径,不是修订)。
    ODF 的修订是 <text:tracked-changes>、批注是 <office:annotation>。
    """
    found = set()
    if ext in ('.odt', '.ods', '.odp'):
        for node in root.iter():
            if node.tag in (ODF_TEXT_NS + 'tracked-changes', ODF_TEXT_NS + 'changed-region'):
                found.add('tracked-changes')
            elif node.tag.startswith(ODF_OFFICE_NS) and node.tag in (ODF_OFFICE_NS + 'annotation', ODF_OFFICE_NS + 'annotation-end'):
                found.add('comments')
        return sorted(found)
    for node in root.iter():
        if not isinstance(node.tag, str) or not node.tag.startswith('{'):
            continue
        ns_end = node.tag.index('}') + 1
        ns, name = node.tag[:ns_end], node.tag[ns_end:]
        # 命名空间按形状认:过渡版与 ISO 29500 Strict(不同 URI)都是 wordprocessingml/main。
        if 'wordprocessingml' in ns and ns.endswith('main}') and name in ('ins', 'del', 'moveFrom', 'moveTo'):
            found.add('tracked-changes')
            break
    return sorted(found)

# 搜索时(--search)其余几层不挡路:正文照交,在 notRead 里写明没读什么。这几层会让正文本身缺字或读错,仍然拒绝。
TEXT_UNSAFE = {'tracked-changes', 'tracked-changes-unchecked', 'catalog-unreadable', 'pages-unreadable', 'dynamic-form'}

LAYER_REMEDIES = {
    'tracked-changes': 'accept or reject the tracked changes',
    'tracked-changes-unchecked': 'check the document for tracked changes and accept or reject them',
    'comments': 'delete the comments',
    'embedded-objects': 'remove the embedded objects',
    'macros': 'remove the macros',
    'activex': 'remove the ActiveX controls',
    'glossary': 'remove the building blocks (AutoText lives in the glossary part)',
}


def hidden_refusal(found):
    """拒绝要说清「有哪些层 + 每层怎么处理」—— 只给一个码,读的人得自己猜清单是哪儿来的。"""
    layers = list(found)
    steps = []
    for name in layers:
        remedy = LAYER_REMEDIES.get(name)
        if remedy and remedy not in steps:
            steps.append(remedy)
    if not steps:
        steps.append('remove the layers listed in found')
    return {'ok': False, 'code': 'document_hidden_content', 'found': layers,
            'error': 'Document contains layers this reader does not extract: ' + ', '.join(layers),
            'hint': 'This reader only returns paragraph text. To read this file: '
                    + '; '.join(steps) + ' (Save As a new copy, then read it again), '
                    + 'or open it in an editor to inspect those layers yourself.'}


# 符号字体里的字在文件里只有编码,没有字。列出的是办公文档里会改变意思的那些:正负号、乘号、度、勾选框。
SYMBOL_FONT = dict(zip(b'\xb1\xb4\xb8\xa3\xb3\xb9\xbb\xba\xb0\xa5\xb7\xd7\x2d\x44\x57\x53\x50\x61\x62\x67\x64\x65\x6c\x6d\x70\x73\x77\xa2\xb2\xd6\xe5\xae\xac',
                       '±×÷≤≥≠≈≡°∞•⋅−ΔΩΣΠαβγδελμπσω′″√∑→←'))
BOX_FONTS = {'wingdings': dict(zip(b'\xfe\xfd\xa8\x6f\xfc\xfb\xe0\xdf\xe8', '☑☒☐☐✓✗→←➔')), 'wingdings 2': dict(zip(b'\x52\x53\x54\xa3\x50\x4f', '☑☒☒☐✓✗'))}
SCRIPT = {'superscript': '^', 'super': '^', 'subscript': '_', 'sub': '_'}


def symbol(node):
    """<w:sym w:font="Symbol" w:char="F0B1"/> 是 ±。不认得的给 U+FFFD:看得出这里缺一个字,两边的数字也不会连在一起。"""
    code, font = named(node, 'char') or '', (named(node, 'font') or '').lower()
    if not re.fullmatch('[0-9a-fA-F]{2,6}', code):
        return '\ufffd'
    code = int(code, 16)
    if 0xF000 <= code <= 0xF0FF:
        code -= 0xF000
        return (SYMBOL_FONT if font == 'symbol' else BOX_FONTS.get(font, {})).get(code, '\ufffd')
    if font == 'symbol' or font in BOX_FONTS:
        return (SYMBOL_FONT if font == 'symbol' else BOX_FONTS[font]).get(code, '\ufffd')
    return chr(code) if 32 <= code < 0xD800 or 0xE000 <= code <= 0x10FFFF else '\ufffd'


def on(node):
    return named(node, 'val') not in ('0', 'false', 'off')


def run_mark(rpr):
    """这几个字自己说的:(上标 '^'、下标 '_'、都不是 '',划掉没有)。None = 没说,看样式。PowerPoint 写成属性。"""
    height, own = rpr.get('baseline') or '', {local_name(n.tag): n for n in rpr}
    level = SCRIPT.get(named(own['vertAlign'], 'val'), '') if 'vertAlign' in own else ('_' if height[0] == '-' else '^') if re.fullmatch(r'-?[1-9]\d*%?', height) else None
    struck = [on(own[name]) for name in ('strike', 'dstrike') if name in own]
    return level, any(struck) if struck else rpr.get('strike') not in ('noStrike', '0', 'false') if rpr.get('strike') else None


def shown_mark(level, struck):
    """划掉的只要与旁边的数字隔开:' '。"""
    return level or (' ' if struck else '')


def word_styles(root):
    """Word 的字符样式:样式号 → (上标下标, 划掉没有);自己没写的看它从谁派生。"""
    own, base, found = {}, {}, {}
    for style in root:
        if local_name(style.tag) == 'style' and named(style, 'type') == 'character':
            kids = {local_name(n.tag): n for n in style}
            own[named(style, 'styleId')] = run_mark(kids['rPr']) if 'rPr' in kids else (None, None)
            base[named(style, 'styleId')] = named(kids['basedOn'], 'val') if 'basedOn' in kids else None
    for key, (level, struck) in own.items():
        at, steps = base[key], 0
        while at in own and (level is None or struck is None) and steps < 12:
            level, struck = own[at][0] if level is None else level, own[at][1] if struck is None else struck
            at, steps = base[at], steps + 1
        if level or struck:
            found[key] = (level, struck)
    return found


def drop_field_codes(root):
    """域套着域时,里面那个显示的字是外面那个的公式的一部分:{ = { NUMPAGES } - 1 } 显示 11,不是 1211。
    没有写完的域(坏文件)不动:宁可多给,不把后面的正文当成公式。文本框自成一篇。
    · 下拉框、勾选框的选择(form_choice)只在域自己没有写出字、也不在别的域的公式里时才算数;
    · 画符号的域(EQ、SYMBOL)没有存下结果:做上记号,那里缺了东西。返回有没有这样的域。"""
    fields, gone = [], []   # 每个还没结束的域:[过了 separate 没有, 公式里的字, 开头那个元素, 公式, 写出字了没有]
    lost, inner = [], []   # 缺了结果的域;文本框里有没有

    def walk(node):
        for child in node:
            name = local_name(child.tag) if isinstance(child.tag, str) else ''
            if not name or name.endswith('Pr'):
                continue
            if name == 'txbxContent':
                inner.append(drop_field_codes(child))
            elif name == 'instrText' and fields and not fields[-1][0]:
                fields[-1][3] += child.text or ''
            elif name == 'fldChar':
                kind = named(child, 'fldCharType')
                if kind == 'begin':
                    fields.append([False, [], child, '', False])
                elif fields and kind == 'separate':
                    fields[-1][0] = True
                    gone.extend(fields[-1][1])
                elif fields and kind == 'end':
                    done, code, start, formula, written = fields.pop()
                    gone.extend(() if done else code)
                    if written:
                        start.set('spent', '1')
                    elif re.match(r'\s*(?:EQ|SYMBOL)\b', formula, re.I):
                        child.set('lost', '1')
                        lost.append(child)
                    for outer in fields:
                        if not outer[0]:
                            outer[1].extend((start, child))
            elif name in ('t', 'tab', 'ptab', 'br', 'cr', 'noBreakHyphen', 'sym', 'symEx'):
                for field in fields:
                    if not field[0]:
                        field[1].append(child)
                    elif name != 't' or (child.text or '').strip():
                        field[4] = True
            else:
                walk(child)
    walk(root)
    for part in gone:
        part.tag, part.text = 'delInstrText', None
    return any(inner) or any(part.tag != 'delInstrText' for part in lost)


def form_choice(node):
    """老式表单的下拉框、勾选框:选了什么写在域的设置里,正文里没有字。"""
    if node.get('lost') or node.get('spent'):
        return '\ufffd' if node.get('lost') else ''
    for data in (n for n in node if local_name(n.tag) == 'ffData'):
        for part in data:
            said = {local_name(n.tag): n for n in part}
            if local_name(part.tag) == 'ddList':
                listed = [named(n, 'val') or '' for n in part if local_name(n.tag) == 'listEntry']
                at = named(said.get('result', said.get('default', part)), 'val') or '0'
                return listed[int(at)] if re.fullmatch(r'\d{1,4}', at) and int(at) < len(listed) else ''
            if local_name(part.tag) == 'checkBox':
                state = said.get('checked', said.get('default'))
                return '☑' if state is not None and on(state) else '☐'
    return ''


def raised_styles(root):
    """ODF 的上标、下标、划掉写在样式里:样式名 → '^'、'_' 或 ' '(见 shown_mark)。"""
    found = {}
    for style in root.iter():
        if local_name(style.tag) == 'style':
            place = next((named(n, 'text-position') for n in style if local_name(n.tag) == 'text-properties' and named(n, 'text-position')), '')
            word = place.split()[0] if place.split() else ''
            mark = SCRIPT.get(word) or ('^' if re.fullmatch(r'[1-9]\d*%', word) else '_' if re.fullmatch(r'-\d+%', word) else '')
            lines = [value for n in style if local_name(n.tag) == 'text-properties' for value in (named(n, 'text-line-through-style'), named(n, 'text-line-through-type')) if value]
            if mark or any(value != 'none' for value in lines):
                found[named(style, 'name')] = mark or ' '
    return found


# 受保护的那条路上,放在加进去的记号(^、_、空格)前面;文件里不可能有这个字(XML 不许)。记号会把一个手机号断成两半,
# 后面的脱敏就认不出来了:工作台(11c settleAdded)问过脱敏规则,去掉这样的记号,其余的留下。画成图时问不了,一律不加。
ADDED = '\x01'


def plain_paragraph(node, odf=False, raised=None, budget=None):
    """一段字,照人看到的样子。制表位、换行、不间断连字符在文件里是空元素,不是字:只取字会把 12、30、360 连成一个数。
    · 文本框和脚注里的段落各自成行,不混进外面这一段;图形的位置、域代码不是字;
    · 数字后面紧跟着上标的数字写成 10^6,下标写成 x1_3;字母后面的照旧(m2、H2O);
    · 划掉的数字和没划掉的隔一个空格:199 99,不是 19999;
    · 分数写成 1/2。raised:样式里写着的上标、下标、划掉。budget:受保护的那条路给的字数上限,超了就拒绝。
    桌面控制的 read_document 有同一份规则(mcp/ai-computer-control 的 tools/office_text.py):改一处,另一处一起改。"""
    last, spent = ['', ''], [0]

    def take(piece, shift=''):
        if not piece:
            return ''
        mark = shift if shift in ('^', '_') else ' '
        if last[0].isdigit() and last[1] != shift and re.match(r'[-+\u2212]?\d' if mark == ' ' else r'[-+\u2212]?\d|[-+\u2212]$', piece):
            piece = ('' if budget is None else ADDED) + mark + piece
        last[0], last[1] = piece[-1], shift
        spent[0] += len(piece) - (piece[0] == ADDED)
        if budget is not None and spent[0] > budget:
            raise ProjectionRefusal('document_projection_limit')
        return piece

    def inside(part, shift):
        return ''.join(one(child, shift) for child in part)

    def wrapped(part):
        last[0] = ''
        value = inside(part, '')
        last[0] = ''
        return value if re.fullmatch(r'[\w.,]*', value) else f'({value})'

    def formula(part, name):
        """公式里上下、左右分开的几块,压成一行时要写出它们的关系。"""
        parts = {local_name(child.tag): child for child in part}
        blocks = [child for child in part if not local_name(child.tag).endswith('Pr')]
        if name == 'f' and 'num' in parts and 'den' in parts:
            return wrapped(parts['num']) + '/' + wrapped(parts['den'])
        if name in ('sSup', 'sSub', 'sSubSup') and 'e' in parts:
            return wrapped(parts['e']) + ''.join(mark + wrapped(parts[key]) for key, mark in (('sub', '_'), ('sup', '^')) if key in parts)
        if name == 'rad':
            return (wrapped(parts['deg']) if len(parts.get('deg', ())) else '') + '√' + wrapped(parts.get('e', ()))
        if name == 'd':
            marks = {local_name(child.tag): named(child, 'val') for child in parts.get('dPr', ())}
            return (marks.get('begChr', '(') or '') + (marks.get('sepChr') or '|').join(inside(child, '') for child in blocks) + (marks.get('endChr', ')') or '')
        between = {'eqArr': '\n', 'm': '\n', 'mr': '\t'}.get(name, ' ')
        return between.join(filter(None, (formula(child, 'mr') if local_name(child.tag) == 'mr' else inside(child, '') for child in blocks)))

    def sign(value):
        if budget is not None and value == '\ufffd':   # 认不出的符号:少了一个字还像是全的,不如不交
            raise ProjectionRefusal('document_hidden_content', ['unhandled-text-display'])
        return value

    def one(part, shift):
        name = local_name(part.tag) if isinstance(part.tag, str) else ''
        if name in ('p', 'h') or not name:
            return ''
        if odf:
            if name == 's':
                count = named(part, 'c')
                count = int(count) if re.fullmatch(r'\d{1,9}', count or '') else 1 if count is None or budget is None else 0
                if budget is not None and not 0 < count <= budget:
                    raise ProjectionRefusal('document_projection_limit')
                return take(' ' * min(max(count, 0), 1000))
            if name in ('tab', 'line-break'):
                return take('\t' if name == 'tab' else '\n')
            if name == 'note':
                mark = next((''.join(n.itertext()) for n in part if local_name(n.tag) == 'note-citation'), '')
                return take(f' [{mark}] ')
            if name in ('binary-data', 'ruby-text'):
                return ''
            if name in ('desc', 'title') and 'svg' in part.tag or name == 'number':
                return take(' ' + ''.join(part.itertext()).strip() + ' ')
            return mixed(part, (raised or {}).get(named(part, 'style-name'), shift))
        if name == 't':
            return take(part.text, shift)
        if name in ('tab', 'ptab', 'br', 'cr', 'noBreakHyphen', 'sym'):
            return take({'tab': '\t', 'ptab': '\t', 'noBreakHyphen': '-', 'sym': ''}.get(name, '\n') or sign(symbol(part)))
        if name == 'symEx':
            return take(sign(symbol(part)))
        if name == 'fldChar':
            return take(sign(form_choice(part)), 'choice') if len(part) or part.get('lost') else ''
        if name.endswith('Pr') or name in ('instrText', 'delText', 'delInstrText', 'rPh', 'rt'):
            return ''
        if name == 'AlternateContent':   # 同一段字写了两遍,第二遍给旧版 Office 看
            return next(filter(None, (inside(child, shift) for child in part)), '')
        if name == 'r':
            for mark in (child for child in part if local_name(child.tag) == 'rPr'):
                level, struck = run_mark(mark)
                style = next((raised[named(n, 'val')] for n in mark if local_name(n.tag) == 'rStyle' and named(n, 'val') in raised), (None, None)) if raised else (None, None)
                shift = shown_mark(style[0] if level is None else level, style[1] if struck is None else struck)
        if '/math}' in part.tag and name in FORMULA:
            before = last[0]
            value = formula(part, name)
            last[0], last[1] = value[-1:], 'formula'   # 后面紧跟着数字时也要隔开:½ 后面的 5 不是 25
            return (' ' if before.isdigit() and value[:1].isdigit() else '') + value
        return inside(part, shift)

    def mixed(part, shift):
        """ODF 的字直接写在元素之间。"""
        pieces = [take(part.text, shift)]
        for child in part:
            pieces.append(one(child, shift))
            pieces.append(take(child.tail, shift))
        return ''.join(pieces)

    if odf:
        return mixed(node, '')
    own = node.text if node.text and node.text.strip() else ''
    return take(own) + inside(node, '')


def written_twice(root):
    """文本框在文件里写了两遍,第二遍(Fallback)给旧版 Office 看。同一段字只交一遍,不然里面的金额会加两次;只写在第二遍里的照交。"""
    found, todo = set(), [(root, 0)]
    words = lambda p: ''.join(t.text or '' for t in p.iter() if local_name(t.tag) == 't')
    while todo:
        node, depth = todo.pop()
        if local_name(node.tag) == 'AlternateContent':
            depth += 1
            if depth > 4:   # 正常的文件不会一层套一层
                continue
            first = {words(p) for child in node if local_name(child.tag) == 'Choice' for p in child.iter() if local_name(p.tag) == 'p'}
            found.update(p for child in node if first and local_name(child.tag) == 'Fallback' for p in child.iter() if local_name(p.tag) == 'p' and words(p) in first)
        todo.extend((child, depth) for child in node)
    return found


FORMULA = {'f', 'sSup', 'sSub', 'sSubSup', 'sPre', 'rad', 'd', 'm', 'eqArr', 'nary', 'func', 'limLow', 'limUpp', 'groupChr'}


# 画出来的字不在正文部件里:SmartArt、Excel 的文本框和图形、图表的标题和分类。只有搜索读它们。
DRAWN = re.compile(r'(?:word|ppt|xl)/(?:diagrams/data\d*|charts/chart(?:Ex)?\d*)\.xml|xl/drawings/drawing\d*\.xml', re.I)


def drawn_text(root, sheet):
    """一段一行。图表里存着的分类和系列名在 Excel 里就是单元格,不重复交;在 Word 和 PowerPoint 里只有这一处。"""
    local = lambda node: node.tag.rsplit('}', 1)[-1] if isinstance(node.tag, str) else ''
    for parent in list(root.iter()):   # 给旧版 Office 看的替身:同一段字再写一遍,或者一句「此图表不可用」
        for child in [c for c in parent if local(c) == 'Fallback']:
            parent.remove(child)
    lines = [plain_paragraph(node) for node in root.iter() if local(node) == 'p']
    if not sheet:
        stores = (n for n in root.iter() if local(n) in ('strCache', 'strLit', 'multiLvlStrCache', 'strDim'))
        lines += dict.fromkeys(''.join(n.itertext()) for store in stores for n in store.iter() if local(n) == 'pt')   # 每个系列都存着一遍分类
    return [line for line in lines if line.strip()]


def drop_annotations(root):
    """ODF 的批注就写在句子中间(连同作者和时间),不拿掉的话批注的字会混进正文。跟在它后面的正文要留下。"""
    for parent in list(root.iter()):
        previous = None
        for child in list(parent):
            if child.tag != ODF_OFFICE_NS + 'annotation':
                previous = child
                continue
            if previous is not None:
                previous.tail = (previous.tail or '') + (child.tail or '')
            else:
                parent.text = (parent.text or '') + (child.tail or '')
            parent.remove(child)


def named(node, name):
    """属性按本名取:Word 的属性带命名空间,过渡版与 Strict 版的地址不同。"""
    return next((v for k, v in node.attrib.items() if k.rsplit('}', 1)[-1] == name), None)


def outline_level(value, first=0):
    """None:没有写;0:写明是正文(Word 的 9);1 到 9:第几级标题。没写的去问样式,写明是正文的不问。"""
    if value is None or not value.isdigit():
        return None
    level = int(value) + 1 - first
    return level if 1 <= level <= 9 else 0


def word_heading_levels(root):
    """样式编号 → 第几级标题。中文版 Word 里编号是「1」「2」,名字才是 heading 1;用户自己的样式看它从谁派生。"""
    styles = {}
    for style in root.iter():
        if style.tag.rsplit('}', 1)[-1] != 'style':
            continue
        level, by_name, base = None, None, None
        for node in style.iter():
            kind, value = node.tag.rsplit('}', 1)[-1], named(node, 'val')
            built_in = re.fullmatch(r'heading ([1-9])', value or '', re.I) if kind == 'name' else None
            if built_in:
                by_name = int(built_in[1])
            elif kind == 'outlineLvl':
                level = outline_level(value)
            elif kind == 'basedOn':
                base = value
        if named(style, 'styleId'):
            styles[named(style, 'styleId')] = (by_name if level is None else level, base)
    levels = {}
    for name in styles:
        at, steps = name, 0
        while at in styles and styles[at][0] is None and steps < 12:
            at, steps = styles[at][1], steps + 1
        if at in styles and styles[at][0]:
            levels[name] = styles[at][0]
    return levels


def is_date_format(code):
    """数字格式里去掉引号文字、转义字符与 [颜色/区域] 之后还有 y/m/d/h/s,就是日期或时间。[h]:mm 是时长,不算。"""
    code = re.sub(r'"[^"]*"|\\.|_.|\*.', '', code.split(';')[0])
    if re.search(r'\[(?:h+|m+|s+)\]', code, re.I):
        return False
    return bool(re.search(r'[ymdhs]', re.sub(r'\[[^\]]*\]', '', code), re.I))


def excel_date(value, base1904):
    """序列号换成人能读的日期;换不了就原样返回。"""
    try:
        serial = float(value)
        if not 0 <= serial < 2958466:
            return value
        if serial < 1:
            return (datetime.datetime(1900, 1, 1) + datetime.timedelta(seconds=round(serial * 86400))).strftime('%H:%M:%S')
        if base1904:
            start = datetime.datetime(1904, 1, 1)
        else:
            # Excel 把 1900 年当闰年:60 号是不存在的 2 月 29 日,之前的日子差一天。
            start = datetime.datetime(1899, 12, 30) if serial >= 61 else datetime.datetime(1899, 12, 31)
        moment = start + datetime.timedelta(seconds=round(serial * 86400))
        return moment.strftime('%Y-%m-%d' if moment.time() == datetime.time() else '%Y-%m-%d %H:%M:%S')
    except (ValueError, OverflowError):
        return value


WORKSHEET = re.compile(r'xl/worksheets/[^/]+\.xml', re.I)


def numbered(name):
    return re.sub(r'\d+', lambda m: m[0].zfill(9), name)


def part_links(names, tree, local, part):
    """part 的 .rels 写着的部件(只留包里有的,按 Id 查);Target 相对 part 所在目录。读不出来当没有。"""
    parent, base = posixpath.split(part)
    rels = posixpath.join(parent, '_rels', base + '.rels')
    if rels not in names:
        return {}
    there, links = {name.lower(): name for name in names}, {}
    try:
        for node in tree(rels).iter():
            if local(node) == 'Relationship':
                target = node.get('Target', '')
                path = posixpath.normpath(target[1:] if target.startswith('/') else posixpath.join(parent, target))
                if path.lower() in there:
                    links[node.get('Id')] = there[path.lower()]
    except ProjectionRefusal:
        raise
    except Exception:
        return {}
    return links


def read_workbook(names, tree, local, size, preview=False):
    """表名与部件的对应(工作簿里的顺序)、共享文字、哪些样式是日期。哪一样读不出来就当没有,正文照读。"""
    parts = sorted((n for n in names if WORKSHEET.fullmatch(n)), key=numbered)
    book = tree('xl/workbook.xml')
    base1904 = any(local(n) == 'workbookPr' and n.get('date1904') in ('1', 'true') for n in book.iter())
    targets, there = {}, {n.lower(): n for n in names}   # 部件名不分大小写
    if 'xl/_rels/workbook.xml.rels' in names:
        for node in tree('xl/_rels/workbook.xml.rels').iter():
            if local(node) == 'Relationship':
                target = node.get('Target', '')
                path = target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/' + target)
                targets[node.get('Id')] = (there.get(path.lower()), node.get('Type', '').rsplit('/', 1)[-1].lower())
    sheets, lost = [], []
    for node in book.iter():
        if local(node) == 'sheet':
            part, kind = targets.get(next((v for k, v in node.attrib.items() if k.endswith('}id')), None), (None, ''))
            # 只有图表或对话框的表没有单元格。部件叫什么名字由写文件的程序定:有的第一张就叫 sheet.xml。
            if kind in ('chartsheet', 'dialogsheet'):
                continue
            if not part or 'macrosheet' in kind or kind != 'worksheet' and part not in parts:
                if targets:
                    lost.append(node.get('name', ''))
            elif part not in [s['part'] for s in sheets]:
                sheets.append({'name': node.get('name', ''), 'part': part, 'hidden': node.get('state', 'visible') != 'visible'})
    sheets += [{'name': '', 'part': part, 'hidden': False} for part in parts if part not in [s['part'] for s in sheets]]
    shared = [n[0].text or '' if len(n) == 1 and local(n[0]) == 't' else plain_paragraph(n) for n in tree('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in names else []
    dates, percentages = set(), {}
    # 样式表大得离谱时不为了认日期把整份文件拒掉。
    if 'xl/styles.xml' in names and size('xl/styles.xml') <= MAX_XML // 8:
        styles = tree('xl/styles.xml')
        custom = {n.get('numFmtId'): n.get('formatCode', '') for n in styles.iter() if local(n) == 'numFmt'}
        builtin = {str(n) for n in (*range(14, 23), *range(27, 37), 45, 47, *range(50, 59))}
        for group in styles:
            if local(group) == 'cellXfs':
                for index, xf in enumerate(group):
                    kind = xf.get('numFmtId')
                    if is_date_format(custom[kind]) if kind in custom else kind in builtin:
                        dates.add(str(index))
                    elif preview:
                        match = percent_format(custom.get(kind, {'9': '0%', '10': '0.00%'}.get(kind, '')))
                        if match:
                            percentages[str(index)] = match
    return {'sheets': sheets, 'lost': lost, 'shared': shared, 'dates': dates, 'base1904': base1904, 'percentages': percentages}


def percent_format(code):
    """小数位、可选位、倍数。0.0% 的 % 是运算符,数乘 100;0.0"%" 的 % 写在引号里是字面量,只添上符号,数不乘。"""
    text = code.split(';')[0]
    plain = re.sub(r'"[^"]*"|\\.|_.|\*.', '', text)
    match = re.search(r'[0#](?:\.(0{0,15})(#{0,15}))?\s*%', plain)
    if match:
        return len(match[1] or ''), len(match[2] or ''), 100
    if not re.search(r'"[^"]*%[^"]*"|\\%', text):
        return None
    match = re.search(r'[0#][0#,]*(?:\.(0{0,15})(#{0,15}))?\s*$', plain)
    return (len(match[1] or ''), len(match[2] or ''), 1) if match else None


def preview_percent(value, digits, optional, scale=100):
    number = Decimal(value)
    if not number.is_finite() or not -324 <= number.adjusted() <= 308:
        return value
    with localcontext() as context:
        context.rounding = ROUND_HALF_UP
        text = format(number * scale, f'.{digits + optional}f')
    if optional:
        text = (text[:-optional] + text[-optional:].rstrip('0')).rstrip('.')
    return text + '%'


def sheet_cells(row, book, local, preview=False):
    """一行里的单元格:(坐标, 显示值, 公式或 None, 公式的结果有没有存进文件)。"""
    for cell in row:
        if local(cell) != 'c':
            continue
        kind = cell.get('t')
        value = ''.join(plain_paragraph(n) if local(n) == 'is' else n.text or '' for n in cell if local(n) in ('v', 'is', 't'))
        # 空的 <v/> 只有在结果是文字时才是「存了一个空字符串」;脚本库写的公式格留着空 <v/>,其实没算过。
        saved = any(local(n) == 'is' or local(n) == 'v' and (n.text or kind == 'str') for n in cell)
        if kind == 's' and value.isdigit():
            value = book['shared'][int(value)] if int(value) < len(book['shared']) else value
        elif value and kind in (None, 'n') and cell.get('s', '0' if preview else None) in book['dates']:
            value = excel_date(value, book['base1904'])
        elif preview and value and kind in (None, 'n') and cell.get('s', '0') in book['percentages']:
            value = preview_percent(value, *book['percentages'][cell.get('s', '0')])
        elif preview and kind == 'b':
            value = {'1': 'TRUE', '0': 'FALSE'}.get(value, value)
        # 只引用共享公式的格子没有公式文字,但它仍是公式。
        yield cell.get('r', ''), value, next((n.text or 'shared formula' for n in cell if local(n) == 'f'), None), saved


def column_index(letters):
    if len(letters) > 3:
        return 16384
    index = 0
    for ch in letters:
        index = index * 26 + ord(ch) - 64
    return index - 1


def sheet_table(root, book, local, limit, charge=None):
    """一张表变成对齐的行列(给数据画像用);空行跳过,另给每行在表里的行号、结果没存下来的公式个数。"""
    rows, numbers, number, unsaved, more = [], [], 0, 0, False
    width = height = 0
    for row in (n for n in root.iter() if local(n) == 'row'):
        line, at = [], 0
        number = int(row.get('r')) if (row.get('r') or '').isdigit() else number + 1
        for ref, value, formula, saved in sheet_cells(row, book, local, bool(charge)):
            unsaved += formula is not None and not saved
            letters = re.match(r'[A-Z]+', ref or '')
            if letters:
                at = column_index(letters[0])
            if charge:
                width = max(width, at + 1)
                if at >= 30 or number > limit:
                    at += 1
                    continue
                if formula and not saved:
                    value = None
            if at >= 2000:
                break
            line.extend([''] * max(0, at - len(line)))
            if at < len(line):
                line[at] = value
            else:
                line.append(value)
            at += 1
        if charge:
            height = max(height, number)
            if 1 <= number <= limit:
                while len(rows) < number:
                    rows.append([])
                rows[number-1] = line
            continue
        if not any(line):
            continue
        if len(rows) >= limit:
            more = True
            break
        rows.append(line)
        numbers.append(number)
    # Excel 不存行尾的空格子:补齐,否则每个末列为空的行都像是缺了一列。
    if charge:
        merges = []
        for cell in (n for n in root.iter() if local(n) == 'mergeCell'):
            match = re.fullmatch(r'([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)', cell.get('ref', ''))
            if not match:
                continue
            left, right = column_index(match[1]), column_index(match[3]) + 1
            top, bottom = int(match[2]) - 1, int(match[4])
            width, height = max(width, right), max(height, bottom)
            if 0 <= top < min(bottom, limit) and left < min(right, 30):
                charge((min(bottom, limit) - top) * (min(right, 30) - left))
                merges.append([top, left, min(bottom, limit) - top, min(right, 30) - left])
        while len(rows) < min(height, limit):
            rows.append([])
        charge(len(rows) * max(1, min(width, 30)), sum(len(value or '') for line in rows for value in line))
        return {'rows': [line + [''] * (min(width, 30) - len(line)) for line in rows], 'merges': merges,
                'omittedRows': max(0, height - limit), 'omittedColumns': max(0, width - 30)}
    width = max(map(len, rows), default=0)
    return {'rows': [line + [''] * (width - len(line)) for line in rows], 'numbers': numbers, 'unsaved': unsaved, 'more': more}


def preview_blocks(root, local, charge, raised=None, headings=None, limit=None, twice=frozenset()):
    """Use the same paragraph reader for prose and table cells. A cell owns its paragraphs."""
    blocks = []
    remaining = limit

    def paragraph(node):
        nonlocal remaining
        if remaining is not None:
            remaining -= 1
        text = plain_paragraph(node, raised=raised).strip('\n')
        charge(1, len(text))
        return text

    def inside(node, name):
        """Rows and cells may be wrapped in content controls (sdt, sdtContent) or customXml; a table inside a table is another table."""
        for child in node:
            if local(child) == name:
                yield child
            elif local(child) in ('sdt', 'sdtContent', 'customXml'):
                yield from inside(child, name)

    def table(node):
        rows, merges, above = [], [], {}
        for tr in inside(node, 'tr'):
            if remaining == 0:
                break
            line, current = [], {}
            for cell in inside(tr, 'tc'):
                if remaining == 0:
                    break
                props = next((n for n in cell if local(n) == 'tcPr'), ())
                marks = {local(n): named(n, 'val') or 'continue' for n in props}
                col = len(line)
                width = int(marks.get('gridSpan', cell.get('gridSpan', 1)))
                height = int(cell.get('rowSpan', 1))
                if not 1 <= width <= 1000 or not 1 <= height <= 65534:
                    raise ValueError('invalid table span')
                charge(width * height)
                text = '\n'.join(paragraph(p) for p in cell.iter() if local(p) == 'p' and p not in twice and remaining != 0)
                if marks.get('vMerge') == 'continue' and col in above:
                    current[col] = above[col]
                    current[col][2] += 1
                elif cell.get('hMerge') in ('1', 'true') or cell.get('vMerge') in ('1', 'true'):
                    pass
                elif width > 1 or height > 1 or marks.get('vMerge') == 'restart':
                    current[col] = [len(rows), col, height, width]
                    merges.append(current[col])
                # DrawingML contains explicit continuation cells. Word omits them.
                line.append(text)
                if 'gridSpan' in marks:
                    line.extend([''] * (width - 1))
            if line:
                rows.append(line)
            above = current
        if rows:
            blocks.append({'type': 'table', 'rows': rows, 'merges': merges})

    def prose(node):
        text = paragraph(node)
        if text:
            props = next((n for n in node if local(n) == 'pPr'), ())
            marks = {local(n): named(n, 'val') for n in props}
            style = marks.get('pStyle') or ''
            builtin = re.fullmatch(r'Heading\s*([1-9])', style, re.I)
            level = outline_level(marks.get('outlineLvl'))
            if level is None:
                level = (headings or {}).get(style, int(builtin[1]) if builtin else 0)
            if level:
                blocks.append({'type': 'heading', 'level': level, 'text': text})
            elif {'numPr', 'buChar', 'buAutoNum'} & marks.keys() or style.startswith(('ListBullet', 'ListNumber')):
                if not blocks or blocks[-1]['type'] != 'list':
                    blocks.append({'type': 'list', 'items': []})
                blocks[-1]['items'].append(text)
            else:
                blocks.append({'type': 'paragraph', 'text': text})

    def walk(node):
        if remaining == 0 or node in twice:
            return
        if local(node) == 'tbl':
            return table(node)
        if local(node) == 'p':
            prose(node)
        # A text box has its own paragraphs, skipped by plain_paragraph.
        for child in node:
            walk(child)
    walk(root)
    return blocks


def opened(filename, opts):
    # In the background the whole file was read at once (whole_file).
    return io.BytesIO(opts['data']) if 'data' in opts else open(filename, 'rb')


def long_path(filename):
    """Windows opens paths of 260 characters and more only in this form."""
    if os.name != 'nt' or len(filename) < 240 or filename.startswith('\\\\?\\'):
        return filename
    full = os.path.abspath(filename)
    return '\\\\?\\UNC\\' + full[2:] if full.startswith('\\\\') else '\\\\?\\' + full


def whole_file(filename):
    """Reads a file in one go, so that it is not open while it is taken apart. On Windows it may be renamed and deleted meanwhile, too:
    that is how Word saves, and Python's own open() forbids it."""
    if os.name != 'nt':
        with open(filename, 'rb') as stream:
            return stream.read()
    import ctypes
    import msvcrt
    from ctypes import wintypes
    create = ctypes.WinDLL('kernel32', use_last_error=True).CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    handle = create(filename, 0x80000000, 7, None, 3, 0x08000000, None)   # read; others may read, write and delete; must exist; from start to end
    if handle == wintypes.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    with open(msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY), 'rb') as stream:
        return stream.read()


def read_zip(filename, opts):
    # 容器层的两种「读不出正文」先单独认出来,别让它们掉进 document_invalid:
    # · 加密的 Office(CFB/EncryptedPackage,或 ODF 的 META-INF/manifest 里声明 encryption-data)——
    #   读出来会是解密后的乱码或空,骗自己「读到了正文」比拒绝更糟;
    # · Office 的 ~$ 锁/属主文件,本质是 OLE 存根,不是文档。
    with opened(filename, opts) as probe:
        magic = probe.read(8)
    if os.path.basename(filename).startswith('~$'):
        return {'ok': False, 'code': 'document_stub', 'path': filename,
                'error': 'This is an Office lock/owner file (~$...), not a document.',
                'hint': 'Open the real file with the same name minus the ~$ prefix.'}
    if magic.startswith(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'):
        return {'ok': False, 'code': 'document_encrypted', 'path': filename,
                'error': 'This document is an OLE/CFB container (password-protected Office).',
                'hint': 'Remove the password in an editor or Save As an unencrypted copy, then read it again. This reader never decrypts.'}
    with opened(filename, opts) as source, zipfile.ZipFile(source) as z:
        if len(z.infolist()) > 10000:
            raise ValueError('too many archive entries')
        names = z.namelist()
        ext = os.path.splitext(filename)[1].lower()
        if 'META-INF/manifest.xml' in names:
            info = z.getinfo('META-INF/manifest.xml')
            # 和其它部件同一条预算:压缩后极小、声明解压几十 MB 的 manifest 不许整块读进来。
            if info.file_size > MAX_ENTRY:
                raise ValueError('document XML exceeds read budget')
            manifest = z.read(info)
            # 只看【本读取器真正要读的部件】有没有被加密:ODF 分支只抽 content.xml。
            # 图片被单独加密(content.xml 明文)时正文照旧能读 —— 那种不再整份拒掉。
            encrypted = b'encryption-data' in manifest
            try:
                root = ET.fromstring(manifest)
                name_of = lambda node: node.tag.rsplit('}', 1)[-1]
                encrypted = any(name_of(entry) == 'file-entry' and entry.get('{urn:oasis:names:tc:opendocument:xmlns:manifest:1.0}full-path', entry.get('manifest:full-path')) == 'content.xml'
                                and any(name_of(child) == 'encryption-data' for child in entry) for entry in root.iter())
            except Exception:
                pass  # 解析不了就按子串判(fail-closed)
            if encrypted:
                return {'ok': False, 'code': 'document_encrypted', 'path': filename,
                        'error': 'This ODF document declares encrypted entries.',
                        'hint': 'Save an unencrypted copy from the editor, then read it again. This reader never decrypts.'}

        if ext in ('.docx', '.docm', '.dotx'):
            xmls = [n for n in names if re.fullmatch(r'word/(?:document|(?:header|footer)[^/]*|footnotes|endnotes)\.xml', n)]
            required = 'word/document.xml'
            media_prefix = 'word/media/'
        elif ext in ('.pptx', '.pptm'):
            xmls = [n for n in names if re.fullmatch(r'ppt/(?:slides|notesSlides)/[^/]+\.xml', n)]   # 第一张也可能就叫 slide.xml
            required = 'ppt/presentation.xml'
            media_prefix = 'ppt/media/'
        elif ext in ('.xlsx', '.xlsm'):
            xmls = [n for n in names if WORKSHEET.fullmatch(n)]
            required = 'xl/workbook.xml'
            media_prefix = 'xl/media/'
        else:
            xmls, required, media_prefix = ['content.xml'], 'content.xml', 'Pictures/'
        if required not in names:
            raise ValueError('not a valid document container')
        budget = MAX_XML

        def tree(name):
            nonlocal budget
            info = z.getinfo(name)
            if info.file_size > MAX_ENTRY or info.file_size > budget:
                if opts.get('officePreview'):
                    raise ProjectionRefusal('file_too_large')
                raise ValueError('document XML exceeds read budget')
            budget -= info.file_size
            data = z.read(info)
            declaration_probe = data.replace(b'\x00', b'').upper()
            if b'<!DOCTYPE' in declaration_probe or b'<!ENTITY' in declaration_probe:
                raise ValueError('XML entities are not supported')
            return ET.fromstring(data)

        def small_part(name, use):
            """旁边的部件(样式表):读不出来、大得离谱就当没有,也不占正文的读取额度。"""
            nonlocal budget
            left = budget
            try:
                return use(tree(name)) if name in names and z.getinfo(name).file_size <= MAX_XML // 8 else None
            except Exception:
                return None
            finally:
                budget = left

        hidden, search, preview = ooxml_hidden_parts(names), opts.get('search'), opts.get('officePreview')
        not_read = set()
        if (search or preview) and any(name.lower().startswith('xl/comments/') for name in names):   # openpyxl 把批注写在这里
            hidden = sorted({*hidden, 'comments'})
        if search and not TEXT_UNSAFE & set(hidden):   # 修订在下面逐个部件时认,不为它把正文先整个解析一遍
            not_read, hidden = set(hidden), []
        # 页面预览只显示看得见的那部分字和表格,不替模型读文件:下面解析正文时认出的隐藏层只记在 hidden 里,
        # 随结果交给页面说一句;模型那一路(没有 officePreview)照旧整份拒绝。
        if hidden and required == 'word/document.xml' and not preview:
            # 修订只有解析正文才看得出来。部件名已经够拒绝时也要查:只报「有批注」,读的人会换一个漏掉修订里新增文字的工具
            # 接着读,还以为只少了批注。正文解析不了就明说没查成,不当作没有。
            try:
                hidden = sorted({*hidden, *(layer for part in xmls for layer in ooxml_structure_layers(tree(part), ext))})
            except Exception:
                hidden = sorted({*hidden, 'tracked-changes-unchecked'})
        if hidden and not preview:
            return hidden_refusal(hidden)

        def local(node):
            return node.tag.rsplit('}', 1)[-1]

        book = read_workbook(names, tree, local, lambda name: z.getinfo(name).file_size, preview) if ext in ('.xlsx', '.xlsm') else None
        if book and opts.get('table'):
            wanted = str(opts.get('sheet') or '')
            listed = [s['name'] or s['part'] for s in book['sheets']]
            picked = next((s for s in book['sheets'] if wanted in (s['name'], s['part'])), None) if wanted else next((s for s in book['sheets'] if not s['hidden']), None)
            if not picked:
                return {'ok': False, 'code': 'sheet_not_found', 'error': f'The sheet {wanted!r} is listed in the workbook, but its content is not in the file.' if wanted in book['lost'] else f'No sheet named {wanted!r}.' if wanted else 'The workbook has no readable sheet.', 'sheets': listed, **({'sheetsNotRead': book['lost']} if book['lost'] else {})}
            return {'ok': True, 'sheets': listed, **({'sheetsNotRead': book['lost']} if book['lost'] else {}), 'sheet': picked['name'] or picked['part'], **sheet_table(tree(picked['part']), book, local, opts['table'])}
        pieces, headings, at = [], [], 1   # at:下一个部件的小标题在第几行(headings 用)
        titles = {s['part']: f'Sheet "{s["name"]}"' + (' (hidden)' if s['hidden'] else '') + f' ({s["part"]})' for s in book['sheets'] if s['name']} if book else {}
        order = [s['part'] for s in book['sheets']] if book else sorted(xmls, key=numbered)
        if book:
            xmls = order
            not_read |= {'sheets'} if book['lost'] else set()
        if preview:
            result = {'ok': True, 'blocks': []}
            # Shared strings, sparse cells and spans can expand far beyond their XML.
            # Bound the whole page before padding tables or serializing repeated text.
            room = MAX_XML

            def charge(nodes, chars=0):
                nonlocal room
                # ensure_ascii writes up to 12 bytes per character (\uXXXX\uXXXX for non-BMP), so 12 bounds the JSON the pipe receives.
                room -= 128 * nodes + 12 * chars
                if room < 0:
                    raise ProjectionRefusal('file_too_large')

            def drawn_blocks(part):
                """Excel 的文本框和图形、PowerPoint 的 SmartArt 与图表标题不在工作表或幻灯片部件里:顺着 .rels 找过去,
                把里面的字按段落补上(drawn_text 不重复交图表里与单元格相同的那份分类)。"""
                blocks, seen, todo = [], set(), [part]
                while todo:
                    for path in part_links(names, tree, local, todo.pop()).values():
                        if path in seen or not DRAWN.fullmatch(path):
                            continue
                        seen.add(path)
                        todo.append(path)   # 图形部件下面挂着图表
                        try:
                            lines = [line for line in drawn_text(tree(path), bool(book)) if line.strip()]
                        except Exception:
                            if 'drawings' not in hidden:
                                hidden.append('drawings')
                            continue
                        charge(len(lines), sum(map(len, lines)))
                        blocks.extend({'type': 'paragraph', 'text': line} for line in lines)
                return blocks

            if book:
                if book['lost'] or not order:
                    raise ValueError('incomplete workbook')
            elif ext == '.pptx':
                links = part_links(names, tree, local, required)
                presentation = tree(required)
                # Sections repeat slide IDs without relationships. Only the main list sets slide order.
                listed = [node for lst in (n for n in presentation if local(n) == 'sldIdLst') for node in lst]
                targets = [links.get(next((v for k, v in node.attrib.items() if k.endswith('}id')), '')) for node in listed]
                order = list(dict.fromkeys(t for t in targets if t and re.fullmatch(r'ppt/slides/[^/]+\.xml', t, re.I)))
                result['omittedSlides'] = max(0, len(listed) - 60)
                order = order[:60]
            else:
                order = [required]
                levels = small_part('word/styles.xml', word_heading_levels) or {}
        styles = None
        for index, name in enumerate(order):
            root = tree(name)
            # 修订/批注只在这一遍解析里认(不再为了判据把同一部件读第二遍,也不绕过 MAX_XML 预算)。
            layered = ooxml_structure_layers(root, ext)
            if search and any(local(n) == 'tracked-changes' for n in root.iter()):   # 表格的修订在 table: 名下,旧值就写在里面
                return hidden_refusal(['tracked-changes'])
            if layered and preview:
                hidden = sorted({*hidden, *layered})
                if layered == ['comments']:
                    drop_annotations(root)
            elif search and layered == ['comments']:
                not_read.add('comments')
                drop_annotations(root)
            elif layered:
                return hidden_refusal(layered)
            odf = ext in ('.odt', '.ods', '.odp')
            raised = raised_styles(root) if odf else None
            if required == 'word/document.xml':
                space = root.tag[:root.tag.rfind('}') + 1]
                if next(root.iter(space + 'fldChar'), None) is not None:
                    if drop_field_codes(root):
                        not_read.add('fields')
                if styles is None and next(root.iter(space + 'rStyle'), None) is not None:
                    styles = small_part('word/styles.xml', word_styles) or {}
                raised = styles
            if preview:
                expected = 'worksheet' if book else 'sld' if ext == '.pptx' else 'document'
                if local(root) != expected:
                    raise ValueError('invalid document part')
                twice = written_twice(root)   # 同一段字写给旧版 Office 的第二遍:只跳过这份重复,只写在第二遍里的照交
                if book:
                    sheet = book['sheets'][index]
                    charge(1, len(sheet['name']))
                    result['blocks'].append({'type': 'sheet', 'name': sheet['name'], 'hidden': sheet['hidden'],
                                             **sheet_table(root, book, local, 200, charge)})
                    result['blocks'] += drawn_blocks(name)
                elif ext == '.pptx':
                    result['blocks'].append({'type': 'slide', 'number': index + 1,
                                             'blocks': preview_blocks(root, local, charge, twice=twice) + drawn_blocks(name)})
                else:
                    body = next(n for n in root if local(n) == 'body')
                    result['blocks'] = preview_blocks(body, local, charge, raised, levels, limit=200, twice=twice) + drawn_blocks(name)
                    result['omittedParagraphs'] = max(0, sum(local(n) == 'p' and n not in twice for n in body.iter()) - 200)
                continue
            lines, used = [], 0   # used:这个部件已经写了几行
            if ext in ('.xlsx', '.xlsm'):
                for row in (n for n in root.iter() if local(n) == 'row'):
                    cells = [f'{ref}: {value}' + (f' [={formula}' + (']' if saved else '; value not saved in the file]') if formula else '')
                             for ref, value, formula, saved in sheet_cells(row, book, local)]
                    lines.append('\t'.join(cells))
                    used += 1 + lines[-1].count('\n')
            else:
                twice = written_twice(root)
                for node in root.iter():
                    if local(node) in ('p', 'h') and node not in twice:
                        value = plain_paragraph(node, odf, raised).strip('\n')
                        if value.strip('\t'):
                            if search and value.strip():
                                style = next((n for n in node if local(n) == 'pPr'), ())
                                marks = {local(n): named(n, 'val') for n in style}
                                own = outline_level(named(node, 'outline-level'), 1) if local(node) == 'h' else outline_level(marks.get('outlineLvl'))
                                # 排过版的 XML 段落前面有空行:指到真的有字的那一行。
                                headings.append((at + 1 + used + value[:len(value) - len(value.lstrip())].count('\n'), marks.get('pStyle'), own))
                            lines.append(value)
                            used += 1 + value.count('\n')
            at += 2 + max(1, used)
            pieces.append(f'## {titles.get(name, name)}\n' + '\n'.join(lines))
        if preview:
            if hidden:
                result['hidden'] = sorted(set(hidden))
            return result
        if not xmls:
            raise ValueError('document contains no readable parts')
        if search:   # 放在正文后面:读取额度先给正文。一个读不出来,就说图形里的字没有搜全
            for name in sorted((n for n in names if DRAWN.fullmatch(n)), key=numbered):
                try:
                    lines = drawn_text(tree(name), bool(book))
                except Exception:
                    not_read.add('drawings')
                    continue
                if lines:
                    pieces.append(f'## {name}\n' + '\n'.join(lines))
        result = {'ok': True, 'mode': 'document', **text_window('\n\n'.join(pieces), opts)}
        if search:
            levels = {}
            # 放在最后读:样式表读不出来、或者读取额度已经用完,只是少了标题,正文照交。
            if any(style for _, style, _ in headings) and 'word/styles.xml' in names and z.getinfo('word/styles.xml').file_size <= MAX_XML // 8:
                try:
                    levels = word_heading_levels(tree('word/styles.xml'))
                except Exception:
                    pass
            found = ((line, levels.get(style, 0) if level is None else level) for line, style, level in headings)
            result['headings'] = [[line, level] for line, level in found if level]
            return {**result, 'notRead': sorted(not_read)}
        if book and book['lost']:
            result.update(sheetsNotRead=book['lost'], hint='These worksheets are listed in the workbook but their content is not in the file or could not be found: ' + ', '.join(book['lost'])[:300] + '. Sums over the sheets above do not include them.')
        if 'fields' in not_read:
            result['hint'] = '\ufffd stands where a formula or sign field (EQ, SYMBOL) shows something that is not stored as text in the file.'
        media = [n for n in names if n.startswith(media_prefix) and not n.endswith('/')]
        result.update(totalImages=len(media), images=[], imageWarnings=[])
        if opts['includeImages']:
            start = opts['imageOffset']
            end = min(start + opts['imageLimit'], len(media))
            index = start
            image_bytes = 0
            while index < end:
                name = media[index]
                try:
                    if z.getinfo(name).file_size > MAX_IMAGE:
                        raise ValueError('image exceeds 4MB')
                    sample = image_block(z.read(name), name)
                    size = len(sample['data'])
                    if image_bytes + size > MAX_BATCH_IMAGE_WIRE_BYTES:
                        result['imageBudgetReached'] = True
                        break
                    result['images'].append(sample)
                    image_bytes += size
                except Exception as exc:
                    result['imageWarnings'].append({'source': name, 'error': str(exc)[:200]})
                index += 1
            if index < len(media):
                result['nextImageOffset'] = index
        result['note'] = 'Embedded media are identified by archive part name; their layout/position is not rendered. External document links are never fetched.'
        return result


NO_CATALOG = ['catalog-unreadable']


def pdf_catalog_layers(doc):
    """PDF 的隐藏层不在「抽取出来的正文」里:嵌入文件/脚本/表单/打开动作/批注。
    这份读取器只交正文,所以只要发现这些结构就拒绝,而不是让调用方以为整份文档都读过了。
    判据走真实解析器(catalog 与页面 annots),不是原始字节里的字面名 —— 后者既能被 #XX 转义与
    对象流绕过,也会把正文里提到 /JavaScript 的良性文档误拒。
    """
    found = set()
    try:
        catalog = doc.doc.catalog
    except Exception:
        return NO_CATALOG
    # 读不出 catalog(悬空 /Root、空 dict)时不能当成「什么都没发现」——那等于对整份文档放行。
    if not catalog or not hasattr(catalog, 'keys') or not len(catalog):
        return NO_CATALOG
    def resolve(value):
        try:
            return value.resolve() if hasattr(value, 'resolve') else value
        except Exception:
            return value
    for key, name in (('AcroForm', 'form'), ('OpenAction', 'open-action'), ('AA', 'additional-actions')):
        try:
            if key in catalog:
                found.add(name)
        except Exception:
            found.add('catalog-unreadable')
    try:
        names = resolve(catalog.get('Names')) if 'Names' in catalog else None
        if names:
            if 'EmbeddedFiles' in names:
                found.add('embedded-files')
            if 'JavaScript' in names:
                found.add('javascript')
    except Exception:
        found.add('names-unreadable')
    return sorted(found)


def pdf_page_layers(page, kinds=False):
    """一页上的批注与附加动作。kinds:搜索时要分清是网页链接、表单的格子,还是真的批注。"""
    found = set()
    try:
        annots = page.annots
        if annots and not kinds:
            found.add('annotations')
        elif annots:
            for annot in annots:
                kind = annot['data'].get('Subtype')
                kind = getattr(kind, 'name', kind)
                found.add({'Link': 'links', 'Widget': 'form', 'FileAttachment': 'embedded-files'}.get(kind.decode('latin-1') if isinstance(kind, bytes) else str(kind), 'comments'))
    except Exception:
        found.add('annotations-unreadable')
    # 页面级附加动作(/AA)不在 catalog 上,漏了它照样能藏脚本。
    # pdfminer 的 PDFPage 把键放在 .attrs 里,dict 的 `in` 看不到它们。
    try:
        attrs = getattr(page.page_obj, 'attrs', None)
        if attrs is not None and 'AA' in attrs:
            found.add('additional-actions')
    except Exception:
        pass
    return found


def pdf_hidden_layers(doc):
    layers = pdf_catalog_layers(doc)
    if layers is NO_CATALOG:
        return layers
    found = set(layers)
    try:
        for page in doc.pages:
            found |= pdf_page_layers(page)
    except Exception:
        found.add('pages-unreadable')
    return sorted(found)


def needs_password(error):
    """pdfplumber 把 pdfminer 的错包了一层,原来的那一个在 args 或 __context__ 里。"""
    seen = [error, error.__cause__, error.__context__, *error.args]
    return any(type(e).__name__ in ('PDFPasswordIncorrect', 'PDFEncryptionError') for e in seen)


class PasswordNeeded(Exception):
    pass


PASSWORD_REFUSAL = {'ok': False, 'code': 'document_encrypted', 'error': 'This PDF needs a password.',
                    'hint': 'Open it with its password in a viewer, save or print a copy without the password, then read that copy. This reader never decrypts.'}


def open_pdf(source):
    import pdfplumber
    try:
        return pdfplumber.open(source)
    except OSError:
        raise
    except Exception as exc:
        if needs_password(exc):
            raise PasswordNeeded() from exc
        raise


def read_pdf(filename, opts):
    with opened(filename, opts) as source, open_pdf(source) as doc:
        search = opts.get('search')
        hidden = pdf_catalog_layers(doc) if search else pdf_hidden_layers(doc)
        if search and hidden is not NO_CATALOG:
            if not doc.pages:   # 目录在、页面找不到:一个字没有不等于「搜过了没有」
                hidden = ['pages-unreadable']
            elif doc.doc.catalog.get('NeedsRendering') is True:   # 要 Adobe 现画的表单:页面上只有一句「请稍候」
                hidden = ['dynamic-form']
        not_read = set(hidden) if search and not TEXT_UNSAFE & set(hidden) else set()   # 搜索:每页的批注轮到那一页时才看
        if hidden and not not_read:
            return {'ok': False, 'code': 'document_hidden_content', 'found': hidden,
                    'error': 'PDF contains layers this reader does not extract: ' + ', '.join(hidden),
                    'hint': 'This reader only returns page text. Flatten or clean the PDF (print/save as a new PDF, remove annotations, forms, embedded files and actions) and read it again, or open it in a viewer to inspect those layers yourself.'}
        start = opts['pageOffset'] - 1
        end = min(start + opts['pageLimit'], len(doc.pages))
        result = {'ok': True, 'mode': 'document', 'totalPages': len(doc.pages), 'pageOffset': start + 1, 'images': [], 'imageWarnings': []}
        pieces = []
        image_bytes = 0
        next_page = start
        for i in range(start, end):
            if i > start and time.monotonic() > opts.get('deadline', math.inf):
                break
            page = doc.pages[i]
            if opts['includeImages']:
                try:
                    resolution = min(144, 72 * 1600 / max(page.width, page.height, 1))
                    rendered = page.to_image(resolution=resolution).original
                    out = io.BytesIO()
                    rendered.save(out, format='PNG')
                    sample = image_block(out.getvalue(), f'page-{i + 1}.png')
                    size = len(sample['data'])
                    if image_bytes + size > MAX_BATCH_IMAGE_WIRE_BYTES:
                        result['imageBudgetReached'] = True
                        break
                    result['images'].append(sample)
                    image_bytes += size
                except Exception as exc:
                    result['imageWarnings'].append({'page': i + 1, 'error': str(exc)[:200]})
            pieces.append(f'## Page {i + 1}\n' + (page.extract_text() or ''))
            if search:
                not_read |= pdf_page_layers(page, True)
            getattr(page, 'close', page.flush_cache)()   # 放掉这一页解析出来的字形和线条:600 页的 PDF 全留着要 3 GB,放掉只要 82 MB(2026-12-24 实测)
            next_page = i + 1
        result.update(text_window('\n\n'.join(pieces), opts))
        if next_page < len(doc.pages):
            result['nextPageOffset'] = next_page + 1
        if search:
            result['notRead'] = sorted(not_read)
        result['note'] = 'PDF images are page renders (including scans/charts). offset/nextOffset apply within this page window; nextPageOffset advances pages. No OCR text is invented.'
        return result


class ProjectionRefusal(Exception):
    def __init__(self, code, found=()):
        self.code = code
        self.found = sorted(set(found))


def protected_refusal(code, found=()):
    hint = {
        'document_encrypted': 'Save an unencrypted copy from your editor, then read it again.',
        'document_stub': 'Choose the original document rather than its Office lock file.',
        'document_hidden_content': 'Save a clean copy without the listed layers, then read it again.',
        'document_projection_limit': 'Split the document into smaller clean copies and read one at a time.',
        'document_visual_required': 'Use as:"image" to read selected pages through the protected image path.',
        'document_render_unavailable': 'Export a clean PDF in your editor and read the exported pages.',
        'document_page_range': 'Request a page offset within the document.',
        'reader_unavailable': 'Use the Full offline package with the verified media runtime.',
        'document_invalid': 'Check that the file is a complete document in a supported format.',
    }[code]
    return {'ok': False, 'code': code, 'hint': hint, **({'found': list(found)} if found else {})}


def protected_text(text):
    if len(text.encode('utf-16-le')) // 2 - text.count(ADDED) > MAX_PROJECTION_CHARS:
        raise ProjectionRefusal('document_projection_limit')
    return {'ok': True, 'mode': 'document', 'projection': 'document-text', 'content': text, 'images': []}


def protected_pages(total, opts, projection, render):
    start = opts['pageOffset'] - 1
    if not 0 <= start < total:
        raise ProjectionRefusal('document_page_range')
    end = min(start + opts['pageLimit'], total)
    images = []
    for i in range(start, end):
        with io.BytesIO() as stream:
            try:
                with render(i) as image:
                    image.save(stream, format='PNG')
                images.append(image_block(stream.getvalue(), f'page-{i + 1}.png'))
            except ImportError:
                raise
            except Exception as exc:
                raise ProjectionRefusal('document_render_unavailable') from exc
    label = 'PDF page render' if projection == 'pdf-pages' else 'Office content preview (text reflow, without original layout)'
    result = {'ok': True, 'mode': 'document', 'projection': projection, 'totalPages': total,
              'pageOffset': start + 1, 'images': images, 'content': f'{label}: pages {start + 1}–{end} of {total}.'}
    if end < total:
        result['nextPageOffset'] = end + 1
    return result


def local_name(value):
    return str(value).rsplit('}', 1)[-1]


PROTECTED_OFFICE_ATTRIBUTES = {
    'TargetMode', 'Target', 'Type', 'ContentType', 'Id', 'hidden', 'state', 'show', 'visibility', 'display', 'formula',
    'numFmtId', 'fontId', 'fillId', 'rgb', 'theme', 'indexed', 'tint', 'patternType', 'val', 'themeColor', 'themeTint',
    'color', 'background-color', 'fill', 'href', 'c', 'opacity', 'fill-opacity', 'text-opacity', 'is-hidden', 'condition',
}


def attributes(node):
    result = {}
    for key, value in node.attrib.items():
        name = local_name(key)
        relationship_id = name == 'id' and local_name(node.tag) in ('headerReference', 'footerReference')
        # Other local-name collisions can be legitimate, such as a slide ID
        # and its relationship ID. Only values consumed by the scanner matter.
        if name in result and (name in PROTECTED_OFFICE_ATTRIBUTES or relationship_id):
            raise ProjectionRefusal('document_hidden_content', ['ambiguous-attributes'])
        result[name] = value
    return result


def projected_namespace(node, allowed):
    name = str(node.tag)
    return name.startswith('{') and name[1:name.index('}')] in allowed


WORD_NAMESPACES = {'http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'}
PRESENTATION_NAMESPACES = {'http://schemas.openxmlformats.org/presentationml/2006/main', 'http://purl.oclc.org/ooxml/presentationml/main'}
DRAW_NAMESPACES = {'http://schemas.openxmlformats.org/drawingml/2006/main', 'http://purl.oclc.org/ooxml/drawingml/main'}
SHEET_NAMESPACES = {'http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'http://purl.oclc.org/ooxml/spreadsheetml/main'}


def check_projection_namespace(root, ext, shared=False):
    if ext in ('.docx', '.dotx'):
        names, allowed = ('p', 'h', 't', 'tab', 'ptab', 'br', 'cr', 'noBreakHyphen', 'sym'), WORD_NAMESPACES
    elif ext == '.pptx':
        names, allowed = ('p', 'h', 't', 'br'), DRAW_NAMESPACES
    elif ext == '.xlsx':
        names, allowed = (('t', 'si') if shared else ('row', 'c', 'v', 't')), SHEET_NAMESPACES
    else:
        names, allowed = ('p', 'h', 's', 'tab', 'line-break'), {ODF_TEXT_NS[1:-1]}
    if any(local_name(node.tag) in names and not projected_namespace(node, allowed) for node in root.iter()):
        raise ProjectionRefusal('document_hidden_content', ['unhandled-text-namespace'])


def dark_word_color(attrs):
    value = attrs.get('val', 'auto').lower()
    if attrs.get('themeColor') in ('light1', 'light2', 'background1', 'background2') or 'themeTint' in attrs:
        return False
    if value == 'auto':
        return True
    return bool(re.fullmatch('[a-f0-9]{6}', value) and min(int(value[i:i + 2], 16) for i in (0, 2, 4)) < 200)


def word_background_supported(tag, attrs):
    if tag == 'shd':
        return (attrs.get('val', 'clear') in ('clear', 'nil') and attrs.get('fill', 'auto').upper() in ('AUTO', 'FFFFFF')
                and not any(name.startswith('theme') for name in attrs))
    if tag == 'highlight':
        return attrs.get('val', 'none') in ('none', 'white')
    return True


def office_layers(roots, ext):
    found = set()
    for name, root in roots.items():
        found.update(ooxml_structure_layers(root, ext))
        for node in root.iter():
            tag, attrs = local_name(node.tag), attributes(node)
            if tag in ('AlternateContent', 'Choice', 'Fallback'):
                found.add('alternate-markup')
            if tag == 'Relationship':
                if attrs.get('TargetMode', '').lower() == 'external' or ':' in attrs.get('Target', ''):
                    found.add('external-relationships')
                relation = attrs.get('Type', '').rsplit('/', 1)[-1].lower()
                if relation in ('oleobject', 'package', 'attachedtemplate', 'afchunk', 'externallink', 'vbaproject'):
                    found.add('embedded-or-active-parts')
            if tag in ('Default', 'Override') and 'macroenabled' in attrs.get('ContentType', '').lower():
                found.add('macros')
            if tag in ('vanish', 'webHidden', 'hidden-text', 'hidden-paragraph', 'rPh', 'phoneticPr') or attrs.get('hidden', '').lower() in ('1', 'true'):
                found.add('hidden-content')
            if tag in ('sheet', 'sld') and (attrs.get('state', '').lower() in ('hidden', 'veryhidden') or attrs.get('show') in ('0', 'false')):
                found.add('hidden-content')
            if attrs.get('visibility') in ('collapse', 'filter', 'hidden') or attrs.get('display') in ('none', 'false'):
                found.add('hidden-content')
            if tag in ('instrText', 'fldSimple', 'fldChar', 'altChunk', 'dataBinding', 'customXml', 'script', 'scripts', 'event-listener', 'control', 'object', 'object-ole', 'binary-data', 'notes', 'form', 'forms'):
                found.add('embedded-or-active-parts')
            if (tag == 'f' and name.startswith('xl/')) or 'formula' in attrs:
                found.add('spreadsheet-formulas')
            if tag in ('conditionalFormatting', 'autoFilter', 'numFmt'):
                found.add('unhandled-cell-display')
            if name == 'xl/styles.xml' and tag == 'xf' and any(attrs.get(key, '0') != '0' for key in ('numFmtId', 'fontId', 'fillId')):
                found.add('unhandled-cell-display')
            if name == 'xl/styles.xml' and tag == 'color' and ('rgb' in attrs and attrs['rgb'].upper() not in ('FF000000', '00000000')
                    or 'theme' in attrs and attrs['theme'] != '1' or 'indexed' in attrs or 'tint' in attrs):
                found.add('unhandled-cell-display')
            if name == 'xl/styles.xml' and (tag == 'gradientFill' or tag == 'patternFill' and attrs.get('patternType', 'none') not in ('none', 'gray125')):
                found.add('unhandled-cell-display')
            if projected_namespace(node, WORD_NAMESPACES):
                if (tag == 'color' and not dark_word_color(attrs)
                        or tag == 'background' and attrs.get('color', 'FFFFFF').upper() != 'FFFFFF'
                        or not word_background_supported(tag, attrs)
                        or tag in ('sz', 'szCs') and attrs.get('val', '').isdigit() and int(attrs['val']) < 8):
                    found.add('unhandled-text-display')
            if ext in ('.docx', '.dotx') and tag in ('textFill', 'textOutline'):
                found.add('unhandled-text-display')
            if tag == 'text-properties' and attrs.get('color', '#000000').lower() != '#000000':
                found.add('unhandled-text-display')
            if ext in ('.odt', '.ods', '.odp'):
                if (tag == 'conditional-text' or attrs.get('display') == 'condition' or 'condition' in attrs
                        or attrs.get('is-hidden', '').lower() in ('1', 'true')):
                    found.add('conditional-content')
                if (attrs.get('background-color', 'transparent').lower() not in ('transparent', '#ffffff')
                        or any(attrs.get(key, '100%') not in ('100%', '1') for key in ('opacity', 'fill-opacity', 'text-opacity'))
                        or 'opacity-name' in attrs):
                    found.add('unhandled-text-display')
            if ext == '.pptx' and name.startswith('ppt/slides/') and tag in (
                    'noFill', 'srgbClr', 'scrgbClr', 'schemeClr', 'sysClr', 'prstClr', 'hslClr', 'alpha', 'alphaMod', 'alphaOff'):
                found.add('unhandled-text-display')
            if tag in ('image', 'blip', 'drawing', 'pict', 'txbxContent', 'text-box', 'chart', 'oMath', 'oMathPara'):
                found.add('unhandled-visual-content')
            if ext in ('.odt', '.ods', '.odp') and attrs.get('href') and not attrs['href'].startswith('#'):
                found.add('external-or-embedded-relationships')
            if tag == 'encryption-data':
                raise ProjectionRefusal('document_encrypted')
    return found


def package_relationships(roots, part):
    parent, basename = posixpath.split(part)
    rels = roots.get(posixpath.join(parent, '_rels', basename + '.rels'))
    result = {}
    if rels is None:
        return result
    for item in rels:
        attrs = attributes(item)
        target = attrs.get('Target', '')
        if not target or any(char in target for char in ('\\', ':', '%', '?', '#')):
            raise ProjectionRefusal('document_hidden_content', ['unhandled-relationships'])
        resolved = posixpath.normpath(target[1:] if target.startswith('/') else posixpath.join(parent, target))
        if resolved == '..' or resolved.startswith('../') or not attrs.get('Id') or attrs['Id'] in result:
            raise ProjectionRefusal('document_invalid')
        result[attrs['Id']] = resolved
    return result


def office_sections(roots, ext):
    if ext in ('.docx', '.dotx'):
        part = 'word/document.xml'
        main = roots[part]
        if (local_name(main.tag) != 'document' or not projected_namespace(main, WORD_NAMESPACES)
                or not any(local_name(node.tag) == 'body' and projected_namespace(node, WORD_NAMESPACES) for node in main)):
            raise ProjectionRefusal('document_invalid')
        rels = package_relationships(roots, part)
        linked = []
        for node in main.iter():
            kind = {'headerReference': 'header', 'footerReference': 'footer'}.get(local_name(node.tag))
            if kind:
                target = rels[attributes(node)['id']]
                if not re.fullmatch(fr'word/{kind}\d+\.xml', target):
                    raise ProjectionRefusal('document_hidden_content', ['unhandled-parts'])
                linked.append(target)
        if any(local_name(node.tag) in ('footnoteReference', 'endnoteReference') for node in main.iter()):
            raise ProjectionRefusal('document_hidden_content', ['unhandled-notes'])
        return [part, *dict.fromkeys(linked)]
    if ext in ('.pptx', '.xlsx'):
        part, tag = ('ppt/presentation.xml', 'sldId') if ext == '.pptx' else ('xl/workbook.xml', 'sheet')
        namespace = PRESENTATION_NAMESPACES if ext == '.pptx' else SHEET_NAMESPACES
        if local_name(roots[part].tag) != ('presentation' if ext == '.pptx' else 'workbook') or not projected_namespace(roots[part], namespace):
            raise ProjectionRefusal('document_invalid')
        rels = package_relationships(roots, part)
        parts = []
        for node in roots[part].iter():
            if local_name(node.tag) != tag:
                continue
            if not projected_namespace(node, namespace):
                raise ProjectionRefusal('document_hidden_content', ['unhandled-text-namespace'])
            ids = [value for key, value in node.attrib.items() if key.startswith('{') and local_name(key) == 'id']
            if len(ids) != 1 or ids[0] not in rels:
                raise ProjectionRefusal('document_invalid')
            parts.append(rels[ids[0]])
        if not parts or len(parts) != len(set(parts)):
            raise ProjectionRefusal('document_invalid')
        expected = r'ppt/slides/slide\d+\.xml' if ext == '.pptx' else r'xl/worksheets/sheet\d+\.xml'
        if any(not re.fullmatch(expected, part) for part in parts):
            raise ProjectionRefusal('document_hidden_content', ['unhandled-parts'])
        return parts
    root = roots['content.xml']
    if root.tag != ODF_OFFICE_NS + 'document-content' or not any(node.tag == ODF_OFFICE_NS + 'body' for node in root):
        raise ProjectionRefusal('document_invalid')
    return ['content.xml']


def visible_slide_text_bodies(root, presentation):
    def refuse():
        raise ProjectionRefusal('document_hidden_content', ['unhandled-slide-geometry'])

    def child(node, name, namespaces):
        matches = [part for part in node if local_name(part.tag) == name and projected_namespace(part, namespaces)]
        if len(matches) != 1:
            refuse()
        return matches[0]

    def coordinate(node, name):
        value = node.get(name, '')
        if not re.fullmatch(r'-?\d{1,10}', value):
            refuse()
        return int(value)

    if local_name(root.tag) != 'sld' or not projected_namespace(root, PRESENTATION_NAMESPACES):
        refuse()
    size = child(presentation, 'sldSz', PRESENTATION_NAMESPACES)
    width, height = coordinate(size, 'cx'), coordinate(size, 'cy')
    if width <= 0 or height <= 0:
        refuse()
    common = child(root, 'cSld', PRESENTATION_NAMESPACES)
    tree = child(common, 'spTree', PRESENTATION_NAMESPACES)
    # Master placeholders, animations, groups, custom backgrounds and overlaps
    # can conceal text. Only directly positioned, disjoint text boxes are read.
    if (any(local_name(part.tag) == 'bg' for part in common)
            or any(local_name(part.tag) == 'timing' for part in root)
            or len(tree) > 130):
        refuse()
    bodies, boxes = [], []
    for shape in tree:
        name = local_name(shape.tag)
        if not projected_namespace(shape, PRESENTATION_NAMESPACES):
            refuse()
        if name in ('nvGrpSpPr', 'grpSpPr'):
            if name == 'grpSpPr' and len(shape):
                refuse()
            continue
        if name != 'sp' or any(local_name(part.tag) in ('ph', 'style') for part in shape.iter()):
            refuse()
        properties = child(shape, 'spPr', PRESENTATION_NAMESPACES)
        transform = child(properties, 'xfrm', DRAW_NAMESPACES)
        if (len(transform) != 2 or transform.get('rot', '0') != '0'
                or any(transform.get(key, '0') not in ('0', 'false') for key in ('flipH', 'flipV'))):
            refuse()
        offset = child(transform, 'off', DRAW_NAMESPACES)
        extent = child(transform, 'ext', DRAW_NAMESPACES)
        x, y = coordinate(offset, 'x'), coordinate(offset, 'y')
        w, h = coordinate(extent, 'cx'), coordinate(extent, 'cy')
        if x < 0 or y < 0 or w <= 0 or h <= 0 or x + w > width or y + h > height:
            refuse()
        if any(x < right and left < x + w and y < bottom and top < y + h for left, top, right, bottom in boxes):
            refuse()
        body = child(shape, 'txBody', PRESENTATION_NAMESPACES)
        body_properties = child(body, 'bodyPr', DRAW_NAMESPACES)
        if any(body_properties.get(key, 'overflow') != 'overflow' for key in ('vertOverflow', 'horzOverflow')):
            refuse()
        boxes.append((x, y, x + w, y + h))
        bodies.append(body)
    return bodies


def office_text(roots, ext):
    pieces = []
    remaining = MAX_PROJECTION_CHARS

    def charge(piece):
        nonlocal remaining
        remaining -= len(piece.encode('utf-16-le')) // 2 + 1 - piece.count(ADDED)
        if remaining < 0:
            raise ProjectionRefusal('document_projection_limit')
        return piece

    shared_root = roots.get('xl/sharedStrings.xml')
    if shared_root is not None:
        check_projection_namespace(shared_root, ext, shared=True)
    shared = [plain_paragraph(entry, budget=MAX_PROJECTION_CHARS) for entry in shared_root] if shared_root is not None else []
    for part in office_sections(roots, ext):
        root = roots[part]
        check_projection_namespace(root, ext)
        lines = []
        if ext == '.xlsx':
            for row in (node for node in root.iter() if local_name(node.tag) == 'row'):
                cells = []
                for cell in row:
                    if local_name(cell.tag) != 'c':
                        continue
                    value = ''.join(plain_paragraph(node, budget=MAX_PROJECTION_CHARS) if local_name(node.tag) == 'is' else node.text or '' for node in cell if local_name(node.tag) in ('v', 'is', 't'))
                    kind = cell.get('t')
                    if kind == 's':
                        if not value.isdecimal() or len(value) > 8 or int(value) >= len(shared):
                            raise ProjectionRefusal('document_invalid')
                        value = shared[int(value)]
                    elif kind == 'b':
                        if value not in ('0', '1'):
                            raise ProjectionRefusal('document_invalid')
                        value = 'TRUE' if value == '1' else 'FALSE'
                    elif kind not in (None, 'n', 'inlineStr', 'str', 'e', 'd'):
                        raise ProjectionRefusal('document_hidden_content', ['unhandled-cells'])
                    if value:
                        cells.append(charge(f"{cell.get('r', '')}: {value}"))
                if cells:
                    lines.append('\t'.join(cells))
        else:
            odf = ext in ('.odt', '.ods', '.odp')
            raised = raised_styles(root) if odf else word_styles(roots['word/styles.xml']) if 'word/styles.xml' in roots else None
            paragraph_roots = visible_slide_text_bodies(root, roots['ppt/presentation.xml']) if ext == '.pptx' else [root]
            for text_root in paragraph_roots:
                for node in text_root.iter():
                    if local_name(node.tag) not in ('p', 'h'):
                        continue
                    value = plain_paragraph(node, odf, raised, MAX_PROJECTION_CHARS)
                    if value:
                        lines.append(charge(value))
        if lines:
            pieces.append('\n'.join(lines))
    return '\n\n'.join(pieces)


# Match the ASCII address form protected by the personal-data policy. The Office
# preview lays out text itself, so it can omit address glyphs before OCR sees it.
OFFICE_EMAIL = re.compile(r"\b[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,253}[A-Za-z0-9])?\.[A-Za-z]{2,63}\b", re.ASCII)


def draw_office_line(draw, font, line, top, mask_emails):
    cursor = 0
    if mask_emails:
        for address in OFFICE_EMAIL.finditer(line):
            x = 36 + font.getlength(line[:cursor])
            draw.text((x, top), line[cursor:address.start()], font=font, fill='black')
            left = 36 + math.floor(font.getlength(line[:address.start()]))
            right = 36 + math.ceil(font.getlength(line[:address.end()]))
            draw.rectangle((left, top, right, top + 31), fill='black')
            cursor = address.end()
    draw.text((36 + font.getlength(line[:cursor]), top), line[cursor:], font=font, fill='black')


def office_preview(text, opts):
    # This is a reflowed preview of the supported text projection, not a native Office layout.
    # Pillow's bundled font has a deliberately small admitted glyph repertoire.
    if any(char not in '\n\r\t' and not 32 <= ord(char) <= 126 for char in text):
        raise ProjectionRefusal('document_render_unavailable')
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.load_default(size=24)
    columns = max(1, 880 // (math.ceil(max(font.getlength(chr(i)) for i in range(32, 127))) + 1))
    lines = []
    for line in text.split('\n'):
        # OCR checks each rendered line. Keep identifiers such as hyphenated email
        # addresses intact so their prefixes cannot leave the page unmasked.
        wrapped = textwrap.wrap(line.expandtabs(4), width=columns, replace_whitespace=False,
                                break_long_words=False, break_on_hyphens=False)
        if any(len(part) > columns and font.getlength(part) > 880 for part in wrapped):
            raise ProjectionRefusal('document_render_unavailable')
        lines.extend(wrapped or [''])
    total = max(1, math.ceil(len(lines) / 34))
    if total > MAX_PAGES:
        raise ProjectionRefusal('document_projection_limit')

    def render(index):
        image = Image.new('RGB', (960, 1200), 'white')
        draw = ImageDraw.Draw(image)
        draw.text((36, 24), 'Office content preview (reflowed text)', font=font, fill='black')
        for offset, line in enumerate(lines[index * 34:(index + 1) * 34]):
            draw_office_line(draw, font, line, 64 + offset * 32, opts.get('maskOfficeEmails', False))
        return image

    return protected_pages(total, opts, 'office-content-preview', render)


def read_protected_zip(data, ext, opts):
    if opts['ownerStub']:
        raise ProjectionRefusal('document_stub')
    if data.startswith(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'):
        raise ProjectionRefusal('document_encrypted')
    if ext in ('.docm', '.pptm', '.xlsm'):
        raise ProjectionRefusal('document_hidden_content', ['macros'])
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = z.infolist()
        if len(entries) > 10000 or sum(entry.file_size for entry in entries) > MAX_DOCUMENT * 2:
            raise ProjectionRefusal('document_projection_limit')
        names, paths, roots, budget = set(), set(), {}, MAX_XML
        for entry in entries:
            name, lower = entry.filename, entry.filename.lower()
            if lower in names or entry.orig_filename != name or name.startswith('/') or '\\' in name or ':' in name or '..' in name.split('/'):
                raise ProjectionRefusal('document_invalid')
            names.add(lower)
            paths.add(name)
            if entry.flag_bits & 1:
                raise ProjectionRefusal('document_encrypted')
            if not lower.endswith(('.xml', '.rels')):
                continue
            if entry.file_size > MAX_ENTRY or entry.file_size > budget:
                raise ProjectionRefusal('document_projection_limit')
            budget -= entry.file_size
            raw = z.read(entry)
            declaration_probe = raw.replace(b'\x00', b'').upper()
            if b'<!DOCTYPE' in declaration_probe or b'<!ENTITY' in declaration_probe:
                raise ProjectionRefusal('document_hidden_content', ['xml-entities'])
            roots[name] = ET.fromstring(raw)
        found = set(ooxml_hidden_parts(names)) | office_layers(roots, ext)
        if any(name.startswith(('ppt/notesslides/', 'xl/externallinks/', 'xl/querytables/', 'xl/pivotcache/',
                                'scripts/', 'basic/', 'object ', 'objectreplacements/')) for name in names):
            found.add('unhandled-private-parts')
        if found:
            raise ProjectionRefusal('document_hidden_content', found)
        for name in roots:
            if not name.endswith('.rels'):
                continue
            parent, folder, rel = name.rsplit('/', 2) if name.count('/') > 1 else ('', *name.split('/', 1))
            if folder != '_rels' or any(target not in paths for target in package_relationships(roots, posixpath.join(parent, rel[:-5])).values()):
                raise ProjectionRefusal('document_hidden_content', ['unhandled-relationships'])
        text = office_text(roots, ext)
        result = protected_text(text)
        return office_preview(re.sub(ADDED + '.', '', text), opts) if opts['visual'] else result


PDF_LAYER_KEYS = {
    '/AcroForm': 'form', '/Annots': 'annotations', '/OpenAction': 'open-action',
    '/AA': 'additional-actions', '/JS': 'javascript', '/JavaScript': 'javascript',
    '/AF': 'embedded-files', '/EF': 'embedded-files', '/EmbeddedFiles': 'embedded-files',
    '/OCProperties': 'optional-content', '/OC': 'optional-content',
    '/ActualText': 'alternate-text', '/Alt': 'alternate-text',
}
PDF_ACTIVE_ACTIONS = {'/Launch', '/JavaScript', '/GoToR', '/GoToE', '/URI', '/SubmitForm',
                      '/ImportData', '/Rendition', '/Movie', '/Sound', '/RichMedia', '/SetOCGState'}
PDF_STANDARD_FONTS = {f'/{name}' for name in (
    'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Helvetica', 'Helvetica-Bold',
    'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Times-Roman', 'Times-Bold', 'Times-Italic',
    'Times-BoldItalic', 'Symbol', 'ZapfDingbats',
)}
PDF_TEXT_OPERATORS = {b'q', b'Q', b'cm', b'BT', b'ET', b'Tf', b'Tc', b'Tw', b'Tz', b'TL', b'Tr', b'Ts',
                      b'Td', b'TD', b'Tm', b'T*', b'Tj', b'TJ', b"'", b'"', b'G', b'g', b'RG', b'rg', b'K', b'k'}
PDF_BLACK = {b'G': [0], b'g': [0], b'RG': [0, 0, 0], b'rg': [0, 0, 0], b'K': [0, 0, 0, 1], b'k': [0, 0, 0, 1]}


def pdf_name(obj, key):
    value = obj.get(key)
    return str(value.get_object()) if value is not None else ''


def pdf_graph_layers(reader):
    from pypdf.generic import ArrayObject, DictionaryObject, StreamObject
    pending = [reader.root_object]
    visited = {}
    found = set()
    while pending:
        value = pending.pop().get_object()
        if not isinstance(value, (DictionaryObject, ArrayObject)) or id(value) in visited:
            continue
        visited[id(value)] = value
        if len(visited) + len(pending) > 25000:
            raise ProjectionRefusal('document_projection_limit')
        if isinstance(value, ArrayObject):
            pending.extend(value)
            continue
        found.update(PDF_LAYER_KEYS[key] for key in PDF_LAYER_KEYS if key in value)
        if pdf_name(value, '/S') in PDF_ACTIVE_ACTIONS:
            found.add('active-actions')
        if pdf_name(value, '/Type') in ('/EmbeddedFile', '/Filespec') or isinstance(value, StreamObject) and '/F' in value:
            found.add('embedded-or-external-streams')
        # Descriptive metadata is discarded, not parsed or propagated.
        pending.extend(item for key, item in value.items() if key != '/Metadata')
    return found


def pdf_font_is_renderable(font):
    if pdf_name(font, '/Subtype') == '/Type3':
        return False
    if pdf_name(font, '/BaseFont') in PDF_STANDARD_FONTS and pdf_name(font, '/Subtype') == '/Type1':
        return True
    descendants = font.get('/DescendantFonts')
    fonts = [value.get_object() for value in descendants.get_object()] if descendants is not None else [font]
    for item in fonts:
        descriptor = item.get('/FontDescriptor')
        if descriptor is None or not any(key in descriptor.get_object() for key in ('/FontFile', '/FontFile2', '/FontFile3')):
            return False
    return bool(fonts)


def pdf_font_has_visible_text(font):
    # Embedded programs, custom encoding maps and alternate Unicode mappings can
    # represent different visible glyphs from the extracted text.
    return (pdf_name(font, '/Subtype') == '/Type1' and pdf_name(font, '/BaseFont') in PDF_STANDARD_FONTS
            and pdf_name(font, '/BaseFont') not in ('/Symbol', '/ZapfDingbats')
            and pdf_name(font, '/Encoding') in ('', '/WinAnsiEncoding', '/MacRomanEncoding')
            and not any(key in font for key in ('/FontDescriptor', '/ToUnicode', '/Widths')))


def check_pdf_operations(reader, pages, visual):
    from pypdf.generic import ContentStream
    budget = [MAX_XML, 250000]
    def inspect(stream, resources, parents=()):
        if stream is None:
            return
        if len(parents) > 12 or id(stream) in parents:
            raise ProjectionRefusal('document_projection_limit')
        data = stream.get_data()
        budget[0] -= len(data)
        if budget[0] < 0:
            raise ProjectionRefusal('document_projection_limit')
        content = stream if isinstance(stream, ContentStream) else ContentStream(stream, reader)
        for args, operator in content.operations:
            budget[1] -= 1
            if budget[1] < 0:
                raise ProjectionRefusal('document_projection_limit')
            if operator == b'Tr' and (len(args) != 1 or args[0] not in (0, 1, 2, 4, 5, 6)):
                raise ProjectionRefusal('document_hidden_content', ['invisible-text'])
            if operator == b'BDC' and args and args[0] == '/OC':
                raise ProjectionRefusal('document_hidden_content', ['optional-content'])
            if operator == b'gs':
                state = resources['/ExtGState'][args[0]]
                if any(key in state and float(state[key]) == 0 for key in ('/ca', '/CA')) or pdf_name(state, '/SMask') not in ('', '/None'):
                    raise ProjectionRefusal('document_hidden_content', ['hidden-graphics-state'])
            if not visual:
                # The text-only path never interprets arbitrary paint, clipping,
                # patterns, masks or alternate content as reliably visible text.
                if operator not in PDF_TEXT_OPERATORS or operator in PDF_BLACK and args != PDF_BLACK[operator]:
                    raise ProjectionRefusal('document_visual_required')
                if operator == b'Tr' and args != [0]:
                    raise ProjectionRefusal('document_visual_required')
            if operator == b'Tf':
                font = resources['/Font'][args[0]]
                if visual and not pdf_font_is_renderable(font):
                    raise ProjectionRefusal('document_render_unavailable')
                if not visual and not pdf_font_has_visible_text(font):
                    raise ProjectionRefusal('document_visual_required')
            if operator != b'Do':
                continue
            xobject = resources['/XObject'][args[0]]
            if pdf_name(xobject, '/Subtype') == '/Image':
                if not visual:
                    raise ProjectionRefusal('document_visual_required')
            elif pdf_name(xobject, '/Subtype') == '/Form':
                if '/Ref' in xobject:
                    raise ProjectionRefusal('document_hidden_content', ['external-form'])
                local = xobject.get('/Resources')
                inspect(xobject, local.get_object() if local is not None else resources, (*parents, id(stream)))
            else:
                raise ProjectionRefusal('document_hidden_content', ['unhandled-xobject'])

    for page in pages:
        resources = page.get('/Resources')
        inspect(page.get_contents(), resources.get_object() if resources is not None else {})


def check_pdf_text_crop(page):
    left, top, right, bottom = page.cropbox
    ml, mt, mr, mb = page.mediabox
    left, top, right, bottom = max(left, ml), max(top, mt), min(right, mr), min(bottom, mb)
    if not all(math.isfinite(n) for n in (left, top, right, bottom)) or left >= right or top >= bottom:
        raise ProjectionRefusal('document_visual_required')
    boxes = []
    for item in page.chars:
        if not item['text'].strip():
            continue
        x0, y0, x1, y1 = item['x0'], item['top'], item['x1'], item['bottom']
        if not all(math.isfinite(n) for n in (x0, y0, x1, y1)) or x1 - x0 < 1 or y1 - y0 < 1:
            raise ProjectionRefusal('document_visual_required')
        if x0 < left or y0 < top or x1 > right or y1 > bottom:
            raise ProjectionRefusal('document_hidden_content', ['outside-visible-page'])
        boxes.append((x0, y0, x1, y1))
        if len(boxes) > MAX_PROJECTION_CHARS:
            raise ProjectionRefusal('document_projection_limit')
    # Detect text overpaint while allowing ordinary adjacent kerning. Dense
    # coincident text must take the actual raster route.
    active, checks = [], 0
    for box in sorted(boxes, key=lambda item: item[1]):
        x0, y0, x1, y1 = box
        active = [other for other in active if other[3] > y0]
        checks += len(active)
        if checks > 1000000:
            raise ProjectionRefusal('document_visual_required')
        for a, b, c, d in active:
            overlap_x = min(x1, c) - max(x0, a)
            overlap_y = min(y1, d) - max(y0, b)
            if overlap_x > 0 and overlap_y > 0 and overlap_x * overlap_y > 0.25 * min((x1 - x0) * (y1 - y0), (c - a) * (d - b)):
                raise ProjectionRefusal('document_visual_required')
        active.append(box)


def read_protected_pdf(data, opts):
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(data), strict=True)
    if reader.is_encrypted:
        raise ProjectionRefusal('document_encrypted')
    found = pdf_graph_layers(reader)
    if found:
        raise ProjectionRefusal('document_hidden_content', found)
    total = len(reader.pages)
    if not 0 < total <= MAX_PAGES:
        raise ProjectionRefusal('document_projection_limit')
    check_pdf_operations(reader, reader.pages, opts['visual'])
    if opts['visual']:
        import pypdfium2
        try:
            with pypdfium2.PdfDocument(data) as document:
                if len(document) != total:
                    raise ProjectionRefusal('document_render_unavailable')

                def render(index):
                    page = document[index]
                    try:
                        width, height = page.get_size()
                        if not all(math.isfinite(n) and n > 0 for n in (width, height)):
                            raise ProjectionRefusal('document_render_unavailable')
                        scale = min(2, 1599 / max(width, height))
                        bitmap = page.render(scale=scale, may_draw_forms=False, draw_annots=False, limit_image_cache=True)
                        try:
                            return bitmap.to_pil().convert('RGB')
                        finally:
                            bitmap.close()
                    finally:
                        page.close()

                return protected_pages(total, opts, 'pdf-pages', render)
        except ProjectionRefusal:
            raise
        except Exception as exc:
            raise ProjectionRefusal('document_render_unavailable') from exc

    import pdfplumber
    with pdfplumber.open(io.BytesIO(data)) as document:
        if len(document.pages) != total:
            raise ProjectionRefusal('document_invalid')
        hidden = pdf_hidden_layers(document)
        if hidden:
            raise ProjectionRefusal('document_hidden_content', hidden)
        pieces, length = [], 0
        for index, page in enumerate(document.pages, 1):
            check_pdf_text_crop(page)
            page_text = page.extract_text() or ''
            if '\ufffd' in page_text or re.search(r'\(cid:\d+\)', page_text):
                raise ProjectionRefusal('document_visual_required')
            piece = f'## Page {index}\n{page_text}'
            length += len(piece) + 2
            if length > MAX_PROJECTION_CHARS:
                raise ProjectionRefusal('document_projection_limit')
            pieces.append(piece)
            page.close()
        return protected_text('\n\n'.join(pieces))


def protected_main():
    logging.disable(logging.CRITICAL)
    warnings.simplefilter('ignore')
    try:
        _, ext, raw = sys.argv[1:4]
        opts = json.loads(raw)
        if not isinstance(opts, dict):
            raise ProjectionRefusal('document_invalid')
        expected = {'pageOffset', 'pageLimit', 'visual', 'ownerStub'}
        if 'maskOfficeEmails' in opts:
            if ext not in OFFICE_EXTENSIONS or opts.get('visual') is not True or opts['maskOfficeEmails'] is not True:
                raise ProjectionRefusal('document_invalid')
            expected.add('maskOfficeEmails')
        if ext not in OFFICE_EXTENSIONS | {'.pdf'} or set(opts) != expected:
            raise ProjectionRefusal('document_invalid')
        if (type(opts['pageOffset']) is not int or not 1 <= opts['pageOffset'] <= 100000
                or type(opts['pageLimit']) is not int or not 1 <= opts['pageLimit'] <= 2
                or type(opts['visual']) is not bool or type(opts['ownerStub']) is not bool):
            raise ProjectionRefusal('document_invalid')
        data = sys.stdin.buffer.read(MAX_DOCUMENT + 1)
        if len(data) > MAX_DOCUMENT:
            raise ProjectionRefusal('document_projection_limit')
        if not data:
            raise ProjectionRefusal('document_invalid')
        return read_protected_pdf(data, opts) if ext == '.pdf' else read_protected_zip(data, ext, opts)
    except ProjectionRefusal as exc:
        return protected_refusal(exc.code, exc.found)
    except ImportError:
        return protected_refusal('reader_unavailable')
    except Exception:
        return protected_refusal('document_invalid')


def search_main():
    """file_search 用:标准输入是 [路径, 从第几页起] 的列表,一份文档出一行 JSON(正文,或读不了的原因码)。到时限就停,已经交出去的照用。
    有链接、批注、表单、附件、宏的文档也交正文,没读的写在 notRead;headings 是 Word 标题所在的行和级别。"""
    opts = json.loads(sys.argv[2])
    deadline = time.monotonic() + float(opts['seconds'])
    paths = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    read = {'offset': 0, 'limit': 4000000, 'includeImages': False, 'imageOffset': 0, 'imageLimit': 1, 'pageLimit': 1000, 'deadline': deadline, 'search': True}
    for filename, first in paths:
        if time.monotonic() > deadline:
            break
        out = {}
        try:
            place = long_path(filename)
            info = os.stat(place)
            too_large = info.st_size > MAX_DOCUMENT
            # Offline, recall on open, recall on data access: the file is only in the cloud, and reading would download it.
            cloud = opts.get('background') and getattr(info, 'st_file_attributes', 0) & 0x441000
            read.pop('data', None)
            if opts.get('background') and not too_large and not cloud:
                read['data'] = whole_file(place)
            if too_large:
                out = {'code': 'file_too_large'}
            elif cloud:
                out = {'code': 'only_in_the_cloud', 'partial': True}
            elif filename.lower().endswith('.pdf'):
                part = read_pdf(place, {**read, 'pageOffset': first})
            else:
                part = read_zip(place, read)
            if 'code' not in out:
                out = {'code': part['code']} if not part['ok'] else {
                    'text': part['content'], **{key: part[key] for key in ('notRead', 'headings') if part.get(key)}, **({'partial': True} if part['truncated'] or part.get('nextPageOffset') else {}),
                    **({'nextPage': part['nextPageOffset']} if part.get('nextPageOffset') and not part['truncated'] else {})}
        except ImportError:
            out = {'code': 'reader_unavailable'}
        except OSError as exc:   # 别的程序占着、网络断了、文件刚被删:不是文件坏了。partial:不记下来,下次再问
            out = {'code': 'file_unavailable', 'partial': True} if exc.errno else {'code': 'document_invalid'}
        except MemoryError:
            out = {'code': 'read_failed', 'partial': True}
        except PasswordNeeded:
            out = {'code': 'document_encrypted'}
        except Exception:
            out = {'code': 'document_invalid'}
        print(json.dumps({'path': filename, **out}, ensure_ascii=True), flush=True)


def main():
    filename, raw = sys.argv[1:3]
    opts = json.loads(raw)
    if opts.get('officePreview'):
        opts['data'] = sys.stdin.buffer.read(MAX_DOCUMENT + 1)
        if len(opts['data']) > MAX_DOCUMENT or len(opts['data']) != opts.get('snapshotBytes'):
            raise ValueError('invalid file snapshot')
    elif os.path.getsize(filename) > MAX_DOCUMENT:
        raise ValueError('file exceeds 50MB')
    ext = os.path.splitext(filename)[1].lower()
    if ext == '.pdf':
        return read_pdf(filename, opts)
    if ext in ('.bmp', '.tif', '.tiff', '.ico', '.png', '.jpg', '.jpeg', '.webp', '.gif'):
        with open(filename, 'rb') as stream:
            data = stream.read(MAX_IMAGE + 1)
        return {'ok': True, 'mode': 'image', 'content': f'Image {os.path.basename(filename)} (sha256 {hashlib.sha256(data).hexdigest()}) converted for vision input.',
                'images': [image_block(data, os.path.basename(filename))] if opts['includeImages'] else []}
    return read_zip(filename, opts)


sys.setrecursionlimit(4000)   # 段落里套得很深的元素:一层要三次调用
if sys.argv[1:2] == ['--search']:
    search_main()
    sys.exit(0)
if sys.argv[1:2] == ['--protected']:
    output = protected_main()
else:
    try:
        output = main()
    except ProjectionRefusal as exc:
        output = {'ok': False, 'code': exc.code}
    except ImportError as exc:
        output = {'ok': False, 'code': 'reader_unavailable', 'error': f'Missing native reader dependency: {exc.name}',
                  'hint': 'Install pdfplumber for PDF or Pillow for image conversion in the Python runtime. No computer use/MCP connection is needed.'}
    except PasswordNeeded:
        output = PASSWORD_REFUSAL
    except OSError as exc:   # Pillow 对坏掉的图片也抛 OSError,只是没有系统的错误号
        output = {'ok': False, 'code': 'document_invalid', 'error': str(exc)[:300],
                  'hint': 'Check the file format; for containers archive_unzip can inspect the entries.'} if not exc.errno else {'ok': False, 'code': 'file_unavailable', 'error': exc.strerror or type(exc).__name__,
                  'hint': 'The file is in use by another program, was just removed, or its drive cannot be reached. Close the program that holds it and read it again.'}
    except Exception as exc:
        output = {'ok': False, 'code': 'document_invalid', 'error': str(exc)[:300] or type(exc).__name__,
                  'hint': 'Check the file format; for containers archive_unzip can inspect the entries.'}
print(json.dumps(output, ensure_ascii=True))
