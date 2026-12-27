"""The controls of a window, read with the accessibility interface: one alone in a millisecond, all of them in one go, and kept for a while.

Reading all controls takes a quarter of a second for a hundred of them and more than one second for five hundred, whatever is asked about each:
walking through them is what takes the time. Looking once more at a control that is already known takes less than a millisecond.
"""

import sys

NAME, KIND, IDENT, HANDLE, BOX, ENABLED, AWAY, SECRET, VALUE, TOGGLED, KEY = 30005, 30003, 30011, 30020, 30001, 30010, 30022, 30019, 30045, 30086, 30000
_ASKED = (NAME, KIND, IDENT, HANDLE, BOX, ENABLED, AWAY, SECRET, VALUE, TOGGLED, KEY)
KINDS = {50000 + at: name for at, name in enumerate((
    "Button", "Calendar", "CheckBox", "ComboBox", "Edit", "Hyperlink", "Image", "ListItem", "List", "Menu", "MenuBar", "MenuItem", "ProgressBar",
    "RadioButton", "ScrollBar", "Slider", "Spinner", "StatusBar", "Tab", "TabItem", "Text", "ToolBar", "ToolTip", "Tree", "TreeItem", "Custom",
    "Group", "Thumb", "DataGrid", "DataItem", "Document", "SplitButton", "Window", "Pane", "Header", "HeaderItem", "Table", "TitleBar", "Separator",
    "SemanticZoom", "AppBar"))}
# What a program writes its answer into, or ticks. A Document is left out: reading a long one again and again would hold up the program.
TELLING = frozenset({"Text", "Edit", "StatusBar", "ProgressBar", "CheckBox", "RadioButton", "ComboBox"})
_client = _one = None


def client():
    """The accessibility interface itself, as the library uiautomation has loaded it."""
    global _client, _one
    if _client is None:
        found = sys.modules["uiautomation.uiautomation"]._AutomationClient.instance()
        _one = found.IUIAutomation.CreateCacheRequest()
        for number in _ASKED:
            _one.AddProperty(number)
        _client = found
    return _client


def state(element):
    """(words, content, ticked, can be used, out of sight) of a control as it is now. Raises when it is gone. The content of a password field
    is never read."""
    client()
    get = element.BuildUpdatedCache(_one).GetCachedPropertyValue
    kind = KINDS.get(get(KIND))
    return (get(NAME) or "", "" if get(SECRET) else get(VALUE) or "", get(TOGGLED) if kind in ("CheckBox", "RadioButton", "Button") else None,
            bool(get(ENABLED)), bool(get(AWAY)))
