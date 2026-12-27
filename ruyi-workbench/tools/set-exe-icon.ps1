# Puts an .ico into a Windows program as its icon, with the resource functions of Windows itself (no other tool).
# Used by build-ruyi-exe.cjs on the copy of the Node program that pkg starts from, before anything is appended to it:
# a finished Ruyi.exe must never be changed this way, because its data lie behind the end of the program.
param([Parameter(Mandatory = $true)][string]$Exe, [Parameter(Mandatory = $true)][string]$Icon)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
public static class ExeIcon {
  const int RT_ICON = 3, RT_GROUP_ICON = 14;
  delegate bool NameFound(IntPtr module, IntPtr type, IntPtr name, IntPtr state);
  delegate bool LanguageFound(IntPtr module, IntPtr type, IntPtr name, ushort language, IntPtr state);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string file, IntPtr zero, uint flags);
  [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr module);
  [DllImport("kernel32.dll")] static extern bool EnumResourceNamesW(IntPtr module, IntPtr type, NameFound found, IntPtr state);
  [DllImport("kernel32.dll")] static extern bool EnumResourceLanguagesW(IntPtr module, IntPtr type, IntPtr name, LanguageFound found, IntPtr state);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr BeginUpdateResource(string file, bool deleteAll);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateResourceW(IntPtr update, IntPtr type, IntPtr name, ushort language, byte[] data, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool EndUpdateResource(IntPtr update, bool discard);

  static List<KeyValuePair<int, ushort>> Present(string exe, int type) {
    var found = new List<KeyValuePair<int, ushort>>();
    IntPtr module = LoadLibraryEx(exe, IntPtr.Zero, 0x22);   // as a file of data: nothing in it runs
    if (module == IntPtr.Zero) throw new Win32Exception();
    try {
      EnumResourceNamesW(module, (IntPtr)type, delegate(IntPtr m, IntPtr t, IntPtr name, IntPtr s) {
        if (((long)name >> 16) != 0) throw new InvalidDataException("an icon with a name instead of a number");
        EnumResourceLanguagesW(m, t, name, delegate(IntPtr m2, IntPtr t2, IntPtr n2, ushort language, IntPtr s2) { found.Add(new KeyValuePair<int, ushort>((int)n2, language)); return true; }, IntPtr.Zero);
        return true;
      }, IntPtr.Zero);
    } finally { FreeLibrary(module); }
    return found;
  }

  public static void Set(string exe, string icon) {
    byte[] file = File.ReadAllBytes(icon);
    if (file.Length < 6 || BitConverter.ToUInt16(file, 2) != 1) throw new InvalidDataException("not an icon file");
    int count = BitConverter.ToUInt16(file, 4);
    var icons = Present(exe, RT_ICON); var groups = Present(exe, RT_GROUP_ICON);
    int group = groups.Count > 0 ? groups[0].Key : 1; ushort language = groups.Count > 0 ? groups[0].Value : (ushort)1033;
    byte[] head = new byte[6 + 14 * count]; Array.Copy(file, head, 6);
    IntPtr update = BeginUpdateResource(exe, false);
    if (update == IntPtr.Zero) throw new Win32Exception();
    bool done = false;
    try {
      foreach (var old in icons) Put(update, RT_ICON, old.Key, old.Value, null);
      foreach (var old in groups) Put(update, RT_GROUP_ICON, old.Key, old.Value, null);
      for (int i = 0; i < count; i++) {
        int at = 6 + 16 * i, size = BitConverter.ToInt32(file, at + 8), offset = BitConverter.ToInt32(file, at + 12);
        byte[] picture = new byte[size]; Array.Copy(file, offset, picture, 0, size);
        Array.Copy(file, at, head, 6 + 14 * i, 12); head[6 + 14 * i + 12] = (byte)(i + 1);
        Put(update, RT_ICON, i + 1, language, picture);
      }
      Put(update, RT_GROUP_ICON, group, language, head);
      done = true;
    } finally { if (!EndUpdateResource(update, !done) && done) throw new Win32Exception(); }
  }

  static void Put(IntPtr update, int type, int name, ushort language, byte[] data) {
    if (!UpdateResourceW(update, (IntPtr)type, (IntPtr)name, language, data, data == null ? 0 : data.Length)) throw new Win32Exception();
  }
}
'@
[ExeIcon]::Set((Resolve-Path -LiteralPath $Exe).ProviderPath, (Resolve-Path -LiteralPath $Icon).ProviderPath)
Write-Host "[Ruyi] Icon written into $Exe"
