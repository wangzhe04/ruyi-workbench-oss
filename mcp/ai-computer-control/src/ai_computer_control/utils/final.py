"""Buttons whose press cannot be taken back, or costs money.

Whoever allows a call (the workbench, the person) reads the call and not the window. So the call has to say which button it presses: "Pa" finds "Pay now", and
an id finds anything. Such a button is only pressed when its whole name was given, and the Yes of a box that asks whether to delete only together with what it
asks. The refusal says what to give; the next call is then one that can be judged. ruyi-workbench/app/src/06i-steward-core.js STEWARD_FINAL_PRESS has to
know no word that is missing here.
"""

import re
import unicodedata

PRESSED = frozenset({"Button", "SplitButton", "Hyperlink", "MenuItem", "Image", "Custom", "Text", "Pane", "Group"})
# Rather once too often: a row of steps ends before it, and the same press in a call of its own goes through. The longer ones first: what is found is also told.
WORDS = re.compile(
    r"\b(deletes? (?:permanently|forever)|permanently deletes?|(?:send|transfer) (?:money|funds)|send|deletes?|remove|erase|wipe|discard|don.?t save|uninstall|pay|pay now|buy|purchase|donate|check ?out|submit|publish|"
    r"transfer|unsubscribe|overwrite|replace|(?:place|confirm|complete|submit) (?:the |my |your )?(?:order|purchase|payment)|order now|refund|renew|top up|empty (?:the )?(?:recycle bin|trash)|empty|format (?:the )?(?:disk|drive|volume))\b|^(?:(?:yes|ok),? ?)?post\b|^\W*(?:(?:yes|ok),? ?)?(?:confirm (?:and )?)?order(?: it)?\W*$"
    r"|永久删除|彻底删除|发送|发出|发布|发表|删除|移除|清空|付款|支付|购买|下单|结算|转账|汇款|充值|续费|提交|卸载|抹掉|格式化|覆盖|替换|不保存|放弃|注销|退订|退款", re.IGNORECASE)
_YES = re.compile(r"^\W*(yes|ok|okay|confirm|continue|proceed|是|是的|好|好的|确定|确认|继续)\b", re.IGNORECASE)
_NO = re.compile(r"^\W*(no|否|不|不用|不要)\b", re.IGNORECASE)
_SAVE = re.compile(r"\bsave\b.*\?|保存.*[?？吗]", re.IGNORECASE)
_BOX = 30                   # a window with at most so many controls is a question to the person


# Whole button names follow STEWARD_FINAL_PRESS, so that none of them is missing here, however it is written (支 付, Ｏｒｄｅｒ). The workbench judges what the call says;
# here it is known what is really pressed, and WORDS finds the word inside of it as well.
def _zh(verbs, objects=""):
    tail = objects + "|" if objects else ""
    return rf"(?:是的?,?|好,?)?(?:立即|马上|现在|确认|确定|仍然|仍要|直接|全部|一键|去)?并?(?:{verbs})(?:{tail}并?(?:关闭|退出|离开|继续|返回)|了|吧)?"


def _en(verbs, objects=""):
    tail = objects + "|" if objects else ""
    return rf"(?:yes,? ?|ok,? ?)?(?:confirm (?:and )?)?(?:{verbs})(?: (?:{tail}now|anyway|and (?:close|exit|quit|leave|continue))){{0,9}}"


_THINGS = r"(?:全部|所有)?(?:这|该|此|所选|选中|选定|已选)?的?(?:一|\d+)?(?:个|项|条|行|列|封|张|份)?(?:文件夹?|项目?|行|列|条目|邮件|消息|记录|对话|会话|联系人|照片|图片|视频|表格?|页面?|内容|数据|草稿|评论|账号|程序|应用|软件|全部|所有)?"
_THINGS_EN = r"(?:the|this|these|that|it|all|selected|my|your|\d+|files?|folders?|items?|rows?|columns?|messages?|e-?mails?|photos?|images?|records?|contacts?|comments?|drafts?|accounts?|apps?|programs?|from (?:list|library))"
_BUTTON = re.compile("|".join((
    _zh("不保存|放弃", "更改|修改|编辑|草稿|更改内容|所有更改"),
    _zh("清空", "(?:全部|所有)?的?(?:回收站|废纸篓|垃圾箱|全部|所有|列表|内容|数据|(?:聊天|历史)?记录|历史|消息|邮件|草稿箱?|文件夹?)"),
    _zh("永久删除|彻底删除|抹掉|删除|移除|卸载|覆盖|替换|注销|退订", _THINGS), _zh("格式化", r"磁盘|硬盘|U盘|分区|[a-z0-9_]盘"),
    _en("don.?t save|discard", "all|changes?|edits?|drafts?|the|my|your|these|file|unsaved"),
    _en("empty", "the|my|recycle bin|bin|trash|junk|spam|folder"), _en("wipe|erase", "all|everything|the|this|disk|drive|data|device|contents?|and install"),
    _en(f"(?:permanently )?delete(?: {_THINGS_EN})* (?:forever|permanently)|permanently delete", _THINGS_EN),
    _en("format (?:the )?(?:disk|drive|volume)"), _en("delete|remove|uninstall|overwrite|replace|unsubscribe", _THINGS_EN),
    _zh(r"付款|支付|购买|下单|结算|转账|汇款|充值|续费|退款|提交订单|(?:付款|支付|购买|下单)并\S{1,4}", "订单|费用|全款|定金|尾款|会员"),
    _en("pay|buy|purchase|donate|check ?out|order|transfer(?: money| funds)?|(?:place|submit|complete|confirm) (?:the |my |your )?(?:order|purchase|payment)|send (?:money|funds)|renew|top up|refund",
        r"it|order|payment|purchase|with \S+(?: \S+)?|by card|in full"),
    _zh("发送|发出|发布|发表|提交", r"邮件|消息|短信|评论|回复|文章|动态|表单|申请|审核|答卷|作业|更改|修改|全部|给\S{1,8}"),
    _en("send|submit|publish|post", r"the|this|it|all|message|e-?mail|mail|form|comment|reply|review|changes?|for review|to \S{1,20}"),
)), re.IGNORECASE)
_HAN = r"[\u3400-\u9fff\uf900-\ufaff\U00020000-\U000323af]"


def button(label):
    words = unicodedata.normalize("NFKC", str(label or "")[:400])
    words = re.sub(r"\(\s*&?[a-zA-Z0-9_]\s*\)", "", words).replace(" & ", " and ").replace("&", "")
    words = re.sub(r"[¥$€£]\s?\d[\d.,]{0,15}|(?<![\d.,])\d[\d.,]{0,15}\s?(?:元|块|(?:usd|eur|rmb|cny)\b)", "", words, flags=re.IGNORECASE)
    words = re.sub("[‘’\x60]", "'", " ".join(words.split()))
    words = re.sub(rf"(?<={_HAN}) | (?={_HAN})", "", words)
    return _BUTTON.fullmatch(re.sub(r"^[\W_]+|[\W_]+$", "", words)[:200])


def presses(label):
    """What makes the press of this button final, or None: its whole name is in the list that the workbench has, too, or one of WORDS stands in it. "Delete
    Report.docx" is in no list, and whoever said only "Report" has not said that something is deleted."""
    return button(label) or WORDS.search(str(label or ""))


def asked(row, sheet):
    """The question that this Yes or No answers, when that cannot be taken back. ''. All of it, and not only the word that was found: whoever allows the call
    reads whether something is deleted for good."""
    yes, no = _YES.match(row.name), _NO.match(row.name)
    if not (yes or no) or len(sheet.rows) > _BOX:
        return ""
    parts = []
    for one in sheet.rows.values():
        if one is row or one.kind not in ("Text", "TitleBar", "Window", "Edit", "Document"):
            continue
        words = " ".join((one.name if one.value in ("", None, one.name) else f"{one.name} {one.value}").split())
        found = WORDS.search(words) if yes else None
        if found:
            words = words[max(0, found.start() - 80):found.end() + 120]
            if words not in parts:
                parts.append(words)
        if no and _SAVE.search(words):
            return "不保存" if re.search("保存", words) else "don't save"
    return " / ".join(parts)[:300]


def _plain(words):
    return re.sub(r"\(\s*&?\w\s*\)|[\W_]+", "", str(words or "")).casefold()      # 删除(&D)... is 删除


def _still(words):
    return _plain(re.sub(r"\d+\s*(?:秒|s(?:ec(?:ond)?s?)?\b)", "", str(words or ""), flags=re.IGNORECASE))      # 29 seconds left: the next reading says 28


def unsaid(label, given):
    """The refusal when `label` is such a button and the call did not give its whole name. None."""
    found = presses(label)
    if not found or _plain(label) == _plain(given):
        return None
    return {"error": f"this presses '{label}', and the call did not say so. Nothing was pressed. If that is what the person wants, call again with the whole name.",
            "why": "say_which", "button": label}


def unseen(label, given):
    """The same for words on a picture of the screen, where the name of a button has no clear end: only the words that matter have to be given."""
    if button(label):
        return unsaid(label, given)
    if len(_plain(label)) > 40 or all(_plain(found.group(0)) in _plain(given) for found in WORDS.finditer(label or "")):
        return None
    return {"error": f"this clicks on '{label}', and the call did not say so. Nothing was clicked. If that is what the person wants, call again with the whole text.",
            "why": "say_which", "button": label}


def answers(label):
    """Whether it can be the Yes or No under such a question."""
    return bool(_YES.match(label or "") or _NO.match(label or ""))


def unsaid_answer(row, sheet, given):
    """The same for a Yes or No under such a question."""
    about = asked(row, sheet)
    if not about or _still(about) in _still(given):
        return None
    return {"error": f"this answers a question about '{about}'. Nothing was pressed. If that is what the person wants, call again with answers='{about}'.", "why": "say_which", "answers": about}
