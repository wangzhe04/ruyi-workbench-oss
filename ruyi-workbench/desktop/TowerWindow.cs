// Windows WebView2 transport for the signed-in Tower AI drawing site.
// Uses the existing desktop COM declarations. Never reads cookies or browser storage.
using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace RuyiDesktop {
  internal sealed class TowerWindow : Form {
    readonly string host, scheme;
    readonly bool intranet;
    readonly Panel surface = new Panel { Dock = DockStyle.Fill };
    readonly TextBox status = new TextBox { Dock = DockStyle.Fill, ReadOnly = true, Multiline = true, ScrollBars = ScrollBars.Vertical, BorderStyle = BorderStyle.None };
    readonly Button begin = new Button { Dock = DockStyle.Right, Width = 174, Enabled = false };
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly string mode;
    readonly StreamReader input;
    readonly string transport;
    readonly string nonce = Guid.NewGuid().ToString("N");
    ICoreWebView2Controller controller;
    ICoreWebView2 core;
    Init init;
    Ready ready;
    Messages messages;
    string pending;
    bool busy, submitted, returnedHome;
    int sequence, readTicks;
    readonly Timer timer = new Timer { Interval = 450 };
    readonly Timer guard = new Timer { Interval = 180000 };

    [STAThread] public static int Main(string[] args) {
      Application.EnableVisualStyles();
      string site = args.Length>0 ? args[args.Length-1] : "";
      bool intranet = site=="--private" || site=="--private-https";
      int count = args.Length - (intranet ? 1 : 0);
      if(count>1)return 2;
      string mode = count==1 ? args[0] : "--login";
      if (mode != "--login" && mode != "--job" && mode != "--check" && mode != "--read" && mode != "--auto") return 2;
      if (mode != "--login") {
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
      }
      Application.Run(new TowerWindow(mode,intranet,site=="--private"));
      return 0;
    }
    public TowerWindow(string runMode, bool privateNetwork, bool plain) {
      intranet=privateNetwork;
      scheme=intranet && plain ? "http" : "https";
      host=intranet ? "tower-ai-private.yottastudios.com" : "tower-ai.yottastudios.com";
      mode = runMode;
      if(mode=="--job" || mode=="--auto" || mode=="--read")input=new StreamReader(Console.OpenStandardInput(),new UTF8Encoding(false));
      using(var reader = new StreamReader(typeof(TowerWindow).Assembly.GetManifestResourceStream("TowerTransport"))) transport=reader.ReadToEnd();
      Text = "如意 · Tower AI · " + (plain ? "内网 HTTP 明文连接" : intranet ? "内网 HTTPS" : "公网 HTTPS") + " · " + host;
      Size = new Size(1060,760); MinimumSize = new Size(670,440); StartPosition = FormStartPosition.CenterScreen;
      var top = new Panel { Dock = DockStyle.Top, Height = mode=="--job" ? 112 : 62, Padding = new Padding(6) };
      Icon = BrandIcon.At(BrandIcon.WindowSize(0));
      top.Controls.Add(status); top.Controls.Add(begin); Controls.Add(surface); Controls.Add(top);
      status.Text = "请登录 Tower AI。此窗口使用如意独立的浏览器资料。";
      begin.Text = mode == "--login" ? "登录后关闭" : "等待绘画页面";
      begin.Enabled = mode=="--login";
      begin.Click += delegate { if(mode=="--login") Close(); else StartJob(); };
      surface.Resize += delegate { ResizeBrowser(); };
      timer.Tick += delegate {
        bool ok=OnSite();
        if (!ok && !returnedHome && core!=null && mode!="--login") {
          string address;
          if(core.get_Source(out address)>=0 && address==scheme+"://"+host+"/" && ++readTicks>12){
            returnedHome=true; readTicks=0; core.Navigate(scheme+"://"+host+"/image");
          }
        }
        if(mode=="--read" || mode=="--auto"){
          if(ok && ++readTicks>=4 && (pendingRead || mode=="--auto"))StartJob();
          return;
        }
        begin.Enabled=(ok || mode=="--login") && !busy;
        if(!busy && mode=="--job") begin.Text=ok ? (pendingRead ? "只查询已有任务" : "确认生成一次（可能计费）") : "请先登录";
      };
      guard.Tick += delegate { Close(); };
      if(mode=="--check" || mode=="--auto" || mode=="--read"){ ShowInTaskbar=false; Opacity=0; guard.Interval=30000; }
      if(mode!="--login")guard.Start();
      Shown += delegate {
        string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData,Environment.SpecialFolderOption.DoNotVerify);
        if (String.IsNullOrWhiteSpace(local) || !Path.IsPathRooted(local)) { Close(); return; }
        string data=Path.Combine(local,"Ruyi",scheme=="http" ? "TowerPrivateHttpWebView" : intranet ? "TowerPrivateWebView" : "TowerWebView");
        init=new Init(this);
        if(Native.CreateCoreWebView2EnvironmentWithOptions(null,data,IntPtr.Zero,init)<0)Close();
      };
      FormClosed += delegate { timer.Stop(); guard.Stop(); if(controller!=null)controller.Close(); };
    }
    bool pendingRead;
    bool OnSite(){
      string source;
      return core!=null && core.get_Source(out source)>=0 && Valid(source);
    }
    bool Valid(string source) {
      Uri u;
      return Uri.TryCreate(source,UriKind.Absolute,out u) && u.Scheme==scheme && u.Host==host && u.IsDefaultPort && u.AbsolutePath=="/image" && u.UserInfo=="";
    }
    void ResizeBrowser(){
      if(controller==null)return;
      Native.RECT r = new Native.RECT { right=surface.ClientSize.Width, bottom=surface.ClientSize.Height };
      controller.put_Bounds(ref r);
    }
    async void Open(ICoreWebView2Controller ctrl) {
      controller=ctrl;
      if(ctrl.get_CoreWebView2(out core)<0 || core==null){ Close(); return; }
      ResizeBrowser(); controller.put_IsVisible(1);
      messages=new Messages(this); EventRegistrationToken token;
      core.add_WebMessageReceived(messages,out token);
      if(mode=="--check"){
        // No external navigation or authentication in this smoke test.
        core.NavigateToString("<html><body>Ruyi</body></html>");
        await Task.Delay(700);
        if(!IsDisposed)core.ExecuteScript("window.chrome.webview.postMessage('ready')",null);
        return;
      }
      if(mode=="--job" || mode=="--auto" || mode=="--read") {
        pending=await input.ReadLineAsync();
        if(String.IsNullOrEmpty(pending)||pending.Length>65536){ Close(); return; }
        try {
          var first=json.Deserialize<Dictionary<string,object>>(pending);
          pendingRead=(string)first["op"]!="web.submit";
          if((mode=="--read" && !pendingRead) || (mode=="--auto" && pendingRead)){ Close();return; }
          status.Text=(pendingRead ? "查询已有任务，不重新生成" : "如意请求生成，请核对模型和提示词") + "  ·  " + (string)first["label"];
        } catch {Close();return;}
      }
      if(IsDisposed)return;
      core.Navigate(scheme+"://"+host+"/image"); timer.Start();
    }
    void StartJob(){
      if(busy || !OnSite() || pending==null)return;
      busy=true;begin.Enabled=false;begin.Text="正在处理，请勿关闭";timer.Stop();
      Send(pending);
    }
    void Send(string line) {
      try{
        if(IsDisposed || !OnSite() || line==null || line.Length>65536){Close();return;}
        var packet=json.Deserialize<Dictionary<string,object>>(line);
        string op=(string)packet["op"];
        if(op=="web.submit" && !submitted && !pendingRead && sequence==0)submitted=true;
        else if(op=="web.inspect" && sequence==0 && pendingRead) { /* Form diagnostics only */ }
        else if(op=="asset.read" && intranet && sequence>0) { /* same-origin result only */ }
        else if(op!="generation.getGenerationStatus" && op!="generationBatch.getGenerationBatches"){ Close();return; }
        sequence++;
        string value=Convert.ToBase64String(Encoding.UTF8.GetBytes(line));
        string script="("+transport+")('"+value+"','"+nonce+"."+sequence+"','"+scheme+"://"+host+"')";
        guard.Stop();guard.Interval=45000;guard.Start();
        if(core.ExecuteScript(script,null)<0)Close();
      }catch{ Close(); }
    }
    async void Receive(ICoreWebView2WebMessageReceivedEventArgs a) {
      string text, source;
      if(a.TryGetWebMessageAsString(out text)<0||text==null||text.Length>262144)return;
      if(mode=="--check" && text=="ready"){ Console.WriteLine("ready");BeginInvoke(new Action(Close));return; }
      if(!busy || (mode!="--job" && mode!="--auto" && mode!="--read") || !OnSite() || a.get_Source(out source)<0 || !Valid(source))return;
      string prefix=nonce+"."+sequence+":";
      if(!text.StartsWith(prefix,StringComparison.Ordinal))return;
      sequence++;
      try{
        Console.WriteLine(text.Substring(prefix.Length));
        string line=await input.ReadLineAsync();
        if(!IsDisposed)Send(line);
      }catch{if(!IsDisposed)Close();}
    }
    [ComVisible(true)] sealed class Init : ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler {
      readonly TowerWindow f; public Init(TowerWindow form){f=form;}
      public int Invoke(int hr,ICoreWebView2Environment e){
        if(f.IsDisposed)return 0;
        f.ready=new Ready(f);
        if(hr<0 || e==null || e.CreateCoreWebView2Controller(f.surface.Handle,f.ready)<0)f.Close();
        return 0;
      }
    }
    [ComVisible(true)] sealed class Ready : ICoreWebView2CreateCoreWebView2ControllerCompletedHandler {
      readonly TowerWindow f; public Ready(TowerWindow form){f=form;}
      public int Invoke(int hr,ICoreWebView2Controller c){
        if(f.IsDisposed)return 0;
        if(hr<0||c==null)f.Close();else f.Open(c);
        return 0;
      }
    }
    [ComVisible(true)] sealed class Messages : ICoreWebView2WebMessageReceivedEventHandler {
      readonly TowerWindow f; public Messages(TowerWindow form){f=form;}
      public int Invoke(ICoreWebView2 sender,ICoreWebView2WebMessageReceivedEventArgs a){
        if(!f.IsDisposed)f.Receive(a);return 0;
      }
    }
  }
}
