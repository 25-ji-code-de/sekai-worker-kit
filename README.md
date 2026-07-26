# @25-ji-code-de/sekai-worker-kit

SEKAI 生态 Cloudflare Worker 的共享中间件：SEKAI Pass token 校验、CORS、统一 JSON 信封。

取代 `gateway/src/middleware/` 与 `nako/src/{middleware,utils}/` 中重复的实现 —— 两边的 `authenticate()` 此前是同一个函数的 JS / TS 两份逐字拷贝。

## 安装

```bash
npm install @25-ji-code-de/sekai-worker-kit
```

## 用法

```js
import {
  authenticate,
  handleCors,
  withCors,
  successResponse,
  unauthorized,
  errorResponse,
} from '@25-ji-code-de/sekai-worker-kit';

export default {
  async fetch(request, env, ctx) {
    const preflight = handleCors(request);
    if (preflight) return preflight;

    const user = await authenticate(request, env);
    if (!user) return withCors(unauthorized());

    try {
      const stats = await loadStats(env, user.id);
      return withCors(successResponse(stats));
    } catch (err) {
      return withCors(errorResponse('server_error', '读取统计失败', 500, { details: err }));
    }
  },
};
```

## `authenticate(request, env, options?)`

直接查 SEKAI Pass 的 D1（`AUTH_DB` binding），不走 HTTP —— 省一次跨 Worker 往返。

任何失败路径都返回 `null` 而不抛异常：缺 Authorization 头、非 Bearer、token 超过 512 字符、查不到、已过期、`AUTH_DB` 未绑定、D1 报错。

```js
const user = await authenticate(request, env);
// → { id, username, email, clientId, scopes: string[] } | null
```

### scope 校验

`access_tokens` 表一直有 `scope` 和 `client_id` 列，但迁移前 gateway 与 nako **都没读** —— 任何 client、任何 scope 的 token 对所有端点一律放行。

本包把这两个字段带了出来，并提供可选的 scope 校验：

```js
const user = await authenticate(request, env, { requireScopes: ['profile', 'email'] });
```

不传 `requireScopes` 时不校验 scope，与迁移前行为一致 —— 收紧是各仓自己决定的事，升级本包不会改变现有行为。

## 响应信封

迁移前生态里有三种互不兼容的错误形状：

| 仓库 | 形状 |
|---|---|
| gateway | `{ error: true, message }` |
| nako | `{ success: false, error: { code, message } }` |
| storage-worker | `{ error: "message" }` |

本包收敛为 nako 的结构化形状，并**额外**保留一个顶层 `message` 镜像：

```json
{
  "success": false,
  "error": { "code": "invalid_request", "message": "缺少 project 参数" },
  "message": "缺少 project 参数"
}
```

顶层 `message` 是给 hub / 25ji 那些读 `body.message` 的客户端的兼容镜像，**新代码请读 `error.code` 与 `error.message`**。

> **storage-worker 是例外**，仍保留它自己的 `{ error: string }`：nightcord 的 `file-upload-service.js` 直接把 `body.error` 当字符串用（`error.error || ...`），换成对象会让上传报错变成 `[object Object]`。要统一得先改 nightcord。

成功形状：

```json
{ "success": true, "data": { }, "message": "可选" }
```

### 快捷函数

| 函数 | 状态码 | `error.code` |
|---|---|---|
| `successResponse(data, { message, status, headers })` | 200 | — |
| `errorResponse(code, message, status, { details, headers })` | 自定 | 自定 |
| `badRequest(message)` | 400 | `invalid_request` |
| `unauthorized(message)` | 401 | `unauthorized`（带 `WWW-Authenticate: Bearer`）|
| `forbidden(message)` | 403 | `forbidden` |
| `notFound(message)` | 404 | `not_found` |

所有错误响应带 `Cache-Control: no-cache, no-store, must-revalidate`，所有 JSON 响应带 `X-Content-Type-Options: nosniff`。

`details` 传 `Error` 时只取 `.message`，**绝不会把 stack 泄给客户端**。

## CORS

```js
handleCors(request)          // OPTIONS → 204；否则 null
withCors(response)           // 给已有响应补 CORS 头（Response.headers 不可变，会重建）
createCorsHeaders({ origin, methods, headers, maxAge })
CORS_HEADERS                 // 冻结的默认值
```

也可以直接用带 CORS 的响应变体：

```js
import { cors } from '@25-ji-code-de/sekai-worker-kit';
return cors.success(data);
return cors.error('not_found', '找不到', 404);
```

## 开发

```bash
npm test   # node:test，无需安装依赖
```

## 许可证

Apache-2.0，见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。
