/**
 * 本周活动统计的周桶计算（纯逻辑，无框架依赖，便于单测）
 *
 * 口径：Asia/Shanghai 自然周，周一至周日。
 * 上海无夏令时，固定 UTC+8，故用固定偏移计算即可，不依赖 Intl 时区库。
 * 本周一 00:00 上海时间 = 周日 16:00 UTC。
 * 数据库 created_at 为 UTC（ISO 字符串或 CURRENT_TIMESTAMP），
 * SQL 侧用 date(created_at, '+8 hours') 换算为上海日期分桶，
 * 与本模块给出的 dates 一一对应。
 */

export const WEEKLY_TRENDS_TIMEZONE = "Asia/Shanghai";
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const formatUtcDate = (ms) => new Date(ms).toISOString().split("T")[0];

/**
 * 计算 now 所在上海自然周（周一至周日）。
 * @param {Date} [now]
 * @returns {{
 *   timezone: string,
 *   dates: string[],        // 周一至周日的上海日期 YYYY-MM-DD，共 7 个
 *   startDate: string,      // 周一上海日期
 *   endDate: string,        // 周日上海日期
 *   startUtcISO: string,    // 周一 00:00 上海 = 周日 16:00 UTC
 *   endUtcISO: string,      // 下周一 00:00 上海（不含）
 * }}
 */
export function getShanghaiWeek(now = new Date()) {
  const instant = now instanceof Date ? now : new Date(now);
  // 平移到“上海墙钟”后用 UTC getter 读年月日/星期
  const shanghaiWall = new Date(instant.getTime() + SHANGHAI_OFFSET_MS);
  const dayOfWeek = shanghaiWall.getUTCDay(); // 0=周日 … 6=周六（上海时间）
  const daysSinceMonday = (dayOfWeek + 6) % 7;

  const mondayWallMs =
    Date.UTC(shanghaiWall.getUTCFullYear(), shanghaiWall.getUTCMonth(), shanghaiWall.getUTCDate()) -
    daysSinceMonday * DAY_MS;

  const dates = Array.from({ length: 7 }, (_, i) => formatUtcDate(mondayWallMs + i * DAY_MS));

  return {
    timezone: WEEKLY_TRENDS_TIMEZONE,
    dates,
    startDate: dates[0],
    endDate: dates[6],
    // 上海墙钟周一 00:00 换回 UTC 瞬时：减 8 小时
    startUtcISO: new Date(mondayWallMs - SHANGHAI_OFFSET_MS).toISOString(),
    endUtcISO: new Date(mondayWallMs + 7 * DAY_MS - SHANGHAI_OFFSET_MS).toISOString(),
  };
}

/**
 * 把 [{date, count}] 按 dates 顺序补齐为 7 个数字（周一至周日）。
 * @param {Array<{date:string,count:number|string}>} data
 * @param {string[]} dates getShanghaiWeek().dates
 * @returns {number[]}
 */
export function bucketWeeklyCounts(data, dates) {
  const result = new Array(7).fill(0);
  if (!Array.isArray(data) || !Array.isArray(dates)) return result;
  for (const item of data) {
    if (!item || item.date == null) continue;
    const index = dates.indexOf(String(item.date).split("T")[0]);
    if (index !== -1) {
      const count = Number(item.count);
      result[index] = Number.isFinite(count) ? count : 0;
    }
  }
  return result;
}

/**
 * 把 [{date, count}] 补齐为周一至周日 7 桶 [{date, count}]。
 * @param {Array<{date:string,count:number|string}>} data
 * @param {string[]} dates
 * @returns {Array<{date:string,count:number}>}
 */
export function fillWeeklyBuckets(data, dates) {
  const counts = bucketWeeklyCounts(data, dates);
  return dates.map((date, i) => ({ date, count: counts[i] }));
}
