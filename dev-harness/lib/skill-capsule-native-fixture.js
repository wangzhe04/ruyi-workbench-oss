'use strict';
// Independent, owned Windows fixture operations; no work-data keys or runtime.
const cp = require('node:child_process');
const native = String.raw`
using System; using System.IO; using System.Text; using System.Collections.Generic;
using System.Runtime.InteropServices; using System.ComponentModel;
using System.Web.Script.Serialization; using Microsoft.Win32.SafeHandles;
public static class SkillCapsuleFixture {
  [StructLayout(LayoutKind.Sequential)] struct Basic { public long Creation, Access, Write, Change; public uint Attr; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr sec,uint mode,uint flags,IntPtr template);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,out Basic value,uint size);
  [DllImport("ntdll.dll")] static extern int NtSetEaFile(SafeFileHandle h,IntPtr iosb,byte[] buffer,uint length);
  [DllImport("ntdll.dll")] static extern uint RtlNtStatusToDosError(int status);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationFile(SafeFileHandle h,IntPtr iosb,IntPtr value,uint length,int kind);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool SetFileShortName(SafeFileHandle h,string name);
  static string ShortName(SafeFileHandle handle) {
    IntPtr iosb=Marshal.AllocHGlobal(IntPtr.Size*2),value=Marshal.AllocHGlobal(1024);
    try { int status=NtQueryInformationFile(handle,iosb,value,1024,21);if(status==unchecked((int)0xc0000034))return "";if(status<0)throw new Win32Exception((int)RtlNtStatusToDosError(status));return Marshal.PtrToStringUni(IntPtr.Add(value,4),Marshal.ReadInt32(value)/2); }
    finally {Marshal.FreeHGlobal(value);Marshal.FreeHGlobal(iosb);}
  }
  public static void Alias(string path,string name) {
    using(var handle=CreateFile(path,0x10000u,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)) {
      if(handle.IsInvalid || !SetFileShortName(handle,name))throw new Win32Exception(Marshal.GetLastWin32Error());
    }
  }
  static void Read(string root,string relative,List<object> rows,bool recursive) {
    string path=System.IO.Path.Combine(root,relative);
    using(var handle=CreateFile(path,0x80,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)) {
      if(handle.IsInvalid)throw new Win32Exception(Marshal.GetLastWin32Error());
      Basic value;if(!GetFileInformationByHandleEx(handle,0,out value,(uint)Marshal.SizeOf(typeof(Basic))))throw new Win32Exception(Marshal.GetLastWin32Error());
      var sections=System.Security.AccessControl.AccessControlSections.Access|System.Security.AccessControl.AccessControlSections.Owner|System.Security.AccessControl.AccessControlSections.Group;
      string sddl=System.IO.File.GetAccessControl(path,sections).GetSecurityDescriptorSddlForm(sections);
      rows.Add(new Dictionary<string,object>{{"rel",relative.Replace('\\','/')},{"attrs",value.Attr},{"times",new string[]{value.Creation.ToString(),value.Access.ToString(),value.Write.ToString(),value.Change.ToString()}},{"sddl",sddl},{"shortName",ShortName(handle)}});
      if(recursive&&(value.Attr&16)!=0)foreach(string child in Directory.GetFileSystemEntries(path))Read(root,System.IO.Path.Combine(relative,System.IO.Path.GetFileName(child)),rows,true);
    }
  }
  public static string Metadata(string root,string relatives) {
    var json=new JavaScriptSerializer();var rows=new List<object>();
    if(String.IsNullOrEmpty(relatives))Read(root,"",rows,true);
    else foreach(string relative in json.Deserialize<string[]>(relatives))Read(root,relative,rows,false);
    return json.Serialize(rows);
  }
  public static void AddEa(string path) {
    using(var handle=CreateFile(path,0x10,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)) {
      if(handle.IsInvalid)throw new Win32Exception(Marshal.GetLastWin32Error());
      byte[] name=Encoding.ASCII.GetBytes("RUYI_FIXTURE_EA"),data=Encoding.ASCII.GetBytes("PRIVATE EA MUST NOT BE LOST");
      byte[] buffer=new byte[8+name.Length+1+data.Length];buffer[5]=(byte)name.Length;
      Buffer.BlockCopy(BitConverter.GetBytes((ushort)data.Length),0,buffer,6,2);Buffer.BlockCopy(name,0,buffer,8,name.Length);Buffer.BlockCopy(data,0,buffer,9+name.Length,data.Length);
      IntPtr iosb=Marshal.AllocHGlobal(IntPtr.Size*2);
      try {int status=NtSetEaFile(handle,iosb,buffer,(uint)buffer.Length);if(status<0)throw new Win32Exception((int)RtlNtStatusToDosError(status));}
      finally {Marshal.FreeHGlobal(iosb);}
    }
  }
}`;
function invoke(file, operation, relatives, alias) {
  const script = "$ErrorActionPreference='Stop'; Add-Type -ReferencedAssemblies System.Web.Extensions -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:RUYI_NATIVE_FIXTURE_SOURCE))); "
    + (operation === 'aliases' ? '$entries=(New-Object System.Web.Script.Serialization.JavaScriptSerializer).DeserializeObject($env:RUYI_NATIVE_FIXTURE_RELATIVES); foreach($entry in $entries){[SkillCapsuleFixture]::Alias([string]$entry[0],[string]$entry[1])}' : operation === 'alias' ? '[SkillCapsuleFixture]::Alias($env:RUYI_NATIVE_FIXTURE_PATH,$env:RUYI_NATIVE_FIXTURE_ALIAS)' : operation === 'ea' ? '[SkillCapsuleFixture]::AddEa($env:RUYI_NATIVE_FIXTURE_PATH)' : '[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false; [SkillCapsuleFixture]::Metadata($env:RUYI_NATIVE_FIXTURE_PATH,$env:RUYI_NATIVE_FIXTURE_RELATIVES)');
  const result = cp.spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    env: { ...process.env, RUYI_NATIVE_FIXTURE_SOURCE: Buffer.from(native).toString('base64'), RUYI_NATIVE_FIXTURE_PATH: file,
      RUYI_NATIVE_FIXTURE_RELATIVES: relatives ? JSON.stringify(relatives) : '', RUYI_NATIVE_FIXTURE_ALIAS: alias || '' },
    windowsHide: true, encoding: 'utf8', timeout: 30000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('native fixture failed: ' + result.status + ' ' + result.stderr);
  return operation === 'ea' || operation === 'alias' || operation === 'aliases' ? undefined : JSON.parse(result.stdout.trim()).sort((a, b) => a.rel.localeCompare(b.rel));
}
function setShortNames(entries) {
  if (!Array.isArray(entries) || entries.length !== 4 || Array.from(entries).some(row => !Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' || !row[0] || typeof row[1] !== 'string')) throw new TypeError('exactly four setup alias pairs required');
  return invoke(entries[0][0], 'aliases', entries);
}
// NTFS refuses a short name that the system's OEM code page cannot spell. Returns the first name it can, or null.
// GetOEMCP is asked directly: .NET's culture object reports the code page of the user's language instead.
function oemSpellable(names) {
  const script = "$ErrorActionPreference='Stop'; $api=Add-Type -PassThru -Name OemPage -Namespace RuyiFixture -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint GetOEMCP();'; "
    + '$page=[Text.Encoding]::GetEncoding([int]$api::GetOEMCP()); $names=ConvertFrom-Json $env:RUYI_NATIVE_FIXTURE_NAMES; $names=@($names); '
    + 'for($i=0;$i -lt $names.Length;$i++){if($page.GetString($page.GetBytes($names[$i])) -ceq $names[$i]){$i;exit 0}}; -1';
  const result = cp.spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { env: { ...process.env, RUYI_NATIVE_FIXTURE_NAMES: JSON.stringify(names) }, windowsHide: true, encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  if (result.status !== 0 || !/^-?\d+$/.test(result.stdout.trim())) throw new Error('native fixture failed: ' + result.status + ' ' + result.stderr);
  return names[Number(result.stdout.trim())] ?? null;
}
// Windows may refuse every short name with letters beyond ASCII, whatever the code page (NtfsAllowExtendedCharacterIn8dot3Name = 0).
// So the name is tried on the file itself. Returns the name that was set, or null when the system takes it neither by its
// code page nor by that setting (its default is 0, so a missing value counts as 0).
function setOemShortName(file, names) {
  const name = oemSpellable(names);
  if (!name) return null;
  try { invoke(file, 'alias', null, name); } catch (error) {
    invoke(file, 'alias', null, 'OEMPROBE.TXT');      // a plain name must work on this very file, else the failure has another cause
    const probe = cp.spawnSync('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', '/v', 'NtfsAllowExtendedCharacterIn8dot3Name'], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    if (probe.error) throw error;
    if (/REG_DWORD\s+0x0*[1-9a-f]/i.test(probe.stdout || '')) throw error;      // allowed here, so the failure is a real one
    return null;
  }
  return name;
}
module.exports = { setOemShortName, basicMetadata: (file, relatives) => invoke(file, 'metadata', relatives), addEa: file => invoke(file, 'ea'), setShortName: (file, alias) => invoke(file, 'alias', null, alias), setShortNames };
