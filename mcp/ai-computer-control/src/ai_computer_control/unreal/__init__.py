"""Unreal Editor: what it can do by itself is done by itself, over the engine's own server, and not with the person's mouse and keyboard.

editors.py  which editors run, for which project, and how to get through to them
link.py     the line to the server of one editor (the plugin "Model Context Protocol", part of the engine since 5.9)
tools.py    the two tools, `unreal_look` and `unreal_do`. They are only there on a computer with an Unreal Editor (server.main).

Only the public interfaces of the engine are used here, and nothing of it is copied. What was measured: docs/unreal.md.
"""
