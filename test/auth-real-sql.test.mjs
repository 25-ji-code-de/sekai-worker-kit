/*
 * Copyright 2026 The 25-ji-code-de Team
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * `authenticate` 跑真 SQL。
 *
 * ── 为什么现有测试不够 ──────────────────────────────────────────
 *
 * `worker-kit.test.mjs` 里的 `fakeDb` **忽略 SQL**，`first()` 直接返回构造好的
 * 那一行。于是查询语句本身从来没被执行过 —— 下面这条 JOIN 的语义
 * 一次都没被验证：
 *
 *     FROM access_tokens at
 *     JOIN users u ON at.user_id = u.id
 *     WHERE at.token = ?
 *
 * 这条 JOIN 承担着一个真实的安全性质：**用户被删之后，他遗留的 access token
 * 必须立刻失效**。假 db 测不出这件事 —— 把 JOIN 改成 LEFT JOIN、或者去掉
 * WHERE 条件，现有测试全都照样通过。
 *
 * 这里用 node:sqlite 建真表跑真查询。
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { authenticate } from '../src/auth.js';

/** 把 node:sqlite 包成 D1 的形状。 */
function makeD1(db) {
  return {
    prepare(sql) {
      return {
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
        async first() {
          return db.prepare(sql).all(...this.args)[0] ?? null;
        },
      };
    },
  };
}

let db;
let env;
const now = () => Date.now();

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE access_tokens (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      client_id TEXT,
      scope TEXT,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT
    );
  `);
  env = { AUTH_DB: makeD1(db) };
});

function addUser(id = 'u1', username = 'nako', email = 'nako@example.test') {
  db.prepare('INSERT INTO users (id, username, email) VALUES (?, ?, ?)').run(id, username, email);
}

function addToken(token, opts = {}) {
  const {
    userId = 'u1',
    clientId = 'hub_client',
    scope = 'openid profile',
    expiresAt = now() + 3_600_000,
  } = opts;
  db.prepare(
    `INSERT INTO access_tokens (token, user_id, client_id, scope, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(token, userId, clientId, scope, expiresAt, now());
}

const req = (auth) =>
  new Request('https://api.example/user/profile', auth === null ? {} : { headers: { Authorization: auth } });

describe('真 SQL：基本通路', () => {
  test('有效 token 拿得到用户', async () => {
    addUser();
    addToken('good');
    const user = await authenticate(req('Bearer good'), env);
    assert.deepEqual(user, {
      id: 'u1',
      username: 'nako',
      email: 'nako@example.test',
      clientId: 'hub_client',
      scopes: ['openid', 'profile'],
    });
  });

  test('查的是 token 那一行，不是随便一行', async () => {
    /*
     * 假 db 测不出这件事：它对任何 SQL 都返回同一行。
     * 去掉 WHERE 条件的话，这条会拿到错误的用户。
     */
    addUser('u1', 'nako');
    addUser('u2', 'mafuyu', 'mafuyu@example.test');
    addToken('token-a', { userId: 'u1' });
    addToken('token-b', { userId: 'u2' });

    assert.equal((await authenticate(req('Bearer token-a'), env)).id, 'u1');
    assert.equal((await authenticate(req('Bearer token-b'), env)).id, 'u2');
  });
});

describe('真 SQL：JOIN users 承担的安全性质', () => {
  test('用户被删之后，他遗留的 token 立刻失效', async () => {
    addUser();
    addToken('orphan');
    assert.ok(await authenticate(req('Bearer orphan'), env), '前置条件：删之前是有效的');

    db.prepare('DELETE FROM users WHERE id = ?').run('u1');

    assert.equal(
      await authenticate(req('Bearer orphan'), env),
      null,
      '用户已删，token 却仍然有效',
    );
  });

  test('token 指向一个从不存在的 user_id —— 拒', async () => {
    addToken('ghost', { userId: 'never_existed' });
    assert.equal(await authenticate(req('Bearer ghost'), env), null);
  });
});

describe('真 SQL：过期', () => {
  test('刚过期就失效', async () => {
    addUser();
    addToken('t', { expiresAt: now() - 1 });
    assert.equal(await authenticate(req('Bearer t'), env), null);
  });

  test('还差一秒过期仍然有效', async () => {
    addUser();
    addToken('t', { expiresAt: now() + 1000 });
    assert.ok(await authenticate(req('Bearer t'), env));
  });
});

describe('真 SQL：scope', () => {
  beforeEach(() => {
    addUser();
    addToken('t', { scope: 'openid profile email' });
  });

  test('要求的 scope 全部具备 —— 通过', async () => {
    assert.ok(await authenticate(req('Bearer t'), env, { requireScopes: ['openid', 'email'] }));
  });

  test('缺一个就拒', async () => {
    assert.equal(
      await authenticate(req('Bearer t'), env, { requireScopes: ['openid', 'admin'] }),
      null,
    );
  });

  test('scope 为 NULL 时不崩，且任何要求都不满足', async () => {
    db.prepare('UPDATE access_tokens SET scope = NULL WHERE token = ?').run('t');
    const user = await authenticate(req('Bearer t'), env);
    assert.deepEqual(user.scopes, [], 'NULL scope 应当变成空数组');
    assert.equal(await authenticate(req('Bearer t'), env, { requireScopes: ['openid'] }), null);
  });
});

describe('Authorization scheme 大小写不敏感（RFC 7235 §2.1）', () => {
  beforeEach(() => {
    addUser();
    addToken('t');
  });

  for (const scheme of ['Bearer', 'bearer', 'BEARER', 'BeArEr']) {
    test(`"${scheme} t" —— 接受`, async () => {
      assert.ok(await authenticate(req(`${scheme} t`), env), `${scheme} 被拒了`);
    });
  }

  test('scheme 之后必须有空格 —— "Bearert" 不算', async () => {
    assert.equal(await authenticate(req('Bearert'), env), null);
  });

  test('别的 scheme 仍然拒绝', async () => {
    for (const h of ['Basic t', 'Digest t', 'Token t', 'Bearer2 t']) {
      assert.equal(await authenticate(req(h), env), null, `${h} 被接受了`);
    }
  });
});
