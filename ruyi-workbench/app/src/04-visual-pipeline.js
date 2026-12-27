const VisualMediaHooks = {};
const VisualPipeline = (() => {
  const nodeFsp = require('fs/promises');
  const nodePath = require('path');
  // ── v0.9-S7 视觉回路 (§0.9-S7 / 总纲 §7.5) ────────────────────────────────────────────────────────────
  // Image-part plumbing for the provider (OpenAI-compat) engine. Two entry points feed the model images:
  //   (1) image ATTACHMENTS on a user turn (buildUserContentParts, runOpenAiTurn) — vision=true only;
  //   (2) tool SCREENSHOTS surfaced by a bridged desktop tool (extractToolImages + the tool-loop tail).
  // Both obey the pairing/continuity铁律: an image is ONLY ever added inside a `role:'user'` message, and a
  // tool screenshot's user message is appended AFTER the whole tool batch closes (never wedged in a block).
  const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp)$/i;   // attachment extensions we send as image parts
  const IMAGE_ATTACH_MAX = 5 * 1024 * 1024;   // ≤5MB/张; larger → text占位 (avoid history膨胀 / request bloat)
  // Cap inline image payload, measured as encoded wire bytes. The regular context
  // estimator accounts for visual tokens separately from these transport bytes.
  const DEFAULT_IMAGE_WIRE_BUDGET = 24 * 1024 * 1024;

  // Build the OpenAI `content` PARTS array for a user turn that carries image attachments (vision path).
  // Text part first (the same string buildAttachmentPrompt produced), then one image_url part per image
  // attachment whose file reads back ≤5MB. An oversize/unreadable image degrades to an inline text占位 (so
  // the model still knows an image was attached but nothing bloats the request). Non-image attachments are
  // already described in the text part; they are NOT re-read here. Returns a parts array. Never throws.
  async function buildUserContentParts(textContent, attachments) {
    if (typeof VisualMediaHooks.buildUserContentParts === 'function') {
      const protectedParts = await VisualMediaHooks.buildUserContentParts(textContent, attachments);
      if (protectedParts !== null) return protectedParts;
    }
    const parts = [{ type: 'text', text: String(textContent || '') }];
    for (const a of (attachments || [])) {
      if (!a || !a.path || !IMAGE_EXT_RE.test(String(a.name || a.path))) continue;
      // v1.9:优先发 sendPath —— 上传时为超限大图压缩出的派生件(13b maybeCompressImageAttachment,≤5MB
      // 目标),大图不再直接降级占位;派生件缺失/不可读回退原图,仍超限才降级占位文本。mime 跟实际发送文件走。
      let target = String(a.sendPath || '') || a.path;
      try {
        let st = await nodeFsp.stat(target).catch(() => null);
        if (!st && target !== a.path) { target = a.path; st = await nodeFsp.stat(target); }
        if (!st) throw new Error('missing');
        const skipped = '\n[图片过大未发送:' + (a.name || nodePath.basename(a.path)) + ']';
        if (st.size > IMAGE_SOURCE_MAX) { parts[0].text += skipped; continue; }
        if (st.size > IMAGE_ATTACH_MAX) {
          // Only load a large original when it may need the dimension fallback.
          const file = await nodeFsp.open(target, 'r');
          const prefix = Buffer.alloc(65536);
          try {
            const { bytesRead } = await file.read(prefix, 0, prefix.length, 0);
            const size = imageSizeFromBuffer(prefix.subarray(0, bytesRead));
            if (!largeImage(size) && (size || prefix[0] !== 255 || prefix[1] !== 216)) {
              parts[0].text += skipped; continue;
            }
          } finally { await file.close(); }
        }
        const buf = await nodeFsp.readFile(target);
        const size = imageSizeFromBuffer(buf);
        const b64 = buf.toString('base64'), mime = sniffImageMime(b64);
        // 服务商只收 PNG / JPEG / GIF / WebP。修前别的照发,回 400,而且它留在历史里,这条线程以后每句话都是 400。
        if (!mime) { parts[0].text += `\n[图片未发送:${a.name || nodePath.basename(a.path)} ${NOT_A_PICTURE}]`; continue; }
        if (largeImage(size) || mime === 'image/bmp') { parts.push(await scaledPart(buf, size)); continue; }
        if (buf.length > IMAGE_ATTACH_MAX) { parts[0].text += skipped; continue; }
        const uri = 'data:' + mime + ';base64,' + b64;
        parts.push({ type: 'image_url', image_url: { url: uri } });
      } catch { parts[0].text += `\n[图片读取失败:${a.name || nodePath.basename(a.path)}]`; }
    }
    return parts;
  }
  // Does a user turn carry at least one image attachment worth sending as a part? (Gate for parts-vs-string.)
  function hasImageAttachment(attachments, { protectedNative = false } = {}) {
    return Array.isArray(attachments) && attachments.some(a => a && (
      (a.path && IMAGE_EXT_RE.test(String(a.name || a.path))) ||
      (protectedNative && VisualMediaHooks.hasPreparedAttachment?.(a) === true)));
  }
  // ── 工具结果里的图像字段(ACC 方言 + MCP 标准 ImageContent 映射后的形状)────────────────────────────────────────
  // 三处顶层/嵌套位置:`image` / `image_base64`(ACC screenshot、window_screenshot、get_clipboard_image)、
  // `screenshot.image`(ACC observe),外加 normalizeMcpToolResult 把第三方 MCP 的 `type:'image'` 块映射成的
  // `image_base64`(第一张)+`images:[{mimeType,data}]`(多张)。每个字段旁的 format/mimeType/image_mime 给出真实类型。
  // 审计 F3/A11:修前一律贴 `data:image/png`,ACC 的 format:"jpeg" 会被当 PNG 发出去,Anthropic Messages 校验 media_type
  // 与字节不符直接 400。现在:字节魔数优先(服务端校验的是字节),其次兄弟键声明的类型,最后才回落 png。
  const FORMAT_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
  function mimeFromHint(v) {
    const h = String(v == null ? '' : v).trim().toLowerCase();
    if (!h) return '';
    if (/^image\/[a-z0-9.+-]+$/.test(h)) return h === 'image/jpg' ? 'image/jpeg' : h;
    return FORMAT_MIME[h.replace(/^\./, '')] || '';
  }
  // 只解码前 24 个 base64 字符(18 字节)够认 PNG/JPEG/GIF/WEBP/BMP 的头。
  function sniffImageMime(b64) {
    let head;
    try { head = Buffer.from(String(b64 || '').slice(0, 24), 'base64'); } catch { return ''; }
    if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
    if (head.length >= 6 && head.slice(0, 3).toString('latin1') === 'GIF') return 'image/gif';
    if (head.length >= 12 && head.slice(0, 4).toString('latin1') === 'RIFF' && head.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
    if (head.length >= 2 && head[0] === 0x42 && head[1] === 0x4d) return 'image/bmp';
    return '';
  }
  // Read dimensions from the image header independently of the extension or compressed length.
  function imageSizeFromBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
    if (buf.toString('ascii', 0, 3) === 'GIF') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (buf.toString('ascii', 0, 2) === 'BM' && buf.length >= 26) return buf.readUInt32LE(14) === 12
      ? { width: buf.readUInt16LE(18), height: buf.readUInt16LE(20) }
      : { width: buf.readUInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
    if (buf.length >= 30 && buf.toString('ascii', 8, 12) === 'WEBP') {
      const type = buf.toString('ascii', 12, 16);
      if (type === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (type === 'VP8 ') return { width: buf.readUInt16LE(26) & 16383, height: buf.readUInt16LE(28) & 16383 };
      if (type === 'VP8L') return { width: 1 + (buf.readUInt32LE(21) & 16383), height: 1 + ((buf.readUInt32LE(21) >>> 14) & 16383) };
    }
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i += 1; continue; }
        const marker = buf[i + 1];
        if (marker === 0xff) { i++; continue; }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        i += 2 + len;
      }
    }
    return null;
  }
  // Pixel bounds are independent of compressed bytes. Only the model copy changes.
  const IMAGE_SOURCE_MAX = 90 * 1024 * 1024;
  const MAX_IMAGE_EDGE = 8000;   // Anthropic rejects a longer side
  const NOT_A_PICTURE = '不是 PNG、JPEG、GIF 或 WebP(可能是改了后缀的 HEIC,或者文件是空的)。请转成 PNG 或 JPEG 再发';
  const largeImage = size => size && Math.max(size.width, size.height) > MAX_IMAGE_EDGE;
  const resizeScript = [
    'import io,sys',
    'from PIL import Image, ImageOps',
    'edge,limit=map(int,sys.argv[1:])',
    'im=Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=["JPEG","PNG","GIF","WEBP","BMP"])',
    'if im.width*im.height>100000000 or getattr(im,"is_animated",False): sys.exit(2)',
    'original=im.format; im=ImageOps.exif_transpose(im)',
    'im.thumbnail((edge,edge),Image.Resampling.LANCZOS)',
    'for attempt in range(5):',
    '    out=io.BytesIO()',
    '    if attempt==0 and original!="JPEG": im.save(out,"PNG")',
    '    else:',
    '        if im.mode!="RGB":',
    '            rgba=im.convert("RGBA")',
    '            im=Image.new("RGB",rgba.size,"white")',
    '            im.paste(rgba,mask=rgba.getchannel("A"))',
    '        im.save(out,"JPEG",quality=90)',
    '    if out.tell()<=limit: sys.stdout.buffer.write(out.getvalue()); break',
    '    if attempt: im.thumbnail((max(1,int(im.width*.7)),max(1,int(im.height*.7))))',
  ].join('\n');
  async function resizeForModel(bytes, size) {
    if (!size || size.width * size.height > 100000000 || bytes.length > IMAGE_SOURCE_MAX) return null;
    const runtime = VisualMediaHooks.runtimeRoot();
    const bundled = nodePath.resolve(runtime, 'python_embed', process.platform === 'win32' ? 'python.exe' : 'python');
    const runScaler = (program, argv) => new Promise(resolve => {
      // Bytes only on pipes. No shell expansion, network, temporary files or user filenames.
      const child = require('node:child_process').execFile(program, argv, {
        encoding: 'buffer', windowsHide: true, timeout: 30000, maxBuffer: IMAGE_ATTACH_MAX,
      }, (error, result) => resolve(error ? null : result));
      child.stdin.on('error', () => {});
      child.stdin.end(bytes);
    });
    let out;
    const installed = await nodeFsp.stat(bundled).catch(() => null);
    if (process.platform === 'win32' && !installed) {
      // Lite/dev installs without Pillow. WIC also decodes installed WebP codecs.
      const script = [
        "$ErrorActionPreference='Stop'", "Add-Type -AssemblyName PresentationCore",
        "$stream=New-Object IO.MemoryStream", "[Console]::OpenStandardInput().CopyTo($stream)", "$stream.Position=0",
        "$decoder=[Windows.Media.Imaging.BitmapDecoder]::Create($stream,'IgnoreColorProfile','OnLoad')",
        "if($decoder.Frames.Count -ne 1){exit 2}", "$frame=$decoder.Frames[0]",
        "$photo=$decoder -is [Windows.Media.Imaging.JpegBitmapDecoder]",
        "$scale=[Math]::Min(1.0," + MAX_IMAGE_EDGE + ".0 / [Math]::Max($frame.PixelWidth,$frame.PixelHeight))",
        // Phone photos carry their rotation in EXIF, and the new picture has no EXIF.
        "$o=1", "try{$o=[int]$frame.Metadata.GetQuery('System.Photo.Orientation')}catch{}",
        "$turn=@{3=180;4=180;5=270;6=90;7=90;8=270}[$o]", "$flip=if(2,4,5,7 -contains $o){-1}else{1}",
        // Same rule as the Python path: a photo is JPEG at once, the rest when PNG does not fit; then smaller and smaller.
        "for($i=0;$i -lt 5;$i++){",
        "$transform=[Windows.Media.TransformGroup]::new()",
        "$transform.Children.Add([Windows.Media.ScaleTransform]::new($scale*$flip,$scale))",
        "if($turn){$transform.Children.Add([Windows.Media.RotateTransform]::new($turn))}",
        "$scaled=[Windows.Media.Imaging.TransformedBitmap]::new($frame,$transform)",
        "if($photo -or $i){$encoder=[Windows.Media.Imaging.JpegBitmapEncoder]::new(); $encoder.QualityLevel=90}else{$encoder=[Windows.Media.Imaging.PngBitmapEncoder]::new()}",
        "if($i -and !$photo){",   // JPEG has no transparency: put it on white
        "$visual=[Windows.Media.DrawingVisual]::new(); $draw=$visual.RenderOpen()",
        "$box=[Windows.Rect]::new(0,0,$scaled.PixelWidth,$scaled.PixelHeight)",
        "$draw.DrawRectangle([Windows.Media.Brushes]::White,$null,$box); $draw.DrawImage($scaled,$box); $draw.Close()",
        "$scaled=[Windows.Media.Imaging.RenderTargetBitmap]::new($scaled.PixelWidth,$scaled.PixelHeight,96,96,[Windows.Media.PixelFormats]::Pbgra32); $scaled.Render($visual)",
        "}",
        "$encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($scaled))",
        "$out=New-Object IO.MemoryStream", "$encoder.Save($out)",
        "if($out.Length -le " + IMAGE_ATTACH_MAX + "){$out.WriteTo([Console]::OpenStandardOutput()); break}",
        "if($photo -or $i){$scale*=0.7}",
        "}",
      ].join('\n');
      out = await runScaler(nodePath.join(process.env.SystemRoot, 'System32','WindowsPowerShell','v1.0','powershell.exe'),
        ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')]);
    } else {
      const program = installed ? bundled : '/usr/bin/python3';
      out = await runScaler(program, ['-I', '-c', resizeScript, String(MAX_IMAGE_EDGE), String(IMAGE_ATTACH_MAX)]);
    }
    const actual = imageSizeFromBuffer(out);
    return actual?.width && actual.height && !largeImage(actual) && out.length <= IMAGE_ATTACH_MAX ? out : null;
  }
  async function modelImagePart(uri) {
    const match = /^data:image\/[\w.+-]+;base64,/i.exec(uri);
    if (!match) return { type: 'image_url', image_url: { url: uri } };
    // Decode just the header for ordinary images, including retained history.
    const start = match[0].length;
    const header = Buffer.from(uri.slice(start, start + 512), 'base64');
    let bytes;
    let size = imageSizeFromBuffer(header);
    if (!size && header[0] === 255 && header[1] === 216) {
      bytes = Buffer.from(uri.slice(start), 'base64');
      size = imageSizeFromBuffer(bytes);
    }
    // Empty, or HEIC / AVIF: no service takes it, and in the history it would refuse every later message.
    if (!header.length || header.toString('latin1', 4, 8) === 'ftyp') return { type: 'text', text: `[图片未发送:${NOT_A_PICTURE}]` };
    if (!largeImage(size) && header.toString('latin1', 0, 2) !== 'BM') return { type: 'image_url', image_url: { url: uri } };
    return scaledPart(bytes || Buffer.from(uri.slice(start), 'base64'), size);
  }
  async function scaledPart(bytes, size) {
    const out = await resizeForModel(bytes, size).catch(() => null);
    if (!out) return { type: 'text', text: largeImage(size) ? `[图片单边超过${MAX_IMAGE_EDGE}像素且缩放失败，未发送。请分区截图或裁剪。]` : '[图片未发送:转成 PNG 没有成功。请转成 PNG 或 JPEG 再发]' };
    const b64 = out.toString('base64');
    return { type: 'image_url', image_url: { url: 'data:' + sniffImageMime(b64) + ';base64,' + b64 } };
  }
  async function modelImageParts(uris) {
    const parts = [];
    for (const uri of uris) parts.push(await modelImagePart(uri));
    return parts;
  }
  async function fitRetainedImages(history) {
    for (const row of history) {
      if (!Array.isArray(row?.content)) continue;
      for (const [i, part] of row.content.entries()) {
        const uri = typeof part?.image_url === 'string' ? part.image_url : part?.image_url?.url || part?.input_image;
        if (typeof uri !== 'string' || !uri.startsWith('data:image/')) continue;
        const fitted = await modelImagePart(uri);
        const next = fitted.image_url?.url;
        if (next === uri) continue;
        if (!next) row.content[i] = fitted;
        else if (typeof part.image_url === 'string') row.content[i] = { ...part, image_url: next };
        else if (part.image_url?.url) row.content[i] = { ...part, image_url: { ...part.image_url, url: next } };
        else row.content[i] = { ...part, input_image: next };
      }
    }
  }
  function toImageDataUri(v, ...hints) {
    if (typeof v !== 'string' || !v) return '';
    if (v.startsWith('data:')) return v;
    let mime = sniffImageMime(v);
    for (let k = 0; !mime && k < hints.length; k += 1) mime = mimeFromHint(hints[k]);
    return `data:${mime || 'image/png'};base64,${v}`;
  }
  // 像图像载荷吗:data URI,或一长串 base64/base64url 字符(排除 `nginx:latest`、`C:\\x.png` 这类恰好叫 image 的普通字符串 ——
  // 非视觉路径会把命中的字段换成占位,误伤普通字段比漏掉一张图更糟)。
  // 非 data: 分支光靠「≥12 字符且全是 base64 字符集」不够:`{image:'bitnami/postgresql'}` 这样的普通镜像名/标识符也满足,
  // 被当成截图后会生成非法图片块(provider 400,还写进 providerHistory 反复 400)并抹掉原字段。现在两层:
  //   ① 魔数确认(最强证据):解出的头字节是 PNG/JPEG/GIF/WEBP/BMP(sniffImageMime,与随后 toImageDataUri 认的是同一张表)→ 是图;
  //   ② 魔数认不出时,排除「全小写标识符」形状(IDENT_SLUG_RE:容器镜像名 bitnami/postgresql、nginx-ingress-controller、my_module_v2
  //      这一整类 —— 镜像名按规范必须全小写,恰是 `image` 字段最常见的非图撞名)。真 base64 载荷在 ≥12 个字符里一个大写字母都没有的
  //      概率可忽略不计,所以不会误杀真图。
  // 不把「②」收成「必须魔数」:既有断言(unit/tool-dispatch-hardening F3、vision-loop 的 fake-mcp 夹具)锁着「字节认不出时回落兄弟键声明的
  // 类型 / png」—— 未知格式或占位串形态的载荷照旧当图(混合大小写的标识符仍有撞名可能,但那比误杀未知格式的真图更可接受)。
  const IDENT_SLUG_RE = /^[a-z0-9]+(?:[/_-][a-z0-9]+)*$/;
  function looksLikeImagePayload(v) {
    if (typeof v !== 'string') return false;
    if (v.startsWith('data:')) return /^data:image\//i.test(v);
    const head = v.length > 512 ? v.slice(0, 512) : v;
    if (v.length < 12 || !/^[A-Za-z0-9+/=_-]+$/.test(head)) return false;
    return sniffImageMime(v) !== '' || !IDENT_SLUG_RE.test(head);
  }
  // 结果里所有图像字段的引用:{ value, mime(推断出的 data URI 之前的类型), width, height, replace(text) → 就地改克隆 }。
  function imageFieldRefs(resultObj) {
    const refs = [];
    if (!resultObj || typeof resultObj !== 'object') return refs;
    const top = { w: resultObj.width, h: resultObj.height };
    const topHints = [resultObj.image_mime, resultObj.mimeType, resultObj.mime_type, resultObj.media_type, resultObj.format];
    if (looksLikeImagePayload(resultObj.image)) refs.push({ value: resultObj.image, hints: topHints, ...top, set: (c, t) => { c.image = t; } });
    if (looksLikeImagePayload(resultObj.image_base64)) refs.push({ value: resultObj.image_base64, hints: topHints, ...top, set: (c, t) => { c.image_base64 = t; } });
    const shot = resultObj.screenshot;
    if (shot && typeof shot === 'object' && looksLikeImagePayload(shot.image)) {
      refs.push({ value: shot.image, hints: [shot.image_mime, shot.mimeType, shot.mime_type, shot.media_type, shot.format], w: shot.width, h: shot.height,
        set: (c, t) => { c.screenshot = { ...c.screenshot, image: t }; } });
    }
    if (Array.isArray(resultObj.images)) {
      resultObj.images.forEach((it, idx) => {
        if (it && typeof it === 'object' && looksLikeImagePayload(it.data)) {
          refs.push({ value: it.data, hints: [it.mimeType, it.mime_type, it.mime, it.media_type, it.format], w: it.width, h: it.height,
            set: (c, t) => { c.images = (c.images || resultObj.images).slice(); c.images[idx] = { ...c.images[idx], data: t }; } });
        }
      });
    }
    return refs;
  }
  // Pull screenshot image(s) out of a bridged tool result → array of data URIs (0..n). Pure read — does NOT mutate result.
  function extractToolImages(resultObj) {
    return imageFieldRefs(resultObj).map(r => toImageDataUri(r.value, ...r.hints)).filter(Boolean);
  }
  // Strip the heavy image field(s) out of a tool result BEFORE it is serialized into a `role:'tool'` message,
  // replacing each with a compact占位 so the tool-result JSON stays精简 (the actual pixels ride in a separate
  // user image message, appended after the batch). Returns a SHALLOW clone with the image fields占位ed; the
  // original object (used for the UI event) is untouched.
  // 第二参 placeholder:省略 = 视觉开时的「截图见随后的图片消息」;传 'no-vision' = 审计 N7,非视觉模型历史里用
  // 「[image omitted: WxH png, model has no vision]」(不再把 40 KB base64 当文字塞进历史)。也可传函数 (ref, mime) → 文本。
  function stripToolImageFields(resultObj, placeholder) {
    if (!resultObj || typeof resultObj !== 'object') return resultObj;
    const refs = imageFieldRefs(resultObj);
    if (!refs.length) return { ...resultObj };
    const clone = { ...resultObj };
    for (const r of refs) {
      let replacement = typeof placeholder === 'string' && placeholder !== 'no-vision' ? placeholder : '[截图见随后的图片消息]';
      if (placeholder === 'no-vision' || typeof placeholder === 'function') {
        const mime = (toImageDataUri(r.value, ...r.hints).match(/^data:([^;]+);/) || [])[1] || 'image/png';
        replacement = typeof placeholder === 'function' ? placeholder(r, mime)
          : `[image omitted: ${Number(r.w) > 0 && Number(r.h) > 0 ? `${Number(r.w)}x${Number(r.h)} ` : ''}${mime.replace('image/', '')}, model has no vision]`;
      }
      r.set(clone, replacement);
    }
    return clone;
  }
  // Long data URIs inside pasted text or stringified tool JSON are not
  // visual inputs. Keep adjacent instructions and file names in summaries.
  function mediaText(text) {
    if (typeof text!=='string' || !/data:(?:image|video|audio)\//i.test(text)) return text;
    return text.replace(/data:(image|video|audio)\/[\w.+-]{1,80};base64,[A-Za-z0-9+/_=-]{64,}/gi,
      (_,kind)=>'['+kind.toLowerCase()+' data omitted]');
  }
  function mediaPart(part) {
    return !!part && (part.image_url || ['image','input_image','video','video_url','input_video',
      'input_video_reference','audio','input_audio','audio_url'].includes(part.type));
  }
  // Only operate on provider rows, never display messages or original files.
  // Preserve the identity of untouched rows (including tool results).
  function compactMedia(history,end) {
    let changed=0;
    for (let i=0;i<end;i++) {
      const row=history[i];
      if (row?.role!=='user') continue;
      if (typeof row.content==='string') {
        const next=mediaText(row.content);
        if (next!==row.content) { row.content=next; changed++; }
        continue;
      }
      if (!Array.isArray(row.content) || !row.content.some(mediaPart)) continue;
      const text=row.content.map(part=>typeof part==='string'?part:part?.text).filter(Boolean).map(mediaText);
      row.content=[...text,'[历史媒体已省略，必要时按原来源重新读取。]'].join('\n');
      changed++;
    }
    return changed;
  }
  // An old picture that may not go out any more: the reference of a protected one lasts a minute, and an ordinary one stays behind
  // when protection is switched on. It is part of every later request, so one of them would refuse all of them. The oldest one
  // becomes a line of text, and the request is made again. Such a refusal comes before anything is sent. Old is what stands before
  // the message that opened this turn (also when its own turn failed), and what the model has answered since. The picture of the
  // message that is being sent now is never touched: that refusal is for the person. `tell` is called once.
  const OLD_PICTURE_REFUSED = /^privacy\.(?:image_(?!cleanup|delivery_already)\w+|media_not_supported)$/;
  async function sendWithoutOldPictures(historyNow, send, tell = () => {}) {
    // With protection off nothing checks a reference that was left behind, and no provider can load it.
    const left = part => VisualMediaHooks.leftBehind?.(part?.image_url?.url || part?.image_url || part?.source?.url) === true;
    const useless = historyNow().filter(row => Array.isArray(row?.content) && row.content.some(left));
    let told = compactMedia(useless, useless.length) > 0;
    if (told) tell();
    for (;;) {
      try { return await send(); }
      catch (error) {
        const history = historyNow(), end = Math.max(turnStart(history), history.findLastIndex(row => row?.role === 'assistant'));
        const old = history.find((row, i) => i < end && row?.role === 'user' && hasVisual(row));
        if (!OLD_PICTURE_REFUSED.test(error?.code || '') || !old || !compactMedia([old], 1)) throw error;
        if (!told) tell();
        told = true;
      }
    }
  }
  function textOnlyHistory(history) {
    return history.map(row=>{
      if (row?.role!=='user' || !Array.isArray(row.content)) return row;
      const copy={...row};
      if (compactMedia([copy],1)) return copy;
      if (row.content.every(p=>typeof p==='string' || typeof p?.text==='string')) {
        copy.content=row.content.map(p=>typeof p==='string'?p:p.text).join('\n');
        return copy;
      }
      return row;
    });
  }
  function hasVisual(row) {
    return Array.isArray(row?.content) && row.content.some(mediaPart);
  }
  const rowText = row => typeof row?.content === 'string' ? row.content
    : Array.isArray(row?.content) ? row.content.find(p => typeof p?.text === 'string')?.text || '' : '';
  // The send-time line (06b turnTime) marks the message that opened a turn. Steers,
  // tool images and other added user rows have none.
  const opensTurn = row => row?.role === 'user' && /\n\n\[(?:本条消息发送于|Message sent) \d{4}-\d\d-\d\d /.test(rowText(row));
  const turnStart = history => Math.max(0, history.findLastIndex(opensTurn));
  const toolImage = row => /^\[(?:以下是)?工具 .* 返回的图像/.test(rowText(row));
  // Enforce the retained payload budget when new images arrive. Preserve pixel
  // parts until space is needed so retries and later text requests reuse the
  // same prompt prefix. Never split assistant/tool pairs or omit an unsent batch.
  function pruneOldImages(history, batchStart, budget = DEFAULT_IMAGE_WIRE_BUDGET) {
    if (!Array.isArray(history) || batchStart !== null && !Number.isInteger(batchStart)) return 0;
    const reconcile = batchStart === null;
    if (reconcile) batchStart = history.length;
    const older = [];
    // The newest uploads do not count as pressure and go last if bytes run out.
    const upload = history.findLastIndex(row => opensTurn(row) && hasVisual(row));
    let used = 0, incoming = 0, incomingCount = 0;
    for (let index = 0; index < history.length; index++) {
      const message = history[index];
      if (!Array.isArray(message?.content)) continue;
      for (const [partIndex, part] of message.content.entries()) {
        const url = typeof part?.image_url === 'string' ? part.image_url : part?.image_url?.url;
        const data = url || part?.source?.data;
        if (typeof data !== 'string' || !data) continue;
        if (part.type !== 'image' && !url) continue;
        // Base64 and the URI header are ASCII. No decode or payload copy needed.
        const bytes = data.length;
        used += bytes;
        if (index >= batchStart) { incoming += bytes; incomingCount++; }
        else older.push({ message, partIndex, bytes, keep: toolImage(message) ? 0 : upload >= 0 && index >= upload ? 2 : 1 });
      }
    }
    // An unbounded run of small screenshots is cheap in bytes but costly in
    // model tokens. Batch evictions so ordinary follow-ups stay append-only.
    older.sort((a,b)=>a.keep-b.keep);
    const retirable=older.filter(row=>row.keep<2).length;
    const countPressure=retirable+incomingCount>12;
    if ((!incoming && !reconcile) || used <= budget && !countPressure) return 0;
    // Leave room for subsequent visual batches when space is exhausted.
    // Small appends can then reuse the same prefix across several requests.
    const target = used<=budget ? budget : Math.max(incoming, budget - Math.min(budget / 8, 8 * 1024 * 1024));
    const retire=countPressure?Math.max(0,retirable-Math.max(0,4-incomingCount)):0;
    let demoted = 0;
    for (const { message, partIndex, bytes } of older) {
      if (used <= target && demoted>=retire) break;
      message.content[partIndex] = { type: 'text', text: '[早期图片因历史载荷达到预算而省略，可按原来源重新读取。]' };
      used -= bytes;
      demoted++;
    }
    return demoted;
  }
  return Object.freeze({ modelImageParts, sendWithoutOldPictures, fitRetainedImages, buildUserContentParts, hasImageAttachment, extractToolImages, stripToolImageFields, pruneOldImages, turnStart, compactMedia, mediaText, textOnlyHistory, hasVisual, sniffImageMime, imageSizeFromBuffer });
})();
