// Desktop-owned process lifetime. C# 5 / .NET Framework; no process-launch RPC.
using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace RuyiDesktop
{
    internal sealed class DesktopLifetimeHost : IDisposable
    {
        private const int Limit = 8192;
        private readonly object sync = new object();
        private readonly Dictionary<string, Grant> grants = new Dictionary<string, Grant>();
        private readonly IntPtr job;
        private readonly List<Client> clients = new List<Client>();
        private Client current;
        private Process original;
        private IntPtr startupHeldProcess, startupHeldThread;
        private bool disposed, closing, uncertain, closeDeferred;
        private readonly Stopwatch closeClock = new Stopwatch();
        private int outputClosed;
        private bool failureDiagnosticObserved, nodeDiagnosticObserved;
        private int lastCloseMembersCount=-1;
        private bool lastCloseMembersContainsCurrent;
        private long lastCloseMembersElapsedMilliseconds;
        // 服务自己收完尾之后,还留在 Job 里的程序(助手打开的记事本、后台命令……)最多再等这么久。它们不持有如意的数据,
        // 不该让窗口关不掉 —— 之后由 ReleaseLeftovers 处理。
        private const int LeftoverGraceMs=2000;
        private const int LeftoverAgainMs=2000;     // 名单之外新冒出来的,最多追这么久
        private const int LeftoverAfterExitMs=500;   // 收尾时已经等过一轮,服务退出后只再留一小会儿
        private readonly Stopwatch leftoverClock=new Stopwatch();
        private bool leftoversReleased;
        // 启动时在收尾上一次没做完的数据维护(服务在 stderr 打的固定标记):这段时间与正在维护同等对待。
        private readonly Stopwatch healingClock=new Stopwatch();
        private TaskCompletionSource<bool> stopped;
        public event Action<string> UrlReady;
        public event Action<int> Exited;
        public event Action<string> ErrorLine;
        // Optional bounded metadata observer for acceptance harnesses; never a command channel.
        public event Action<string> Observed;
        private sealed class Grant { internal string Cap, Role, Parent, Id, Nonce, PipeName; internal NamedPipeServerStream Endpoint; internal Client Client; }
        private sealed class Client
        {
            internal Grant Grant; internal int Pid, Sequence; internal IntPtr Handle;
            internal NamedPipeServerStream Pipe; internal StreamWriter Writer;
            internal string Url; internal bool Finished, Exited, ChannelClosed, CredentialStartupRefused;
            internal long Created;
        }
        public DesktopLifetimeHost()
        {
            job = Native.CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Win32Exception();
            var info = new Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = Native.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if (!Native.SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(typeof(Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION))))
            { int error = Marshal.GetLastWin32Error(); CloseHandle(job); throw new Win32Exception(error); }
        }
        private static string RandomHex()
        {
            byte[] bytes = new byte[32]; using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }
        private static bool Hex(string value, int length)
        {
            if (value == null || value.Length != length) return false;
            foreach (char c in value) if (!(c >= '0' && c <= '9' || c >= 'a' && c <= 'f')) return false;
            return true;
        }
        private static bool Shape(Dictionary<string, object> value, params string[] keys)
        { if (value == null || value.Count != keys.Length) return false; foreach (string key in keys) if (!value.ContainsKey(key)) return false; return true; }
        private static string Text(Dictionary<string, object> value, string key) { object item; return value.TryGetValue(key, out item) ? item as string : null; }
        private static int Number(Dictionary<string, object> value, string key)
        { object item; return value.TryGetValue(key, out item) && item is int ? (int)item : -1; }
        private static string ReadFrame(StreamReader reader)
        {
            var frame = new StringBuilder();
            while (frame.Length <= Limit) { int next = reader.Read(); if (next == -1) throw new EndOfStreamException(); if (next == 10) return frame.ToString(); if (next == 13) throw new IOException("protocol"); frame.Append((char)next); }
            throw new IOException("frame budget");
        }
        private static void Write(Client client, object message)
        { lock (client) { client.Writer.WriteLine(new JavaScriptSerializer().Serialize(message)); client.Writer.Flush(); } }
        private static void Reply(Client client, int sequence, Grant grant)
        {
            var message = new Dictionary<string, object> { { "schema", 1 }, { "seq", sequence }, { "kind", "ok" } };
            if (grant != null) { message.Add("cap", grant.Cap);message.Add("pipe",grant.PipeName); } Write(client, message);
        }
        private void Failed(string stage = "unspecified", Exception error = null)
        { lock (sync) { uncertain = true; Observe("uncertain", current); ObserveFailureDiagnostic(stage,error); if (stopped != null) stopped.TrySetResult(false); } }
        private void Observe(string phase, Client client)
        {
            var handler=Observed;if(handler==null)return;
            try{handler(new JavaScriptSerializer().Serialize(new { schema=1,phase=phase,pid=client==null?0:client.Pid,role=client==null?null:client.Grant.Role,created=client==null?null:client.Created.ToString() }));}
            catch{ /* Observation cannot grant or revoke lifetime authority. */ }
        }
        // Observe only original failures and already-returned Members samples; never query a new handle.
        private static bool DiagnosticAllowed(string value,string words)
        { return value!=null&&("|"+words+"|").IndexOf("|"+value+"|",StringComparison.Ordinal)>=0; }
        private void ObserveFailureDiagnostic(string stage,Exception error)
        {
            if(failureDiagnosticObserved)return;failureDiagnosticObserved=true;
            try
            {
                string reason="unclassified",name=error==null?"unknown":error is Win32Exception?"Win32Exception":error is IOException?"IOException":"Exception";
                if(error is Win32Exception)reason="win32";
                else if(error!=null)switch(error.Message)
                {
                    case "job census":reason="job_census";break;
                    case "sequence":reason="sequence";break;case "protocol":reason="protocol";break;case "hello":reason="hello";break;
                    case "client identity":reason="client_identity";break;case "job identity":reason="job_identity";break;
                    case "capability":reason="capability";break;case "duplicate root":reason="duplicate_root";break;
                    case "frame budget":reason="frame_budget";break;case "role":reason="role";break;
                    case "transfer":reason="transfer";break;case "listener":reason="listener";break;
                }
                if(!DiagnosticAllowed(stage,"unspecified|grant-accept|wait-exit|hello|read-request|request|members|reply-finished|client-exited|client-uncertain|forced|complete-members|stop-send|stop-timeout|startup|output-read|dispose-members|dispose-job"))stage="unspecified";
                var handler=Observed;if(handler!=null)handler(new JavaScriptSerializer().Serialize(new {schema=1,phase="close-failure-diagnostic",origin="csharp",stage=stage,reason=reason,name=name,nativeCode=error is Win32Exception?(int?)((Win32Exception)error).NativeErrorCode:null,membersCount=lastCloseMembersCount<0?(int?)null:lastCloseMembersCount,membersContainsCurrent=lastCloseMembersCount<0?(bool?)null:lastCloseMembersContainsCurrent,membersElapsedMs=lastCloseMembersCount<0?(long?)null:lastCloseMembersElapsedMilliseconds}));
            }
            catch{ /* Diagnostic output cannot change unknown/retained behavior. */ }
        }
        private void ObserveNodeDiagnostic(string line)
        {
            if(line==null||line.Length>512||!line.StartsWith("RUYI_DESKTOP_DIAG_V1 ",StringComparison.Ordinal))return;
            try
            {
                var match=System.Text.RegularExpressions.Regex.Match(line,@"^RUYI_DESKTOP_DIAG_V1 stage=([a-z-]{1,32}) reason=([a-z_.]{1,80}) name=(Error|TypeError|RangeError|SyntaxError|AbortError|TimeoutError|unknown) kind=(close|finished|deferred) seq=([0-9]{1,10})$");
                int sequence;if(!match.Success||!Int32.TryParse(match.Groups[5].Value,out sequence)||sequence<0)return;
                string stage=match.Groups[1].Value,reason=match.Groups[2].Value;
                if(!DiagnosticAllowed(stage,"setup|begin|cancel|infrastructure|settlers|first-idle|first-helper-check|http-close|second-idle|second-helper-check|retire|retired|finished-request|deferred-request")||!DiagnosticAllowed(reason,"unclassified|desktop_lifetime.uncertain|desktop_lifetime.helper_uncertain|desktop_lifetime.semantic_uncertain|desktop_lifetime.listener_changed|desktop_lifetime.channel_unavailable|desktop_lifetime.response_timeout|desktop_lifetime.owner_refused|desktop_lifetime.protocol|desktop_lifetime.channel_closed|desktop_lifetime.exit_returned|work_data.maintenance_busy|work_data.maintenance_nested|work_data.maintenance_cancelled|work_data.maintenance_stale_continuation|work_data.maintenance_owner_unavailable|work_data.maintenance_lease_expired|work_data.maintenance_not_idle|work_data.maintenance_infrastructure_unavailable|work_data.maintenance_infrastructure_uncertain"))return;
                lock(sync)
                {
                    if(nodeDiagnosticObserved)return;nodeDiagnosticObserved=true;
                    var handler=Observed;if(handler!=null)handler(new JavaScriptSerializer().Serialize(new {schema=1,phase="node-close-diagnostic",origin="node",stage=stage,reason=reason,name=match.Groups[3].Value,kind=match.Groups[4].Value,seq=sequence}));
                }
            }
            catch{ /* Unrecognized or unavailable diagnostic output is ignored. */ }
        }
        private Grant CreateGrant(string role, string parent, string id, string nonce)
        {
            if(grants.Count>=64)throw new IOException("endpoint budget");
            var grant=new Grant{Cap=RandomHex(),Role=role,Parent=parent,Id=id,Nonce=nonce,PipeName="ruyi-desktop-"+RandomHex()};
            var security=new PipeSecurity();SecurityIdentifier owner=WindowsIdentity.GetCurrent().User;
            security.SetOwner(owner);security.SetAccessRuleProtection(true,false);
            // libuv opens with GENERIC_WRITE, whose pipe mapping includes
            // CreateNewInstance. Exclusivity comes from FIRST_PIPE_INSTANCE plus
            // maxInstances=1, not from granting the client FullControl.
            security.AddAccessRule(new PipeAccessRule(owner,PipeAccessRights.ReadWrite|PipeAccessRights.Synchronize|PipeAccessRights.CreateNewInstance,AccessControlType.Allow));
            byte[] descriptor=security.GetSecurityDescriptorBinaryForm();IntPtr memory=Marshal.AllocHGlobal(descriptor.Length);
            try
            {
                Marshal.Copy(descriptor,0,memory,descriptor.Length);
                var attributes=new SECURITY_ATTRIBUTES{Length=Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)),Descriptor=memory,Inherit=false};
                // Create the sole instance before returning any descriptor. Never
                // reopen this name, even after an invalid first connection.
                SafePipeHandle handle=CreateNamedPipe(@"\\.\pipe\"+grant.PipeName,0x00000003|0x40000000|0x00080000,0,1,Limit,Limit,0,ref attributes);
                if(handle.IsInvalid){int error=Marshal.GetLastWin32Error();handle.Dispose();throw new Win32Exception(error);}
                try{grant.Endpoint=new NamedPipeServerStream(PipeDirection.InOut,true,false,handle);}catch{handle.Dispose();throw;}
            }
            finally{Marshal.FreeHGlobal(memory);}
            grants.Add(grant.Cap,grant);
            if(!ThreadPool.QueueUserWorkItem(delegate{Accept(grant);}))throw new IOException("endpoint listener unavailable");
            return grant;
        }
        private void Accept(Grant grant)
        {
            try{grant.Endpoint.WaitForConnection();Serve(grant);}
            catch(Exception error){lock(sync){if(!disposed)Failed("grant-accept",error);}}
            // An unregistered connection is uncertain. Keep its exact endpoint
            // reserved so a delayed legitimate client can never reach a replacement.
        }
        private void SendClose(Client client)
        { if (client != null && client.Url != null && client.Grant.Role != "cold") {closeDeferred=false;closeClock.Restart();Write(client, new { schema = 1, seq = 0, kind = "close" });} }
        private void Serve(Grant grant)
        {
            NamedPipeServerStream pipe=grant.Endpoint;
            Client client = null; string diagnosticStage="hello";
            try
            {
                var reader = new StreamReader(pipe, new UTF8Encoding(false, true), false, 1024, true);
                var writer = new StreamWriter(pipe, new UTF8Encoding(false), 1024, true); writer.NewLine = "\n";
                var codec = new JavaScriptSerializer(); codec.MaxJsonLength = Limit; codec.RecursionLimit = 8;
                var hello = codec.Deserialize<Dictionary<string, object>>(ReadFrame(reader));
                if (!Shape(hello, "schema", "seq", "kind", "cap", "pid") || Number(hello, "schema") != 1 || Number(hello, "seq") != 1 || Text(hello, "kind") != "hello") throw new IOException("hello");
                uint actual; if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle, out actual) || actual != Number(hello, "pid")) throw new IOException("client identity");
                IntPtr handle = OpenProcess(0x00100000 | 0x1000, false, actual); if (handle == IntPtr.Zero) throw new Win32Exception();
                bool member; FILETIME created, exited, kernel, user;
                if (!IsProcessInJob(handle, job, out member) || !member || !GetProcessTimes(handle, out created, out exited, out kernel, out user)) { CloseHandle(handle); throw new IOException("job identity"); }
                lock (sync)
                {
                    if (disposed || uncertain || Text(hello,"cap")!=grant.Cap || !grants.ContainsKey(grant.Cap) || grant.Client != null)
                    { CloseHandle(handle); throw new IOException("capability"); }
                    client = new Client { Grant = grant, Pid = (int)actual, Handle = handle, Pipe = pipe, Writer = writer, Sequence = 1,Created=((long)created.High<<32)|created.Low };
                    grant.Client = client; clients.Add(client);
                    if (grant.Role == "serve") { if (current != null) throw new IOException("duplicate root"); current = client; }
                    Client observed = client;
                    ThreadPool.QueueUserWorkItem(delegate {
                        uint code;
                        if(WaitForSingleObject(observed.Handle,0xffffffff)!=0||!GetExitCodeProcess(observed.Handle,out code)){Failed("wait-exit");return;}
                        ClientExited(observed,unchecked((int)code));
                    });
                    Observe("registered",client);
                    Reply(client, 1, null);
                    if(client==current)Write(client,new {schema=1,seq=0,kind="active"});
                }
                while (true)
                {
                    diagnosticStage="read-request";
                    var request = codec.Deserialize<Dictionary<string, object>>(ReadFrame(reader));
                    bool finishing=false;
                    lock (sync)
                    {
                        diagnosticStage="request";
                        if (disposed || uncertain || client.CredentialStartupRefused || Number(request, "schema") != 1 || Number(request, "seq") != client.Sequence + 1) throw new IOException("sequence");
                        client.Sequence++; string kind = Text(request, "kind");
                        if (kind == "issue" && client == current && Shape(request, "schema", "seq", "kind", "role", "id", "nonce"))
                        {
                            string role = Text(request, "role"), id = Text(request, "id"), nonce = Text(request, "nonce");
                            if (!(role == "cold" && (client.Grant.Role == "serve" || client.Grant.Role == "successor") || role == "successor" && client.Grant.Role == "cold") || !Hex(id, 48) || !Hex(nonce, 64)) throw new IOException("role");
                            var issued=CreateGrant(role,client.Grant.Cap,id,nonce);Reply(client,client.Sequence,issued);
                        }
                        else if (kind == "transfer" && client == current && Shape(request, "schema", "seq", "kind", "cap"))
                        {
                            Grant target; if (!grants.TryGetValue(Text(request, "cap") ?? "", out target) || target.Parent != client.Grant.Cap || target.Client == null || target.Client.Finished || WaitForSingleObject(target.Client.Handle,0)!=258) throw new IOException("transfer");
                            current = target.Client; Reply(client, client.Sequence, null);
                            closeDeferred=current.Grant.Role=="cold";
                            Write(current,new {schema=1,seq=0,kind="active"});
                            Observe("transferred",current);
                            if (current.Url != null) Publish(current); if (closing) SendClose(current);
                        }
                        else if (kind == "serving" && client.Grant.Role != "cold" && Shape(request, "schema", "seq", "kind", "host", "port"))
                        {
                            string host = Text(request, "host"); int port = Number(request, "port");
                            if (!(host == "127.0.0.1" || host == "localhost" || host == "::1") || port < 1 || port > 65535 || client.Url != null) throw new IOException("listener");
                            client.Url = "http://" + (host == "::1" ? "[::1]" : host) + ":" + port + "/";
                            Observe("serving",client);Reply(client, client.Sequence, null); if (client == current) { Publish(client); if (closing) SendClose(client); }
                        }
                        else if (kind == "credentialStartupRefused" && client == current && client.Grant.Role == "serve"
                            && client.Url == null && grants.Count == 1 && Shape(request, "schema", "seq", "kind"))
                        {
                            Reply(client, client.Sequence, null);
                            client.CredentialStartupRefused = true;
                        }
                        else if(kind=="deferred"&&closing&&Shape(request,"schema","seq","kind"))
                        {if(client==current)closeDeferred=true;Reply(client,client.Sequence,null);}
                        else if(kind=="uncertain"&&Shape(request,"schema","seq","kind"))
                        {Reply(client,client.Sequence,null);Failed("client-uncertain");}
                        else if (kind == "finished" && client == current && closing && Shape(request, "schema", "seq", "kind"))
                        {
                            finishing=true;
                        }
                        else throw new IOException("protocol");
                    }
                    if(finishing)
                    {
                        // Wait outside the lock: StopAsync polls it from the UI thread, and holding it here froze the window.
                        var deadline=Stopwatch.StartNew();
                        diagnosticStage="members";
                        while(true){int[] members=Members();lastCloseMembersCount=members.Length;lastCloseMembersContainsCurrent=Array.IndexOf(members,client.Pid)>=0;lastCloseMembersElapsedMilliseconds=deadline.ElapsedMilliseconds;if(members.Length==1&&members[0]==client.Pid||deadline.ElapsedMilliseconds>=LeftoverGraceMs)break;Thread.Sleep(25);}
                        lock(sync)
                        {
                            if(disposed||uncertain)throw new IOException("sequence");
                            diagnosticStage="reply-finished";
                            client.Finished = true; Observe("finished",client);Reply(client, client.Sequence, null);
                        }
                    }
                }
            }
            catch (Exception error)
            {
                lock (sync)
                {
                    bool expectedEnd = client != null && client.CredentialStartupRefused && error is EndOfStreamException;
                    if (!disposed && !expectedEnd && (client == null || !client.Finished && client == current)) Failed(diagnosticStage,error);
                }
            }
            finally { if (client != null) lock(sync){client.ChannelClosed=true;Observe("channel-closed",client);TryComplete();RetireClient(client);} }
        }
        private void Publish(Client client) { var handler = UrlReady; if (handler != null) handler(client.Url); }
        private void ClientExited(Client client,int code)
        {
            lock (sync)
            {
                client.Exited=true;Observe("exited",client);
                if (client != current) { RetireClient(client);return; }
                if (!closing || !client.Finished)
                {
                    if (!client.CredentialStartupRefused || code != 1) Failed("client-exited");
                    var handler = Exited; if (handler != null) handler(code);
                    TryComplete();
                    return;
                }
            }
            lock(sync)TryComplete();
        }
        private void TryComplete()
        {
            if(uncertain||stopped==null||current==null||(!current.Finished && !current.CredentialStartupRefused)||!current.Exited||!current.ChannelClosed)return;
            try
            {
                int[] left=Members();
                if(left.Length==0){if(outputClosed!=2)return;Observe("normal-closed",current);stopped.TrySetResult(true);return;}
                // The service has drained and exited. What remains only borrowed this Job.
                if(!leftoverClock.IsRunning)leftoverClock.Start();
                if(leftoverClock.ElapsedMilliseconds<LeftoverAfterExitMs)return;
                ReleaseLeftovers(left);Observe("normal-closed",current);stopped.TrySetResult(true);
            }
            catch(Exception error){Failed("complete-members",error);}
        }
        // 服务已经退出、Job 里却还有别的程序。有窗口的(连同它的父子进程)是用户可能正在用的 —— 记事本、浏览器、Word —— 让它们
        // 继续开着,并把「关句柄即全杀」的限制拿掉;收进托盘的(窗口藏着,或者只有一个图标)也算。其余没有窗口的后台进程随如意一起结束
        // (与崩溃时 Job 收底的结果相同)。
        // 只动此刻确实在这个 Job 里的进程:按 pid 打开后再核一次 IsProcessInJob,进程号被复用也不会误伤别的程序。
        private void ReleaseLeftovers(int[] members)
        {
            var keep=new HashSet<int>();
            KeepOpenWindows(members,keep);KeepTrayPrograms(new HashSet<int>(members),keep);KeepFamilies(members,keep);
            if(keep.Count>0)
            {
                var info=new Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                if(!Native.SetInformationJobObject(job,9,ref info,Marshal.SizeOf(typeof(Native.JOBOBJECT_EXTENDED_LIMIT_INFORMATION))))throw new Win32Exception();
            }
            var tried=new HashSet<int>();var ended=new HashSet<int>();var clock=Stopwatch.StartNew();
            while(true)
            {
                foreach(int pid in members)if(!keep.Contains(pid)){tried.Add(pid);if(End(pid))ended.Add(pid);}
                // 限制已经拿掉,没人再替如意收底。浏览器被结束的那一刻还会生出子进程,名单里没有它:只要还有没退干净的,就接着点名。
                if(keep.Count==0||clock.ElapsedMilliseconds>=LeftoverAgainMs)break;
                Thread.Sleep(50);
                try{members=Members();}catch(IOException){members=new int[0];continue;}   // 名单正在变,数对不上:下一轮再点
                // 正在退出的还占着号码,窗口也还在,出生时间和命令行却读不到了:不再参加「是不是用户在用」的判断。
                int[] fresh=Array.FindAll(members,delegate(int pid){return !tried.Contains(pid);});
                KeepOpenWindows(fresh,keep);KeepFamilies(fresh,keep);
                if(!Array.Exists(members,delegate(int pid){return !keep.Contains(pid);}))break;
            }
            leftoversReleased=true;
            ObserveLeftovers(keep.Count,ended.Count);
        }
        private void KeepOpenWindows(int[] members,HashSet<int> keep)
        {
            var inJob=new HashSet<int>(members);
            EnumWindows(delegate(IntPtr window,IntPtr unused)
            {
                uint owner;if(GetWindowThreadProcessId(window,out owner)!=0&&inJob.Contains((int)owner)&&!keep.Contains((int)owner)&&(IsWindowVisible(window)||TuckedAway(window,(int)owner)))keep.Add((int)owner);
                return true;
            },IntPtr.Zero);
        }
        private static void KeepFamilies(int[] members,HashSet<int> keep)
        {
            var parents=ParentsNow();var inJob=new HashSet<int>(members);
            // 打开记事本的那个 cmd 早已退出,它的进程号会分给后来的程序:照号认亲,一整个后台浏览器就成了记事本的「父进程」。
            // 真正的父进程不会比孩子晚出生。量不到时间的照旧算,宁可多留一个。
            foreach(int pid in members)
            {
                int parent;long born,before;if(!parents.TryGetValue(pid,out parent)||!inJob.Contains(parent))continue;
                if((born=BornAt(pid))!=0&&(before=BornAt(parent))!=0&&before>born)parents.Remove(pid);
            }
            for(bool grew=true;grew;)
            {
                grew=false;
                foreach(int pid in members)
                {
                    int parent;if(!parents.TryGetValue(pid,out parent)||!inJob.Contains(parent))continue;
                    if(keep.Contains(pid)!=keep.Contains(parent)){keep.Add(pid);keep.Add(parent);grew=true;}
                }
            }
        }
        private bool End(int pid)
        {
            IntPtr handle=OpenProcess(0x00100000|0x1000|0x0001,false,(uint)pid);if(handle==IntPtr.Zero)return false;
            try{bool member;return IsProcessInJob(handle,job,out member)&&member&&TerminateProcess(handle,1);}
            finally{CloseHandle(handle);}
        }
        // 有托盘图标的程序。它的窗口可能连标题都没有(Ollama),看长相和后台服务分不开,所以直接问 Windows「这扇窗口名下有没有图标」。
        // 图标编号由各家自己定:先用系统记着的那张表(设置 → 任务栏 → 其他系统托盘图标),再试常见的小号。
        // 资源管理器卡住时不等它:到点就按已经问到的算,关闭不能停在这里。
        private const int TrayAskMs=1000;
        internal static Func<IntPtr,uint,Guid,bool> TrayIconAt=AskTray;
        private static void KeepTrayPrograms(HashSet<int> inJob,HashSet<int> keep)
        {
            var windows=new Dictionary<int,List<IntPtr>>();
            Action<IntPtr> note=delegate(IntPtr window)
            {
                uint owner;if(GetWindowThreadProcessId(window,out owner)==0||!inJob.Contains((int)owner)||keep.Contains((int)owner))return;
                List<IntPtr> own;if(!windows.TryGetValue((int)owner,out own))windows.Add((int)owner,own=new List<IntPtr>());own.Add(window);
            };
            EnumWindows(delegate(IntPtr window,IntPtr unused){note(window);return true;},IntPtr.Zero);
            IntPtr hidden=IntPtr.Zero;for(int i=0;i<5000&&(hidden=FindWindowEx(new IntPtr(-3),hidden,null,null))!=IntPtr.Zero;i++)note(hidden);   // HWND_MESSAGE
            if(windows.Count==0)return;
            var found=new List<int>();
            var asking=Task.Run(delegate
            {
                foreach(var pair in windows)
                {
                    var numbers=new List<uint>();var items=new List<Guid>();
                    RememberedIcons(ImageNameOf(pair.Key),numbers,items);
                    for(uint i=0;i<32;i++)if(!numbers.Contains(i))numbers.Add(i);
                    foreach(uint common in new uint[]{100,1000})if(!numbers.Contains(common))numbers.Add(common);
                    if(items.Exists(delegate(Guid item){return TrayIconAt(IntPtr.Zero,0,item);})
                        ||pair.Value.Exists(delegate(IntPtr window){return numbers.Exists(delegate(uint number){return TrayIconAt(window,number,Guid.Empty);});}))
                        lock(found)found.Add(pair.Key);
                }
            });
            try{asking.Wait(TrayAskMs);}catch(AggregateException){/* what was found so far still counts */}
            lock(found)foreach(int pid in found)keep.Add(pid);
        }
        private static bool AskTray(IntPtr window,uint number,Guid item)
        {
            var icon=new NOTIFYICONIDENTIFIER{Size=Marshal.SizeOf(typeof(NOTIFYICONIDENTIFIER)),Window=window,Number=number,Item=item};
            RECT place;return Shell_NotifyIconGetRect(ref icon,out place)==0;
        }
        private static void RememberedIcons(string image,List<uint> numbers,List<Guid> items)
        {
            if(image.Length==0)return;
            try
            {
                using(var icons=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Control Panel\NotifyIconSettings"))
                    if(icons!=null)foreach(string name in icons.GetSubKeyNames())using(var icon=icons.OpenSubKey(name))
                    {
                        string path=icon==null?null:icon.GetValue("ExecutablePath") as string;
                        if(path==null||!String.Equals(path.Substring(path.LastIndexOf('\\')+1),image,StringComparison.OrdinalIgnoreCase))continue;
                        object number=icon.GetValue("UID");if(number is int&&!numbers.Contains(unchecked((uint)(int)number)))numbers.Add(unchecked((uint)(int)number));
                        Guid item;if(Guid.TryParse(icon.GetValue("IconGuid") as string,out item))items.Add(item);
                    }
            }
            catch(Exception error){if(!(error is IOException||error is UnauthorizedAccessException||error is System.Security.SecurityException))throw;}
        }
        private static string ImageNameOf(int pid)
        {
            IntPtr handle=OpenProcess(0x1000,false,(uint)pid);if(handle==IntPtr.Zero)return "";
            try{var path=new StringBuilder(1024);int size=path.Capacity;return QueryFullProcessImageName(handle,0,path,ref size)?Path.GetFileName(path.ToString()):"";}
            finally{CloseHandle(handle);}
        }
        // 藏起来的窗口里,哪些是用户收进托盘的程序。后台程序也会建藏着的窗口来收系统消息(.NET 广播、输入法、adb 的电源通知……):
        // 那些没有标题、没有标题栏按钮,或者没有大小。只有像一扇真窗口的才算;藏着的控制台和无界面浏览器不算。
        private bool TuckedAway(IntPtr window,int owner)
        {
            long style=GetWindowLong(window,-16),extended=GetWindowLong(window,-20);
            if((style&0x000E0000)==0||(style&0x08000000)!=0||(extended&0x80)!=0||GetWindowTextLength(window)==0)return false;
            var place=new WINDOWPLACEMENT{Length=Marshal.SizeOf(typeof(WINDOWPLACEMENT))};
            if(!GetWindowPlacement(window,ref place)||place.Right-place.Left<80||place.Bottom-place.Top<40)return false;
            var name=new StringBuilder(64);GetClassName(window,name,name.Capacity);
            if(name.ToString()=="ConsoleWindowClass"||name.ToString()=="PseudoConsoleWindow")return false;
            return CommandLineOf(owner).IndexOf("--headless",StringComparison.OrdinalIgnoreCase)<0;
        }
        private static string CommandLineOf(int pid)
        {
            IntPtr handle=OpenProcess(0x1000,false,(uint)pid);if(handle==IntPtr.Zero)return "";
            IntPtr buffer=Marshal.AllocHGlobal(66000);
            try
            {
                // ProcessCommandLineInformation: a UNICODE_STRING whose text follows it in the same buffer.
                int size;if(NtQueryInformationProcess(handle,60,buffer,66000,out size)!=0)return "";
                return Marshal.PtrToStringUni(Marshal.ReadIntPtr(buffer,IntPtr.Size),(ushort)Marshal.ReadInt16(buffer)/2)??"";
            }
            finally{Marshal.FreeHGlobal(buffer);CloseHandle(handle);}
        }
        private void ObserveLeftovers(int kept,int ended)
        {
            var handler=Observed;if(handler==null)return;
            try{handler(new JavaScriptSerializer().Serialize(new {schema=1,phase="leftovers-released",kept=kept,ended=ended}));}
            catch{ /* Observation cannot change the close. */ }
        }
        private static long BornAt(int pid)
        {
            IntPtr handle=OpenProcess(0x1000,false,(uint)pid);if(handle==IntPtr.Zero)return 0;
            try{FILETIME born,ended,kernel,user;return GetProcessTimes(handle,out born,out ended,out kernel,out user)?((long)born.High<<32)|born.Low:0;}
            finally{CloseHandle(handle);}
        }
        internal static Func<Dictionary<int,int>> ParentsNow=ProcessParents;
        private static Dictionary<int,int> ProcessParents()
        {
            var rows=new Dictionary<int,int>();IntPtr snapshot=CreateToolhelp32Snapshot(2,0);
            if(snapshot==new IntPtr(-1))return rows;
            try
            {
                var entry=new PROCESSENTRY32{Size=(uint)Marshal.SizeOf(typeof(PROCESSENTRY32))};
                if(Process32First(snapshot,ref entry))do{rows[(int)entry.Pid]=(int)entry.ParentPid;}while(Process32Next(snapshot,ref entry));
            }
            finally{CloseHandle(snapshot);}
            return rows;
        }
        private void RetireClient(Client client)
        {
            if(client==current||!client.Exited||!client.ChannelClosed||client.Handle==IntPtr.Zero)return;
            client.Pipe.Dispose();CloseHandle(client.Handle);client.Handle=IntPtr.Zero;clients.Remove(client);grants.Remove(client.Grant.Cap);
        }
        private int[] Members()
        {
            IntPtr buffer = Marshal.AllocHGlobal(8 + IntPtr.Size * 4096);
            try
            {
                int returned, assigned, count;
                // A process leaving right now can be counted but not listed. Read again before calling that a failure.
                for (int attempt = 0; ; attempt++)
                {
                    if (!QueryInformationJobObject(job, 3, buffer, 8 + IntPtr.Size * 4096, out returned)) throw new Win32Exception();
                    assigned = Marshal.ReadInt32(buffer, 0); count = Marshal.ReadInt32(buffer, 4);
                    if (count >= 0 && count <= 4096 && count == assigned) break;
                    if (attempt >= 5) throw new IOException("job census");
                    Thread.Sleep(10);
                }
                var values = new int[count]; for (int i = 0; i < count; i++) values[i] = checked((int)Marshal.ReadIntPtr(buffer, 8 + i * IntPtr.Size).ToInt64()); return values;
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
        public bool Running { get { lock (sync) { return !disposed&&(current == null ? original != null && !original.HasExited : WaitForSingleObject(current.Handle,0)==258); } } }
        // 数据维护(导出 / 加密切换)已经提交,关闭在等它做完:这时不催、也不提供强制关闭。
        public bool MaintenanceRunning { get { lock(sync){ return !disposed&&(HealingNow()||!uncertain&&InMaintenance()); } } }
        private bool InMaintenance(){return closeDeferred||current!=null&&current.Grant.Role=="cold";}
        // 服务还在、还没开始对外服务、也没超过窗口给它的启动时限。
        private bool HealingNow()
        {
            return healingClock.IsRunning&&healingClock.ElapsedMilliseconds<ShellForm.HealingBootWindowMs
                &&(current==null||current.Url==null&&current.Grant.Role=="serve")&&!ServicesGone();
        }
        // 如意自己的服务进程是否都已经退了(没有登记过的话看最初那个进程)。
        private bool ServicesGone()
        {
            if(startupHeldProcess!=IntPtr.Zero)return false;
            foreach(Client client in clients)if(client.Handle!=IntPtr.Zero&&WaitForSingleObject(client.Handle,0)==258)return false;
            return original==null||original.HasExited;
        }
        // 服务已经不在了(自己崩了,或被强制结束):没有东西可等,等剩下的程序退一小会儿,然后放手。
        private async Task<bool> CloseWithoutServiceAsync()
        {
            var clock=Stopwatch.StartNew();
            while(true)
            {
                lock(sync)
                {
                    if(disposed||leftoversReleased)return true;
                    if(!ServicesGone())return false;
                    int[] left;try{left=Members();}catch(IOException){left=null;}
                    if(left!=null&&left.Length==0){Observe("closed-without-service",current);return true;}
                    if(left!=null&&clock.ElapsedMilliseconds>=LeftoverGraceMs){ReleaseLeftovers(left);Observe("closed-without-service",current);return true;}
                    if(clock.ElapsedMilliseconds>=LeftoverGraceMs*5)return false;
                }
                await Task.Delay(100);
            }
        }
        // 与服务的联系断了。它要是正在退(管道先断、进程随后才没),等它一小会儿,再照「服务已不在」处理;还活着就如实说没关成。
        private async Task<bool> CloseAfterLossAsync()
        {
            for(int i=0;i<10;i++){lock(sync)if(disposed||ServicesGone())break;await Task.Delay(100);}
            lock(sync){if(disposed)return true;if(!ServicesGone())return false;}
            return await CloseWithoutServiceAsync();
        }
        // 用户明确选择「强制关闭」:结束服务进程,再按同一套规则处理剩下的程序。磁盘上的结果与进程崩溃相同,下次启动照常恢复。
        public async Task<bool> ForceStopAsync()
        {
            lock(sync)
            {
                if(disposed)return true;
                if(!uncertain)Failed("forced");
                Observe("forced",current);
                if(startupHeldProcess!=IntPtr.Zero)
                {
                    TerminateProcess(startupHeldProcess,1);
                    if(WaitForSingleObject(startupHeldProcess,2000)!=0)return false;
                    CloseHandle(startupHeldProcess);CloseHandle(startupHeldThread);startupHeldProcess=startupHeldThread=IntPtr.Zero;
                }
                var pids=new List<int>();
                foreach(Client client in clients)pids.Add(client.Pid);
                if(original!=null)try{if(!original.HasExited&&!pids.Contains(original.Id))pids.Add(original.Id);}catch(InvalidOperationException){}
                foreach(int pid in pids)
                {
                    IntPtr handle=OpenProcess(0x00100000|0x1000|0x0001,false,(uint)pid);if(handle==IntPtr.Zero)continue;
                    try{bool member;if(IsProcessInJob(handle,job,out member)&&member)TerminateProcess(handle,1);}finally{CloseHandle(handle);}
                }
            }
            for(int i=0;i<50;i++){lock(sync)if(ServicesGone())break;await Task.Delay(100);}
            return await CloseWithoutServiceAsync();
        }
        public async Task<bool> StopAsync()
        {
            Task<bool> pending;
            bool lost;
            lock (sync)
            {
                if (disposed) return true;
                lost = uncertain;
            }
            // 服务自己先没了(崩溃 / 被结束):修前这里恒回 false,窗口从此关不掉。
            if (lost) return await CloseAfterLossAsync();
            lock (sync)
            {
                if (disposed) return true;
                if(current==null&&original==null&&Members().Length==0)return true;
                if (stopped == null) { stopped = new TaskCompletionSource<bool>(); closing = true;closeClock.Restart(); try { SendClose(current); } catch (Exception error) { Failed("stop-send",error); } }
                TryComplete();
                pending = stopped.Task;
            }
            while(true)
            {
                if(await Task.WhenAny(pending,Task.Delay(250))==pending)
                {
                    return await pending||await CloseAfterLossAsync();
                }
                lock(sync)
                {
                    // An unregistered descendant can exit without raising a host event.
                    TryComplete();
                    if(pending.IsCompleted)continue;
                    // A committed operation keeps its original maintenance budgets.
                    // Closing must not turn a valid long backup into a failed takeover.
                    if(InMaintenance()||HealingNow())closeClock.Restart();
                    else if(closeClock.ElapsedMilliseconds>=60000){Failed("stop-timeout");return false;}
                }
            }
        }
        public bool Start(string baseDir, string explicitRoot)
        {
            Grant grant;lock(sync){grant=CreateGrant("serve",null,null,null);}
            var env = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (DictionaryEntry row in Environment.GetEnvironmentVariables()) env[(string)row.Key] = (string)row.Value;
            // No preloader may run before 00-boot consumes the private capability.
            env.Remove("NODE_OPTIONS");env.Remove("NODE_PATH");env.Remove("NODE_DEBUG");env.Remove("NODE_DEBUG_NATIVE");
            if (explicitRoot != null) env["RUYI_HOME"] = explicitRoot;
            env["RUYI_DESKTOP_CONTROL_V1"] = new JavaScriptSerializer().Serialize(new { schema = 1, pipe = grant.PipeName, cap = grant.Cap, role = grant.Role });
            var environment = new StringBuilder(); foreach (var row in env) environment.Append(row.Key).Append('=').Append(row.Value).Append('\0'); environment.Append('\0');
            string bundled = Path.Combine(baseDir, @"runtime\node\node.exe"), node = File.Exists(bundled) ? bundled : "node", script = Path.Combine(baseDir, @"app\server.js");
            if (!File.Exists(script)) throw new FileNotFoundException("找不到 app\\server.js —— 请从完整安装包运行。", script);
            // Start remains suspended until the one outer job accepts the actual process handle.
            IntPtr outputRead = IntPtr.Zero, outputWrite = IntPtr.Zero, errorRead = IntPtr.Zero, errorWrite = IntPtr.Zero, input = IntPtr.Zero;
            var attributes = new SECURITY_ATTRIBUTES { Length = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), Inherit = true };
            PROCESS_INFORMATION created = new PROCESS_INFORMATION();
            Client startupWitness=null;
            try
            {
                if (!CreatePipe(out outputRead, out outputWrite, ref attributes, 0) || !CreatePipe(out errorRead, out errorWrite, ref attributes, 0)
                    || !SetHandleInformation(outputRead, 1, 0) || !SetHandleInformation(errorRead, 1, 0)) throw new Win32Exception();
                input = CreateFile("NUL", 0x80000000, 3, ref attributes, 3, 0, IntPtr.Zero); if (input == new IntPtr(-1)) throw new Win32Exception();
                var startup = new STARTUPINFO { Size = Marshal.SizeOf(typeof(STARTUPINFO)), Flags = 0x100, Input = input, Output = outputWrite, Error = errorWrite };
                if (!CreateProcess(null, new StringBuilder(Quote(node) + " " + Quote(script) + " serve"), IntPtr.Zero, IntPtr.Zero, true,
                    0x00000004 | 0x00000400 | 0x00000008, environment.ToString(), baseDir, ref startup, out created))
                {
                    var failure = new Win32Exception(Marshal.GetLastWin32Error());
                    Observe("create-process-failed", null);
                    throw failure;
                }
                FILETIME born,ended,kernel,user;if(!GetProcessTimes(created.Process,out born,out ended,out kernel,out user))throw new Win32Exception();
                startupWitness=new Client{Pid=(int)created.Pid,Created=((long)born.High<<32)|born.Low,Grant=grant};Observe("created-suspended",startupWitness);
                if (!Native.AssignProcessToJobObject(job, created.Process))
                {
                    var failure = new Win32Exception(Marshal.GetLastWin32Error());
                    Observe("assign-process-failed", startupWitness);
                    throw failure;
                }
                Observe("assigned-before-resume",startupWitness);
                original = Process.GetProcessById((int)created.Pid);
                // Process 在自己的锁里触发 Exited。在这里等 sync,就会和「拿着 sync 去问 / 释放 Process」的那几处互相等死,所以换一条线程再等。
                original.Exited += delegate(object sender,EventArgs unused)
                {
                    int code=-1;try{code=((Process)sender).ExitCode;}catch(InvalidOperationException){}
                    ThreadPool.QueueUserWorkItem(delegate { lock (sync) { if (current == null && !disposed) { Failed("startup"); var handler = Exited; if (handler != null) handler(code); } } });
                };
                original.EnableRaisingEvents = true;
                if (ResumeThread(created.Thread) != 1) throw new IOException("desktop resume state invalid");Observe("resumed",startupWitness);
                IntPtr stdout = outputRead, stderr = errorRead; outputRead = errorRead = IntPtr.Zero;
                ReadOutput(stdout, false); ReadOutput(stderr, true);
                return true;
            }
            catch
            {
                if (created.Process != IntPtr.Zero)TerminateProcess(created.Process,1);
                if (created.Process != IntPtr.Zero && WaitForSingleObject(created.Process,5000)!=0)
                {
                    // An unassigned suspended process must not be orphaned by returning
                    // from Main after an unproved cleanup. Keep its exact handles and UI.
                    startupHeldProcess=created.Process;startupHeldThread=created.Thread;
                    created.Process=created.Thread=IntPtr.Zero;Failed("startup");Observe("startup-retained",startupWitness);return false;
                }
                if(created.Process!=IntPtr.Zero)Observe("startup-cleaned",startupWitness);
                throw;
            }
            finally
            {
                foreach (IntPtr handle in new[] { outputRead, outputWrite, errorRead, errorWrite, input, created.Thread, created.Process }) if (handle != IntPtr.Zero && handle != new IntPtr(-1)) CloseHandle(handle);
            }
        }
        private static string Quote(string value) { if (value.IndexOfAny(new[] { '"', '\r', '\n', '\0' }) >= 0) throw new IOException("argument"); return "\"" + value + "\""; }
        private void ReadOutput(IntPtr handle, bool error)
        {
            ThreadPool.QueueUserWorkItem(delegate {
                try { using (var stream = new FileStream(new SafeFileHandle(handle, true), FileAccess.Read)) using (var reader = new StreamReader(stream, Encoding.UTF8))
                    { string line; while ((line = reader.ReadLine()) != null) { if (error) { if(line.IndexOf(ServerHost.BootHealingMarker,StringComparison.Ordinal)>=0)lock(sync)healingClock.Start(); ObserveNodeDiagnostic(line); var handler = ErrorLine; if (handler != null) handler(line); } } } }
                catch (Exception failure) { lock (sync) { if (!disposed) Failed("output-read",failure); } }
                finally { lock(sync){outputClosed++;Observe(error?"stderr-closed":"stdout-closed",null);TryComplete();} }
            });
        }
        public void Dispose()
        {
            lock (sync)
            {
                if (disposed) return;
                if(startupHeldProcess!=IntPtr.Zero||startupHeldThread!=IntPtr.Zero)return;
                // No forced shutdown is disguised as a normal close. OS process death
                // still owns KILL_ON_JOB_CLOSE on a crash or explicit force termination.
                if(!leftoversReleased)try{if (Members().Length != 0) return;}catch(Exception error){Failed("dispose-members",error);return;}
                disposed = true;
                foreach(Grant grant in grants.Values)grant.Endpoint.Dispose();
                foreach (Client client in clients) { if (client.Handle != IntPtr.Zero) CloseHandle(client.Handle); }
                if (original != null) original.Dispose(); if(!CloseHandle(job)){Failed("dispose-job");return;}Observe("job-closed",current);
            }
        }
        [StructLayout(LayoutKind.Sequential)] private struct SECURITY_ATTRIBUTES { internal int Length; internal IntPtr Descriptor; [MarshalAs(UnmanagedType.Bool)] internal bool Inherit; }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct STARTUPINFO { internal int Size; internal string Reserved, Desktop, Title; internal int X, Y, XSize, YSize, XCount, YCount, Fill, Flags; internal short Show, ReservedSize; internal IntPtr Reserved2, Input, Output, Error; }
        [StructLayout(LayoutKind.Sequential)] private struct PROCESS_INFORMATION { internal IntPtr Process, Thread; internal uint Pid, Tid; }
        [StructLayout(LayoutKind.Sequential)] private struct FILETIME { internal uint Low, High; }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct PROCESSENTRY32 { internal uint Size, Usage, Pid; internal IntPtr HeapId; internal uint ModuleId, Threads, ParentPid; internal int Priority; internal uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] internal string File; }
        private delegate bool WindowVisitor(IntPtr window, IntPtr value);
        [DllImport("user32.dll")] private static extern bool EnumWindows(WindowVisitor visitor, IntPtr value);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
        [StructLayout(LayoutKind.Sequential)] private struct WINDOWPLACEMENT { internal int Length, Flags, Show, MinX, MinY, MaxX, MaxY, Left, Top, Right, Bottom; }
        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowLongW")] private static extern int GetWindowLong(IntPtr window, int index);
        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextLengthW")] private static extern int GetWindowTextLength(IntPtr window);
        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetClassNameW")] private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
        [DllImport("user32.dll")] private static extern bool GetWindowPlacement(IntPtr window, ref WINDOWPLACEMENT place);
        [StructLayout(LayoutKind.Sequential)] private struct NOTIFYICONIDENTIFIER { internal int Size; internal IntPtr Window; internal uint Number; internal Guid Item; }
        [StructLayout(LayoutKind.Sequential)] private struct RECT { internal int Left, Top, Right, Bottom; }
        [DllImport("shell32.dll")] private static extern int Shell_NotifyIconGetRect(ref NOTIFYICONIDENTIFIER icon, out RECT place);
        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "FindWindowExW")] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "QueryFullProcessImageNameW")] private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int size);
        [DllImport("ntdll.dll")] private static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr buffer, int size, out int returned);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")] private static extern bool Process32First(IntPtr snapshot, ref PROCESSENTRY32 entry);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")] private static extern bool Process32Next(IntPtr snapshot, ref PROCESSENTRY32 entry);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint pid);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern SafePipeHandle CreateNamedPipe(string name,int openMode,int pipeMode,int maxInstances,int outputSize,int inputSize,int timeout,ref SECURITY_ATTRIBUTES attributes);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetProcessTimes(IntPtr process, out FILETIME created, out FILETIME exited, out FILETIME kernel, out FILETIME user);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetExitCodeProcess(IntPtr process,out uint code);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool QueryInformationJobObject(IntPtr job, int kind, IntPtr buffer, int size, out int returned);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool CreatePipe(out IntPtr read, out IntPtr write, ref SECURITY_ATTRIBUTES attributes, int size);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr CreateFile(string path, uint access, uint share, ref SECURITY_ATTRIBUTES attributes, uint disposition, uint flags, IntPtr template);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool CreateProcess(string app, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes, bool inherit, uint flags, string environment, string cwd, ref STARTUPINFO startup, out PROCESS_INFORMATION created);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool TerminateProcess(IntPtr process, uint code);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    }
}
