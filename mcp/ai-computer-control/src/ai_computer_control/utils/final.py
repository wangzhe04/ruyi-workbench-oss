"""Buttons whose press cannot be taken back, or costs money.

Whoever allows a call (the workbench, the person) reads the call and not the window. So the call has to say which button it presses: "Pa" finds "Pay now", and
an id finds anything. Such a button is only pressed when its whole name was given, and the Yes of a box that asks whether to delete only together with what it
asks. The refusal says what to give; the next call is then one that can be judged. ruyi-workbench/app/src/06i-steward-core.js STEWARD_FINAL_PRESS has to
know no word that is missing here.
"""

import re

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
    found = WORDS.search(label or "")
    if not found or _plain(label) == _plain(given):
        return None
    return {"error": f"this presses '{label}', and the call did not say so. Nothing was pressed. If that is what the person wants, call again with the whole name.",
            "why": "say_which", "button": label}


def unseen(label, given):
    """The same for words on a picture of the screen, where the name of a button has no clear end: only the words that matter have to be given."""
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
