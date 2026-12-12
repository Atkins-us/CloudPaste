// 大文件分段下载：Workers 免费档 CPU 10ms/请求，单请求流式下载约 200MB 被掐。
// 切成 64MB 段逐段 Range 拉取，OPFS 落盘拼装后保存；无 OPFS 时内存 Blob 兜底。
const SEG = 32 * 1024 * 1024;
export async function segmentedDownload(url, name, size, onProgress) {
  let writable = null, opfsFile = null;
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle("cp-dl-" + Date.now(), { create: true });
    writable = await fh.createWritable();
    opfsFile = fh;
  } catch { writable = null; }
  const parts = [];
  let done = 0;
  for (let start = 0; start < size; start += SEG) {
    const end = Math.min(size - 1, start + SEG - 1);
    let buf = null, lastErr = null;
    for (let attempt = 0; attempt < 5 && !buf; attempt++) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, credentials: "include" });
        if (r.status !== 206 && r.status !== 200) throw new Error("HTTP " + r.status);
        const b = await r.arrayBuffer();
        if (b.byteLength !== end - start + 1) {
          let hint = "";
          try { hint = new TextDecoder().decode(b.slice(0, 120)).replace(/\s+/g, " "); } catch {}
          throw new Error(`段大小不符 ${b.byteLength} 状态${r.status} 类型${r.headers.get("content-type")} ${hint}`);
        }
        buf = b;
      } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); }
    }
    if (!buf) throw lastErr || new Error("分段下载失败");
    if (writable) await writable.write(buf); else parts.push(buf);
    done += buf.byteLength;
    onProgress && onProgress(done, size);
  }
  let blob;
  if (writable) { await writable.close(); blob = await opfsFile.getFile(); }
  else blob = new Blob(parts);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name || "download";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
