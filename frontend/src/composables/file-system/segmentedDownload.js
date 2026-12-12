// 大文件分段下载：Workers 免费档 CPU 10ms/请求，单请求流式下载约 200MB 被掐。
// 32MB 段逐段 Range 拉取，段内断流按已收字节续拉；OPFS 落盘拼装后保存。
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
    const chunks = [];
    let got = 0, fails = 0;
    while (got < end - start + 1) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${start + got}-${end}` }, credentials: "include" });
        if (r.status !== 206 && r.status !== 200) throw new Error("HTTP " + r.status);
        const b = await r.arrayBuffer();
        if (!b.byteLength) throw new Error("空响应");
        const take = Math.min(b.byteLength, end - start + 1 - got);
        chunks.push(take === b.byteLength ? b : b.slice(0, take));
        got += take;
        fails = 0;
        onProgress && onProgress(done + got, size);
      } catch (e) {
        if (++fails > 20) throw e;
        await new Promise(r => setTimeout(r, Math.min(8000, 1000 * fails)));
      }
    }
    if (writable) { for (const c of chunks) await writable.write(c); }
    else parts.push(...chunks);
    done += got;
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
