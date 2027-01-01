"""The menus of a game while the window of the editor is minimized.

The engine draws nothing then, so its own tools find no control and have nowhere to click. To open the window again would fetch it to the front. But the
controls of UMG are there all the same: this finds them by name or text and lets them say what they say when somebody clicks or types (pressed, released,
clicked; text changed, text committed). What it is not: a click at a place. Nothing checks whether something else lies over the control, and menus that are
not made with UMG are not found.
"""

import json

_CODE = '''
import unreal, json
def _ruyi_controls(labels=()):
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_game_world()
    kinds = (unreal.Button, unreal.CheckBox, unreal.EditableTextBox, unreal.EditableText, unreal.MultiLineEditableTextBox, unreal.MultiLineEditableText, unreal.ComboBoxString, unreal.Slider)
    def above(one):
        while one:
            yield one
            over = one.get_parent()
            if not over:
                tree = one.get_outer()
                over = tree.get_outer() if isinstance(tree, unreal.WidgetTree) else None
                over = over if isinstance(over, unreal.UserWidget) else None
            last, one = one, over
        yield last.is_in_viewport() if isinstance(last, unreal.UserWidget) else False
    def texts(one, deep=0):
        found = [str(one.get_text())] if isinstance(one, (unreal.TextBlock, unreal.RichTextBlock)) else []
        if isinstance(one, unreal.PanelWidget) and deep < 12:
            for child in one.get_all_children():
                found += texts(child, deep + 1)
        return [words for words in found if words.strip()]
    rows = []
    for one in unreal.ObjectIterator(unreal.Widget):
        if not isinstance(one, kinds + labels) or one.get_world() != world:
            continue
        *chain, shown = above(one)
        if not shown or not all(widget.is_visible() for widget in chain):
            continue
        if any(isinstance(over, unreal.WidgetSwitcher) and over.get_active_widget() != page for page, over in zip(chain, chain[1:])):      # a page that is not open
            continue
        if isinstance(one, labels) and any(isinstance(over, kinds) for over in chain):      # it says what the control over it is called
            continue
        names = [one.get_name()] + [widget.get_name() for widget in chain[1:-1] if isinstance(widget, unreal.UserWidget)][:1]
        said = texts(one)
        if isinstance(one, kinds[2:6]):
            said = [str(one.get_text())] + ([str(one.get_hint_text())] if hasattr(one, 'get_hint_text') else [])
        on = one.is_checked() if isinstance(one, unreal.CheckBox) else None
        rows.append((one, names, [words for words in said if words.strip()], all(widget.get_is_enabled() for widget in chain), on))
    return rows
def _ruyi_line(row):
    one, names, said, enabled, on = row
    return ' '.join([one.get_class().get_name(), '(' + names[0] + ')'] + [json.dumps(words, ensure_ascii=False) for words in said[:3]] + ([] if on is None else ['on' if on else 'off']) + ([] if enabled else ['disabled']))
def _ruyi(ask):
    if ask['act'] == 'list':
        labels = (unreal.TextBlock, unreal.RichTextBlock)
        rows = _ruyi_controls(labels)
        controls, texts = [_ruyi_line(row) for row in rows if not isinstance(row[0], labels)], [(row[0].get_path_name(), _ruyi_line(row)) for row in rows if isinstance(row[0], labels) and row[2]]
        return dict(controls=controls[:60], texts=texts[:60], all=len(controls) <= 60 and len(texts) <= 60)
    rows = _ruyi_controls()
    want = ask['words'].strip().lower()
    fits = [row for row in rows if want in [name.lower() for name in row[1]] or want in [words.strip().lower() for words in row[2]]]
    fits = fits or [row for row in rows if any(want in words.lower() for words in row[1] + row[2])]
    if not fits:
        return dict(why='not_found', controls=[_ruyi_line(row) for row in rows][:30], all=len(rows) <= 30)
    nth = ask['nth']
    if nth is None and len(fits) > 1 or nth is not None and not 0 <= nth < len(fits):
        return dict(why='several', controls=[str(n) + ': ' + _ruyi_line(row) for n, row in enumerate(fits)][:30])
    row = fits[nth or 0]
    one, line = row[0], _ruyi_line(row)
    if ask['act'] == 'heard':
        events = (one.on_pressed, one.on_released, one.on_clicked) if isinstance(one, unreal.Button) else (one.on_check_state_changed,) if isinstance(one, unreal.CheckBox) else ()
        return dict(control=line, **(dict(heard=any(event.is_bound() for event in events)) if events else {}))
    if not row[3]:
        return dict(why='disabled', control=line)
    if ask['act'] == 'type':
        if not isinstance(one, (unreal.EditableTextBox, unreal.EditableText, unreal.MultiLineEditableTextBox, unreal.MultiLineEditableText)) or hasattr(one, 'get_is_read_only') and one.get_is_read_only():
            return dict(why='no_field', control=line)
        one.set_text(ask['text'])
        one.on_text_changed.broadcast(unreal.Text(ask['text']))
        one.on_text_committed.broadcast(unreal.Text(ask['text']), unreal.TextCommit.ON_ENTER if ask['enter'] else unreal.TextCommit.ON_USER_MOVED_FOCUS)
    elif isinstance(one, unreal.Button):
        heard = any(event.is_bound() for event in (one.on_pressed, one.on_released, one.on_clicked))
        one.on_pressed.broadcast()
        one.on_released.broadcast()
        one.on_clicked.broadcast()
        return dict(control=line, heard=heard)
    elif isinstance(one, unreal.CheckBox):
        one.set_is_checked(not row[4])
        one.on_check_state_changed.broadcast(not row[4])
    else:
        return dict(why='no_button', control=line)
    return dict(control=line)
json.dumps(_ruyi(json.loads(%s)), ensure_ascii=False)
'''


def code(act, words="", nth=None, text="", enter=False):
    """What the editor has to run. `act`: list, click, type, or heard (whether the game has a function on it). Its result is JSON: {'control': …}, {'controls': […], 'texts': [[path, line], …]}, or {'why': …}. `all`: no
    line was left out."""
    return _CODE % repr(json.dumps({"act": act, "words": str(words), "nth": None if nth is None else int(nth), "text": text, "enter": bool(enter)}))
