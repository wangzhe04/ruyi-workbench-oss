// Acceptance entry for the actual production ServerHost/ShellForm, never a mock job.
// A failed close deliberately retains this owner; the harness must keep the scene.
using System;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
namespace RuyiDesktop
{
    internal static class DesktopLifetimeProbe
    {
        private static readonly object output = new object();
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
        private static void Write(object value) { lock(output)Console.WriteLine(new JavaScriptSerializer().Serialize(value)); }
        private static void Retain() { Write(new { schema=1,phase="retained" });Thread.Sleep(Timeout.Infinite); }
        // The real force-close dialog at the usual display scales, never shown. What the text needs is measured again here.
        private static void AskLayout()
        {
            foreach(double scale in new[]{1.0,1.25,1.5,2.0,3.0})foreach(bool waiting in new[]{true,false})
                using(var dialog=new ForceCloseDialog(waiting,scale))
                {
                    IntPtr created=dialog.Handle;var box=dialog.Message.Bounds;
                    var need=TextRenderer.MeasureText(dialog.Message.Text,dialog.Message.Font,new System.Drawing.Size(box.Width,int.MaxValue),TextFormatFlags.WordBreak);
                    bool buttons=true;foreach(Button button in new[]{dialog.Force,dialog.Wait})
                        buttons&=TextRenderer.MeasureText(button.Text,button.Font).Width+6<=button.Width&&TextRenderer.MeasureText(button.Text,button.Font).Height+4<=button.Height
                            &&button.Top>=box.Bottom&&dialog.ClientRectangle.Contains(button.Bounds);
                    Write(new {schema=1,phase="ask-layout",scale=scale,waiting=waiting,need=need.Height,box=box.Height,wide=need.Width<=box.Width,buttons=buttons&&!dialog.Force.Bounds.IntersectsWith(dialog.Wait.Bounds),
                        fontPixels=dialog.Message.Font.GetHeight(),inside=dialog.ClientRectangle.Contains(box),shown=dialog.Visible,def=dialog.AcceptButton==dialog.Wait&&dialog.CancelButton==dialog.Wait});
                }
        }
        [STAThread] private static void Main(string[] args)
        {
            if(args.Length==1&&args[0]=="ask-layout"){AskLayout();return;}
            if(args.Length<1||args.Length>2)throw new ArgumentException("mode");
            string mode=args.Length==2?args[1]:"idle";
            if(mode!="idle"&&mode!="window"&&mode!="session-end"&&mode!="healing"&&mode!="nested-job"&&mode!="outer-quota")throw new ArgumentException("mode");
            var outer=(mode=="nested-job"||mode=="outer-quota")?new DesktopNestedJob(mode=="outer-quota",Write):null;
            // Never touches the notification area of whoever runs this: "is there an icon" is answered here. A path names the file with the
            // pid that has one (number 7); "hang" is a shell that does not answer.
            string tray=Environment.GetEnvironmentVariable("RUYI_TEST_TRAY")??"";
            DesktopLifetimeHost.TrayIconAt=delegate(IntPtr at,uint id,Guid item)
            {
                if(tray=="hang"){Thread.Sleep(Timeout.Infinite);return false;}
                uint owner;return id==7&&System.IO.File.Exists(tray)&&GetWindowThreadProcessId(at,out owner)!=0&&owner.ToString()==System.IO.File.ReadAllText(tray).Trim();
            };
            // Windows gives the number of a parent that is gone to a later program. "child file|later file": the later one gets it here.
            string[] reused=(Environment.GetEnvironmentVariable("RUYI_TEST_REUSED_PARENT")??"").Split('|');
            var parentsNow=DesktopLifetimeHost.ParentsNow;
            if(reused.Length==2)DesktopLifetimeHost.ParentsNow=delegate
            {
                var rows=parentsNow();rows[int.Parse(System.IO.File.ReadAllText(reused[0]))]=int.Parse(System.IO.File.ReadAllText(reused[1]));return rows;
            };
            var server=new ServerHost();server.Observed+=delegate(string value){lock(output)Console.WriteLine(value);};
            if(outer!=null)server.Observed+=outer.Observe;
            bool window=mode=="window";var ready=new ManualResetEvent(false);var complete=new ManualResetEvent(false);ShellForm form=null;
            server.UrlReady+=delegate(string url){Write(new { schema=1,phase="ready",url=url });ready.Set();if(window)form.BeginInvoke((Action)delegate{form.OnServerUrl(url);});};
            server.Exited+=delegate(int code){Write(new { schema=1,phase="unexpected-exit",code=code });};
            // The real window, never shown: Windows sends its shutdown question and the answer to the handle.
            // WebView2Loader.dll must be next to the probe, or the form puts a message box on the screen.
            if(mode=="session-end"){form=new ShellForm(server);IntPtr created=form.Handle;}
            if(window){Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);form=new ShellForm(server);IntPtr created=form.Handle;form.Shown+=delegate{Write(new { schema=1,phase="window-shown" });};}
            try { if(!server.Start(args[0])){Retain();return;} }
            catch(System.ComponentModel.Win32Exception ex)
            {
                if(mode!="outer-quota")throw;
                Write(new {phase="startup-denied",nativeCode=ex.NativeErrorCode});
                outer.Finish();server.Dispose();outer.Dispose();return;
            }
            ThreadPool.QueueUserWorkItem(delegate{
                if(mode=="healing")
                {
                    for(int i=0;i<100&&!server.MaintenanceRunning;i++)Thread.Sleep(100);
                    Write(new { schema=1,phase="healing",maintenance=server.MaintenanceRunning });
                }
                else if(!ready.WaitOne(45000)){Retain();return;}
                if(mode=="session-end")
                {
                    bool allowed=(bool)form.Invoke((Func<bool>)delegate{bool yes=Native.SendMessage(form.Handle,0x11,IntPtr.Zero,IntPtr.Zero)!=IntPtr.Zero;Native.SendMessage(form.Handle,0x16,IntPtr.Zero,IntPtr.Zero);return yes;});
                    Thread.Sleep(500);
                    Write(new { schema=1,phase="session-cancelled",allowed=allowed,running=server.Running,open=!form.IsDisposed });
                }
                string command=Console.ReadLine();
                if(command!="close"&&command!="force"){Retain();return;}
                if(mode=="session-end")
                {
                    form.Invoke((Action)delegate{IntPtr handle=form.Handle;Native.SendMessage(handle,0x11,IntPtr.Zero,IntPtr.Zero);Native.SendMessage(handle,0x16,new IntPtr(1),IntPtr.Zero);});
                    Write(new { schema=1,phase="session-ended",running=server.Running,open=!form.IsDisposed });
                    server.Dispose();Application.Exit();return;
                }
                if(window){form.BeginInvoke((Action)delegate{form.Close();});return;}
                bool closed=(command=="force"?server.ForceStopAsync():server.StopAsync()).GetAwaiter().GetResult();if(!closed){Retain();return;}
                server.Dispose();Write(new { schema=1,phase="probe-complete" });complete.Set();
            });
            if(window){Application.Run(form);server.Dispose();Write(new { schema=1,phase="probe-complete" });}
            else if(mode=="session-end"){Application.Run();Write(new { schema=1,phase="probe-complete" });}
            else complete.WaitOne();
            if(mode=="healing")Write(new { schema=1,phase="healing-after",maintenance=server.MaintenanceRunning });
            if(outer!=null){outer.Finish();outer.Dispose();}
        }
    }
}
