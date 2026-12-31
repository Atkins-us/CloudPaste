import { Hono } from "hono";
import { ValidationError } from "../http/errors.js";
import { BackupService } from "../services/BackupService.js";
import { ApiStatus, UserType } from "../constants/index.js";
import { jsonOk } from "../utils/common.js";
import { usePolicy } from "../security/policies/policies.js";
import { resolvePrincipal } from "../security/helpers/principal.js";

const backupRoutes = new Hono();
const requireAdmin = usePolicy("admin.all");

const parseBackupJsonFromFormData = async (formData) => {
  const file = formData.get("backup_file");
  if (!file) {
    throw new ValidationError("请选择备份文件");
  }
  if (!file.name.endsWith(".json")) {
    throw new ValidationError("只支持JSON格式的备份文件");
  }

  const fileContent = await file.text();
  return await Promise.resolve()
    .then(() => JSON.parse(fileContent))
    .catch(() => {
      throw new ValidationError("备份文件格式错误，请确保是有效的JSON文件");
    });
};

/**
 * 创建备份
 * POST /api/admin/backup/create
 */
backupRoutes.post("/api/admin/backup/create", requireAdmin, async (c) => {
  const body = await c.req.json();
  const { backup_type = "full", selected_modules = [] } = body;

  if (backup_type === "modules" && (!selected_modules || selected_modules.length === 0)) {
    throw new ValidationError("模块备份必须选择至少一个模块");
  }

  const backupService = new BackupService(c.env.DB, c.env);
  const backupData = await backupService.createBackup({
    backup_type,
    selected_modules,
  });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `cloudpaste-${backup_type}-${timestamp}.json`;

  return new Response(JSON.stringify(backupData, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-cache",
    },
  });
});

/**
 * 还原预检查（不写入数据库）
 * POST /api/admin/backup/restore/preview
 */
backupRoutes.post("/api/admin/backup/restore/preview", requireAdmin, async (c) => {
  const formData = await c.req.formData();
  const mode = formData.get("mode") || "overwrite";

  const backupData = await parseBackupJsonFromFormData(formData);

  const backupService = new BackupService(c.env.DB, c.env);
  const { userId: currentAdminId } = resolvePrincipal(c, { allowedTypes: [UserType.ADMIN] });
  const skipIntegrityCheck = formData.get("skipIntegrityCheck") === "true";
  const preserveTimestamps = formData.get("preserveTimestamps") === "true";

  const preview = await backupService.previewRestoreBackup(backupData, {
    mode,
    currentAdminId,
    skipIntegrityCheck,
    preserveTimestamps,
  });

  const hardErrors = Array.isArray(preview?.issues) ? preview.issues.filter((i) => i?.level === "error") : [];
  const ok = hardErrors.length === 0;

  return jsonOk(
    c,
    {
      ok,
      preview,
    },
    ok ? "备份还原预检查通过" : "备份还原预检查发现问题",
  );
});

/**
 * 还原备份
 * POST /api/admin/backup/restore
 */
backupRoutes.post("/api/admin/backup/restore", requireAdmin, async (c) => {
  const formData = await c.req.formData();
  const mode = formData.get("mode") || "overwrite";
  const backupData = await parseBackupJsonFromFormData(formData);

  const backupService = new BackupService(c.env.DB, c.env);
  const { userId: currentAdminId } = resolvePrincipal(c, { allowedTypes: [UserType.ADMIN] });
  const skipIntegrityCheck = formData.get("skipIntegrityCheck") === "true";
  const preserveTimestamps = formData.get("preserveTimestamps") === "true";

  const result = await backupService.restoreBackup(backupData, {
    mode,
    currentAdminId,
    skipIntegrityCheck,
    preserveTimestamps,
  });

  return jsonOk(
    c,
    {
      restored_tables: result.restored_tables,
      total_records: result.total_records,
      results: result.results,
      integrity_issues: result.integrityIssues || [],
      mode,
      backup_info: {
        backup_type: backupData.metadata.backup_type,
        timestamp: backupData.metadata.timestamp,
      },
    },
    "数据还原成功"
  );
});

/**
 * 获取备份模块信息
 * GET /api/admin/backup/modules
 */
backupRoutes.get("/api/admin/backup/modules", requireAdmin, async (c) => {
  const backupService = new BackupService(c.env.DB, c.env);
  const modules = await backupService.getModulesInfo();

  return jsonOk(c, { modules }, "获取模块信息成功");
});

/**
 * 一次性导出历史明文密码表（删表前备份用，导出后即移除本端点）
 * POST /api/admin/backup/plain-password-export-once
 * 需请求头 x-once-key，其 SHA-256 须与下方常量一致
 */
const PLAIN_PASSWORD_EXPORT_KEY_SHA256 =
  "7da00e45c7684ff3ad88dc1247e83322698d93979f03c2dfa764bbfd8ab10341";
backupRoutes.post("/api/admin/backup/plain-password-export-once", async (c) => {
  const key = c.req.header("x-once-key") || "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== PLAIN_PASSWORD_EXPORT_KEY_SHA256) {
    return c.json({ success: false, message: "unauthorized" }, 401);
  }
  const db = c.env.DB;
  const out = { exported_at: new Date().toISOString(), tables: {} };
  for (const table of ["paste_passwords", "file_passwords"]) {
    const schema = await db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?")
      .bind(table)
      .first();
    let rows = [];
    if (schema) {
      const res = await db.prepare(`SELECT * FROM ${table}`).all();
      rows = res?.results || [];
    }
    out.tables[table] = { schema_sql: schema?.sql || null, row_count: rows.length, rows };
  }
  return new Response(JSON.stringify(out), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
});

export { backupRoutes };
