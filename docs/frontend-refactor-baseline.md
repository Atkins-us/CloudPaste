# CloudPaste 前端重构基线（阶段 0 冻结）

冻结日期：2026-12-20。回滚点：提交 7bd7f940fcf77f67525b896de772940b4f6bff7a（v6.1）。
线上指纹（冻结时）：CSS `assets/index-COKfvC-J.css`、JS `assets/index-DaE0nfLL.js`，首页 200。

## 功能回归清单（每阶段相关项全跑）
1. 登录：admin（小写）/ 访客 / API Key 三方式，方式切换控件不截断。
2. 上传：流式、Uppy 分片、Telegram 三线自动走 R2 中转（telegramStagingRoute.js）。
3. 下载：>80MB Telegram 跳导出页；>80MB 非 Telegram 分段下载；普通下载与 Range。
4. 挂载浏览：14 挂载目录、排序、搜索、预览、重命名/移动/删除/分享。
5. 分享：文件/文本分享、分享设置、公开分享页。
6. 管理员：仪表盘、存储配置、API 密钥、系统设置、分享管理。
7. i18n 切换；PWA 安装提示、离线兜底。
8. 安全设置呈现不变：「新文件默认使用代理」「签名所有请求」。

## 视觉自审清单
桌面 1280 + 移动 390、深/浅双主题；边界过渡色无矩形硬边；开关/切换控件比例；
长文件名换行；表头吸顶不穿透；下拉/抽屉不被裁；页面切换无白闪跳变；统一缓动。

## 部署验证三件套
Actions 工作流 success + 线上 CSS/JS 指纹变化 + 首页 200，齐全才报已部署。
回滚 = revert 对应阶段提交。PWA 白屏时清站点数据/刷新两次。

## 设计规范（阶段 1 起生效）
- Token 单一来源：`frontend/src/styles/tokens.css`，组件只引用 `--cp-*` 变量。
- 禁止属性选择器全局覆盖（如 `[class*="switch"]`），禁止后写覆盖层；组件样式 scoped。
- 边界过渡色：玻璃层 + 光晕 + 渐变描边，容器边缘 mask 淡出，禁止矩形硬边。
- 动效：统一缓动 cubic-bezier(.22,1,.36,1)；入场 fade-rise；尊重 prefers-reduced-motion。
- 上游同步：策略待用户确认；重构期间每日同步可能冲突，冲突时人工处理。

## 完成记录（2026-12-20）
- 阶段0 e7f1435 基线冻结；阶段1 d3e429a+3ce5098 token/外壳/登录/基础组件；
  阶段2–4 aca816d 浏览上传35文件+分享paste11文件+管理员16文件 token 化，
  脚本模板逐字未改，功能全保留。线上 CSS index-3sHKHczd.css。
- 阶段5：覆盖层已删、属性选择器清零（原有JS查询除外）；PWA/i18n/预览器未动。
  残余：uppy-dashboard.css 与 components/uppy 子组件、Office/PathPassword 包装器、
  FileList 二维码深色对比、真机与登录后回归待用户确认。
