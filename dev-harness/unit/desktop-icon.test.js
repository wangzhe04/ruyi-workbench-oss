'use strict';
// The window, its title line and the tray take their picture from ruyi.ico at the size Windows asks for: 16, 20, 24 and
// 32 px at 100, 125, 150 and 200 %. Before 3.4 the program drew one picture of 32 px and Windows made it smaller.
// The real code of the window is compiled and asked; what it hands out is compared with the drawings of docs/branding/source.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const brand = require('../brand-generate.js');

const DESKTOP = path.resolve(__dirname, '../../ruyi-workbench/desktop');
const PROBE = `using System; using System.Drawing; using System.Drawing.Imaging;
namespace RuyiDesktop { static class IconProbe { [STAThread] static void Main(string[] a) {
  foreach (string size in a) using (var icon = BrandIcon.At(int.Parse(size))) using (var picture = icon.ToBitmap()) {
    var line = new System.Text.StringBuilder(size + " " + icon.Width + " ");
    for (int y = 0; y < picture.Height; y++) for (int x = 0; x < picture.Width; x++) { Color c = picture.GetPixel(x, y); line.Append(c.R.ToString("x2") + c.G.ToString("x2") + c.B.ToString("x2") + c.A.ToString("x2")); }
    Console.WriteLine(line);
  }
  Console.WriteLine("tray " + BrandIcon.TraySize() + " window " + BrandIcon.WindowSize(0) + " " + BrandIcon.WindowSize(96) + " " + BrandIcon.WindowSize(144));
} } }`;

test('every size comes as its own drawing, not as a larger one made smaller', { skip: process.platform !== 'win32' }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-desktop-icon-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }));
  const exe = path.join(root, 'probe.exe'), probe = path.join(root, 'Probe.cs');
  fs.writeFileSync(probe, PROBE);
  cp.execFileSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/target:exe', '/platform:x64', '/codepage:65001', '/main:RuyiDesktop.IconProbe', '/out:' + exe,
    '/r:System.dll', '/r:System.Core.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll', `/resource:${path.join(DESKTOP, 'ruyi.ico')},RuyiIcon`, `/win32manifest:${path.join(DESKTOP, 'app.manifest')}`,
    path.join(DESKTOP, 'RuyiDesktop.cs'), path.join(DESKTOP, 'DesktopLifetimeHost.cs'), probe], { windowsHide: true, timeout: 120000, stdio: 'pipe' });
  const sizes = [16, 20, 24, 32, 40, 48], lines = cp.execFileSync(exe, sizes.map(String), { windowsHide: true, encoding: 'utf8', timeout: 60000, maxBuffer: 1e8 }).trim().split(/\r?\n/);
  sizes.forEach((size, i) => {
    const [asked, given, pixels] = lines[i].split(' ');
    assert.deepEqual([Number(asked), Number(given)], [size, size]);
    const wanted = brand.tilePixels(size), seen = Buffer.from(pixels, 'hex');
    assert.equal(seen.length, wanted.length);
    let worst = 0;
    for (let p = 0; p < wanted.length; p += 4) if (wanted[p + 3] || seen[p + 3]) for (let k = 0; k < 4; k++) worst = Math.max(worst, Math.abs(wanted[p + k] - seen[p + k]));
    assert.ok(worst <= 1, `${size} px: the largest difference of a pixel is ${worst}`);
  });
  const [, tray, , , normal, large] = lines[sizes.length].split(' ').map(Number);
  assert.ok(tray >= 16, `the tray asks for ${tray} px`);
  assert.deepEqual([normal, large], [32, 48], 'the window asks for 32 px at 100 % and for 48 px at 150 %');
});
