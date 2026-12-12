// 大文件分段下载：Workers 免费档 CPU 10ms/请求，单请求流式下载约 200MB 被掐。
// 32MB 段、4 路并发 Range 拉取，段内断流续拉，OPFS 按偏移落盘拼装后保存。
const SEG = 32 * 1024 * 1024;
const PARALLEL = 4;
export async function segmentedDownload(url, name, size, onProgress) {
  let writable = null, opfsFile = null;
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle("cp-dl-" + Date.now(), { create: true });
    writable = await fh.createWritable();
    opfsFile = fh;
  } catch { writable = null; }
  const segs = [];
  for (let s = 0; s < size; s += SEG) segs.push([s, Math.min(size - 1, s + SEG - 1)]);
  const memParts = new Array(segs.length);
  let doneBytes = 0, next = 0;
  const worker = async () => {
    while (next < segs.length) {
      const idx = next++;
      const [start, end] = segs[idx];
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
          got += take; fails = 0;
          onProgress && onProgress(Math.min(size, doneBytes + got), size);
        } catch (e) {
          if (++fails > 30) throw e;
          await new Promise(r => setTimeout(r, Math.min(8000, 1000 * fails)));
        }
      }
      if (writable) {
        let pos = start;
        for (const c of chunks) { await writable.write({ type: "write", position: pos, data: c }); pos += c.byteLength; }
      } else memParts[idx] = chunks;
      doneBytes += got;
      onProgress && onProgress(doneBytes, size);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, segs.length) }, worker));
  let blob;
  if (writable) { await writable.close(); blob = await opfsFile.getFile(); }
  else blob = new Blob(memParts.flat());
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name || "download";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
