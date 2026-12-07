using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Diagnostics;
using System.Drawing;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;

namespace CalorieOS
{
    public class MainForm : Form
    {
        private readonly WebView2 _webView = new WebView2();
        private static readonly HttpClient Http = CreateHttp();
        private readonly bool _debug = Environment.GetCommandLineArgs().Any(a => a == "--debug");

        public MainForm()
        {
            SuspendLayout();

            Text = "热量管家 · 体脂与热量缺口";
            ClientSize = new Size(1320, 860);
            MinimumSize = new Size(980, 700);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(10, 12, 11);
            try
            {
                var ico = Path.Combine(AppContext.BaseDirectory, "www", "assets", "app.ico");
                if (File.Exists(ico)) Icon = new Icon(ico);
            }
            catch { }

            _webView.Dock = DockStyle.Fill;
            _webView.DefaultBackgroundColor = Color.FromArgb(10, 12, 11);
            Controls.Add(_webView);

            ResumeLayout(true);
            Load += async (_, __) => await InitializeAsync();
        }

        private static HttpClient CreateHttp()
        {
            var c = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "CalorieOS/1.0 (Windows)");
            return c;
        }

        private async Task InitializeAsync()
        {
            try
            {
                string www = Path.Combine(AppContext.BaseDirectory, "www");
                if (!File.Exists(Path.Combine(www, "index.html")))
                {
                    MessageBox.Show(this, "找不到 www 目录，请把 App 放在完整文件夹中运行。", "热量管家",
                        MessageBoxButtons.OK, MessageBoxIcon.Error);
                    Close();
                    return;
                }

                string dataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "CalorieOS", "WebView2");
                Directory.CreateDirectory(dataDir);

                var env = await CoreWebView2Environment.CreateAsync(
                    null, dataDir,
                    _debug ? new CoreWebView2EnvironmentOptions("--remote-debugging-port=9333") : null);
                await _webView.EnsureCoreWebView2Async(env);

                var core = _webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = _debug;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsSwipeNavigationEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;

                core.SetVirtualHostNameToFolderMapping(
                    "calorie.local", www, CoreWebView2HostResourceAccessKind.Allow);

                core.WebMessageReceived += OnWebMessage;
                core.NewWindowRequested += (_, e) =>
                {
                    e.Handled = true;
                    try { Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true }); } catch { }
                };

                core.Navigate("https://calorie.local/index.html");
            }
            catch (Exception ex)
            {
                MessageBox.Show(this,
                    "无法启动内置浏览器（WebView2）。\n\n" +
                    "Windows 11 通常自带 WebView2；如果缺失，请安装微软 Edge WebView2 Runtime 后重试。\n\n" +
                    ex.Message,
                    "热量管家", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                using var doc = JsonDocument.Parse(e.WebMessageAsJson);
                var root = doc.RootElement;
                string type = root.GetProperty("type").GetString();

                if (type == "http")
                {
                    string id = root.GetProperty("id").GetString();
                    string url = root.GetProperty("url").GetString();
                    string body = root.TryGetProperty("body", out var b) ? b.GetString() : "{}";
                    var headers = new Dictionary<string, string>();
                    if (root.TryGetProperty("headers", out var hs))
                    {
                        foreach (var p in hs.EnumerateObject())
                        {
                            if (p.Value.ValueKind == JsonValueKind.String)
                                headers[p.Name] = p.Value.GetString();
                        }
                    }
                    _ = Task.Run(() => DoHttpAsync(id, url, body, headers));
                }
                else if (type == "save")
                {
                    string filename = root.GetProperty("filename").GetString();
                    string content = root.GetProperty("content").GetString();
                    using var dlg = new SaveFileDialog
                    {
                        Title = "保存备份",
                        FileName = filename,
                        Filter = "JSON 备份|*.json|所有文件|*.*",
                        AddExtension = true
                    };
                    if (dlg.ShowDialog(this) == DialogResult.OK)
                    {
                        File.WriteAllText(dlg.FileName, content, new UTF8Encoding(false));
                        PostJson(new Dictionary<string, object>
                        {
                            ["type"] = "save-result",
                            ["ok"] = true,
                            ["path"] = dlg.FileName
                        });
                    }
                    else
                    {
                        PostJson(new Dictionary<string, object>
                        {
                            ["type"] = "save-result",
                            ["ok"] = false
                        });
                    }
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine("WebMessage error: " + ex);
            }
        }

        private async Task DoHttpAsync(string id, string url, string body, Dictionary<string, string> headers)
        {
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Post, url);
                req.Content = new StringContent(body ?? "{}", Encoding.UTF8, "application/json");

                foreach (var kv in headers)
                {
                    if (kv.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase))
                    {
                        try { req.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(kv.Value); } catch { }
                    }
                    else if (!kv.Key.Equals("Content-Length", StringComparison.OrdinalIgnoreCase) &&
                             !kv.Key.Equals("Host", StringComparison.OrdinalIgnoreCase))
                    {
                        req.Headers.TryAddWithoutValidation(kv.Key, kv.Value);
                    }
                }

                using var resp = await Http.SendAsync(req).ConfigureAwait(false);
                string text = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                PostJson(new Dictionary<string, object>
                {
                    ["type"] = "http-response",
                    ["id"] = id,
                    ["status"] = (int)resp.StatusCode,
                    ["body"] = text
                });
            }
            catch (Exception ex)
            {
                PostJson(new Dictionary<string, object>
                {
                    ["type"] = "http-response",
                    ["id"] = id,
                    ["status"] = 0,
                    ["error"] = ex.Message
                });
            }
        }

        private void PostJson(object payload)
        {
            if (IsDisposed || !IsHandleCreated) return;
            string json = JsonSerializer.Serialize(payload);
            try
            {
                BeginInvoke(new Action(() =>
                {
                    try { _webView.CoreWebView2?.PostWebMessageAsJson(json); } catch { }
                }));
            }
            catch { }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int dark = 1;
                DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
                DwmSetWindowAttribute(Handle, 19, ref dark, sizeof(int));
            }
            catch { }
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
    }
}
