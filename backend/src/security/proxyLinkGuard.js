/**
 * /api/proxy/link 应用层鉴权判定（纯逻辑，无框架依赖，便于单测）
 *
 * 背景：该接口返回上游直链 URL 与请求头（可能含存储凭据派生信息），
 * 只能由受信任的反代服务调用。Cloudpaste-Proxy.js 以
 * `Authorization: ApiKey <key>`（推荐）或 `Bearer <adminToken>` 调用，
 * 经 securityContext 解析为 principal：
 * - 管理员：{ type: "admin", isAdmin: true, isAuthenticated: true }
 * - API Key：{ type: "apiKey", isAdmin: false, isAuthenticated: true }
 * - 匿名：  { type: "anonymous", isAdmin: false, isAuthenticated: false }
 *
 * 匿名（含无效/过期凭据被降级为匿名者）一律拒绝，不再按分享
 * 过期/max_views 放行——分享密码校验不属于本接口职责。
 */

/**
 * @param {object|null|undefined} principal securityContext 挂载的 principal
 * @returns {{allowed:true,userType:"admin"|"apiKey"}|{allowed:false,status:401,code:string,message:string}}
 */
export function classifyProxyLinkPrincipal(principal) {
  if (principal && principal.isAuthenticated === true) {
    if (principal.isAdmin === true || principal.type === "admin") {
      return { allowed: true, userType: "admin" };
    }
    if (principal.type === "apiKey") {
      return { allowed: true, userType: "apiKey" };
    }
  }
  return {
    allowed: false,
    status: 401,
    code: "UNAUTHORIZED",
    message: "proxy/link requires admin or API key authentication",
  };
}
