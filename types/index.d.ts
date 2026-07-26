/*
 * Copyright 2026 The 25-ji-code-de Team
 * SPDX-License-Identifier: Apache-2.0
 */

/** SEKAI Pass access token 校验后得到的持有者。 */
export interface SekaiUser {
  id: string;
  username: string;
  email: string;
  /** 签发该 token 的 OAuth client。 */
  clientId: string;
  /** token 携带的 scope，已按空格拆分。 */
  scopes: string[];
}

export interface AuthenticateOptions {
  /**
   * 要求 token 的 scope 覆盖全部所列项。
   * 不给则不校验 scope（与各仓迁移前的行为一致）。
   */
  requireScopes?: string[];
}

/** Authorization 头超长时直接拒绝（防 DoS / 误粘贴）。 */
export const MAX_TOKEN_LEN: 512;

/** 从 Authorization 头取出 Bearer token；缺失或格式非法返回 null。 */
export function extractBearerToken(request: Request): string | null;

/**
 * 校验 access token 并返回持有者。
 *
 * 直接查 SEKAI Pass 的 D1（`AUTH_DB` binding），不走 HTTP。
 * 任何失败路径都返回 `null` 而不抛异常。
 */
export function authenticate(
  request: Request,
  env: { AUTH_DB?: unknown } | undefined,
  options?: AuthenticateOptions,
): Promise<SekaiUser | null>;

export interface CorsOptions {
  origin?: string;
  methods?: string[];
  headers?: string[];
  maxAge?: number;
}

/** 默认 CORS 头（冻结）。 */
export const CORS_HEADERS: Readonly<Record<string, string>>;

export function createCorsHeaders(options?: CorsOptions): Record<string, string>;

/** OPTIONS 返回 204，否则返回 null 让调用方继续。 */
export function handleCors(
  request: Request,
  headers?: Record<string, string>,
): Response | null;

/** 给已有响应补上 CORS 头（会重建 Response，因为 headers 不可变）。 */
export function withCors(response: Response, headers?: Record<string, string>): Response;

/** JSON 响应的基础头。 */
export const JSON_HEADERS: Readonly<Record<string, string>>;

export function jsonResponse(
  data: unknown,
  status?: number,
  headers?: Record<string, string>,
): Response;

export interface SuccessOptions {
  message?: string;
  status?: number;
  headers?: Record<string, string>;
}

export interface ErrorOptions {
  /** 传 Error 时只取 `.message`，绝不泄漏 stack。 */
  details?: unknown;
  headers?: Record<string, string>;
}

/** `{ success: true, data, message? }` */
export function successResponse(data: unknown, options?: SuccessOptions): Response;

/**
 * `{ success: false, error: { code, message, details? }, message }`
 *
 * 顶层 `message` 是给旧客户端的兼容镜像，新代码请读 `error.code` / `error.message`。
 */
export function errorResponse(
  code: string,
  message: string,
  status?: number,
  options?: ErrorOptions,
): Response;

/** 401，附带 `WWW-Authenticate: Bearer`。 */
export function unauthorized(message?: string, options?: ErrorOptions): Response;
/** 403。 */
export function forbidden(message?: string, options?: ErrorOptions): Response;
/** 404。 */
export function notFound(message?: string, options?: ErrorOptions): Response;
/** 400。 */
export function badRequest(message?: string, options?: ErrorOptions): Response;

/** 附带 CORS 头的响应变体。 */
export const cors: {
  success(data: unknown, options?: SuccessOptions): Response;
  error(code: string, message: string, status?: number, options?: ErrorOptions): Response;
};
