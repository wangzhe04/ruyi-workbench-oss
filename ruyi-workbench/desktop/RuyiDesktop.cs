// 如意 Ruyi 桌面外壳（clean-room，零 npm 依赖）
//
// 目标：把「后台 terminal + Chrome 标签页」收敛为【一个自有窗口的独立进程】——
//   - 无边框窗口 + 自绘标题栏（右上 ─ □ × 三键，× 关闭整个进程连同后台服务）
//   - 内嵌 WebView2（Win11 自带运行时；Win10 绝大多数已随 Edge 安装）
//   - 宿主进程内拉起 node app/server.js serve（Job Object 绑定：宿主退出/崩溃 → 服务自动回收）
//   - WebView2 运行时缺失时优雅降级：仍起服务，改开系统默认浏览器 + 托盘常驻（可退出）
//
// 编译：desktop/build-desktop.ps1（系统自带 csc.exe，/target:winexe，无控制台窗口）。
// 语法约束：随系统 csc（C# 5）——不用字符串插值/null 条件运算符/表达式成员。
// COM 互操作：接口方法必须与 WebView2.h 的 vtable 顺序逐一对齐（只声明用到的前缀段）。

using System;
using System.ComponentModel;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace RuyiDesktop
{
    // Explicit data roots are independent installations. Keep default desktop state compatible,
    // but do not let an acceptance/portable copy share the real user's mutex or WebView profile.
    internal static class DesktopIsolation
    {
        internal static string ExplicitDataRoot()
        {
            string root = Environment.GetEnvironmentVariable("RUYI_HOME");
            if (String.IsNullOrEmpty(root)) root = Environment.GetEnvironmentVariable("WIN_CLAUDE_WORKBENCH_HOME");
            if (String.IsNullOrEmpty(root)) return null;
            // ServerHost starts Node with baseDir as its working directory.
            return ResolveExplicitRoot(root, AppDomain.CurrentDomain.BaseDirectory);
        }

        internal static string ResolveExplicitRoot(string root, string baseDir)
        {
            root = root.Replace('/', '\\');
            // A single leading slash means the server's drive, not the caller's current drive.
            if (root.StartsWith(@"\") && !root.StartsWith(@"\\")) root = Path.GetPathRoot(baseDir) + root.TrimStart('\\');
            // C:folder depends on hidden per-drive cwd state; require an unambiguous absolute path.
            if (root.Length >= 2 && root[1] == ':' && (root.Length == 2 || root[2] != '\\'))
                throw new ArgumentException("数据目录请使用盘符绝对路径（例如 C:\\RuyiData），不能使用 C:folder。");
            return Path.GetFullPath(Path.IsPathRooted(root) ? root : Path.Combine(baseDir, root));
        }

        internal static string MutexName()
        {
            const string prefix = @"Local\RuyiWorkbenchDesktopShell";
            string root = ExplicitDataRoot();
            if (root == null) return prefix;
            string canonical = root.Length == Path.GetPathRoot(root).Length ? root
                : root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            canonical = canonical.ToUpperInvariant();
            using (var sha = System.Security.Cryptography.SHA256.Create())
                return prefix + "-" + BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(canonical))).Replace("-", "");
        }

        internal static string WebViewUserData()
        {
            string root = ExplicitDataRoot();
            return root == null
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Ruyi\EBWebView")
                : Path.Combine(root, @"desktop\EBWebView");
        }
    }

    /* ============================ Win32 ============================ */

    internal static class Native
    {
        public const int WM_GETMINMAXINFO = 0x0024;
        public const int WM_NCHITTEST = 0x0084;
        public const int WM_NCACTIVATE = 0x0086;
        public const int WM_MOUSEWHEEL = 0x020A;
        public const int WM_MOUSEHWHEEL = 0x020E;
        public const int WM_DISPLAYCHANGE = 0x007E;
        public const int WM_DPICHANGED = 0x02E0;
        public const int HTCAPTION = 2;
        public const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        public const int DWMWCP_ROUND = 2;
        public const uint MONITOR_DEFAULTTONEAREST = 2;
        public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int left, top, right, bottom; }

        [StructLayout(LayoutKind.Sequential)]
        public struct POINT { public int x, y; }

        // 无边框最大化钳到显示器工作区（任务栏可见→排除之；任务栏自动隐藏→工作区即全屏）。
        [StructLayout(LayoutKind.Sequential)]
        public struct MINMAXINFO
        {
            public POINT ptReserved;
            public POINT ptMaxSize;
            public POINT ptMaxPosition;
            public POINT ptMinTrackSize;
            public POINT ptMaxTrackSize;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
        public struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr hIcon);
        [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint dwFlags);
        [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO info);
        [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt);
        [DllImport("user32.dll")] public static extern bool IsChild(IntPtr hWndParent, IntPtr hWnd);
        [DllImport("user32.dll")] public static extern IntPtr GetFocus();
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        public static extern IntPtr CreateJobObject(IntPtr securityAttributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, int length);
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        // WebView2 入口（WebView2Loader.dll 随 exe 同目录分发；Microsoft 官方可再发行组件）。
        [DllImport("WebView2Loader.dll", CallingConvention = CallingConvention.StdCall, CharSet = CharSet.Unicode)]
        public static extern int CreateCoreWebView2EnvironmentWithOptions(
            string browserExecutableFolder, string userDataFolder,
            IntPtr environmentOptions, ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler handler);
    }

    /* ============================ WebView2 COM 互操作（vtable 对齐 WebView2.h） ============================ */

    [StructLayout(LayoutKind.Sequential)]
    internal struct EventRegistrationToken { public long Value; }

    [ComImport, Guid("4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, ICoreWebView2Environment environment);
    }

    [ComImport, Guid("b96d755e-0319-4e92-a296-23436f46a1fc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Environment
    {
        [PreserveSig] int CreateCoreWebView2Controller(IntPtr parentWindow, ICoreWebView2CreateCoreWebView2ControllerCompletedHandler handler);
        [PreserveSig] int CreateWebResourceResponse(IntPtr content, int statusCode, string reasonPhrase, string headers, out IntPtr response);
        [PreserveSig] int get_BrowserVersionString([MarshalAs(UnmanagedType.LPWStr)] out string value);
        [PreserveSig] int add_NewBrowserVersionAvailable(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_NewBrowserVersionAvailable(EventRegistrationToken token);
    }

    [ComImport, Guid("6c4819f3-c9b7-4260-8127-c9f5bde7f68c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2CreateCoreWebView2ControllerCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, ICoreWebView2Controller controller);
    }

    [ComImport, Guid("4d00c0d1-9434-4eb6-8078-8697a560334f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Controller
    {
        [PreserveSig] int get_IsVisible(out int isVisible);
        [PreserveSig] int put_IsVisible(int isVisible);
        [PreserveSig] int get_Bounds(out Native.RECT bounds);
        [PreserveSig] int put_Bounds(ref Native.RECT bounds);
        [PreserveSig] int get_ZoomFactor(out double zoomFactor);
        [PreserveSig] int put_ZoomFactor(double zoomFactor);
        [PreserveSig] int add_ZoomFactorChanged(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_ZoomFactorChanged(EventRegistrationToken token);
        [PreserveSig] int SetBoundsAndZoomFactor(ref Native.RECT bounds, double zoomFactor);
        [PreserveSig] int MoveFocus(int reason);
        [PreserveSig] int add_MoveFocusRequested(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_MoveFocusRequested(EventRegistrationToken token);
        [PreserveSig] int add_GotFocus(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_GotFocus(EventRegistrationToken token);
        [PreserveSig] int add_LostFocus(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_LostFocus(EventRegistrationToken token);
        [PreserveSig] int add_AcceleratorKeyPressed(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_AcceleratorKeyPressed(EventRegistrationToken token);
        [PreserveSig] int get_ParentWindow(out IntPtr parentWindow);
        [PreserveSig] int put_ParentWindow(IntPtr parentWindow);
        [PreserveSig] int NotifyParentWindowPositionChanged();
        [PreserveSig] int Close();
        [PreserveSig] int get_CoreWebView2(out ICoreWebView2 coreWebView2);
    }

    [ComImport, Guid("76eceacb-0462-4d94-ac83-423a6793775e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2
    {
        [PreserveSig] int get_Settings(out ICoreWebView2Settings settings);
        [PreserveSig] int get_Source([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int Navigate([MarshalAs(UnmanagedType.LPWStr)] string uri);
        [PreserveSig] int NavigateToString([MarshalAs(UnmanagedType.LPWStr)] string htmlContent);
        [PreserveSig] int add_NavigationStarting(ICoreWebView2NavigationStartingEventHandler handler, out EventRegistrationToken token);
        [PreserveSig] int remove_NavigationStarting(EventRegistrationToken token);
        [PreserveSig] int add_ContentLoading(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_ContentLoading(EventRegistrationToken token);
        [PreserveSig] int add_SourceChanged(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_SourceChanged(EventRegistrationToken token);
        [PreserveSig] int add_HistoryChanged(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_HistoryChanged(EventRegistrationToken token);
        [PreserveSig] int add_NavigationCompleted(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_NavigationCompleted(EventRegistrationToken token);
        [PreserveSig] int add_FrameNavigationStarting(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_FrameNavigationStarting(EventRegistrationToken token);
        [PreserveSig] int add_FrameNavigationCompleted(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_FrameNavigationCompleted(EventRegistrationToken token);
        [PreserveSig] int add_ScriptDialogOpening(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_ScriptDialogOpening(EventRegistrationToken token);
        [PreserveSig] int add_PermissionRequested(ICoreWebView2PermissionRequestedEventHandler handler, out EventRegistrationToken token);
        [PreserveSig] int remove_PermissionRequested(EventRegistrationToken token);
        [PreserveSig] int add_ProcessFailed(IntPtr handler, out EventRegistrationToken token);
        [PreserveSig] int remove_ProcessFailed(EventRegistrationToken token);
        [PreserveSig] int AddScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string javaScript, ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler handler);
        [PreserveSig] int RemoveScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string id);
        [PreserveSig] int ExecuteScript([MarshalAs(UnmanagedType.LPWStr)] string javaScript, ICoreWebView2ExecuteScriptCompletedHandler handler);
        [PreserveSig] int CapturePreview(int imageFormat, IntPtr imageStream, IntPtr handler);
        [PreserveSig] int Reload();
        [PreserveSig] int PostWebMessageAsJson([MarshalAs(UnmanagedType.LPWStr)] string webMessageAsJson);
        [PreserveSig] int PostWebMessageAsString([MarshalAs(UnmanagedType.LPWStr)] string webMessageAsString);
        [PreserveSig] int add_WebMessageReceived(ICoreWebView2WebMessageReceivedEventHandler handler, out EventRegistrationToken token);
        [PreserveSig] int remove_WebMessageReceived(EventRegistrationToken token);
        [PreserveSig] int CallDevToolsProtocolMethod([MarshalAs(UnmanagedType.LPWStr)] string methodName, [MarshalAs(UnmanagedType.LPWStr)] string parametersAsJson, IntPtr handler);
        [PreserveSig] int get_BrowserProcessId(out uint value);
        [PreserveSig] int get_CanGoBack(out int canGoBack);
        [PreserveSig] int get_CanGoForward(out int canGoForward);
        [PreserveSig] int GoBack();
        [PreserveSig] int GoForward();
        [PreserveSig] int GetDevToolsProtocolEventReceiver([MarshalAs(UnmanagedType.LPWStr)] string eventName, out IntPtr receiver);
        [PreserveSig] int Stop();
        [PreserveSig] int add_NewWindowRequested(ICoreWebView2NewWindowRequestedEventHandler handler, out EventRegistrationToken token);
    }

    [ComImport, Guid("e562e4f0-d7fa-43ac-8d71-c05150499f00"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Settings
    {
        [PreserveSig] int get_IsScriptEnabled(out int value);
        [PreserveSig] int put_IsScriptEnabled(int value);
        [PreserveSig] int get_IsWebMessageEnabled(out int value);
        [PreserveSig] int put_IsWebMessageEnabled(int value);
        [PreserveSig] int get_AreDefaultScriptDialogsEnabled(out int value);
        [PreserveSig] int put_AreDefaultScriptDialogsEnabled(int value);
        [PreserveSig] int get_IsStatusBarEnabled(out int value);
        [PreserveSig] int put_IsStatusBarEnabled(int value);
        [PreserveSig] int get_AreDevToolsEnabled(out int value);
        [PreserveSig] int put_AreDevToolsEnabled(int value);
        [PreserveSig] int get_AreDefaultContextMenusEnabled(out int value);
        [PreserveSig] int put_AreDefaultContextMenusEnabled(int value);
    }

    [ComImport, Guid("49511172-cc67-4bca-9923-137112f4c4cc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2ExecuteScriptCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, [MarshalAs(UnmanagedType.LPWStr)] string resultObjectAsJson);
    }

    // 注意：AddScriptToExecuteOnDocumentCreated 的第二参是完成回调（非 token）；
    // 误传 byref 结构体地址会被当 COM 指针解引用 → AccessViolation。
    [ComImport, Guid("b99369f3-9b11-47b5-bc6f-8e7895fcea17"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, [MarshalAs(UnmanagedType.LPWStr)] string id);
    }

    [ComImport, Guid("57213f19-00e6-49fa-8e07-898ea01ecbd2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebMessageReceivedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2WebMessageReceivedEventArgs args);
    }

    [ComImport, Guid("0f99a40c-e962-4207-9e92-e3d542eff849"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebMessageReceivedEventArgs
    {
        [PreserveSig] int get_Source([MarshalAs(UnmanagedType.LPWStr)] out string source);
        [PreserveSig] int get_WebMessageAsJson([MarshalAs(UnmanagedType.LPWStr)] out string webMessageAsJson);
        [PreserveSig] int TryGetWebMessageAsString([MarshalAs(UnmanagedType.LPWStr)] out string webMessageAsString);
    }

    // 114e(26 号文;用户 2026-09-19 拍板提前):麦克风权限。COREWEBVIEW2_PERMISSION_KIND_MICROPHONE = 1;
    // COREWEBVIEW2_PERMISSION_STATE_DEFAULT = 0 / ALLOW = 1 / DENY = 2。
    [ComImport, Guid("15e1c6a3-c72a-4df3-91d7-d097fbec6bfd"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2PermissionRequestedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2PermissionRequestedEventArgs args);
    }

    [ComImport, Guid("973ae2ef-ff18-4894-8fb2-3c758f046810"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2PermissionRequestedEventArgs
    {
        [PreserveSig] int get_Uri([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int get_PermissionKind(out int kind);
        [PreserveSig] int get_IsUserInitiated(out int isUserInitiated);
        [PreserveSig] int get_State(out int state);
        [PreserveSig] int put_State(int state);
        [PreserveSig] int GetDeferral(out IntPtr deferral);
    }

    [ComImport, Guid("d4c185fe-c81c-4989-97af-2d3fa7ab5651"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NewWindowRequestedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2NewWindowRequestedEventArgs args);
    }

    [ComImport, Guid("34acb11c-fc37-4418-9132-f9c21d1eafb9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NewWindowRequestedEventArgs
    {
        [PreserveSig] int get_Uri([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int put_NewWindow(IntPtr newWindow);
        [PreserveSig] int get_NewWindow(out IntPtr newWindow);
        [PreserveSig] int put_Handled(int handled);
    }

    [ComImport, Guid("9adbe429-f36d-432b-9ddc-f8881fbd76e3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NavigationStartingEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2NavigationStartingEventArgs args);
    }

    [ComImport, Guid("5b495469-e119-438a-9b18-7604f25f2e49"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NavigationStartingEventArgs
    {
        [PreserveSig] int get_Uri([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int get_IsUserInitiated(out int isUserInitiated);
        [PreserveSig] int get_IsRedirected(out int isRedirected);
        [PreserveSig] int get_RequestHeaders(out IntPtr requestHeaders);
        [PreserveSig] int get_Cancel(out int cancel);
        [PreserveSig] int put_Cancel(int cancel);
    }

    /* ============================ 后台服务宿主 ============================ */

    // node app/server.js serve —— 绑进 Job Object（KILL_ON_JOB_CLOSE）：
    // 普通关闭等待同一寿命 owner 的排空证明；崩溃/强退仍由已确认分配的外层 Job 收底。
    internal sealed class ServerHost : IDisposable
    {
        private readonly DesktopLifetimeHost lifetime = new DesktopLifetimeHost();
        private readonly StringBuilder stderrTail = new StringBuilder();
        public event Action<string> UrlReady;
        public event Action<int> Exited;
        public event Action<string> Observed;
        // 151 阶段 3A：服务在启动闸门处自动收尾上一次没完成的工作数据维护时，在 stderr 打一行固定标记
        // （14-main WORK_DATA_BOOT_HEALING_MARKER）。认到就通知窗口延长启动等待窗口（有自己的上限），
        // 免得 30 秒到点关窗、KILL_ON_JOB_CLOSE 把正在收尾的 doctor 一起杀掉。只触发一次。
        public const string BootHealingMarker = "RUYI-BOOT-HEALING v1";
        public event Action Healing;
        private int healingSeen;
        public bool Running { get { return lifetime.Running; } }
        public string StderrTail { get { lock(stderrTail) { return stderrTail.ToString(); } } }
        public ServerHost()
        {
            lifetime.UrlReady += delegate(string url) { var handler=UrlReady; if(handler!=null)handler(url); };
            lifetime.Exited += delegate(int code) { var handler=Exited; if(handler!=null)handler(code); };
            lifetime.Observed += delegate(string value) { var handler=Observed; if(handler!=null)handler(value); };
            lifetime.ErrorLine += delegate(string line)
            {
                lock(stderrTail) { stderrTail.AppendLine(line); if(stderrTail.Length>8000)stderrTail.Remove(0,stderrTail.Length-8000); }
                if (line != null && line.IndexOf(BootHealingMarker, StringComparison.Ordinal) >= 0
                    && System.Threading.Interlocked.Exchange(ref healingSeen, 1) == 0)
                {
                    var handler=Healing; if(handler!=null)handler();
                }
            };
        }
        public bool Start(string baseDir) { return lifetime.Start(baseDir, DesktopIsolation.ExplicitDataRoot()); }
        public System.Threading.Tasks.Task<bool> StopAsync() { return lifetime.StopAsync(); }
        public System.Threading.Tasks.Task<bool> ForceStopAsync() { return lifetime.ForceStopAsync(); }
        public bool MaintenanceRunning { get { return lifetime.MaintenanceRunning; } }
        public void Dispose() { lifetime.Dispose(); }
    }

    /* ============================ 「再等等 / 强制关闭」 ============================ */

    // 外壳手动排版、不跟 WinForms 的自动缩放走,所以这里自己按缩放倍数算,文字要多高就给多高。
    // 修前写死像素,缩放 150% 以上时后半句「已经保存的对话和文件不受影响」被切掉。
    internal sealed class ForceCloseDialog : Form
    {
        internal readonly Label Message = new Label();
        internal readonly Button Force = new Button(), Wait = new Button();
        private readonly Font font;
        internal ForceCloseDialog(bool waiting, double scale)
        {
            Func<int, int> px = delegate(int value) { return (int)Math.Round(value * scale); };
            font = new Font("Microsoft YaHei UI", (float)(12 * scale), FontStyle.Regular, GraphicsUnit.Pixel);
            AutoScaleMode = AutoScaleMode.None;
            Font = font;
            Text = "如意工作台";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterParent;
            MinimizeBox = MaximizeBox = ShowInTaskbar = false;
            Message.Text = waiting
                ? "后台收尾还没做完，可能有任务或工具停得慢。\n\n强制关闭会中断它们，已经保存的对话和文件不受影响。"
                : "后台收尾没有完成。\n\n强制关闭会中断仍在运行的任务，已经保存的对话和文件不受影响。";
            Message.UseCompatibleTextRendering = Force.UseCompatibleTextRendering = Wait.UseCompatibleTextRendering = false;   // 量和画用同一套,算出来的高度才准
            Message.Font = Force.Font = Wait.Font = font;   // 放进窗口之前就要量,还继承不到窗口的字体
            Message.AutoSize = false;
            Message.SetBounds(px(16), px(16), px(408), Message.GetPreferredSize(new Size(px(408), 0)).Height);
            Force.Text = "强制关闭";
            Force.DialogResult = DialogResult.OK;
            Wait.Text = waiting ? "再等等" : "先不关";
            Wait.DialogResult = DialogResult.Cancel;
            int right = px(424), top = Message.Bottom + px(16);
            foreach (Button button in new[] { Wait, Force })
            {
                int width = Math.Max(px(110), TextRenderer.MeasureText(button.Text, font).Width + px(20));
                button.SetBounds(right - width, top, width, px(30));
                right -= width + px(8);
            }
            ClientSize = new Size(px(440), top + px(30) + px(14));
            Controls.Add(Message);
            Controls.Add(Force);
            Controls.Add(Wait);
            AcceptButton = Wait;
            CancelButton = Wait;
        }
        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (disposing) font.Dispose();
        }
    }

    /* ============================ 原生标题栏（三键 / 拖动 / 双击最大化） ============================ */

    // 页面注入式标题栏与 app 内部 fixed/sticky 布局冲突（切顶、页面多出滚动条），
    // 改用原生 WinForms 标题栏：WebView 只画标题栏以下区域，页面零 CSS 侵入。
    // 右侧三键 GDI+ 自绘线形字形；标题栏空白区可拖动、双击最大化；
    // 左上图标取 exe 嵌入的 win32 图标，与任务栏/窗口图标一致。

    internal enum CaptionKind { Min, Max, Close }

    internal sealed class CaptionButton : Control
    {
        private readonly CaptionKind kind;
        private bool hovered;
        private bool showRestore;

        public CaptionButton(CaptionKind kind)
        {
            this.kind = kind;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint
                | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent; // 透出标题栏渐变与底边线，三键区不断线
            SetStyle(ControlStyles.Selectable, false); // 不抢 WebView 焦点
            Size = new Size(46, TitlePanel.HeightPx);
            TabStop = false;
        }

        public bool ShowRestore
        {
            get { return showRestore; }
            set { if (showRestore != value) { showRestore = value; Invalidate(); } }
        }

        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = false; Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            bool light = Parent is TitlePanel && ((TitlePanel)Parent).LightTheme;
            Color hoverBg = kind == CaptionKind.Close ? Color.FromArgb(232, 17, 35)
                : (light ? Color.FromArgb(223, 229, 238) : Color.FromArgb(38, 50, 78));
            if (hovered)
            {
                using (var b = new SolidBrush(hoverBg)) g.FillRectangle(b, ClientRectangle);
            }
            Color fg = (hovered && kind == CaptionKind.Close) ? Color.White
                : (light ? Color.FromArgb(55, 65, 81) : Color.FromArgb(207, 216, 236));
            using (var pen = new Pen(fg, 1f))
            {
                int cx = Width / 2, cy = Height / 2;
                if (kind == CaptionKind.Min)
                {
                    g.DrawLine(pen, cx - 5, cy, cx + 5, cy);
                }
                else if (kind == CaptionKind.Max && !showRestore)
                {
                    g.DrawRectangle(pen, cx - 5, cy - 5, 10, 10);
                }
                else if (kind == CaptionKind.Max)
                {
                    // 还原字形：前后交叠双方框（前框用底色填充遮挡后框线条）
                    g.DrawRectangle(pen, cx - 2, cy - 6, 8, 8);
                    using (var mask = new SolidBrush(hovered ? hoverBg : (light ? Color.FromArgb(238, 242, 248) : Color.FromArgb(16, 26, 48))))
                        g.FillRectangle(mask, cx - 5, cy - 3, 9, 8);
                    g.DrawRectangle(pen, cx - 5, cy - 3, 8, 8);
                }
                else
                {
                    g.DrawLine(pen, cx - 5, cy - 5, cx + 5, cy + 5);
                    g.DrawLine(pen, cx - 5, cy + 5, cx + 5, cy - 5);
                }
            }
        }
    }

    internal sealed class TitlePanel : Panel
    {
        public const int HeightPx = 36;

        public readonly CaptionButton MinButton = new CaptionButton(CaptionKind.Min);
        public readonly CaptionButton MaxButton = new CaptionButton(CaptionKind.Max);
        public readonly CaptionButton CloseButton = new CaptionButton(CaptionKind.Close);

        private string statusText = "服务启动中…";
        private bool statusOk;
        private bool light;

        public bool LightTheme { get { return light; } }

        public TitlePanel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint
                | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            // 位置/尺寸由 ShellForm.LayoutPanels 手动 SetBounds（不用 Dock，杜绝停靠顺序/DPI 缩放切顶）。
            Controls.Add(MinButton);
            Controls.Add(MaxButton);
            Controls.Add(CloseButton);
        }

        // 主题由页面经消息桥上报（跟随 app 的日夜切换）。
        public void SetLight(bool value)
        {
            if (light == value) return;
            light = value;
            Invalidate();
        }

        public void SetStatus(string text, bool ok)
        {
            statusText = text;
            statusOk = ok;
            Invalidate();
        }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            int w = ClientSize.Width;
            CloseButton.Location = new Point(w - 46, 0);
            MaxButton.Location = new Point(w - 92, 0);
            MinButton.Location = new Point(w - 138, 0);
        }

        // Let the parent handle caption hit-testing, including native double-click and drag.
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_NCHITTEST)
            {
                m.Result = (IntPtr)(-1); // HTTRANSPARENT; caption buttons keep their own hit tests.
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            var body = new Rectangle(0, 0, Width, Height);
            Color top = light ? Color.FromArgb(255, 255, 255) : Color.FromArgb(17, 26, 48);
            Color bottom = light ? Color.FromArgb(243, 245, 249) : Color.FromArgb(14, 21, 38);
            using (var bg = new System.Drawing.Drawing2D.LinearGradientBrush(body, top, bottom, 90f))
                g.FillRectangle(bg, body);
            Color edge = light ? Color.FromArgb(90, 168, 130, 47) : Color.FromArgb(71, 245, 196, 81);
            using (var pen = new Pen(edge)) // 品牌金底边
                g.DrawLine(pen, 0, Height - 1, Width, Height - 1);

            int x = 10;
            DrawLogo(g, x, (Height - 22) / 2, 22, light); // Feather 云标，与任务栏/侧栏同一几何
            x += 30;
            using (var titleFont = new Font("Microsoft YaHei UI", 9f, FontStyle.Bold))
            using (var smallFont = new Font("Microsoft YaHei UI", 8.5f, FontStyle.Regular))
            {
                const string title = "如意工作台 Ruyi Workbench";
                Color ink = light ? Color.FromArgb(31, 41, 55) : Color.FromArgb(207, 216, 236);
                Color muted = light ? Color.FromArgb(107, 114, 128) : Color.FromArgb(142, 160, 191);
                TextRenderer.DrawText(g, title, titleFont,
                    new Point(x, (Height - TextRenderer.MeasureText(g, title, titleFont).Height) / 2), ink);
                x += TextRenderer.MeasureText(g, title, titleFont).Width + 12;

                Color dotColor = statusOk
                    ? (light ? Color.FromArgb(23, 138, 94) : Color.FromArgb(57, 208, 160))
                    : muted;
                using (var dotBrush = new SolidBrush(dotColor))
                    g.FillEllipse(dotBrush, x, (Height - 7) / 2, 7, 7);
                x += 13;
                TextRenderer.DrawText(g, statusText, smallFont,
                    new Point(x, (Height - TextRenderer.MeasureText(g, statusText, smallFont).Height) / 2), muted);
            }
        }

        // Feather 云标（与 index.html 侧栏品牌标同一几何：
        //   path M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z + 金点 19.4,3.4 r1.5），
        //   24 单位网格按 size 缩放，GDI+ 弧线换算描边；明暗取各自品牌主/金色。
        internal static void DrawLogo(Graphics g, int x, int y, int size, bool light)
        {
            var sm = g.SmoothingMode;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            float k = size / 24f;
            Color qh = light ? Color.FromArgb(35, 80, 168) : Color.FromArgb(107, 143, 242); // --brand-qh
            Color au = light ? Color.FromArgb(217, 164, 65) : Color.FromArgb(242, 193, 78); // --brand-au

            using (var tile = RoundRect(new Rectangle(x, y, size, size), size * 3 / 10))
            using (var fill = new SolidBrush(Color.FromArgb(30, qh)))
                g.FillPath(fill, tile); // 极淡底砖，无描边（不产生周边留白）

            using (var cloud = new System.Drawing.Drawing2D.GraphicsPath())
            {
                cloud.AddLine(x + 18f * k, y + 10f * k, x + 16.74f * k, y + 10f * k);
                cloud.AddArc(x + 1f * k, y + 4f * k, 16f * k, 16f * k, -14.5f, -255.5f);
                cloud.AddLine(x + 9f * k, y + 20f * k, x + 18f * k, y + 20f * k);
                cloud.AddArc(x + 13f * k, y + 10f * k, 10f * k, 10f * k, 90f, -180f);
                cloud.CloseFigure();
                using (var pen = new Pen(qh, 1.5f * k))
                {
                    pen.StartCap = System.Drawing.Drawing2D.LineCap.Round;
                    pen.EndCap = System.Drawing.Drawing2D.LineCap.Round;
                    pen.LineJoin = System.Drawing.Drawing2D.LineJoin.Round;
                    g.DrawPath(pen, cloud);
                }
            }
            using (var dot = new SolidBrush(au))
                g.FillEllipse(dot, x + 17.9f * k, y + 1.9f * k, 3f * k, 3f * k);
            g.SmoothingMode = sm;
        }

        private static System.Drawing.Drawing2D.GraphicsPath RoundRect(Rectangle r, int radius)
        {
            var p = new System.Drawing.Drawing2D.GraphicsPath();
            int d = radius * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }

    /* ============================ 主窗口 ============================ */

    internal sealed class ShellForm : Form
    {
        private const int TitlebarHeight = 36;
        private const int ResizeBorder = 6;

        private readonly ServerHost server;
        private readonly Panel webPanel = new Panel();
        private TitlePanel titlePanel;
        private ICoreWebView2Controller controller;
        private ICoreWebView2 webView;
        private bool webViewReady;      // WebView2 控制器就绪
        private bool browserFallback;   // 运行时缺失 → 默认浏览器降级
        private string serverUrl;       // 服务真实监听地址
        private bool navigated;
        private NotifyIcon trayIcon;
        private readonly System.Threading.Timer bootTimer;
        private bool bootFailureShown;  // 服务没起来时只弹一次:OnServerExited 与 OnBootTimeout 共用(只在 UI 线程读写)

        // COM 回调对象必须强引用存活（CCW 被 GC 会崩）。
        private EnvHandler envHandler;
        private CtrlHandler ctrlHandler;
        private NewWinHandler newWinHandler;
        private NavHandler navHandler;     // 窗口里只留工作台自己的页面
        private PermHandler permHandler;   // 114e:麦克风权限(只放行本机工作台自己的源)
        private AddScriptHandler addScriptHandler;
        private MsgHandler msgHandler;

        private bool themeLight;    // 当前宿主主题（默认暗）
        private bool themeApplied;
        private Icon themeIcon;
        private bool nativeRoundedCorners;

        public ShellForm(ServerHost serverHost)
        {
            AutoScaleMode = AutoScaleMode.None; // 手动布局：不受自动缩放影响，杜绝标题栏/内容错位切顶
            server = serverHost;
            Text = "如意工作台 Ruyi Workbench";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(14, 21, 38); // 墨底，首帧不闪白
            MinimumSize = new Size(760, 480);
            var area = Screen.GetWorkingArea(this);
            Size = new Size(Math.Min(1280, area.Width * 4 / 5), Math.Min(820, area.Height * 4 / 5));

            webPanel.BackColor = BackColor;
            webPanel.Resize += delegate { SyncWebViewBounds(); };

            // 原生标题栏：右侧三键，空白区可拖动/双击最大化；状态点反映服务状态。
            titlePanel = new TitlePanel();
            titlePanel.MinButton.Click += delegate { WindowState = FormWindowState.Minimized; };
            titlePanel.MaxButton.Click += delegate { ToggleMaximize(); };
            titlePanel.CloseButton.Click += delegate { Close(); };

            Controls.Add(titlePanel);
            Controls.Add(webPanel);
            LayoutPanels(); // 手动 SetBounds：标题栏固定顶 36px，WebView 紧贴其下（不依赖 Dock 停靠顺序）

            ApplyTheme(false); // 默认暗色；页面就绪后经主题桥上报，随 app 日夜切换

            bootTimer = new System.Threading.Timer(OnBootTimeout, null, 30000, System.Threading.Timeout.Infinite);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                // Keep native taskbar minimize/restore, resizing and system commands.
                cp.Style |= 0x00020000 | 0x00010000 | 0x00080000 | 0x00040000;
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyWindowCorners();
            InitWebView();
        }

        /* ---------- WebView2 初始化 ---------- */

        private void InitWebView()
        {
            if (browserFallback) return;   // 已经改用默认浏览器:收掉任务栏按钮会重建窗口句柄、又走到这里,不再起一遍
            string userData = DesktopIsolation.WebViewUserData();
            try { Directory.CreateDirectory(userData); } catch { /* 创建失败时交给运行时自身报错 */ }

            envHandler = new EnvHandler(this);
            int hr;
            try
            {
                hr = Native.CreateCoreWebView2EnvironmentWithOptions(null, userData, IntPtr.Zero, envHandler);
            }
            catch (DllNotFoundException)
            {
                hr = unchecked((int)0x8007007E); // 找不到 WebView2Loader.dll → 按运行时缺失降级
            }
            // 这里还在创建窗口句柄的途中:当场降级,收掉任务栏按钮时建到一半的句柄就重建,一路递归到栈溢出 —— 没有运行时的
            // 机器每次启动都在提示框之后直接消失。排进消息循环再降级。
            if (hr < 0) { int code = hr; BeginInvoke((Action)delegate { EnterBrowserFallback(code, "env-create"); }); }
        }

        internal void OnEnvironmentReady(int errorCode, ICoreWebView2Environment env)
        {
            if (IsDisposed) return;
            if (errorCode < 0 || env == null)
            {
                EnterBrowserFallback(errorCode, "env-ready");
                return;
            }
            ctrlHandler = new CtrlHandler(this);
            int hr = env.CreateCoreWebView2Controller(webPanel.Handle, ctrlHandler);
            if (hr < 0) EnterBrowserFallback(hr, "controller-create");
        }

        internal void OnControllerReady(int errorCode, ICoreWebView2Controller ctrl)
        {
            if (IsDisposed) return;
            if (errorCode < 0 || ctrl == null)
            {
                EnterBrowserFallback(errorCode, "controller-ready");
                return;
            }
            controller = ctrl;
            ICoreWebView2 core;
            if (ctrl.get_CoreWebView2(out core) < 0 || core == null)
            {
                EnterBrowserFallback(0, "core-object");
                return;
            }
            webView = core;

            ICoreWebView2Settings settings;
            if (core.get_Settings(out settings) == 0 && settings != null)
                settings.put_IsStatusBarEnabled(0);

            EventRegistrationToken token;
            newWinHandler = new NewWinHandler(this);
            core.add_NewWindowRequested(newWinHandler, out token);
            // 上面那条只管「要开新窗口」的链接;这一条管把当前页面换掉的(图里的热区、表单、拖进来的文件……):窗口没有地址栏,
            // 换上来的外来页面看着就像如意自己的。
            navHandler = new NavHandler(this);
            core.add_NavigationStarting(navHandler, out token);

            // 114e:输入框麦克风(127 波 114c-①)在浏览器里能用、在这个窗口里不能 —— 修前 PermissionRequested 没有处理器,
            // 麦克风请求落到 WebView2 的缺省处理上,录音按钮停在「请求中」或直接被拒。这里只放行一件事:
            // 【麦克风】且请求源【恰好是】本服务的地址(协议＋主机＋端口逐项相同)。其余一切权限、其余一切源保持缺省。
            permHandler = new PermHandler(this);
            core.add_PermissionRequested(permHandler, out token);

            // 主题桥：每个文档创建前注入监听脚本，页面上报 light/dark → 宿主标题栏/背景/图标同步。
            addScriptHandler = new AddScriptHandler();
            core.AddScriptToExecuteOnDocumentCreated(ThemeScript.Install, addScriptHandler);
            msgHandler = new MsgHandler(this);
            core.add_WebMessageReceived(msgHandler, out token);

            // 服务就绪前先铺占位页：旋转圈 + Feather 云标（无文字）；margin-top 补偿标题栏高度使视觉居中。
            core.NavigateToString(
                "<!doctype html><html><head><meta charset='utf-8'><style>"
                + ":root{--qh:#6b8ff2;--au:#f2c14e;--bg:#0e1526;--ring:rgba(107,143,242,.15)}"
                + "body[data-theme='light']{--qh:#2350a8;--au:#d9a441;--bg:#f3f5f9;--ring:rgba(35,80,168,.15)}"
                + "body{margin:0;background:var(--bg);height:100vh;display:flex;align-items:center;justify-content:center}"
                + "@keyframes ruyispin{to{transform:rotate(360deg)}}"
                + ".ring{position:relative;width:88px;height:88px;margin-top:36px}"
                + ".spin{position:absolute;left:0;top:0;box-sizing:border-box;width:88px;height:88px;border-radius:50%;"
                + "border:3px solid var(--ring);border-top-color:var(--qh);border-right-color:var(--au);"
                + "animation:ruyispin 1.1s linear infinite}"
                + ".mark{position:absolute;left:18px;top:18px}"
                + "</style></head><body>"
                + "<script>var t=null;try{t=localStorage.getItem('wcw.theme');}catch(e){}"
                + "if(t!=='light'&&t!=='dark'){t=document.documentElement.getAttribute('data-theme');}"
                + "if(t!=='light'&&t!=='dark'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches){t='light';}"
                + "if(t==='light'||t==='dark'){document.body.setAttribute('data-theme',t);}</script>"
                + "<div class='ring'><div class='spin'></div>"
                + "<svg class='mark' width='52' height='52' viewBox='0 0 24 24' fill='none' stroke-width='1.5' "
                + "stroke-linecap='round' stroke-linejoin='round'>"
                + "<path stroke='var(--qh)' d='M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z'/>"
                + "<circle fill='var(--au)' stroke='none' cx='19.4' cy='3.4' r='1.5'/></svg>"
                + "</div></body></html>");
            webPanelHandle = webPanel.Handle; // 记下 controller 绑定的父句柄，供 SyncWebViewBounds 检测 RecreateHandle
            SyncWebViewBounds();
            controller.put_IsVisible(1); // 显式可见：某些状态变化（最大化/DPI）路径会令 controller 隐藏
            webViewReady = true;
            MaybeNavigate();
        }

        /* 118c: WebView2 失败原因的人话映射。
           改之前这里把 HRESULT 直接拼进提示（「WebView2 初始化失败 (0x80070005)」），对不写代码的用户
           等于没说。现在先把错误码归成三类，每类给一句能读懂的话；原始 0x 码只留在末尾的技术详情行，
           供支持排查。三类分别是：组件缺失 / 被策略禁用 / 其它未知失败。
           说明：本仓库的 e2e 不跑 C#，所以三条分支与两个映射函数由 dev-harness/start-experience.static.e2e.js
           钉住；编译由 desktop/build-desktop.ps1（release-dryrun 的 ①.5 步）验证。真正的弹窗文案只有在
           一台没装、或被策略禁用 WebView2 的机器上才会出现，那部分仍需人工走查。 */
        internal const string WebViewFallbackRuntimeMissing = "runtime-missing";
        internal const string WebViewFallbackPolicyBlocked = "policy-blocked";
        internal const string WebViewFallbackUnknown = "unknown";

        internal static string WebViewFallbackKind(int hr)
        {
            // 组件根本不在：找不到 WebView2Loader.dll / 找不到文件 / COM 类未注册（未装 Runtime）。
            if (hr == unchecked((int)0x8007007E) || hr == unchecked((int)0x80070002)
                || hr == unchecked((int)0x8007007F) || hr == unchecked((int)0x80040154)) return WebViewFallbackRuntimeMissing;
            // 组件在，但被拦住：访问被拒 / 被组策略禁用 / 需要管理员。
            if (hr == unchecked((int)0x80070005) || hr == unchecked((int)0x800704EC)
                || hr == unchecked((int)0x80070522)) return WebViewFallbackPolicyBlocked;
            return WebViewFallbackUnknown;
        }

        internal static string WebViewFallbackMessage(int hr, string stage)
        {
            string kind = WebViewFallbackKind(hr);
            string head;
            if (kind == WebViewFallbackRuntimeMissing)
            {
                head = "系统缺少 WebView2 组件，已改用默认浏览器打开，功能不受影响。";
            }
            else if (kind == WebViewFallbackPolicyBlocked)
            {
                head = "这台电脑的安全策略禁用了 WebView2 组件，已改用默认浏览器打开，功能不受影响。\n"
                    + "如果需要独立窗口，请把这句话转给 IT：需要允许 Microsoft Edge WebView2 Runtime 运行。";
            }
            else
            {
                head = "WebView2 组件这次没能启动，已改用默认浏览器打开，功能不受影响。";
            }
            return head + "\n\n"
                + "本窗口会收进托盘，右键托盘图标可以退出（退出会一并关闭后台服务）。\n"
                + "技术详情（支持排查用）：" + stage + " 0x" + hr.ToString("X8");
        }

        private void EnterBrowserFallback(int hr, string stage)
        {
            if (browserFallback || IsDisposed) return;
            browserFallback = true;
            Show(); // 确保有可见窗口承载提示
            var msg = WebViewFallbackMessage(hr, stage);
            MessageBox.Show(this, msg, "如意工作台", MessageBoxButtons.OK, MessageBoxIcon.Information);
            Visible = false;
            ShowInTaskbar = false;
            EnsureTrayIcon();
            MaybeNavigate(); // serverUrl 到达后开浏览器
        }

        private void EnsureTrayIcon()
        {
            if (trayIcon != null) return;
            trayIcon = new NotifyIcon();
            trayIcon.Text = "如意工作台 Ruyi Workbench";
            trayIcon.Icon = Icon ?? SystemIcons.Application;
            var menu = new ContextMenuStrip();
            var open = new ToolStripMenuItem("在浏览器中打开");
            open.Click += delegate { OpenInDefaultBrowser(); };
            var exit = new ToolStripMenuItem("退出（关闭服务）");
            exit.Click += delegate { Close(); };
            menu.Items.Add(open);
            menu.Items.Add(exit);
            trayIcon.ContextMenuStrip = menu;
            trayIcon.DoubleClick += delegate { if (browserFallback) OpenInDefaultBrowser(); else ActivateShellWindow(); };
            trayIcon.BalloonTipClicked += delegate { ActivateShellWindow(); };
            trayIcon.Visible = true;
        }

        private void ActivateShellWindow()
        {
            if (IsDisposed || browserFallback) { OpenInDefaultBrowser(); return; }
            ShowInTaskbar = true;
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            EnsureWindowVisible();
            Activate();
            BringToFront();
        }

        private void ShowDesktopNotification(string title, string body)
        {
            if (IsDisposed) return;
            EnsureTrayIcon();
            trayIcon.BalloonTipTitle = string.IsNullOrWhiteSpace(title) ? "如意工作台" : title;
            trayIcon.BalloonTipText = string.IsNullOrWhiteSpace(body) ? "任务正在等待你的处理。" : body;
            trayIcon.BalloonTipIcon = ToolTipIcon.Info;
            trayIcon.ShowBalloonTip(10000);
        }

        /* ---------- 114e:麦克风只放行本机工作台自己的源 ---------- */

        internal bool IsOwnWorkbenchOrigin(string uri)
        {
            if (string.IsNullOrEmpty(serverUrl) || string.IsNullOrEmpty(uri)) return false;
            Uri own, asked;
            if (!Uri.TryCreate(serverUrl, UriKind.Absolute, out own) || !Uri.TryCreate(uri, UriKind.Absolute, out asked)) return false;
            return string.Equals(own.Scheme, asked.Scheme, StringComparison.OrdinalIgnoreCase)
                && string.Equals(own.Host, asked.Host, StringComparison.OrdinalIgnoreCase)
                && own.Port == asked.Port;
        }

        // 窗口里只留工作台自己的页面。占位页由 NavigateToString 铺,报上来的地址是 data:(网页自己发不出换整页的 data:,
        // 浏览器不许);blob: 只认工作台自己做的。
        internal bool StaysInWindow(string uri)
        {
            if (string.IsNullOrEmpty(uri)) return false;
            if (uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) return true;
            if (uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase)) uri = uri.Substring(5);
            return IsOwnWorkbenchOrigin(uri);
        }

        /* ---------- 服务地址就绪 → 导航 ---------- */

        public void OnServerUrl(string url)
        {
            if (IsDisposed) return;
            serverUrl = url;
            titlePanel.SetStatus("已连接", true);
            bootTimer.Dispose();
            MaybeNavigate();
        }

        /* 用户首启走查（2026-09-19）：修前 navigated 在检查 webViewReady【之前】就置真 —— 服务地址先到、WebView2 还没好
           （首启要新建 EBWebView 用户目录，常比服务慢）时这一发空转；等 WebView2 好了 OnControllerReady 再调本函数，
           又被 navigated 挡掉，窗口永远停在占位转圈页，标题栏却写着「已连接」。现在只有真的发出了导航（或交给了默认
           浏览器）才记 navigated。desktop-shell.static 钉这个次序。 */
        private void MaybeNavigate()
        {
            if (navigated || string.IsNullOrEmpty(serverUrl)) return;
            if (browserFallback)
            {
                navigated = true;
                OpenInDefaultBrowser();
                return;
            }
            if (!webViewReady) return;
            navigated = true;
            webView.Navigate(serverUrl);
        }

        // 151 阶段 3A：服务自动收尾时的启动等待上限（从认到标记那一刻起算）。服务那边整次自动收尾自带 300 秒上限
        // （14-main WORK_DATA_BOOT_HEAL_BUDGET_MS），这里多留一分钟给收尾之后的普通启动。
        internal const int HealingBootWindowMs = 360000;
        private readonly Stopwatch healingElapsed = new Stopwatch();
        private bool bootHealing;   // 只在 UI 线程读写

        public void OnServerHealing()
        {
            if (IsDisposed || bootHealing || bootFailureShown || !string.IsNullOrEmpty(serverUrl)) return;
            bootHealing = true;
            healingElapsed.Start();
            titlePanel.SetStatus("正在自动收尾上一次的工作数据维护，请稍候（最长约 6 分钟）…", false);
            try { bootTimer.Change(HealingBootWindowMs, System.Threading.Timeout.Infinite); } catch (ObjectDisposedException) { /* 已就绪 */ }
        }

        private void OnBootTimeout(object state)
        {
            if (IsDisposed) return;
            if (!string.IsNullOrEmpty(serverUrl)) return;
            BeginInvoke((Action)delegate
            {
                if (!string.IsNullOrEmpty(serverUrl) || IsDisposed || bootFailureShown) return;
                if (!bootHealing)
                {
                    titlePanel.SetStatus("后台服务仍在启动，历史数据较多时可能需要更长时间。可继续等待或关闭窗口。", false);
                    return;
                }
                // A callback queued by the ordinary timer may arrive after the healing marker.
                int remaining = HealingBootWindowMs - (int)Math.Min(HealingBootWindowMs, healingElapsed.ElapsedMilliseconds);
                if (remaining > 0)
                {
                    bootTimer.Change(remaining, System.Threading.Timeout.Infinite);
                    return;
                }
                bootFailureShown = true;
                string tail = server.StderrTail.Trim();
                string detail = tail.Length > 0 ? "\n\n服务输出：\n" + tail : "";
                string what = "后台服务自动收尾后仍未就绪（已等待约 6 分钟）。";
                MessageBox.Show(this, what + detail, "如意工作台",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            });
        }

        public void OnServerExited(int code)
        {
            if (IsDisposed) return;
            BeginInvoke((Action)delegate
            {
                if (IsDisposed) return;
                titlePanel.SetStatus("服务已停止 (exit " + code + ")", false);
                if (string.IsNullOrEmpty(serverUrl) && !bootFailureShown)
                {
                    // 服务先于地址就绪就退出了:这一条就是启动失败的提示。修前它弹完,30 秒后 OnBootTimeout 又弹一次
                    // 「30 秒内未就绪」并关窗;现在两处共用 bootFailureShown,只弹一次,弹窗关掉后收窗(没有页面可显示)。
                    bootFailureShown = true;
                    string tail = server.StderrTail.Trim();
                    string detail = tail.Length > 0 ? "\n\n服务输出：\n" + tail : "";
                    MessageBox.Show(this, "后台服务已退出（exit " + code + "）。" + detail, "如意工作台",
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    if (string.IsNullOrEmpty(serverUrl) && !IsDisposed) Close();
                }
            });
        }

        /* ---------- 标题栏动作 ---------- */

        private void ToggleMaximize()
        {
            WindowState = WindowState == FormWindowState.Maximized
                ? FormWindowState.Normal
                : FormWindowState.Maximized;
        }

        private void OpenInDefaultBrowser()
        {
            if (string.IsNullOrEmpty(serverUrl)) return;
            OpenExternalUri(serverUrl);
        }

        private static bool TryNormalizeExternalUri(string raw, out string safeUri)
        {
            safeUri = null;
            Uri parsed;
            if (string.IsNullOrWhiteSpace(raw) || !Uri.TryCreate(raw, UriKind.Absolute, out parsed)) return false;
            string scheme = parsed.Scheme.ToLowerInvariant();
            if (scheme != Uri.UriSchemeHttp && scheme != Uri.UriSchemeHttps && scheme != Uri.UriSchemeMailto) return false;
            safeUri = parsed.AbsoluteUri;
            return true;
        }

        private static bool TryLaunchSystemUri(string uri)
        {
            try
            {
                // Windows Shell 按 URI 的系统关联打开：http(s) 使用当前默认浏览器，mailto 使用默认邮件程序。
                var startInfo = new ProcessStartInfo(uri);
                startInfo.UseShellExecute = true;
                Process.Start(startInfo);
                return true;
            }
            catch { return false; }
        }

        internal static Func<string, bool> LaunchUri = TryLaunchSystemUri;   // 测试在这里换成只记地址的替身,不真开浏览器

        internal void OpenExternalUri(string raw)
        {
            string safeUri;
            if (!TryNormalizeExternalUri(raw, out safeUri)) return;
            if (LaunchUri(safeUri)) return;
            ShowExternalLinkFallback(safeUri);
        }

        private void ShowExternalLinkFallback(string uri)
        {
            using (var dialog = new Form())
            using (var message = new Label())
            using (var urlBox = new TextBox())
            using (var retry = new Button())
            using (var copy = new Button())
            using (var close = new Button())
            {
                dialog.Text = "无法打开外部链接";
                dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
                dialog.StartPosition = FormStartPosition.CenterParent;
                dialog.ClientSize = new Size(560, 150);
                dialog.MinimizeBox = false;
                dialog.MaximizeBox = false;
                dialog.ShowInTaskbar = false;

                message.Text = "系统默认程序未能打开此链接。你可以重试、复制链接，或直接关闭此窗口。";
                message.AutoSize = false;
                message.SetBounds(16, 14, 528, 36);

                urlBox.ReadOnly = true;
                urlBox.Text = uri;
                urlBox.SetBounds(16, 52, 528, 24);

                retry.Text = "用默认程序重试";
                retry.SetBounds(274, 100, 126, 30);
                retry.Click += delegate
                {
                    if (TryLaunchSystemUri(uri)) dialog.Close();
                    else System.Media.SystemSounds.Exclamation.Play();
                };

                copy.Text = "复制链接";
                copy.SetBounds(166, 100, 96, 30);
                copy.Click += delegate
                {
                    try { Clipboard.SetText(uri); }
                    catch { System.Media.SystemSounds.Exclamation.Play(); }
                };

                close.Text = "关闭";
                close.DialogResult = DialogResult.Cancel;
                close.SetBounds(412, 100, 132, 30);

                dialog.Controls.Add(message);
                dialog.Controls.Add(urlBox);
                dialog.Controls.Add(retry);
                dialog.Controls.Add(copy);
                dialog.Controls.Add(close);
                dialog.AcceptButton = retry;
                dialog.CancelButton = close;
                dialog.ShowDialog(this);
            }
        }

        /* ---------- 布局：手动 SetBounds（无边框窗口缩放 + WebView 贴合） ---------- */

        // WM_DPICHANGED supplies a suggested physical-pixel rectangle in lParam. WinForms does not
        // reliably apply it for a borderless PerMonitorV2 form, so consume it ourselves and clamp it to
        // the monitor's current working area. This also recovers a window left on a disconnected screen.
        private Rectangle SuggestedDpiBounds(IntPtr lParam)
        {
            if (lParam == IntPtr.Zero) return Rectangle.Empty;
            try
            {
                var r = (Native.RECT)Marshal.PtrToStructure(lParam, typeof(Native.RECT));
                int width = r.right - r.left;
                int height = r.bottom - r.top;
                return width > 0 && height > 0 ? new Rectangle(r.left, r.top, width, height) : Rectangle.Empty;
            }
            catch { return Rectangle.Empty; }
        }

        private Rectangle ClampWindowBoundsToWorkingArea(Rectangle wanted)
        {
            Rectangle candidate = wanted;
            if (candidate.Width <= 0 || candidate.Height <= 0) candidate = Bounds;
            Rectangle area = Screen.FromRectangle(candidate).WorkingArea;
            int maxWidth = Math.Max(1, area.Width);
            int maxHeight = Math.Max(1, area.Height);
            int minWidth = Math.Min(Math.Max(1, MinimumSize.Width), maxWidth);
            int minHeight = Math.Min(Math.Max(1, MinimumSize.Height), maxHeight);
            int width = Math.Max(minWidth, Math.Min(candidate.Width, maxWidth));
            int height = Math.Max(minHeight, Math.Min(candidate.Height, maxHeight));

            // Keep a grab area and title bar reachable even if the old position was mostly off-screen.
            int visibleWidth = Math.Min(160, width);
            int visibleHeight = Math.Min(TitlebarHeight, height);
            int x = Math.Max(area.Left - width + visibleWidth, Math.Min(candidate.Left, area.Right - visibleWidth));
            int y = Math.Max(area.Top, Math.Min(candidate.Top, area.Bottom - visibleHeight));
            return new Rectangle(x, y, width, height);
        }

        private void EnsureWindowVisible()
        {
            if (IsDisposed || WindowState == FormWindowState.Maximized) return;
            Rectangle safe = ClampWindowBoundsToWorkingArea(Bounds);
            Rectangle current = Bounds;
            if (safe.X != current.X || safe.Y != current.Y || safe.Width != current.Width || safe.Height != current.Height)
                SetBounds(safe.X, safe.Y, safe.Width, safe.Height);
        }

        private void LayoutPanels()
        {
            if (titlePanel == null) return; // 构造期设 MinimumSize/Size 会提前触发 OnSizeChanged
            int w = ClientSize.Width, h = ClientSize.Height;
            // WebView2 is a child HWND. If it covers the outermost pixels it receives hit-testing before
            // the form, so WM_NCHITTEST on the shell never sees the pointer. Reserve one native resize
            // band around the content in restored mode; that makes all four edges/corners reliably
            // draggable and also gives the rounded shell a quiet visual frame.
            int inset = WindowState == FormWindowState.Maximized ? 0 : ResizeBorder;
            int innerW = Math.Max(0, w - inset * 2);
            titlePanel.SetBounds(inset, inset, innerW, TitlebarHeight);
            webPanel.SetBounds(inset, inset + TitlebarHeight, innerW, Math.Max(0, h - TitlebarHeight - inset * 2));
        }

        private IntPtr webPanelHandle; // controller 绑定的父句柄；RecreateHandle 会换走它

        private void SyncWebViewBounds()
        {
            if (controller == null) return;
            // 兜底：若 webPanel 句柄被 RecreateHandle 换掉（DPI 变化等其他路径），把 controller
            // 重新父到新句柄，否则 controller 孤立、页面消失。WM_DPICHANGED 已避免触发 RecreateHandle，
            // 此处仅防御其余路径（如 WM_DISPLAYCHANGE 后的内部重建）。
            if (webPanelHandle != IntPtr.Zero && webPanelHandle != webPanel.Handle)
            {
                try { controller.put_ParentWindow(webPanel.Handle); }
                catch { /* 接口失败时忽略，保留旧绑定，避免抛出中断布局 */ }
            }
            webPanelHandle = webPanel.Handle;
            // manifest 声明 DPI 感知（PerMonitorV2/PMv1）→ ClientSize 即物理像素，put_Bounds 直接用。
            var r = new Native.RECT();
            r.left = 0;
            r.top = 0; // bounds 相对 webPanel 客户区（原生标题栏之下）
            r.right = Math.Max(0, webPanel.ClientSize.Width);
            r.bottom = Math.Max(0, webPanel.ClientSize.Height);
            controller.put_Bounds(ref r);
            controller.NotifyParentWindowPositionChanged();
        }

        protected override void OnResizeEnd(EventArgs e) { base.OnResizeEnd(e); SyncWebViewBounds(); }
        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            UpdateFallbackWindowRegion();
            LayoutPanels();
            SyncWebViewBounds();
            if (titlePanel != null)
                titlePanel.MaxButton.ShowRestore = WindowState == FormWindowState.Maximized;
        }

        // Windows 11 supplies smooth antialiased corners through DWM. Windows 10 does not understand
        // attribute 33, so keep a small GraphicsPath region fallback there. Maximized windows remain
        // square and fill the monitor work area as users expect.
        private void ApplyWindowCorners()
        {
            int preference = Native.DWMWCP_ROUND;
            try
            {
                nativeRoundedCorners = Native.DwmSetWindowAttribute(Handle,
                    Native.DWMWA_WINDOW_CORNER_PREFERENCE, ref preference, sizeof(int)) == 0;
            }
            catch (DllNotFoundException) { nativeRoundedCorners = false; }
            catch (EntryPointNotFoundException) { nativeRoundedCorners = false; }
            UpdateFallbackWindowRegion();
        }

        private void UpdateFallbackWindowRegion()
        {
            if (!IsHandleCreated) return;
            if (nativeRoundedCorners || WindowState == FormWindowState.Maximized)
            {
                Region old = Region;
                Region = null;
                if (old != null) old.Dispose();
                return;
            }
            int radius = 12;
            try { radius = Math.Max(10, (int)Math.Round(12.0 * Native.GetDpiForWindow(Handle) / 96.0)); }
            catch { /* 96-DPI fallback */ }
            var rect = new Rectangle(0, 0, Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height));
            int d = Math.Min(radius * 2, Math.Min(rect.Width, rect.Height));
            using (var path = new System.Drawing.Drawing2D.GraphicsPath())
            {
                path.AddArc(rect.Left, rect.Top, d, d, 180, 90);
                path.AddArc(rect.Right - d, rect.Top, d, d, 270, 90);
                path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
                path.AddArc(rect.Left, rect.Bottom - d, d, d, 90, 90);
                path.CloseFigure();
                Region old = Region;
                Region = new Region(path);
                if (old != null) old.Dispose();
            }
        }

        /* ---------- 主题：页面上报 light/dark → 标题栏/背景/窗口图标同步 ---------- */

        internal void OnWebMessage(string json)
        {
            if (IsDisposed || string.IsNullOrEmpty(json)) return;
            if (json.IndexOf("\"ruyiTheme\":\"light\"", StringComparison.Ordinal) >= 0) ApplyTheme(true);
            else if (json.IndexOf("\"ruyiTheme\":\"dark\"", StringComparison.Ordinal) >= 0) ApplyTheme(false);
            try
            {
                var root = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
                object value;
                if (root != null && root.TryGetValue("ruyiNotification", out value))
                {
                    var notice = value as Dictionary<string, object>;
                    object title, body;
                    string titleText = notice != null && notice.TryGetValue("title", out title) ? Convert.ToString(title) : "";
                    string bodyText = notice != null && notice.TryGetValue("body", out body) ? Convert.ToString(body) : "";
                    ShowDesktopNotification(titleText, bodyText);
                }
                if (root != null && root.TryGetValue("ruyiReturnHome", out value)
                    && Convert.ToBoolean(value) && webView != null && !string.IsNullOrEmpty(serverUrl))
                {
                    webView.Navigate(serverUrl);
                }
            }
            catch { /* malformed or unrelated page message */ }
        }

        private void ApplyTheme(bool light)
        {
            if (IsDisposed || (themeApplied && themeLight == light)) return;
            themeApplied = true;
            themeLight = light;
            titlePanel.SetLight(light);
            Color bg = light ? Color.FromArgb(243, 245, 249) : Color.FromArgb(14, 21, 38);
            BackColor = bg;
            webPanel.BackColor = bg;
            Icon old = themeIcon;
            themeIcon = BuildIcon(light);
            Icon = themeIcon;
            if (trayIcon != null) trayIcon.Icon = themeIcon;
            if (old != null) old.Dispose();
        }

        // 运行时窗口图标：32x32 现画 Feather 云标（与标题栏/侧栏/ico 同一几何），随主题重画。
        private static Icon BuildIcon(bool light)
        {
            using (var bmp = new Bitmap(32, 32, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                    g.Clear(Color.Transparent);
                    TitlePanel.DrawLogo(g, 0, 0, 32, light);
                }
                IntPtr h = bmp.GetHicon();
                try { return (Icon)Icon.FromHandle(h).Clone(); }
                finally { Native.DestroyIcon(h); }
            }
        }

        // DPI 变化经 WndProc 的 WM_DPICHANGED 处理（兼容旧版 WinForms 引用）。

        // 无边框窗口的可缩放边角：WM_NCHITTEST 命中 6px 边带 → 系统原生缩放体验。
        // 边带判定必须前置自行返回：WebView 子窗口覆盖全客户区时 DefWindowProc 返回
        // HTTRANSPARENT 而非 HTCLIENT，依赖其结果会让边带判定永远走不到。
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x0016 && m.WParam != IntPtr.Zero) EndSession(); // WM_ENDSESSION; WParam 0 means the shutdown was cancelled
            // Retain the custom title bar while exposing a normal resizable window to Windows.
            if (m.Msg == 0x0083) // WM_NCCALCSIZE
            {
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == Native.WM_NCACTIVATE)
            {
                // 无边框壳：非客户区已被 WM_NCCALCSIZE 清零，但激活状态切换（最大化时点开别的程序）时
                // DefWindowProc 仍按旧式框架重画一圈非客户区——画在客户区边缘上，就是边缘的碎线/残影。
                // lParam = -1：只更新激活状态、不重画非客户区（Chromium / Windows Terminal 同款做法）。
                m.LParam = new IntPtr(-1);
                base.WndProc(ref m);
                return;
            }
            if (m.Msg == Native.WM_DPICHANGED)
            {
                // 不调 base.WndProc：PerMonitorV2 下 base 会触发 OnDpiChanged -> RecreateHandle，
                // 销毁并重建 webPanel.Handle；而 WebView2 controller 创建时（见 OnControllerReady）
                // 绑定的是旧 Handle，RecreateHandle 后 controller 孤立 -> 多屏跨 DPI
                // （如笔记本 100% 接外显 150%）时页面永久消失（两个屏都看不到内容）。
                // 本壳手动布局（AutoScaleMode.None + LayoutPanels SetBounds），不依赖 WinForms
                // 自动 DPI 缩放，故自行应用建议边界 + 重排 WebView 即可。
                Rectangle suggested = SuggestedDpiBounds(m.LParam);
                if (WindowState != FormWindowState.Maximized)
                {
                    if (suggested.Width > 0 && suggested.Height > 0)
                    {
                        Rectangle safe = ClampWindowBoundsToWorkingArea(suggested);
                        SetBounds(safe.X, safe.Y, safe.Width, safe.Height);
                    }
                    else EnsureWindowVisible();
                }
                LayoutPanels();
                SyncWebViewBounds(); // 换屏/改缩放后 WebView 重新贴合
                return;
            }
            if (m.Msg == Native.WM_DISPLAYCHANGE)
            {
                base.WndProc(ref m);
                if (!IsDisposed && IsHandleCreated)
                {
                    BeginInvoke((Action)delegate
                    {
                        if (IsDisposed) return;
                        EnsureWindowVisible();
                        LayoutPanels();
                        SyncWebViewBounds();
                    });
                }
                return;
            }
            if (m.Msg == Native.WM_GETMINMAXINFO)
            {
                base.WndProc(ref m);
                // 无边框最大化默认铺满整个显示器（连任务栏一起挡住）：钳到所在屏工作区。
                // 任务栏可见→工作区排除之；任务栏自动隐藏→工作区即全屏，两种用户都正确。
                var mmi = (Native.MINMAXINFO)Marshal.PtrToStructure(m.LParam, typeof(Native.MINMAXINFO));
                IntPtr mon = Native.MonitorFromWindow(m.HWnd, Native.MONITOR_DEFAULTTONEAREST);
                var mi = new Native.MONITORINFO();
                mi.cbSize = Marshal.SizeOf(typeof(Native.MONITORINFO));
                if (Native.GetMonitorInfo(mon, ref mi))
                {
                    // ptMaxPosition is relative to the monitor's own top-left corner (the system adds rcMonitor.left/top, so a
                    // secondary screen needs no absolute coordinates). The work area can start INSIDE the monitor when the
                    // taskbar is docked left or top, and that offset is ours to pass: with 0 the window sits under the
                    // taskbar and a gap shows on the right / bottom edge.
                    mmi.ptMaxPosition.x = mi.rcWork.left - mi.rcMonitor.left;
                    mmi.ptMaxPosition.y = mi.rcWork.top - mi.rcMonitor.top;
                    mmi.ptMaxSize.x = mi.rcWork.right - mi.rcWork.left;
                    mmi.ptMaxSize.y = mi.rcWork.bottom - mi.rcWork.top;
                    mmi.ptMinTrackSize.x = MinimumSize.Width;
                    mmi.ptMinTrackSize.y = MinimumSize.Height;
                    Marshal.StructureToPtr(mmi, m.LParam, true);
                }
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == Native.WM_MOUSEWHEEL || m.Msg == Native.WM_MOUSEHWHEEL)
            {
                // Win32 滚轮消息发给【焦点窗口】：点过标题栏/三键后焦点留在原生控件，
                // 在页面上滚滚轮就不动（“滑不动”）。转发到光标下最深的子窗口（WebView 宿主）。
                // 117l：x64 下对 LParam 直接调用 checked 的 ToInt32() 在坐标 y 为负（副屏在主屏
                // 上方/左侧等多屏布局）时会抛 OverflowException（用户真机崩溃）。改用 unchecked
                // 截取低 32 位，不做范围检查。
                int wlp = unchecked((int)(long)m.LParam);
                var pt = new Native.POINT();
                pt.x = (short)(wlp & 0xFFFF);
                pt.y = (short)((wlp >> 16) & 0xFFFF);
                IntPtr target = Native.WindowFromPoint(pt);
                if (target != IntPtr.Zero && target != Handle
                    && webPanel.IsHandleCreated && Native.IsChild(webPanel.Handle, target))
                {
                    Native.SendMessage(target, m.Msg, m.WParam, m.LParam);
                    m.Result = IntPtr.Zero;
                    return;
                }
                base.WndProc(ref m);
                return;
            }
            if (m.Msg == Native.WM_NCHITTEST)
            {
                int captionLp = unchecked((int)(long)m.LParam);
                Point captionPoint = PointToClient(new Point((short)(captionLp & 0xFFFF), (short)((captionLp >> 16) & 0xFFFF)));
                if (titlePanel != null && titlePanel.Bounds.Contains(captionPoint) && captionPoint.X < titlePanel.Left + titlePanel.MinButton.Left)
                {
                    m.Result = (IntPtr)Native.HTCAPTION;
                    return;
                }
            }
            if (m.Msg == Native.WM_NCHITTEST && WindowState != FormWindowState.Maximized)
            {
                // 117l：同上，WM_NCHITTEST 随鼠标移动高频触发，是用户「一动鼠标就崩」的直接成因。
                int lp = unchecked((int)(long)m.LParam);
                short sx = (short)(lp & 0xFFFF);
                short sy = (short)((lp >> 16) & 0xFFFF);
                Point p = PointToClient(new Point(sx, sy));
                int w = ClientSize.Width, h = ClientSize.Height;
                bool left = p.X < ResizeBorder, right = p.X >= w - ResizeBorder;
                bool top = p.Y < ResizeBorder, bottom = p.Y >= h - ResizeBorder;
                if (top && left) { m.Result = (IntPtr)13; return; }
                if (top && right) { m.Result = (IntPtr)14; return; }
                if (bottom && left) { m.Result = (IntPtr)16; return; }
                if (bottom && right) { m.Result = (IntPtr)17; return; }
                if (left) { m.Result = (IntPtr)10; return; }
                if (right) { m.Result = (IntPtr)11; return; }
                if (top) { m.Result = (IntPtr)12; return; }
                if (bottom) { m.Result = (IntPtr)15; return; }
                base.WndProc(ref m);
                return;
            }
            base.WndProc(ref m);
        }

        /* ---------- 关闭：× 即退出整个进程（服务随 Job Object / taskkill 一并回收） ---------- */

        private bool closeCompleted, closePending;
        public void OnStartupRetained()
        {
            bootFailureShown=true;
            titlePanel.SetStatus("启动未完成，数据已保留。请保留窗口并查看诊断。", false);
        }
        // 收尾超过这么久还没完,就把选择交给用户(再等等 / 强制关闭),不再让人只能去任务管理器。
        private const int CloseAskMs = 15000;
        // Windows 关机 / 注销时只有几秒:在这个时限内尽量收完,收不完也不拦关机(结果与断电恢复相同)。
        private const int SessionEndMs = 4000;
        // 收尾期间再点一次关闭 = 不想等了,马上问(头 3 秒不算,免得双击就弹)。
        private const int CloseAgainMs = 3000;
        private System.Threading.Tasks.TaskCompletionSource<bool> closeAgain;

        protected override async void OnFormClosing(FormClosingEventArgs e)
        {
            // Windows 在问「能不能关机」:这时只回答,不动手 —— 别的程序可能把关机取消掉,服务先停了就只剩一个空壳。
            // 真的要关了会再发 WM_ENDSESSION,收尾在 EndSession。
            if(!closeCompleted&&e.CloseReason==CloseReason.WindowsShutDown&&!server.MaintenanceRunning){base.OnFormClosing(e);return;}
            if(!closeCompleted)
            {
                e.Cancel=true;
                if(closePending){ if(closeAgain!=null)closeAgain.TrySetResult(true);return; }
                closePending=true;
                bool completed=false;
                try { completed=await StopServiceForClose(); } catch { /* Keep the window and lifetime owner. */ }
                closePending=false;
                if(completed) { closeCompleted=true; Close(); }
                else titlePanel.SetStatus("关闭未完成，数据已保留。再点一次关闭可以重试或强制关闭。", false);
                return;
            }
            ReleaseWindow();
            base.OnFormClosing(e);
        }
        private void ReleaseWindow()
        {
            bootTimer.Dispose();
            if (trayIcon != null) { trayIcon.Visible = false; trayIcon.Dispose(); }
            if (controller != null) { try { controller.Close(); } catch { /* ignore */ } }
        }
        // 关机 / 注销已成定局。在线程池上收尾,续体不回到这条被阻塞的界面线程。
        private void EndSession()
        {
            if(closeCompleted)return;
            closeCompleted=true;
            try { System.Threading.Tasks.Task.Run(() => server.StopAsync()).Wait(SessionEndMs); } catch { /* 不拦关机 */ }
            ReleaseWindow();
        }

        private async System.Threading.Tasks.Task<bool> StopServiceForClose()
        {
            titlePanel.SetStatus("正在完成后台收尾，请稍候…", false);
            var stopping=server.StopAsync();
            var waited=Stopwatch.StartNew();
            while(true)
            {
                closeAgain=new System.Threading.Tasks.TaskCompletionSource<bool>();
                var first=await System.Threading.Tasks.Task.WhenAny(stopping,closeAgain.Task,System.Threading.Tasks.Task.Delay(CloseAskMs));
                if(first==closeAgain.Task&&!stopping.IsCompleted&&waited.ElapsedMilliseconds<CloseAgainMs)continue;
                if(stopping.IsCompleted)
                {
                    if(await stopping)return true;
                    if(server.MaintenanceRunning)return false;   // 还在动工作数据:不提供强制关闭
                    // 收尾失败,服务还在:没有别的可等了。
                    return AskForceClose(null)&&await ForceStop();
                }
                if(server.MaintenanceRunning)
                {
                    titlePanel.SetStatus("正在完成工作数据维护，做完会自动关闭…", false);
                    continue;
                }
                if(AskForceClose(stopping))return await ForceStop();
            }
        }
        private System.Threading.Tasks.Task<bool> ForceStop()
        {
            titlePanel.SetStatus("正在强制关闭…", false);
            return server.ForceStopAsync();
        }

        // stopping 非空 = 还在收尾(可以再等);等待期间收尾自己完成了,对话框跟着关掉。
        private double DpiScale()
        {
            try { uint dpi = Native.GetDpiForWindow(Handle); if (dpi > 0) return dpi / 96.0; }
            catch (EntryPointNotFoundException) { /* Windows 10 1607 之前没有这个接口 */ }
            using (var graphics = CreateGraphics()) return graphics.DpiX / 96.0;
        }
        private bool AskForceClose(System.Threading.Tasks.Task<bool> stopping)
        {
            if (!browserFallback)
            {
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
            }
            using (var dialog = new ForceCloseDialog(stopping != null, DpiScale()))
            {
                if (stopping != null)
                {
                    dialog.Shown += delegate
                    {
                        stopping.ContinueWith(delegate
                        {
                            try { dialog.BeginInvoke((Action)delegate { if (dialog.DialogResult == DialogResult.None) dialog.DialogResult = DialogResult.Cancel; }); }
                            catch { /* 对话框已经关了 */ }
                        });
                    };
                }
                return dialog.ShowDialog(this) == DialogResult.OK;
            }
        }

        /* ---------- COM 回调桥 ---------- */

        private sealed class EnvHandler : ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler
        {
            private readonly ShellForm owner;
            public EnvHandler(ShellForm owner) { this.owner = owner; }
            public int Invoke(int errorCode, ICoreWebView2Environment environment)
            {
                owner.BeginInvoke((Action)delegate { owner.OnEnvironmentReady(errorCode, environment); });
                return 0;
            }
        }

        private sealed class CtrlHandler : ICoreWebView2CreateCoreWebView2ControllerCompletedHandler
        {
            private readonly ShellForm owner;
            public CtrlHandler(ShellForm owner) { this.owner = owner; }
            public int Invoke(int errorCode, ICoreWebView2Controller controller)
            {
                owner.BeginInvoke((Action)delegate { owner.OnControllerReady(errorCode, controller); });
                return 0;
            }
        }

        // target=_blank / window.open → 交回系统默认浏览器，不被 WebView2 静默吞掉。
        private sealed class NewWinHandler : ICoreWebView2NewWindowRequestedEventHandler
        {
            private readonly ShellForm owner;
            public NewWinHandler(ShellForm owner) { this.owner = owner; }

            public int Invoke(ICoreWebView2 sender, ICoreWebView2NewWindowRequestedEventArgs args)
            {
                string uri;
                if (args != null && args.get_Uri(out uri) == 0 && !string.IsNullOrEmpty(uri))
                {
                    args.put_Handled(1);
                    try { owner.BeginInvoke((Action)delegate { owner.OpenExternalUri(uri); }); }
                    catch { /* shell is already closing */ }
                }
                return 0;
            }
        }

        // 要把整个页面换成别的地址:拦下,网址与邮件地址交给系统默认程序,其余(file: 之类)只是拦下。
        // 读不出地址的也拦:不知道要换成什么,就不换。
        private sealed class NavHandler : ICoreWebView2NavigationStartingEventHandler
        {
            private readonly ShellForm owner;
            public NavHandler(ShellForm owner) { this.owner = owner; }

            public int Invoke(ICoreWebView2 sender, ICoreWebView2NavigationStartingEventArgs args)
            {
                string uri;
                if (args == null) return 0;
                if (args.get_Uri(out uri) < 0) uri = null;
                if (owner.StaysInWindow(uri)) return 0;
                args.put_Cancel(1);
                try { owner.BeginInvoke((Action)delegate { owner.OpenExternalUri(uri); }); }
                catch { /* shell is already closing */ }
                return 0;
            }
        }

        // 114e:权限请求。只有「麦克风 ＋ 本机工作台自己的源」置 Allow;其余一律不碰(缺省处理)。决定写进 Trace
        // (DebugView 看得到;桌面壳没有自己的日志文件,26 号文「记录到桌面壳日志」在这里的落点就是它)。
        private sealed class PermHandler : ICoreWebView2PermissionRequestedEventHandler
        {
            private const int PermissionKindMicrophone = 1;
            private const int PermissionStateAllow = 1;
            private readonly ShellForm owner;
            public PermHandler(ShellForm owner) { this.owner = owner; }

            public int Invoke(ICoreWebView2 sender, ICoreWebView2PermissionRequestedEventArgs args)
            {
                if (args == null) return 0;
                int kind;
                if (args.get_PermissionKind(out kind) < 0 || kind != PermissionKindMicrophone) return 0;
                string uri;
                if (args.get_Uri(out uri) < 0) uri = null;
                bool own = owner.IsOwnWorkbenchOrigin(uri);
                if (own) args.put_State(PermissionStateAllow);
                try { System.Diagnostics.Trace.WriteLine("[Ruyi] microphone permission " + (own ? "allowed" : "left to default") + " for " + (uri ?? "(no uri)")); }
                catch { /* tracing is best-effort */ }
                return 0;
            }
        }

        // 页面 → 宿主消息（主题上报）：{"ruyiTheme":"light|dark"}
        private sealed class MsgHandler : ICoreWebView2WebMessageReceivedEventHandler
        {
            private readonly ShellForm owner;
            public MsgHandler(ShellForm owner) { this.owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2WebMessageReceivedEventArgs args)
            {
                string json = null;
                if (args != null) args.get_WebMessageAsJson(out json);
                owner.BeginInvoke((Action)delegate { owner.OnWebMessage(json); });
                return 0;
            }
        }

        private sealed class AddScriptHandler : ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler
        {
            public int Invoke(int errorCode, string id) { return 0; }
        }
    }

    /* ============================ 主题桥：页面 → 宿主 ============================ */

    // 主题归页面管（localStorage 'wcw.theme' + data-theme + 系统媒体查询），宿主不做任何存储。
    // document.created 时机注入：上报当前生效主题，并监听 data-theme 变更与媒体查询变化，
    // 使宿主标题栏/窗口图标随 app 内日夜切换实时跟随。
    internal static class ThemeScript
    {
        public const string Install = @"(function () {
  window.__ruyiDesktop = 1; // 桌面外壳标记：前端据此做壳专属默认（如工具面板首启收起）
  if (window.top !== window) return; // 只处理顶层文档，避免外部 iframe 出现宿主控制按钮。
  var last = '';
  function eff() {
    var attr = null;
    try { attr = document.documentElement.getAttribute('data-theme'); } catch (e) { }
    try {
      var t = localStorage.getItem('wcw.theme');
      if (t === 'light' || t === 'dark') return t;
    } catch (e) { }
    if (attr === 'light' || attr === 'dark') return attr;
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
    } catch (e) { }
    return 'dark';
  }
  function send() {
    var t = eff();
    if (t === last) return;
    last = t;
    try { window.chrome.webview.postMessage({ ruyiTheme: t }); } catch (e) { }
  }
  function wire() {
    try {
      new MutationObserver(send).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      if (window.matchMedia) {
        var mq = window.matchMedia('(prefers-color-scheme: light)');
        if (mq.addEventListener) mq.addEventListener('change', send);
        else if (mq.addListener) mq.addListener(send);
      }
    } catch (e) { }
    try {
      var host = String(location.hostname || '').toLowerCase();
      var isWorkbench = host === '127.0.0.1' || host === 'localhost' || host === '::1';
      if (isWorkbench) {
        // Make every external anchor a new-window request before WebView2 performs its default
        // same-document navigation. The host catches that request and delegates it to Windows.
        document.addEventListener('click', function (event) {
          if (event.defaultPrevented || event.button !== 0) return;
          var node = event.target;
          while (node && node.nodeType === 1 && node.tagName !== 'A') node = node.parentElement;
          if (!node || !node.href) return;
          try {
            var url = new URL(node.href, location.href);
            var external = url.protocol === 'mailto:'
              || ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== location.origin);
            if (external) {
              node.setAttribute('target', '_blank');
              node.setAttribute('rel', 'noopener noreferrer');
            }
          } catch (e) { }
        }, true);
      } else if (location.protocol === 'http:' || location.protocol === 'https:') {
        // Safety net: if a non-anchor navigation ever escapes interception, the embedded page
        // remains dismissible instead of replacing the workbench with no obvious way back.
        var addReturnButton = function () {
          if (!document.body || document.getElementById('__ruyi_return_home')) return;
          var button = document.createElement('button');
          button.id = '__ruyi_return_home';
          button.type = 'button';
          button.textContent = '关闭网页，返回工作台';
          button.title = '关闭当前内嵌网页并返回如意工作台';
          button.setAttribute('style', 'position:fixed;top:12px;right:12px;z-index:2147483647;padding:9px 14px;border:1px solid #d4a72c;border-radius:8px;background:#17213a;color:#fff;font:14px Microsoft YaHei UI,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3);cursor:pointer');
          button.addEventListener('click', function () {
            try { window.chrome.webview.postMessage({ ruyiReturnHome: true }); } catch (e) { }
          });
          document.body.appendChild(button);
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addReturnButton);
        else addReturnButton();
      }
    } catch (e) { }
    send();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();";
    }

    /* ============================ 入口 ============================ */

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            string mutexName;
            try { mutexName = DesktopIsolation.MutexName(); }
            catch (Exception ex)
            {
                MessageBox.Show("数据目录无效，请检查 RUYI_HOME / WIN_CLAUDE_WORKBENCH_HOME：" + ex.Message,
                    "如意工作台", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            bool createdNew;
            var mutex = new System.Threading.Mutex(true, mutexName, out createdNew);
            if (!createdNew)
            {
                MessageBox.Show("如意工作台已在运行（请查看任务栏或已有窗口）。", "如意工作台",
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                string baseDir = AppDomain.CurrentDomain.BaseDirectory;
                ServerHost serverHost;
                try { serverHost=new ServerHost(); }
                catch (Win32Exception ex)
                {
                    MessageBox.Show("无法建立后台进程管理，服务尚未启动。请保留此提示并检查本机的进程管理限制。\n\n系统错误：" + ex.NativeErrorCode,
                        "如意工作台", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                using (var server = serverHost)
                {
                    var form = new ShellForm(server);
                    server.UrlReady += delegate(string url)
                    {
                        try { form.BeginInvoke((Action)delegate { form.OnServerUrl(url); }); } catch { /* 窗口已关 */ }
                    };
                    server.Exited += delegate(int code)
                    {
                        try { form.BeginInvoke((Action)delegate { form.OnServerExited(code); }); } catch { /* ignore */ }
                    };
                    server.Healing += delegate
                    {
                        try { form.BeginInvoke((Action)delegate { form.OnServerHealing(); }); } catch { /* 窗口已关 */ }
                    };
                    try
                    {
                        if(!server.Start(baseDir))form.OnStartupRetained();
                    }
                    catch (Win32Exception)
                    {
                        MessageBox.Show("找不到 Node.js：安装包应自带 runtime\\node\\node.exe，" +
                            "或请先安装 Node.js 后重试。", "如意工作台", MessageBoxButtons.OK, MessageBoxIcon.Error);
                        return;
                    }
                    catch (Exception ex)
                    {
                        MessageBox.Show("后台服务启动失败：" + ex.Message, "如意工作台",
                            MessageBoxButtons.OK, MessageBoxIcon.Error);
                        return;
                    }
                    Application.Run(form);
                    // 正常退出已完成排空；故障/强退仍由宿主持有的 Job 收底。
                }
            }
            finally
            {
                try { mutex.ReleaseMutex(); } catch { /* ignore */ }
                mutex.Dispose();
            }
        }
    }
}
