/**
 * Google Drive 大文件 R2 分段中转上传（本地补丁，勿删）
 * - 当前路径 /googledrive* 且文件 >80MB 时，前端切段逐段传到
 *   /r2/drive-staging/<jobId>/partNNN（NNN 从 001），tg-transfer Worker
 *   后台逐段搬进 Drive（resumable session），搬完一段删一段。
 * - 流水线：最多提前 1 段，R2 同时 ≤2 段；等 status.consumedSegs 追上
 *   再传下下段（上传第 i 段前要求 i - consumedSegs <= 2）。
 * - 后端契约（tg-transfer Worker）：
 *   POST /drive-upload/init?key=<ACCESS_SECRET> {mount,dir,name,size}
 *     -> {ok,jobId,segBytes,segCount}
 *   GET  /drive-upload/status?key=&job= -> {consumedSegs,offset,done,error}
 * - 密钥取 localStorage 的 tgkey，无则 prompt 输入并保存。
 */
import { normalizeFsPath } from "@/utils/fsPathUtils.js";

export const DRIVE_RELAY_THRESHOLD_BYTES = 80 * 1024 * 1024;
const RELAY_BASE = "https://tg-transfer.20252023.xyz";
const POLL_INTERVAL_MS = 3000;
const MAX_STATUS_FAILURES = 10;
const SEGMENT_UPLOAD_ATTEMPTS = 3;

export function isDriveMountPath(path) {
  const segments = normalizeFsPath(path).split("/").filter(Boolean);
  return segments.length > 0 && /^googledrive/.test(segments[0]);
}

/** /googledrive-2/a/b -> { mount: "googledrive-2", dir: "a/b" }（根目录 dir 为 ""） */
export function parseDriveTarget(path) {
  const segments = normalizeFsPath(path).split("/").filter(Boolean);
  return { mount: segments[0] || "", dir: segments.slice(1).join("/") };
}

export function getDriveRelayKey() {
  let key = "";
  try {
    key = localStorage.getItem("tgkey") || "";
  } catch {}
  if (!key) {
    key = (window.prompt("请输入中转密钥（tg-transfer 的 ACCESS_SECRET），将保存在本机浏览器：") || "").trim();
    if (!key) throw new Error("未输入中转密钥，已取消大文件中转上传");
    try {
      localStorage.setItem("tgkey", key);
    } catch {}
  }
  return key;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function relayFetch(url, options) {
  let resp;
  try {
    resp = await fetch(url, options);
  } catch (e) {
    throw new Error(`无法连接中转服务：${e?.message || e}`);
  }
  let body = null;
  try {
    body = await resp.json();
  } catch {}
  if (!resp.ok || body?.ok === false) {
    if (resp.status === 401 || resp.status === 403) {
      try {
        localStorage.removeItem("tgkey");
      } catch {}
      throw new Error("中转密钥无效（已清除本地保存的密钥，重试时请重新输入）");
    }
    throw new Error(body?.error || body?.message || `中转服务返回 HTTP ${resp.status}`);
  }
  return body || {};
}

/**
 * 执行（或续传）一个 Drive 中转任务。
 * @param {object} task
 * @param {{data: Blob, name: string, size: number}} task.file
 * @param {string} task.mount 挂载名（不带斜杠，如 googledrive-2）
 * @param {string} task.dir 挂载内目录（"" 为根目录）
 * @param {string} task.key ACCESS_SECRET
 * @param {object} task.resume 可变续传状态 {jobId, segBytes, segCount, nextSeg}，
 *   失败后原样传回即可从未传完的段继续；后端报错时自动清空以便重试时重新 init。
 * @param {(seg: {blob: Blob, partName: string, jobId: string, onBytes: Function}) => Promise<void>} task.uploadSegment
 *   经现有 CloudPaste R2 上传通道把段 Blob 传到 /r2/drive-staging/<jobId>/<partName>
 * @param {(progress: object) => void} [task.onProgress]
 * @param {{aborted: boolean}} [task.signal]
 */
export async function runDriveRelayUpload({ file, mount, dir, key, resume, uploadSegment, onProgress, signal }) {
  const report = (patch) => {
    try {
      onProgress?.({ name: file.name, size: file.size, ...patch });
    } catch {}
  };
  const checkAbort = () => {
    if (signal?.aborted) throw new Error("中转上传已取消（可点重试继续）");
  };

  if (!resume.jobId) {
    report({ phase: "init", seg: 0, segCount: 0, consumedSegs: 0, offset: 0 });
    const init = await relayFetch(`${RELAY_BASE}/drive-upload/init?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mount, dir, name: file.name, size: file.size }),
    });
    if (!init.jobId || !(init.segBytes > 0) || !(init.segCount > 0)) {
      throw new Error(`中转 init 返回异常：${JSON.stringify(init).slice(0, 200)}`);
    }
    resume.jobId = init.jobId;
    resume.segBytes = init.segBytes;
    resume.segCount = init.segCount;
    resume.nextSeg = 1;
  }

  const { jobId, segBytes, segCount } = resume;
  let consumedSegs = 0;
  let offset = 0;
  let statusFailures = 0;

  const pollStatus = async () => {
    const st = await relayFetch(
      `${RELAY_BASE}/drive-upload/status?key=${encodeURIComponent(key)}&job=${encodeURIComponent(jobId)}`
    );
    statusFailures = 0;
    consumedSegs = Number(st.consumedSegs) || 0;
    offset = Number(st.offset) || 0;
    if (st.error) {
      // 后端任务已失败：清掉 job，重试时重新 init 从头传
      resume.jobId = null;
      resume.nextSeg = 1;
      throw new Error(`后台搬运失败：${st.error}（点重试将重新开始）`);
    }
    return st;
  };

  const pollStatusTolerant = async () => {
    try {
      return await pollStatus();
    } catch (e) {
      if (!resume.jobId) throw e; // 后端明确报错，不容忍
      statusFailures += 1;
      if (statusFailures > MAX_STATUS_FAILURES) {
        throw new Error(`多次查询中转状态失败：${e.message}（点重试继续）`);
      }
      return null;
    }
  };

  // 续传时先对齐后台进度，避免重复传已消费的段
  if (resume.nextSeg > 1) {
    const st = await pollStatusTolerant();
    if (st?.done) {
      report({ phase: "done", seg: segCount, segCount, consumedSegs, offset: file.size });
      return;
    }
    resume.nextSeg = Math.max(resume.nextSeg, Math.min(consumedSegs + 1, segCount + 1));
  }

  for (let seg = resume.nextSeg; seg <= segCount; seg += 1) {
    // 流水线闸门：R2 同时 ≤2 段（最多提前 1 段）
    while (seg - consumedSegs > 2) {
      checkAbort();
      report({ phase: "waiting", seg, segCount, consumedSegs, offset });
      await sleep(POLL_INTERVAL_MS);
      const st = await pollStatusTolerant();
      if (st?.done) break;
    }
    checkAbort();

    const start = (seg - 1) * segBytes;
    const blob = file.data.slice(start, Math.min(start + segBytes, file.size));
    const partName = `part${String(seg).padStart(3, "0")}`;

    let lastError = null;
    for (let attempt = 1; attempt <= SEGMENT_UPLOAD_ATTEMPTS; attempt += 1) {
      checkAbort();
      report({ phase: "uploading", seg, segCount, consumedSegs, offset, segPercent: 0 });
      try {
        await uploadSegment({
          blob,
          partName,
          jobId,
          onBytes: (percent) =>
            report({ phase: "uploading", seg, segCount, consumedSegs, offset, segPercent: percent }),
        });
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
        if (signal?.aborted) break;
        if (attempt < SEGMENT_UPLOAD_ATTEMPTS) await sleep(attempt * 2500);
      }
    }
    if (lastError) {
      resume.nextSeg = seg;
      throw new Error(`第 ${seg}/${segCount} 段上传失败：${lastError.message || lastError}（点重试从本段继续）`);
    }
    resume.nextSeg = seg + 1;
    report({ phase: "uploaded", seg, segCount, consumedSegs, offset });
    await pollStatusTolerant();
  }

  // 段已全部传完，等后台搬完
  for (;;) {
    checkAbort();
    const st = await pollStatusTolerant();
    report({ phase: "finalizing", seg: segCount, segCount, consumedSegs, offset });
    if (st?.done) break;
    await sleep(POLL_INTERVAL_MS);
  }
  report({ phase: "done", seg: segCount, segCount, consumedSegs: segCount, offset: file.size });
}
