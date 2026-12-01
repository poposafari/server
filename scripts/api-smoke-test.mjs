/**
 * 개발 서버 REST API 스모크 테스트.
 *
 *   pnpm run db:dev && pnpm run dev
 *   node scripts/api-smoke-test.mjs
 *
 * 매 실행마다 신규 계정 2개를 만들어 전 도메인 엔드포인트를 호출하고,
 * 응답 상태 + DB 반영 결과를 함께 검증한다.
 * 소켓 플레이가 필요한 흐름(이동, 실시간 브로드캐스트)과 OAuth 콜백은 제외한다.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(
  readFileSync(resolve(ROOT, '.env.dev'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);

const BASE = `http://localhost:${env.API_PORT}/api`;
const REQ_TIMEOUT_MS = Number(process.env.REQ_TIMEOUT_MS ?? 5000);
const PG_CONTAINER = process.env.PG_CONTAINER ?? 'poposerver_postgres';
const DB = [
  'exec',
  '-i',
  PG_CONTAINER,
  'psql',
  '-U',
  env.DB_USERNAME,
  '-d',
  env.DB_DATABASE,
  '-tAc',
];

function sql(q) {
  return execFileSync('docker', [...DB, q], { encoding: 'utf8' }).trim();
}

let cookie = '';
const results = [];
let step = 0;

function record(name, ok, detail) {
  step++;
  results.push({ step, name, ok, detail });
  const tag = ok ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
  console.log(`${String(step).padStart(3)}. ${tag}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function recordSkip(name, reason) {
  step++;
  results.push({ step, name, ok: true, skipped: true, detail: reason });
  console.log(`${String(step).padStart(3)}. \x1b[33mSKIP\x1b[0m  ${name} — ${reason}`);
}

async function waitFor(fn, ms = 2000, interval = 100) {
  const until = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > until) return null;
    await new Promise((r) => setTimeout(r, interval));
  }
}

async function req(method, path, body, opts = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie && !opts.noCookie) headers.cookie = cookie;
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return {
      status: 0,
      body: timedOut ? `<${REQ_TIMEOUT_MS}ms 무응답>` : `<fetch 실패: ${e?.message}>`,
      headers: new Headers(),
      timedOut,
    };
  }
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [kv] = c.split(';');
    if (kv.startsWith('sid=')) cookie = kv;
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

function check(name, cond, detail) {
  record(name, !!cond, detail);
  return !!cond;
}

async function expectStatus(name, method, path, body, want, opts) {
  const r = await req(method, path, body, opts);
  const ok = Array.isArray(want) ? want.includes(r.status) : r.status === want;
  record(
    `${name} [${method} ${path}]`,
    ok,
    `status=${r.status}${ok ? '' : ` want=${want} body=${JSON.stringify(r.body).slice(0, 200)}`}`,
  );
  return r;
}

const LIST_ENDPOINTS = [
  ['코스튬 목록', '/users/me/costumes', 'user_costume', ''],
  ['도감', '/users/me/pokedex', 'user_pokedex', ''],
  ['방문 맵', '/users/me/visited-maps', 'user_town_map', ''],
  ['가방', '/users/me/items', 'user_item', ''],
  ['박스 포켓몬', '/users/me/pokemons', 'user_pokemon', ' and party_slot is null'],
  ['박스 메타', '/users/me/boxes', 'user_box_meta', ''],
];

async function checkListEndpoints(acc, tag) {
  let nonEmpty = 0;
  for (const [name, path, table, extra] of LIST_ENDPOINTS) {
    const r = await expectStatus(`${tag} ${name}`, 'GET', path, undefined, 200);
    const data = r.body?.data;
    const dbCount = Number(sql(`select count(*) from ${table} where account_id=${acc}${extra}`));
    if (dbCount > 0) nonEmpty++;
    check(
      `${tag} ${name} 응답 배열 길이 = DB ${dbCount}건`,
      Array.isArray(data) && data.length === dbCount,
      `body=${Array.isArray(data) ? data.length : `배열아님(${typeof data})`} db=${dbCount}`,
    );
  }
  return nonEmpty;
}

const qty = (acc, item) =>
  sql(
    `select coalesce((select quantity from user_item where account_id=${acc} and item_id='${item}'),0)`,
  );
const money = (acc) => sql(`select money from "user" where account_id=${acc}`);

function checkEntryBallGrant(tag, r, ballBefore, want, level, rank) {
  const g = r.body?.data?.ballGrant;
  const ballAfter = Number(qty(accountId, 'safari-ball'));
  check(
    `${tag} 입장 응답 ballGrant`,
    g?.itemId === 'safari-ball' && g?.quantity === want && g?.newQuantity === ballAfter,
    `ballGrant=${JSON.stringify(g)} db=${ballAfter}`,
  );
  check(
    `DB: ${tag} 사파리볼 +${want}`,
    ballAfter === ballBefore + want,
    `${ballBefore} → ${ballAfter}`,
  );
  const detail = sql(
    `select detail::text from audit_log where account_id=${accountId} and action='SAFARI_ENTER' order by id desc limit 1`,
  );
  let d = null;
  try {
    d = JSON.parse(detail);
  } catch {}
  check(
    `${tag} audit SAFARI_ENTER detail`,
    d?.level === level && d?.rank === rank && d?.ballsGranted === want,
    `detail=${detail}`,
  );
}

async function signup(suffix = '') {
  const uname = 'test' + suffix + Date.now().toString().slice(-7);
  const pw = 'testpass123';
  cookie = '';
  const r = await req('POST', '/accounts', { username: uname, password: pw });
  const id = sql(`select id from account where provider_id='${uname}' and provider='local'`);
  return { uname, pw, id, status: r.status };
}

const pw = 'testpass123';
let uname, accountId;

// ───────────────────────── AUTH ─────────────────────────
console.log('\n--- auth ---');
await expectStatus(
  '회원가입 validation 실패',
  'POST',
  '/accounts',
  { username: 'AB', password: 'x' },
  400,
);
{
  const a = await signup();
  uname = a.uname;
  accountId = a.id;
  record(
    '회원가입 [POST /accounts]',
    a.status === 201,
    `status=${a.status} account_id=${accountId}`,
  );
  check('DB: account 행 생성', !!accountId);
  check(
    'DB: 세션 행 생성',
    sql(`select count(*) from session where account_id=${accountId}`) === '1',
  );
}
await expectStatus('중복 회원가입', 'POST', '/accounts', { username: uname, password: pw }, 409);
await expectStatus('세션 확인', 'GET', '/sessions/current', undefined, 200);
await expectStatus('쿠키 없이 세션 확인', 'GET', '/sessions/current', undefined, 401, {
  noCookie: true,
});
await expectStatus('로그아웃', 'POST', '/auth/logout', undefined, 200);
await expectStatus('로그아웃 후 세션 확인', 'GET', '/sessions/current', undefined, 401);
await expectStatus(
  '잘못된 비밀번호 로그인',
  'POST',
  '/sessions',
  { username: uname, password: 'wrongpass1' },
  [400, 401],
);
await expectStatus('로그인', 'POST', '/sessions', { username: uname, password: pw }, 201);
await expectStatus('로그인 후 세션 확인', 'GET', '/sessions/current', undefined, 200);
{
  const r = await req('GET', '/auth/oauth/kakao/authorize');
  record(
    '없는 OAuth provider [GET /auth/oauth/kakao/authorize]',
    r.status === 404,
    `status=${r.status}`,
  );
  const g = await req('GET', '/auth/oauth/google/authorize');
  record(
    'OAuth authorize 리다이렉트 [GET /auth/oauth/google/authorize]',
    g.status === 302,
    `status=${g.status} → ${(g.headers.get('location') || '').slice(0, 45)}…`,
  );
}

// ───────────────────────── USER ─────────────────────────
console.log('\n--- user ---');
await expectStatus('유저 생성 전 조회', 'GET', '/users/me', undefined, 404);
const slot = (costumeId, colorA = null, colorB = null) => ({ costumeId, colorA, colorB });
const costume = {
  skin: slot('skin_0001', 'color_0001'),
  hair: slot('hair_0001', 'color_0005'),
  top: slot('top_0001', 'color_0011', 'color_0012'),
  bottom: slot('bottom_0001', 'color_0013'),
  bag: slot('bag_0001', 'color_0012', 'color_0014'),
};
await expectStatus(
  '닉네임 validation 실패',
  'POST',
  '/users',
  { nickname: 'a', gender: 'male', costume },
  400,
);
await expectStatus(
  '예약어 닉네임 거부',
  'POST',
  '/users',
  { nickname: 'admin1', gender: 'male', costume },
  400,
);
await expectStatus(
  '코스튬 포맷 validation',
  'POST',
  '/users',
  {
    nickname: 'Tester1',
    gender: 'male',
    costume: { ...costume, skin: slot('x', 'color_0001') },
  },
  400,
);
const paidAcc = await expectStatus(
  '가입 때 판매 acc 거부',
  'POST',
  '/users',
  {
    nickname: 'Tester1',
    gender: 'male',
    costume: { ...costume, acc: slot('acc_0003', 'color_0012', 'color_0013') },
  },
  400,
);
check(
  '가입 때 판매 acc 거부 이유',
  String(paidAcc.body?.message ?? '').includes('is not a default costume'),
  `message=${paidAcc.body?.message}`,
);
const nickname = 'T' + Date.now().toString().slice(-8);
await expectStatus('유저 생성', 'POST', '/users', { nickname, gender: 'male', costume }, 201);
check(
  'DB: user 행 생성',
  sql(`select nickname from "user" where account_id=${accountId}`) === nickname,
);
check(
  'DB: 착용 5부위 저장',
  sql(
    `select string_agg(slot||'='||costume_id, ',' order by slot) from user_equip where account_id=${accountId}`,
  ) === 'bag=bag_0001,bottom=bottom_0001,hair=hair_0001,skin=skin_0001,top=top_0001',
  `equip=${sql(`select string_agg(slot||'='||costume_id, ',' order by slot) from user_equip where account_id=${accountId}`)}`,
);
check(
  'DB: 기본템은 user_costume 행 없음',
  sql(`select count(*) from user_costume where account_id=${accountId}`) === '0',
);
check('DB: 시작 아이템 safari-ball 1개', qty(accountId, 'safari-ball') === '1');
await expectStatus(
  '중복 유저 생성',
  'POST',
  '/users',
  { nickname: nickname + 'x', gender: 'male', costume },
  409,
);
{
  const r = await expectStatus('내 정보 조회', 'GET', '/users/me', undefined, 200);
  const d = r.body?.data;
  check(
    '내 정보 응답 형태',
    d && d.profile?.nickname === nickname && Array.isArray(d.party) && !!d.safariTicket,
    `money=${d?.profile?.money} lastMapId=${d?.profile?.lastMapId} ticket=${d?.safariTicket?.available}`,
  );
}

console.log('\n--- 조회계 ---');
await checkListEndpoints(accountId, 'S1');

// ─────────────────── 코스튬 ───────────────────
console.log('\n--- 코스튬 ---');
{
  const HAT = 'hat_0001';
  const setMoney = (n) => sql(`update "user" set money=${n} where account_id=${accountId}`);
  const moneyOf = () => Number(sql(`select money from "user" where account_id=${accountId}`));
  const ownsHat = () =>
    sql(`select count(*) from user_costume where account_id=${accountId} and costume_id='${HAT}'`);
  const buyAudits = () =>
    Number(
      sql(`select count(*) from audit_log where account_id=${accountId} and action='COSTUME_BUY'`),
    );
  const equipRows = () =>
    sql(
      `select string_agg(slot||'='||costume_id||':'||coalesce(color_a,'-')||':'||coalesce(color_b,'-'), ',' order by slot) from user_equip where account_id=${accountId}`,
    );

  const shop = await expectStatus('코스튬 상점 목록', 'GET', '/costume-shop/items', undefined, 200);
  const hatItem = (shop.body?.data?.items ?? []).find((i) => i.costumeId === HAT);
  check(
    '상점에 캡 모자 ₽500',
    hatItem?.price === 500,
    `items=${JSON.stringify(shop.body?.data?.items)}`,
  );
  await expectStatus(
    '안 파는 코스튬 구매 거부',
    'POST',
    '/users/me/costumes/top_0001/buy',
    undefined,
    400,
  );

  setMoney(499);
  await expectStatus('돈 부족 구매 거부', 'POST', `/users/me/costumes/${HAT}/buy`, undefined, 400);
  check(
    'DB: 돈 부족이면 소유도 롤백',
    ownsHat() === '0' && moneyOf() === 499,
    `owned=${ownsHat()} money=${moneyOf()}`,
  );

  setMoney(1000);
  const auditBefore = buyAudits();
  const burst = await Promise.all(
    Array.from({ length: 5 }, () => req('POST', `/users/me/costumes/${HAT}/buy`)),
  );
  const statuses = burst.map((r) => r.status).sort();
  check(
    '구매 연타 5건: 200 1건·409 4건',
    statuses.join(',') === '200,409,409,409,409',
    `statuses=${statuses}`,
  );
  check('DB: 연타해도 돈 1번만 차감', moneyOf() === 500, `money=${moneyOf()}`);
  check('DB: 연타해도 소유 1행', ownsHat() === '1', `owned=${ownsHat()}`);
  check('DB: 구매 audit 1행', buyAudits() === auditBefore + 1, `${auditBefore} → ${buyAudits()}`);
  await expectStatus(
    '이미 가진 코스튬 재구매 409',
    'POST',
    `/users/me/costumes/${HAT}/buy`,
    undefined,
    409,
  );
  check('DB: 재구매 거부 뒤 돈 그대로', moneyOf() === 500, `money=${moneyOf()}`);

  const before = equipRows();
  const withHat = { ...costume, hat: slot(HAT, 'color_0012', 'color_0011') };
  await expectStatus(
    '옷가게에서 모자 착용',
    'PUT',
    '/users/me/equip',
    { station: 'boutique', equip: withHat },
    200,
  );
  check(
    'DB: 모자 행 추가',
    equipRows() === `${before},hat=${HAT}:color_0012:color_0011`.split(',').sort().join(','),
    `equip=${equipRows()}`,
  );
  {
    const me = await req('GET', '/users/me');
    check(
      '내 정보 equip에 모자',
      me.body?.data?.equip?.hat?.costumeId === HAT,
      `equip=${JSON.stringify(me.body?.data?.equip)}`,
    );
  }
  await expectStatus(
    '옷가게에서 모자 벗기',
    'PUT',
    '/users/me/equip',
    { station: 'boutique', equip: costume },
    200,
  );
  check('DB: 빠진 부위 행 삭제', equipRows() === before, `equip=${equipRows()}`);

  await expectStatus(
    '옷가게에서 머리 변경 거부',
    'PUT',
    '/users/me/equip',
    { station: 'boutique', equip: { ...costume, hair: slot('hair_0002', 'color_0005') } },
    400,
  );
  await expectStatus(
    '미용실에서 상의 색 변경 거부',
    'PUT',
    '/users/me/equip',
    { station: 'salon', equip: { ...costume, top: slot('top_0001', 'color_0012', 'color_0012') } },
    400,
  );
  check('DB: 거부된 저장은 착용 그대로', equipRows() === before, `equip=${equipRows()}`);
  await expectStatus(
    'station 없는 옛 body 거부',
    'PUT',
    '/users/me/equip',
    { equip: costume },
    400,
  );
  await expectStatus(
    '미용실에서 머리 변경',
    'PUT',
    '/users/me/equip',
    { station: 'salon', equip: { ...costume, hair: slot('hair_0002', 'color_0005') } },
    200,
  );
  check(
    'DB: 머리 변경 반영',
    equipRows().includes('hair=hair_0002:color_0005:-'),
    `equip=${equipRows()}`,
  );

  sql(`delete from user_costume where account_id=${accountId} and costume_id='${HAT}'`);
  await expectStatus(
    '안 가진 코스튬 착용 거부',
    'PUT',
    '/users/me/equip',
    {
      station: 'boutique',
      equip: {
        ...costume,
        hair: slot('hair_0002', 'color_0005'),
        hat: slot(HAT, 'color_0012', 'color_0011'),
      },
    },
    400,
  );
  check('DB: 안 가진 코스튬 착용 안 됨', !equipRows().includes('hat='), `equip=${equipRows()}`);

  const FEMALE_TOP = 'top_0010';
  const ownsFemaleTop = () =>
    sql(
      `select count(*) from user_costume where account_id=${accountId} and costume_id='${FEMALE_TOP}'`,
    );
  setMoney(5000);
  const otherBody = await expectStatus(
    '다른 성별 코스튬 구매 거부',
    'POST',
    `/users/me/costumes/${FEMALE_TOP}/buy`,
    undefined,
    400,
  );
  check(
    '다른 성별 구매 거부 code',
    otherBody.body?.code === 'DTO_INVALID',
    `code=${otherBody.body?.code}`,
  );
  check(
    'DB: 다른 성별 구매는 돈·소유 그대로',
    moneyOf() === 5000 && ownsFemaleTop() === '0',
    `money=${moneyOf()} owned=${ownsFemaleTop()}`,
  );

  const salonEquip = { ...costume, hair: slot('hair_0002', 'color_0005') };
  const withAcc = { ...salonEquip, acc: slot('acc_0001', 'color_0012', 'color_0013') };
  await expectStatus(
    '옷가게에서 기본 acc 착용',
    'PUT',
    '/users/me/equip',
    { station: 'boutique', equip: withAcc },
    200,
  );
  check(
    'DB: acc 행 추가',
    equipRows().includes('acc=acc_0001:color_0012:color_0013'),
    `equip=${equipRows()}`,
  );
  await expectStatus(
    '미용실에서 acc 벗기 거부',
    'PUT',
    '/users/me/equip',
    { station: 'salon', equip: salonEquip },
    400,
  );
  check(
    'DB: acc 벗기 거부 뒤 착용 그대로',
    equipRows().includes('acc=acc_0001:color_0012:color_0013'),
    `equip=${equipRows()}`,
  );
}

// ─────────────────── 사파리 티켓 ───────────────────
console.log('\n--- 사파리 티켓 ---');
{
  const r = await expectStatus('티켓 상태', 'GET', '/users/me/safari-ticket', undefined, 200);
  check(
    '신규 유저 티켓 1개 선지급',
    r.body?.data?.available === 1,
    `available=${r.body?.data?.available}`,
  );
  const c = await expectStatus(
    '티켓 claim',
    'POST',
    '/users/me/safari-ticket/claim',
    undefined,
    200,
  );
  check('claim 1개', c.body?.data?.claimed === 1, `claimed=${c.body?.data?.claimed}`);
  check('DB: 티켓 아이템 1개', qty(accountId, 'safari-zone-ticket') === '1');
}
await expectStatus('소진 후 재claim 거부', 'POST', '/users/me/safari-ticket/claim', undefined, 400);
sql(
  `update "user" set safari_ticket_regen_at = now() - interval '17 hours' where account_id=${accountId}`,
);
{
  const r = await expectStatus(
    '17시간 경과 후 claim',
    'POST',
    '/users/me/safari-ticket/claim',
    undefined,
    200,
  );
  check('claim 2개', r.body?.data?.claimed === 2, `claimed=${r.body?.data?.claimed}`);
  check(
    'DB: 티켓 누적 3개',
    qty(accountId, 'safari-zone-ticket') === '3',
    `qty=${qty(accountId, 'safari-zone-ticket')}`,
  );
}

// ─────────────────── 아이템 ───────────────────
console.log('\n--- 아이템 ---');
sql(`update "user" set money=100000 where account_id=${accountId}`);
{
  await expectStatus(
    '구매(quick-ball x10 @1000)',
    'POST',
    '/users/me/items/quick-ball/buy',
    { quantity: 10, martId: 'ball' },
    200,
  );
  check('DB: 소지금 100000→90000', money(accountId) === '90000', `money=${money(accountId)}`);
  check(
    'DB: quick-ball 0→10',
    qty(accountId, 'quick-ball') === '10',
    `qty=${qty(accountId, 'quick-ball')}`,
  );
}
{
  const r = await expectStatus(
    '사파리볼 구매 거부',
    'POST',
    '/users/me/items/safari-ball/buy',
    { quantity: 1, martId: 'ball' },
    400,
  );
  check('사파리볼 구매 거부 code', r.body?.code === 'ITEM_NOT_PURCHASABLE', `code=${r.body?.code}`);
  check(
    'DB: 사파리볼 구매 거부 후 소지금·수량 그대로',
    money(accountId) === '90000' && qty(accountId, 'safari-ball') === '1',
    `money=${money(accountId)} qty=${qty(accountId, 'safari-ball')}`,
  );
}
{
  const marts = await expectStatus('상점 목록(ball)', 'GET', '/marts/ball/items', undefined, 200);
  check(
    '상점 목록에 quick-ball 포함',
    Array.isArray(marts.body?.data?.items) && marts.body.data.items.includes('quick-ball'),
    `items=${JSON.stringify(marts.body?.data?.items)?.slice(0, 80)}`,
  );
  await expectStatus('없는 상점 목록', 'GET', '/marts/no-such-mart/items', undefined, 400);

  const noMart = await expectStatus(
    '상점 id 없는 구매',
    'POST',
    '/users/me/items/quick-ball/buy',
    { quantity: 1 },
    400,
  );
  check('상점 id 없는 구매 code', noMart.body?.code === 'DTO_INVALID', `code=${noMart.body?.code}`);
  await expectStatus(
    '없는 상점 구매',
    'POST',
    '/users/me/items/quick-ball/buy',
    { quantity: 1, martId: 'no-such-mart' },
    400,
  );
  const unlisted = await expectStatus(
    '상점에 없는 아이템 구매(repel)',
    'POST',
    '/users/me/items/repel/buy',
    { quantity: 1, martId: 'ball' },
    400,
  );
  check(
    '상점에 없는 아이템 code',
    unlisted.body?.code === 'ITEM_NOT_PURCHASABLE',
    `code=${unlisted.body?.code}`,
  );
  const otherMart = await expectStatus(
    '다른 상점 아이템 구매(net-ball @bicycle)',
    'POST',
    '/users/me/items/net-ball/buy',
    { quantity: 1, martId: 'bicycle' },
    400,
  );
  check(
    '다른 상점 아이템 code',
    otherMart.body?.code === 'ITEM_NOT_PURCHASABLE',
    `code=${otherMart.body?.code}`,
  );
  check(
    'DB: 상점 검증 거부 후 소지금 그대로',
    money(accountId) === '90000',
    `money=${money(accountId)}`,
  );
}
await expectStatus(
  '구매 불가 아이템',
  'POST',
  '/users/me/items/experience-candy-l/buy',
  { quantity: 1, martId: 'ball' },
  400,
);
await expectStatus(
  '없는 아이템 구매',
  'POST',
  '/users/me/items/no-such-item/buy',
  { quantity: 1, martId: 'ball' },
  404,
);
await expectStatus(
  '구매 수량 validation(0)',
  'POST',
  '/users/me/items/quick-ball/buy',
  { quantity: 0, martId: 'ball' },
  400,
);
await expectStatus(
  '소지금 초과 구매',
  'POST',
  '/users/me/items/quick-ball/buy',
  { quantity: 9999, martId: 'ball' },
  400,
);
{
  await expectStatus(
    '판매(quick-ball x4 @50)',
    'POST',
    '/users/me/items/quick-ball/sell',
    { quantity: 4 },
    200,
  );
  check('DB: 소지금 90000→90200', money(accountId) === '90200', `money=${money(accountId)}`);
  check(
    'DB: quick-ball 10→6',
    qty(accountId, 'quick-ball') === '6',
    `qty=${qty(accountId, 'quick-ball')}`,
  );
}
{
  const r = await expectStatus(
    '사파리볼 판매 거부',
    'POST',
    '/users/me/items/safari-ball/sell',
    { quantity: 1 },
    400,
  );
  check('사파리볼 판매 거부 code', r.body?.code === 'ITEM_NOT_SELLABLE', `code=${r.body?.code}`);
  check(
    'DB: 사파리볼 판매 거부 후 소지금·수량 그대로',
    money(accountId) === '90200' && qty(accountId, 'safari-ball') === '1',
    `money=${money(accountId)} qty=${qty(accountId, 'safari-ball')}`,
  );
}
await expectStatus(
  '보유량 초과 판매',
  'POST',
  '/users/me/items/quick-ball/sell',
  { quantity: 999 },
  400,
);
await expectStatus(
  '판매 불가 아이템',
  'POST',
  '/users/me/items/safari-zone-ticket/sell',
  { quantity: 1 },
  400,
);
await expectStatus(
  '비-key 아이템 즐겨찾기 거부',
  'PATCH',
  '/users/me/items/safari-ball',
  { register: true },
  400,
);
await expectStatus(
  '미보유 key 아이템 즐겨찾기 거부',
  'PATCH',
  '/users/me/items/bicycle',
  { register: true },
  400,
);
{
  await expectStatus(
    '자전거 구매(15000)',
    'POST',
    '/users/me/items/bicycle/buy',
    { quantity: 1, martId: 'bicycle' },
    200,
  );
  check('DB: 소지금 90200→75200', money(accountId) === '75200', `money=${money(accountId)}`);
  await expectStatus(
    '자전거 중복 구매 거부',
    'POST',
    '/users/me/items/bicycle/buy',
    { quantity: 1, martId: 'bicycle' },
    400,
  );
  await expectStatus('즐겨찾기 등록', 'PATCH', '/users/me/items/bicycle', { register: true }, 200);
  check(
    'DB: register=true',
    sql(`select register from user_item where account_id=${accountId} and item_id='bicycle'`) ===
      't',
  );
  await expectStatus('즐겨찾기 해제', 'PATCH', '/users/me/items/bicycle', { register: false }, 200);
  check(
    'DB: register=false',
    sql(`select register from user_item where account_id=${accountId} and item_id='bicycle'`) ===
      'f',
  );
}
await expectStatus(
  'register 타입 validation',
  'PATCH',
  '/users/me/items/bicycle',
  { register: 'yes' },
  400,
);

// ─────────────────── 화석 ───────────────────
console.log('\n--- 화석 ---');
await expectStatus('레시피 범위 초과(16)', 'POST', '/users/me/fossils/16/restore', undefined, 400);
await expectStatus('숫자 아닌 fossilId', 'POST', '/users/me/fossils/abc/restore', undefined, 400);
await expectStatus('재료 없이 복원', 'POST', '/users/me/fossils/1/restore', undefined, 400);
sql(
  `insert into user_item(account_id,item_id,quantity) values(${accountId},'helix-fossil',1) on conflict (account_id,item_id) do update set quantity=1`,
);
let pokemonId;
{
  const r = await expectStatus(
    '화석 복원(1 → 0138)',
    'POST',
    '/users/me/fossils/1/restore',
    undefined,
    201,
  );
  pokemonId = r.body?.data?.pokemon?.id;
  const row = sql(
    `select pokedex_id||'|'||level||'|'||coalesce(party_slot::text,'null') from user_pokemon where id=${pokemonId}`,
  );
  check('DB: 포켓몬 생성(0138 / L20 / 파티0번)', row === '0138|20|0', `row=${row} id=${pokemonId}`);
  check('DB: 화석 재료 소모', qty(accountId, 'helix-fossil') === '0');
  check(
    'DB: 도감 등록',
    sql(
      `select caught_count from user_pokedex where account_id=${accountId} and pokedex_id='0138'`,
    ) === '1',
  );
}

// ─────────────────── 포켓몬 ───────────────────
console.log('\n--- 포켓몬 강화/승급/기술 ---');
await expectStatus('숫자 아닌 pokemonId', 'POST', '/users/me/pokemons/abc/upgrade', undefined, 400);
await expectStatus(
  '남의 포켓몬 접근',
  'POST',
  '/users/me/pokemons/99999999/upgrade',
  undefined,
  404,
);
sql(
  `insert into user_item(account_id,item_id,quantity) values(${accountId},'experience-candy-xl',40) on conflict (account_id,item_id) do update set quantity=40`,
);
{
  const r = await expectStatus(
    '경험사탕 강화(xl x2)',
    'POST',
    `/users/me/pokemons/${pokemonId}/enhance`,
    { candies: [{ itemId: 'experience-candy-xl', count: 2 }] },
    200,
  );
  const row = sql(`select level||'|'||exp from user_pokemon where id=${pokemonId}`);
  check(
    'DB: exp 8000+60000 → L40',
    row === '40|68000',
    `row=${row} resp=${JSON.stringify(r.body?.data)}`,
  );
  check('DB: 사탕 40→38', qty(accountId, 'experience-candy-xl') === '38');
}
await expectStatus(
  '경험사탕 아닌 아이템',
  'POST',
  `/users/me/pokemons/${pokemonId}/enhance`,
  { candies: [{ itemId: 'potion', count: 1 }] },
  400,
);
await expectStatus(
  '보유량 초과 사탕',
  'POST',
  `/users/me/pokemons/${pokemonId}/enhance`,
  { candies: [{ itemId: 'experience-candy-xl', count: 999 }] },
  400,
);
await expectStatus(
  '레벨 100까지 강화',
  'POST',
  `/users/me/pokemons/${pokemonId}/enhance`,
  { candies: [{ itemId: 'experience-candy-xl', count: 35 }] },
  200,
);
check('DB: L100 도달', sql(`select level from user_pokemon where id=${pokemonId}`) === '100');
await expectStatus(
  '만렙 추가 강화 거부',
  'POST',
  `/users/me/pokemons/${pokemonId}/enhance`,
  { candies: [{ itemId: 'experience-candy-xl', count: 1 }] },
  400,
);
await expectStatus(
  '캔디 부족 승급',
  'POST',
  `/users/me/pokemons/${pokemonId}/upgrade`,
  undefined,
  400,
);
sql(
  `insert into user_item(account_id,item_id,quantity) values(${accountId},'rock-candy',200) on conflict (account_id,item_id) do update set quantity=200`,
);
{
  await expectStatus(
    '승급(rare→super-rare)',
    'POST',
    `/users/me/pokemons/${pokemonId}/upgrade`,
    undefined,
    200,
  );
  check(
    'DB: tier=super-rare',
    sql(`select tier from user_pokemon where id=${pokemonId}`) === 'super-rare',
  );
  check('DB: rock-candy 200→100', qty(accountId, 'rock-candy') === '100');
}
await expectStatus(
  '못 배우는 기술',
  'POST',
  `/users/me/pokemons/${pokemonId}/moves`,
  { move: 'move_fly' },
  400,
);
await expectStatus(
  '기술머신 미보유',
  'POST',
  `/users/me/pokemons/${pokemonId}/moves`,
  { move: 'move_surf' },
  400,
);
sql(
  `insert into user_item(account_id,item_id,quantity) values(${accountId},'move_surf',1) on conflict (account_id,item_id) do update set quantity=1`,
);
{
  await expectStatus(
    '기술 배우기(move_surf)',
    'POST',
    `/users/me/pokemons/${pokemonId}/moves`,
    { move: 'move_surf' },
    201,
  );
  check(
    'DB: skills 저장',
    sql(`select skills::text from user_pokemon where id=${pokemonId}`).includes('move_surf'),
  );
  check('DB: 기술머신 소모', qty(accountId, 'move_surf') === '0');
}
sql(
  `insert into user_item(account_id,item_id,quantity) values(${accountId},'move_surf',1) on conflict (account_id,item_id) do update set quantity=1`,
);
await expectStatus(
  '이미 배운 기술',
  'POST',
  `/users/me/pokemons/${pokemonId}/moves`,
  { move: 'move_surf' },
  409,
);

console.log('\n--- 진화 ---');
{
  const before = qty(accountId, 'rock-candy');
  await expectStatus(
    '잘못된 진화 비용',
    'POST',
    `/users/me/pokemons/${pokemonId}/evolve`,
    { cost: 'candy_999', nextPokedexId: '0139' },
    400,
  );
  await expectStatus(
    '진화 대상 없는 요청',
    'POST',
    `/users/me/pokemons/${pokemonId}/evolve`,
    { cost: 'candy_40' },
    400,
  );
  const wrongTarget = await expectStatus(
    '비용과 맞지 않는 진화 대상',
    'POST',
    `/users/me/pokemons/${pokemonId}/evolve`,
    { cost: 'candy_40', nextPokedexId: '0140' },
    400,
  );
  check(
    '비용과 맞지 않는 진화 대상 code',
    wrongTarget.body?.code === 'EVOLUTION_COST_INVALID',
    `code=${wrongTarget.body?.code}`,
  );
  await expectStatus(
    '진화(0138→0139, candy_40)',
    'POST',
    `/users/me/pokemons/${pokemonId}/evolve`,
    { cost: 'candy_40', nextPokedexId: '0139' },
    200,
  );
  check(
    'DB: pokedex_id 0139',
    sql(`select pokedex_id from user_pokemon where id=${pokemonId}`) === '0139',
  );
  check(
    'DB: rock-candy 40 소모',
    Number(qty(accountId, 'rock-candy')) === Number(before) - 40,
    `${before} → ${qty(accountId, 'rock-candy')}`,
  );
  check(
    'DB: 진화체 도감 등록',
    sql(
      `select caught_count from user_pokedex where account_id=${accountId} and pokedex_id='0139'`,
    ) === '1',
  );
}

console.log('\n--- 마휘핑 폼 변경 ---');
{
  const moneyBefore = money(accountId);
  let afGrid = 0;
  const afGive = (pokedexId, isShiny = false) =>
    Number(
      sql(
        `with ins as (insert into user_pokemon (account_id, pokedex_id, level, gender, is_shiny, ability_id, nature_id, ball_id, caught_location, held_item_id, party_slot, box_number, grid_number) values (${accountId}, '${pokedexId}', 30, 1, ${isShiny}, 'x', 'x', 1, 's001', null, null, 50, ${afGrid++}) returning id) select id from ins`,
      ),
    );
  const afSetMoney = (n) => sql(`update "user" set money=${n} where account_id=${accountId}`);
  const afPokedexId = (id) => sql(`select pokedex_id from user_pokemon where id=${id}`);
  const afForm = (id) => `/users/me/pokemons/${id}/form`;

  const milcery = afGive('0868');
  sql(
    `insert into user_item(account_id,item_id,quantity) values(${accountId},'star-sweet',1) on conflict (account_id,item_id) do update set quantity=1`,
  );
  await expectStatus(
    '마빌크 별사탕 진화',
    'POST',
    `/users/me/pokemons/${milcery}/evolve`,
    { cost: 'star-sweet', nextPokedexId: '0869-3' },
    200,
  );
  check('DB: 별사탕 진화 pokedex_id 0869-3', afPokedexId(milcery) === '0869-3');
  check(
    'DB: 별사탕 진화 도감 0869·0869-3 등록',
    sql(
      `select count(*) from user_pokedex where account_id=${accountId} and pokedex_id in ('0869','0869-3')`,
    ) === '2',
  );

  const shiny = afGive('0869', true);
  afSetMoney(600);
  const badId = await expectStatus('없는 폼 ID', 'POST', afForm(shiny), { formId: '0869-63' }, 400);
  check(
    '없는 폼 ID code',
    badId.body?.code === 'FORM_CHANGE_NOT_AVAILABLE',
    `code=${badId.body?.code}`,
  );
  const same = await expectStatus('같은 폼', 'POST', afForm(shiny), { formId: '0869' }, 400);
  check(
    '같은 폼 code·돈 그대로',
    same.body?.code === 'FORM_CHANGE_NOT_AVAILABLE' && money(accountId) === '600',
    `code=${same.body?.code} money=${money(accountId)}`,
  );
  const notAlcremie = await expectStatus(
    '마휘핑 아닌 포켓몬',
    'POST',
    afForm(pokemonId),
    { formId: '0869-5' },
    400,
  );
  check(
    '마휘핑 아닌 포켓몬 code',
    notAlcremie.body?.code === 'FORM_CHANGE_NOT_AVAILABLE',
    `code=${notAlcremie.body?.code}`,
  );
  await expectStatus('없는 포켓몬', 'POST', afForm(99999999), { formId: '0869-5' }, 404);
  const changed = await expectStatus(
    '폼 변경(0869→0869-12)',
    'POST',
    afForm(shiny),
    { formId: '0869-12' },
    200,
  );
  check(
    'DB: 폼 변경 pokedex_id 0869-12·이로치 유지',
    sql(`select pokedex_id||'|'||is_shiny from user_pokemon where id=${shiny}`) === '0869-12|true',
  );
  check(
    'DB: 폼 변경 돈 600→100·응답 money',
    money(accountId) === '100' && changed.body?.data?.money === 100,
    `money=${money(accountId)} res=${changed.body?.data?.money}`,
  );
  const poor = await expectStatus('돈 부족', 'POST', afForm(shiny), { formId: '0869-3' }, 400);
  check(
    '돈 부족 code·폼 그대로',
    poor.body?.code === 'INSUFFICIENT_MONEY' && afPokedexId(shiny) === '0869-12',
    `code=${poor.body?.code} pokedex_id=${afPokedexId(shiny)}`,
  );

  const twin = afGive('0869');
  afSetMoney(1000);
  const both = await Promise.all([
    req('POST', afForm(twin), { formId: '0869-7' }),
    req('POST', afForm(twin), { formId: '0869-7' }),
  ]);
  check(
    '같은 폼 동시 요청 → 200 하나·돈 1번만 차감',
    both.filter((r) => r.status === 200).length === 1 && money(accountId) === '500',
    `status=${both.map((r) => r.status).join(',')} money=${money(accountId)}`,
  );

  afSetMoney(moneyBefore);
}

console.log('\n--- 도감 보상 ---');
{
  const me = await req('GET', '/users/me');
  check(
    '내 정보에 받은 도감 보상 목록',
    Array.isArray(me.body?.data?.pokedexRewards) && me.body.data.pokedexRewards.length === 0,
    `pokedexRewards=${JSON.stringify(me.body?.data?.pokedexRewards)}`,
  );
  await expectStatus(
    '빈 rewardIds',
    'POST',
    '/users/me/pokedex/rewards/claim',
    { rewardIds: [] },
    400,
  );
  const unknown = await expectStatus(
    '없는 보상 단계',
    'POST',
    '/users/me/pokedex/rewards/claim',
    { rewardIds: ['gen10-25'] },
    400,
  );
  check(
    '없는 보상 단계 에러 코드',
    unknown.body?.code === 'POKEDEX_REWARD_NOT_CLAIMABLE',
    `code=${unknown.body?.code}`,
  );
  const empty = await expectStatus(
    '보상 아이템이 빈 단계',
    'POST',
    '/users/me/pokedex/rewards/claim',
    { rewardIds: ['all-10'] },
    400,
  );
  check(
    '빈 단계 에러 코드',
    empty.body?.code === 'POKEDEX_REWARD_NOT_CLAIMABLE',
    `code=${empty.body?.code}`,
  );
  check(
    'DB: 거절된 요청은 수령 기록 없음',
    sql(`select count(*) from user_pokedex_reward where account_id=${accountId}`) === '0',
  );
}

console.log('\n--- 지닌 물건 ---');
{
  await expectStatus(
    '지닌 물건 지정',
    'PUT',
    `/users/me/pokemons/${pokemonId}/held-item`,
    { heldItem: 'safari-ball' },
    200,
  );
  check(
    'DB: held_item_id 저장',
    sql(`select held_item_id from user_pokemon where id=${pokemonId}`) === 'safari-ball',
  );
  await expectStatus(
    '지닌 물건 회수',
    'DELETE',
    `/users/me/pokemons/${pokemonId}/held-item`,
    undefined,
    200,
  );
  check(
    'DB: held_item_id 해제',
    sql(`select coalesce(held_item_id,'null') from user_pokemon where id=${pokemonId}`) === 'null',
  );
}
await expectStatus(
  '숫자 아닌 id로 held-item',
  'PUT',
  '/users/me/pokemons/abc/held-item',
  { heldItem: 'safari-ball' },
  400,
);

console.log('\n--- 박스 정리 ---');
{
  await expectStatus(
    '박스 이동 + 닉네임 + 박스메타',
    'PATCH',
    '/users/me/pokemons',
    {
      changes: [{ id: pokemonId, boxNumber: 1, gridNumber: 0, partySlot: null }],
      boxMeta: [{ boxNumber: 1, wallpaper: 3, name: '테스트박스' }],
      nicknames: [{ id: pokemonId, nickname: '암순이' }],
    },
    200,
  );
  const row = sql(
    `select coalesce(box_number::text,'n')||'|'||coalesce(grid_number::text,'n')||'|'||coalesce(party_slot::text,'n')||'|'||coalesce(nickname,'n') from user_pokemon where id=${pokemonId}`,
  );
  check('DB: 배치/닉네임 반영', row === '1|0|n|암순이', `row=${row}`);
  check(
    'DB: 박스 메타 저장',
    sql(
      `select wallpaper||'|'||name from user_box_meta where account_id=${accountId} and box_number=1`,
    ) === '3|테스트박스',
  );
}
await expectStatus(
  '남의 포켓몬 정리',
  'PATCH',
  '/users/me/pokemons',
  { changes: [{ id: 99999999, boxNumber: 1, gridNumber: 1, partySlot: null }] },
  404,
);
await expectStatus(
  '박스 번호 범위 validation',
  'PATCH',
  '/users/me/pokemons',
  { changes: [{ id: pokemonId, boxNumber: 9999, gridNumber: 0, partySlot: null }] },
  400,
);

// ─────────────────── 게임 ───────────────────
console.log('\n--- 게임 ---');
await expectStatus('온라인 수', 'GET', '/game/online-count', undefined, 200);
{
  const r = await expectStatus(
    '게임 커넥션 토큰 발급',
    'POST',
    '/game/connections',
    undefined,
    200,
  );
  check(
    '커넥션 토큰 응답',
    r.body?.data?.ready === true && !!r.body?.data?.token,
    `data=${JSON.stringify(r.body?.data).slice(0, 70)}`,
  );
}

// ─────────────────── 사파리 ───────────────────
console.log('\n--- 사파리 (스타터존 s000) ---');
await expectStatus(
  '잘못된 mapId 형식',
  'POST',
  '/safari/enter',
  { mapId: 'x1', needEntry: false },
  400,
);
await expectStatus(
  '없는 사파리 맵',
  'POST',
  '/safari/enter',
  { mapId: 's999', needEntry: false },
  404,
);
let wildUid;
{
  const r = await expectStatus(
    's000 입장',
    'POST',
    '/safari/enter',
    { mapId: 's000', needEntry: false },
    200,
  );
  const md = r.body?.data?.mapData;
  wildUid = md?.wilds?.[0]?.uid;
  check(
    '입장 응답에 wilds/items',
    Array.isArray(md?.wilds) && Array.isArray(md?.items),
    `wilds=${md?.wilds?.length} items=${md?.items?.length}`,
  );
}
await expectStatus(
  'uuid 아닌 wild uid',
  'POST',
  '/safari/wilds/not-a-uuid/catch',
  { ballId: 'safari-ball' },
  400,
);
if (wildUid) {
  await expectStatus('볼 id 없는 포획 거부', 'POST', `/safari/wilds/${wildUid}/catch`, {}, 400);
  const r = await expectStatus(
    '스타터 포획(확정)',
    'POST',
    `/safari/wilds/${wildUid}/catch`,
    { ballId: 'safari-ball' },
    200,
  );
  const caught = r.body?.data?.pokemon?.id;
  check(
    '포획 결과 caught',
    r.body?.data?.result === 'caught' && !!caught,
    `result=${r.body?.data?.result}`,
  );
  if (caught) {
    check(
      'DB: 포획 포켓몬 저장',
      sql(`select count(*) from user_pokemon where id=${caught} and account_id=${accountId}`) ===
        '1',
    );
    check(
      'DB: has_starter false 전환',
      sql(`select has_starter from "user" where account_id=${accountId}`) === 'f',
    );
    check(
      'DB: 스타터 후 p001로 이동',
      sql(`select last_map_id from "user" where account_id=${accountId}`) === 'p001',
    );
  }
}
await expectStatus(
  '스타터 소진 후 s000 재입장 거부',
  'POST',
  '/safari/enter',
  { mapId: 's000', needEntry: false },
  400,
);

console.log('\n--- 사파리 (일반존 s001) ---');
let itemUid2, wildUid2;
{
  const ticketBefore = qty(accountId, 'safari-zone-ticket');
  const ballBefore = Number(qty(accountId, 'safari-ball'));
  const r = await expectStatus(
    's001 입장(티켓 소모)',
    'POST',
    '/safari/enter',
    { mapId: 's001', needEntry: true },
    200,
  );
  check(
    'DB: 티켓 1장 소모',
    Number(qty(accountId, 'safari-zone-ticket')) === Number(ticketBefore) - 1,
    `${ticketBefore} → ${qty(accountId, 'safari-zone-ticket')}`,
  );
  checkEntryBallGrant('Lv1 수습생', r, ballBefore, 10, 1, 'apprentice');
  const md = r.body?.data?.mapData;
  itemUid2 = md?.items?.find((i) => !i.picked)?.uid;
  wildUid2 = md?.wilds?.[0]?.uid;
  check(
    '입장 응답 형태(entry/wilds)',
    !!r.body?.data?.entry && Array.isArray(md?.wilds),
    `entry=${JSON.stringify(r.body?.data?.entry)} wilds=${md?.wilds?.length} items=${md?.items?.length}`,
  );
}
if (itemUid2) {
  const before = Number(
    sql(`select coalesce(sum(quantity),0) from user_item where account_id=${accountId}`),
  );
  const r = await expectStatus(
    '사파리 아이템 줍기',
    'POST',
    `/safari/items/${itemUid2}/pick`,
    undefined,
    200,
  );
  const after = Number(
    sql(`select coalesce(sum(quantity),0) from user_item where account_id=${accountId}`),
  );
  check(
    'DB: 아이템 +1 지급',
    after === before + 1,
    `총수량 ${before} → ${after}, got=${JSON.stringify(r.body?.data)}`,
  );
  await expectStatus(
    '이미 주운 아이템 재획득',
    'POST',
    `/safari/items/${itemUid2}/pick`,
    undefined,
    409,
  );
} else {
  record('사파리 아이템 줍기', false, 's001에 필드 아이템 없음 — 스킵');
}
await expectStatus(
  '없는 아이템 uid 줍기',
  'POST',
  '/safari/items/00000000-0000-4000-8000-000000000000/pick',
  undefined,
  404,
);
if (wildUid2) {
  for (const itemId of ['normal-gummi', 'mud', 'balm']) {
    sql(
      `insert into user_item(account_id,item_id,quantity) values(${accountId},'${itemId}',5) on conflict (account_id,item_id) do update set quantity=5`,
    );
  }
  const b = await req('POST', `/safari/wilds/${wildUid2}/feed`, { itemId: 'normal-gummi' });
  record(
    '먹이 주기(feed) [POST /safari/wilds/:uid/feed]',
    b.status === 200 && typeof b.body?.data?.result === 'string',
    `status=${b.status} result=${b.body?.data?.result ?? ''}`,
  );
  const mud = await req('POST', `/safari/wilds/${wildUid2}/use`, { itemId: 'mud' });
  record(
    '진흙 사용(mud) [POST /safari/wilds/:uid/use]',
    [200, 409].includes(mud.status),
    `status=${mud.status} result=${mud.body?.data?.result ?? ''}`,
  );
  const balm = await req('POST', `/safari/wilds/${wildUid2}/use`, { itemId: 'balm' });
  record(
    '진정환 사용(balm) [POST /safari/wilds/:uid/use]',
    [200, 409].includes(balm.status),
    `status=${balm.status} result=${balm.body?.data?.result ?? ''}`,
  );
  await expectStatus(
    '도구 사용에 구미 id 거부',
    'POST',
    `/safari/wilds/${wildUid2}/use`,
    { itemId: 'normal-gummi' },
    400,
  );
  const ballBefore = qty(accountId, 'safari-ball');
  const c = await req('POST', `/safari/wilds/${wildUid2}/catch`, { ballId: 'safari-ball' });
  record(
    '일반존 포획 시도 [POST /safari/wilds/:uid/catch]',
    [200, 404, 409].includes(c.status),
    `status=${c.status} result=${c.body?.data?.result ?? ''}`,
  );
  if (c.status === 200) {
    check(
      'DB: 사파리볼 1개 소모',
      Number(qty(accountId, 'safari-ball')) === Number(ballBefore) - 1,
      `${ballBefore} → ${qty(accountId, 'safari-ball')}`,
    );
  }
}
{
  const r = await expectStatus('사파리 퇴장', 'POST', '/safari/exit', undefined, 200);
  check(
    '퇴장 후 p001 복귀',
    r.body?.data?.mapId === 'p001',
    `resp=${JSON.stringify(r.body?.data)}`,
  );
}
sql(`update "user" set exp=7600 where account_id=${accountId}`);
{
  const ballBefore = Number(qty(accountId, 'safari-ball'));
  const r = await expectStatus(
    'Lv11 s001 입장(티켓 소모)',
    'POST',
    '/safari/enter',
    { mapId: 's001', needEntry: true },
    200,
  );
  checkEntryBallGrant('Lv11 연구원', r, ballBefore, 15, 11, 'researcher');
  await expectStatus('Lv11 사파리 퇴장', 'POST', '/safari/exit', undefined, 200);
}
await expectStatus(
  '사파리 밖에서 줍기 거부',
  'POST',
  '/safari/items/00000000-0000-4000-8000-000000000000/pick',
  undefined,
  400,
);

// ─────────────────── 포켓몬 판매 ───────────────────
console.log('\n--- 포켓몬 판매 ---');
{
  const partyId = sql(
    `select coalesce(min(id),0) from user_pokemon where account_id=${accountId} and party_slot is not null`,
  );
  await expectStatus(
    '파티 포켓몬 판매 거부',
    'POST',
    '/users/me/pokemons/sell',
    { ids: [Number(partyId)] },
    [400, 404],
  );
}
{
  const r = await expectStatus(
    '박스 포켓몬 판매',
    'POST',
    '/users/me/pokemons/sell',
    { ids: [pokemonId] },
    200,
  );
  check('DB: 포켓몬 삭제', sql(`select count(*) from user_pokemon where id=${pokemonId}`) === '0');
  const rewards = r.body?.data?.rewards ?? [];
  const ok =
    rewards.length > 0 && rewards.every((x) => Number(qty(accountId, x.itemId)) >= x.quantity);
  check('DB: 판매 보상 지급', ok, `rewards=${JSON.stringify(rewards)}`);
}
await expectStatus('빈 ids validation', 'POST', '/users/me/pokemons/sell', { ids: [] }, 400);

console.log('\n--- 조회계 재확인 (데이터 적재 후) ---');
{
  const nonEmpty = await checkListEndpoints(accountId, 'S1b');
  check(
    'S1b 비어있지 않은 목록이 3종 이상',
    nonEmpty >= 3,
    `비어있지 않은 목록 ${nonEmpty}/${LIST_ENDPOINTS.length}종`,
  );
}

// ─────────────────── 내부 API ───────────────────
console.log('\n--- 내부 ---');
{
  const res = await fetch(`${BASE}/__internal/maintenance/broadcast`, { method: 'POST' });
  record(
    '토큰 없이 호출 차단 [POST /api/__internal/maintenance/broadcast]',
    [401, 503].includes(res.status),
    `status=${res.status} (503 = INTERNAL_TOKEN 미설정)`,
  );
}

// ─────────────────── 세션 / 계정 삭제 (별도 계정) ───────────────────
console.log('\n--- 세션 무효화 / 계정 삭제 ---');
{
  const b = await signup('d');
  await req('POST', '/users', {
    nickname: 'D' + Date.now().toString().slice(-8),
    gender: 'female',
    costume,
  });
  await expectStatus('다른 기기 세션 무효화', 'POST', '/auth/invalidate-session', undefined, 200);
  check('DB: 세션 행 삭제', sql(`select count(*) from session where account_id=${b.id}`) === '0');
  await expectStatus('무효화 후 요청 차단', 'GET', '/users/me', undefined, 401);
  await expectStatus('재로그인', 'POST', '/sessions', { username: b.uname, password: b.pw }, 201);
  await expectStatus('계정 삭제(soft delete)', 'DELETE', '/accounts/me', undefined, 204);
  check(
    'DB: account.deleted_at 기록',
    sql(`select (deleted_at is not null)::text from account where id=${b.id}`) === 'true',
  );
  check(
    'DB: 삭제 후 세션 제거',
    sql(`select count(*) from session where account_id=${b.id}`) === '0',
  );
  await expectStatus(
    '삭제된 계정 로그인 차단',
    'POST',
    '/sessions',
    { username: b.uname, password: b.pw },
    [400, 401, 404, 409],
  );
}

// ─────────── 전환 검증 보강 (docs/plan/express-migration-plan.md 4-2) ───────────
console.log('\n--- 전환 검증 보강 ---');

{
  const a = await signup('s2');
  const res = await fetch(`${BASE}/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: a.uname, password: a.pw }),
    signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
  });
  const raw = (res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('sid=')) ?? '';
  const attrs = Object.fromEntries(
    raw
      .split(';')
      .slice(1)
      .map((x) => {
        const i = x.indexOf('=');
        return i === -1
          ? [x.trim().toLowerCase(), '']
          : [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim()];
      }),
  );
  record('S2 Set-Cookie sid 발급', !!raw, raw.slice(0, 70));
  check('S2 Max-Age=604800 (7일)', attrs['max-age'] === '604800', `max-age=${attrs['max-age']}`);
  check('S2 HttpOnly', 'httponly' in attrs, `attrs=${Object.keys(attrs).join(',')}`);
  check('S2 Path=/', attrs.path === '/', `path=${attrs.path}`);
  check('S2 SameSite 지정', !!attrs.samesite, `samesite=${attrs.samesite}`);
}

let s3AccountId;
{
  const a = await signup('s3');
  s3AccountId = a.id;
  await req('POST', '/sessions', { username: a.uname, password: a.pw });
  const row = await waitFor(
    () =>
      sql(
        `select action||'|'||coalesce(ip,'')||'|'||source||'|'||coalesce(status::text,'') from audit_log where account_id=${a.id} and action='LOGIN_LOCAL' order by id desc limit 1`,
      ) || null,
  );
  check('S3 audit_log 로그인 행 기록', !!row, `row=${row}`);
  if (row) {
    const [action, ip, source, status] = row.split('|');
    check('S3 action=LOGIN_LOCAL', action === 'LOGIN_LOCAL', `action=${action}`);
    check('S3 source=api', source === 'api', `source=${source}`);
    check('S3 status=201', status === '201', `status=${status}`);
    check(
      'S3 ip 기록 (trust proxy)',
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip),
      `ip=${ip}`,
    );
  }
}

{
  const r = await req('GET', '/users/me/pokedex');
  const etag = r.headers.get('etag');
  check('S5 큰 GET 응답에 etag 헤더 없음', !etag, `etag=${etag ?? '(없음)'}`);
}

{
  const g = await req('GET', '/auth/oauth/google/authorize');
  const gloc = g.headers.get('location') ?? '';
  check('S6 google authorize 302', g.status === 302, `status=${g.status}`);
  check(
    'S6 google Location 호스트',
    gloc.startsWith('https://accounts.google.com/'),
    `location=${gloc.slice(0, 60)}`,
  );

  const d = await req('GET', '/auth/oauth/discord/authorize');
  const dloc = d.headers.get('location') ?? '';
  check('S6 discord authorize 302', d.status === 302, `status=${d.status}`);
  check(
    'S6 discord Location 호스트',
    dloc.startsWith('https://discord.com/'),
    `location=${dloc.slice(0, 60)}`,
  );

  const k = await req('GET', '/auth/oauth/kakao/authorize');
  check('S6 미등록 provider 404', k.status === 404, `status=${k.status}`);
}

{
  const r = await req('GET', '/no-such-route-xyz');
  check('S7 없는 경로 404', r.status === 404, `status=${r.status}`);
  const e = r.body?.error;
  check(
    'S7 404 본문이 AppErrorRes 형상',
    r.body?.success === false && !!e && e.code === 'NOT_FOUND' && e.status === 404,
    `body=${JSON.stringify(r.body).slice(0, 140)}`,
  );
}

{
  const url = `${BASE}/__internal/maintenance/broadcast`;
  const noTok = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(REQ_TIMEOUT_MS) });
  check(
    'S8 토큰 없이 차단',
    [401, 503].includes(noTok.status),
    `status=${noTok.status} (503 = INTERNAL_TOKEN 미설정)`,
  );
  const badTok = await fetch(url, {
    method: 'POST',
    headers: { 'x-internal-token': 'definitely-wrong-token' },
    signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
  });
  check(
    'S8 틀린 토큰 차단',
    [401, 503].includes(badTok.status),
    `status=${badTok.status} (503 = INTERNAL_TOKEN 미설정)`,
  );
  if (env.INTERNAL_TOKEN) {
    const okTok = await fetch(url, {
      method: 'POST',
      headers: { 'x-internal-token': env.INTERNAL_TOKEN },
      signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
    });
    check('S8 올바른 토큰 200', okTok.status === 200, `status=${okTok.status}`);
  } else {
    recordSkip('S8 올바른 토큰 200', '.env.dev에 INTERNAL_TOKEN 미설정');
  }
}

{
  const res = await fetch(`${BASE}/users/me`, {
    method: 'OPTIONS',
    headers: {
      origin: env.CORS_ORIGIN,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'content-type',
    },
    signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
  });
  const allowOrigin = res.headers.get('access-control-allow-origin');
  const allowCred = res.headers.get('access-control-allow-credentials');
  check('S9 프리플라이트 2xx', res.status >= 200 && res.status < 300, `status=${res.status}`);
  check(
    'S9 allow-origin 헤더',
    allowOrigin === env.CORS_ORIGIN || allowOrigin === '*',
    `allow-origin=${allowOrigin}`,
  );
  check('S9 allow-credentials=true', allowCred === 'true', `allow-credentials=${allowCred}`);
}

{
  cookie = '';
  const r = await req('GET', '/users/me');
  check(
    'S10 무인증 요청이 매달리지 않고 401',
    r.status === 401,
    r.timedOut ? `${REQ_TIMEOUT_MS}ms 무응답 — async throw 전파 실패` : `status=${r.status}`,
  );
}

{
  cookie = '';
  const targets = ['/users/me', '/users/me/pokedex', '/game/online-count', '/safari/exit'];
  for (const path of targets) {
    const r = await req(path === '/safari/exit' ? 'POST' : 'GET', path);
    const topLevelCode = r.body?.code;
    const nestedCode = r.body?.error?.code;
    check(
      `S11 ${path} 401 최상위 code (클라 계약)`,
      r.status === 401 && topLevelCode === 'SESSION_MISSING',
      `status=${r.status} top=${topLevelCode} nested=${nestedCode} body=${JSON.stringify(r.body).slice(0, 120)}`,
    );
  }
  const v = await req('POST', '/accounts', { username: 'AB', password: 'x' });
  check(
    'S11 400 validation 최상위 code (클라 계약)',
    v.status === 400 && v.body?.code === 'DTO_INVALID',
    `status=${v.status} top=${v.body?.code} body=${JSON.stringify(v.body).slice(0, 120)}`,
  );
  const nf = await req('GET', '/no-such-route-xyz');
  check(
    'S11 404는 AppErrorRes 중첩 형상 (현재 불일치 지점)',
    nf.body?.success === false &&
      nf.body?.error?.code === 'NOT_FOUND' &&
      nf.body?.code === undefined,
    `body=${JSON.stringify(nf.body).slice(0, 120)}`,
  );
}

if (env.RATE_LIMIT_ENABLED === 'true') {
  const a = await signup('s4');
  let hit = 0;
  let body429 = null;
  for (let i = 1; i <= 12; i++) {
    const r = await req(
      'POST',
      '/sessions',
      { username: a.uname, password: a.pw },
      {
        noCookie: true,
      },
    );
    if (r.status === 429) {
      hit = i;
      body429 = r.body;
      break;
    }
  }
  check(
    'S4 로그인 레이트 리밋 429 (max 10 / 5분)',
    hit > 0 && hit <= 12,
    hit ? `${hit}번째 요청에서 429` : '12회 연속 요청에도 429 없음',
  );
  check(
    'S4 429 본문 code=EXCEED_REQUEST (클라 계약)',
    body429?.code === 'EXCEED_REQUEST',
    `code=${body429?.code} body=${JSON.stringify(body429).slice(0, 140)}`,
  );
  check(
    'S4 429 본문 최상위 retryAfter (클라 계약)',
    typeof body429?.retryAfter === 'number',
    `retryAfter=${body429?.retryAfter}`,
  );
} else {
  recordSkip(
    'S4 로그인 레이트 리밋 429',
    'RATE_LIMIT_ENABLED=false — RATE_LIMIT_ENABLED=true 로 서버를 띄우고 재실행',
  );
}

// ─────────────────── CATCH-PRO ───────────────────
console.log('\n--- catch-pro ---');
{
  const TALK = '/users/me/catch-pro/talk';
  const REROLL = '/users/me/catch-pro/reroll';
  const DAY_MS = 86_400_000;
  const cpRow = (id) => {
    const out = sql(
      `select row_to_json(t) from (select star, pokedex_id, expires_at, completed_count, completed_date from user_catch_pro where account_id=${id}) t`,
    );
    return out ? JSON.parse(out) : null;
  };
  const cpRows = (id) => Number(sql(`select count(*) from user_catch_pro where account_id=${id}`));
  const cpAudit = (id, action) =>
    Number(sql(`select count(*) from audit_log where account_id=${id} and action='${action}'`));
  const cpSetMoney = (id, value) => sql(`update "user" set money=${value} where account_id=${id}`);
  const cpCharacter = async (suffix) => {
    const a = await signup(suffix);
    const nick = suffix.toUpperCase() + Date.now().toString().slice(-8);
    await req('POST', '/users', { nickname: nick, gender: 'male', costume });
    return a;
  };
  const utcDay = (offsetDays) =>
    new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);
  const COMPLETE = '/users/me/catch-pro/complete';
  const SELL = '/users/me/pokemons/sell';
  const cpStar1 = {
    exp: 50,
    items: [
      { itemId: 'net-ball', quantity: 3 },
      { itemId: 'normal-gummi', quantity: 1 },
    ],
  };
  let cpGrid = 0;
  const cpGive = (acc, pokedexId, opts = {}) => {
    const party = opts.partySlot ?? null;
    const box = party === null ? 1 : 'null';
    const grid = party === null ? cpGrid++ : 'null';
    const held = opts.heldItemId ? `'${opts.heldItemId}'` : 'null';
    return Number(
      sql(
        `with ins as (insert into user_pokemon (account_id, pokedex_id, level, gender, is_shiny, ability_id, nature_id, ball_id, caught_location, held_item_id, party_slot, box_number, grid_number) values (${acc}, '${pokedexId}', ${opts.level ?? 1}, 0, ${opts.isShiny ?? false}, 'x', 'x', 1, 's001', ${held}, ${party ?? 'null'}, ${box}, ${grid}) returning id) select id from ins`,
      ),
    );
  };
  const cpPokemonRows = (pokemonId) =>
    Number(sql(`select count(*) from user_pokemon where id=${pokemonId}`));
  const cpParty = (acc) =>
    sql(
      `select coalesce(string_agg(id::text||':'||party_slot, ',' order by party_slot), '') from user_pokemon where account_id=${acc} and party_slot is not null`,
    );
  const cpSetQuest = (acc, pokedexId, count = 0, date = utcDay(0)) =>
    sql(
      `update user_catch_pro set star=1, pokedex_id='${pokedexId}', expires_at=now() + interval '1 day', completed_count=${count}, completed_date='${date}' where account_id=${acc}`,
    );
  const cpUserExp = (acc) => Number(sql(`select exp from "user" where account_id=${acc}`));
  const cpBag = (acc) =>
    Object.fromEntries(
      sql(
        `select coalesce(string_agg(item_id||'='||quantity, ','), '') from user_item where account_id=${acc}`,
      )
        .split(',')
        .filter(Boolean)
        .map((kv) => kv.split('='))
        .map(([k, v]) => [k, Number(v)]),
    );
  const cpBagDiff = (before, after) => {
    const diff = {};
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const d = (after[k] ?? 0) - (before[k] ?? 0);
      if (d !== 0) diff[k] = d;
    }
    return diff;
  };
  const cpWantDiff = (...items) => {
    const diff = {};
    for (const it of items) if (it) diff[it.itemId] = (diff[it.itemId] ?? 0) + it.quantity;
    return diff;
  };
  const sameDiff = (a, b) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const cpLastDetail = (acc, action) => {
    const out = sql(
      `select detail::text from audit_log where account_id=${acc} and action='${action}' order by id desc limit 1`,
    );
    return out ? JSON.parse(out) : {};
  };
  const cpIsStar1Item = (item) =>
    !!item && cpStar1.items.some((i) => i.itemId === item.itemId && i.quantity === item.quantity);
  const cpHoldDeleted = async (pokemonId, seconds) => {
    const holder = spawn(
      'docker',
      [
        ...DB,
        `begin; delete from user_pokemon where id=${pokemonId}; select pg_sleep(${seconds}); commit;`,
      ],
      { stdio: 'ignore' },
    );
    const finished = new Promise((done) => holder.on('close', done));
    const held = await waitFor(
      () =>
        Number(
          sql(
            `select count(*) from pg_stat_activity where pid <> pg_backend_pid() and state = 'active' and query like '%pg_sleep%'`,
          ),
        ) > 0,
      5000,
    );
    return { held: !!held, finished };
  };

  const ghost = await signup('cx');
  const noCharacter = await req('POST', TALK);
  check(
    'CATCH-PRO 캐릭터 없는 계정 talk → 404 USER_NOT_FOUND',
    noCharacter.status === 404 &&
      noCharacter.body?.code === 'USER_NOT_FOUND' &&
      cpRows(ghost.id) === 0,
    `status=${noCharacter.status} code=${noCharacter.body?.code} rows=${cpRows(ghost.id)}`,
  );

  const a = await cpCharacter('cp');
  const cpCookie = cookie;
  const id = a.id;

  const noAuth = await req('POST', TALK, undefined, { noCookie: true });
  check('CATCH-PRO 쿠키 없이 talk 401', noAuth.status === 401, `status=${noAuth.status}`);

  const first = await req('POST', TALK);
  const q1 = first.body?.data?.quest;
  if (first.body?.data?.state === 'unavailable') {
    recordSkip('CATCH-PRO 구역', 'catch-pro 데이터가 비어 있음 (dev 데이터가 아님)');
  } else {
    check(
      'CATCH-PRO talk 첫 대화 → assigned',
      first.status === 200 &&
        first.body?.success === true &&
        first.body.data.state === 'assigned' &&
        first.body.data.expired === false,
      `status=${first.status} state=${first.body?.data?.state} expired=${first.body?.data?.expired}`,
    );
    check(
      'CATCH-PRO Lv1은 1성만 열림',
      q1?.star === 1 && typeof q1?.pokedexId === 'string',
      `quest=${JSON.stringify(q1)}`,
    );
    check(
      'CATCH-PRO talk 응답 completedToday 0 / dailyLimit 5 / rerollCost',
      first.body.data.completedToday === 0 &&
        first.body.data.dailyLimit === 5 &&
        Number.isInteger(first.body.data.rerollCost),
      `completedToday=${first.body.data.completedToday} dailyLimit=${first.body.data.dailyLimit} rerollCost=${first.body.data.rerollCost}`,
    );
    const row1 = cpRow(id);
    check(
      'DB: user_catch_pro 행 1개, 응답과 같은 별·종',
      cpRows(id) === 1 && row1?.star === q1.star && row1?.pokedex_id === q1.pokedexId,
      `row=${JSON.stringify(row1)}`,
    );
    const dbRemain = new Date(row1.expires_at).getTime() - Date.now();
    check(
      'DB: expires_at = 받은 시각 + 24시간, 응답 remainingMs 일치',
      dbRemain > DAY_MS - 10_000 &&
        dbRemain <= DAY_MS &&
        q1.remainingMs > DAY_MS - 10_000 &&
        q1.remainingMs <= DAY_MS &&
        new Date(q1.expiresAt).getTime() === new Date(row1.expires_at).getTime(),
      `dbRemain=${dbRemain} remainingMs=${q1.remainingMs} expiresAt=${q1.expiresAt}`,
    );
    check('DB: audit CATCH_PRO_ASSIGN 1건', cpAudit(id, 'CATCH_PRO_ASSIGN') === 1);

    const again = await req('POST', TALK);
    check(
      'CATCH-PRO talk 다시 → active, 같은 종',
      again.status === 200 &&
        again.body?.data?.state === 'active' &&
        again.body.data.quest?.pokedexId === q1.pokedexId &&
        again.body.data.quest.remainingMs <= q1.remainingMs,
      `state=${again.body?.data?.state} pokedexId=${again.body?.data?.quest?.pokedexId} want=${q1.pokedexId}`,
    );
    check(
      'DB: 다시 말해도 행 1개, ASSIGN audit 1건',
      cpRows(id) === 1 && cpAudit(id, 'CATCH_PRO_ASSIGN') === 1,
    );

    const b = await cpCharacter('cq');
    const burst = await Promise.all(Array.from({ length: 5 }, () => req('POST', TALK)));
    const states = burst.map((r) => r.body?.data?.state);
    const ids = new Set(burst.map((r) => r.body?.data?.quest?.pokedexId));
    check(
      'CATCH-PRO talk 5개 동시 → 전부 200, 같은 종',
      burst.every((r) => r.status === 200) && ids.size === 1 && !ids.has(undefined),
      `statuses=${burst.map((r) => r.status)} ids=${[...ids]}`,
    );
    check(
      'CATCH-PRO talk 5개 동시 → assigned 1개 + active 4개',
      states.filter((x) => x === 'assigned').length === 1 &&
        states.filter((x) => x === 'active').length === 4,
      `states=${states}`,
    );
    check(
      'DB: 동시 talk 뒤 행 1개, ASSIGN audit 1건',
      cpRows(b.id) === 1 && cpAudit(b.id, 'CATCH_PRO_ASSIGN') === 1,
      `rows=${cpRows(b.id)} assign=${cpAudit(b.id, 'CATCH_PRO_ASSIGN')}`,
    );

    cookie = cpCookie;
    cpSetMoney(id, 0);
    const before = cpRow(id);
    const broke = await req('POST', REROLL);
    const after = cpRow(id);
    check(
      'CATCH-PRO 돈 0에서 reroll → 400 INSUFFICIENT_MONEY',
      broke.status === 400 && broke.body?.code === 'INSUFFICIENT_MONEY',
      `status=${broke.status} code=${broke.body?.code}`,
    );
    check(
      'DB: 돈 부족 reroll은 의뢰·돈·audit 그대로',
      after?.pokedex_id === before.pokedex_id &&
        after?.star === before.star &&
        after?.expires_at === before.expires_at &&
        money(id) === '0' &&
        cpAudit(id, 'CATCH_PRO_REROLL') === 0,
      `before=${JSON.stringify(before)} after=${JSON.stringify(after)} money=${money(id)}`,
    );

    cpSetMoney(id, 100);
    const paid = await req('POST', REROLL);
    const rerolled = cpRow(id);
    check(
      'CATCH-PRO 돈 100에서 reroll → 200, money 0',
      paid.status === 200 &&
        paid.body?.success === true &&
        paid.body.data.money === 0 &&
        paid.body.data.rerollCost === 100,
      `status=${paid.status} data=${JSON.stringify(paid.body?.data)}`,
    );
    check(
      'CATCH-PRO reroll → 종이 바뀌고 마감이 앞으로 감',
      paid.body?.data?.quest?.pokedexId !== before.pokedex_id &&
        rerolled?.pokedex_id === paid.body?.data?.quest?.pokedexId &&
        new Date(rerolled.expires_at).getTime() > new Date(before.expires_at).getTime(),
      `before=${before.pokedex_id}/${before.expires_at} after=${rerolled?.pokedex_id}/${rerolled?.expires_at}`,
    );
    check(
      'DB: reroll 뒤 돈 0, audit CATCH_PRO_REROLL 1건',
      money(id) === '0' && cpAudit(id, 'CATCH_PRO_REROLL') === 1,
      `money=${money(id)} reroll=${cpAudit(id, 'CATCH_PRO_REROLL')}`,
    );

    cpSetMoney(id, 100);
    const race = await Promise.all([req('POST', REROLL), req('POST', REROLL)]);
    const won = race.filter((r) => r.status === 200);
    const lost = race.filter((r) => r.status !== 200);
    check(
      'CATCH-PRO reroll 2개 동시 → 200 정확히 1개, 나머지 400 INSUFFICIENT_MONEY',
      won.length === 1 && lost.length === 1 && lost[0].body?.code === 'INSUFFICIENT_MONEY',
      `statuses=${race.map((r) => r.status)} codes=${race.map((r) => r.body?.code)}`,
    );
    check(
      'DB: 동시 reroll 뒤 돈 0, REROLL audit 총 2건',
      money(id) === '0' && cpAudit(id, 'CATCH_PRO_REROLL') === 2,
      `money=${money(id)} reroll=${cpAudit(id, 'CATCH_PRO_REROLL')}`,
    );

    cpSetMoney(id, 100);
    sql(
      `update user_catch_pro set expires_at = now() - interval '1 second' where account_id=${id}`,
    );
    const late = await req('POST', REROLL);
    check(
      '마감 지난 의뢰 reroll → 409 CATCH_PRO_EXPIRED',
      late.status === 409 && late.body?.code === 'CATCH_PRO_EXPIRED',
      `status=${late.status} code=${late.body?.code}`,
    );
    check('DB: 마감 지난 reroll은 돈을 안 뺌', money(id) === '100', `money=${money(id)}`);
    const renewed = await req('POST', TALK);
    check(
      'CATCH-PRO 마감 뒤 talk → 새 의뢰 assigned, expired true',
      renewed.status === 200 &&
        renewed.body?.data?.state === 'assigned' &&
        renewed.body.data.expired === true &&
        renewed.body.data.quest?.remainingMs > DAY_MS - 10_000,
      `state=${renewed.body?.data?.state} expired=${renewed.body?.data?.expired}`,
    );
    check(
      'DB: 만료 audit CATCH_PRO_EXPIRE 1건, 새 마감 앞으로',
      cpAudit(id, 'CATCH_PRO_EXPIRE') === 1 &&
        new Date(cpRow(id).expires_at).getTime() > Date.now(),
    );

    const assignedBefore = cpAudit(id, 'CATCH_PRO_ASSIGN');
    sql(
      `update user_catch_pro set expires_at = now() - interval '1 second' where account_id=${id}`,
    );
    const lateBurst = await Promise.all(Array.from({ length: 5 }, () => req('POST', TALK)));
    const lateStates = lateBurst.map((r) => r.body?.data?.state);
    const lateIds = new Set(lateBurst.map((r) => r.body?.data?.quest?.pokedexId));
    check(
      'CATCH-PRO 만료 행에 talk 5개 동시 → assigned 1개 + active 4개, 같은 종',
      lateBurst.every((r) => r.status === 200) &&
        lateStates.filter((x) => x === 'assigned').length === 1 &&
        lateStates.filter((x) => x === 'active').length === 4 &&
        lateIds.size === 1,
      `states=${lateStates} ids=${[...lateIds]}`,
    );
    check(
      'DB: 만료 행 동시 talk 뒤 EXPIRE audit 총 2건, ASSIGN audit +1건',
      cpAudit(id, 'CATCH_PRO_EXPIRE') === 2 &&
        cpAudit(id, 'CATCH_PRO_ASSIGN') === assignedBefore + 1,
      `expire=${cpAudit(id, 'CATCH_PRO_EXPIRE')} assign=${cpAudit(id, 'CATCH_PRO_ASSIGN')} before=${assignedBefore}`,
    );

    sql(
      `update user_catch_pro set star=null, pokedex_id=null, expires_at=null, completed_count=5, completed_date='${utcDay(0)}' where account_id=${id}`,
    );
    const idle = await req('POST', REROLL);
    check(
      'CATCH-PRO 의뢰 없을 때 reroll → 409 CATCH_PRO_NOT_ACTIVE',
      idle.status === 409 && idle.body?.code === 'CATCH_PRO_NOT_ACTIVE',
      `status=${idle.status} code=${idle.body?.code}`,
    );
    const done = await req('POST', TALK);
    check(
      'CATCH-PRO 오늘 5번 완료 → dailyDone, 새 의뢰 없음',
      done.status === 200 &&
        done.body?.data?.state === 'dailyDone' &&
        done.body.data.quest === null &&
        done.body.data.completedToday === 5 &&
        done.body.data.rerollCost === null,
      `state=${done.body?.data?.state} completedToday=${done.body?.data?.completedToday}`,
    );
    check('DB: dailyDone이면 의뢰 행이 비어 있음', cpRow(id)?.star === null);
    sql(`update user_catch_pro set completed_date='${utcDay(-1)}' where account_id=${id}`);
    const nextDay = await req('POST', TALK);
    check(
      'CATCH-PRO 완료 날짜가 어제 → 다시 assigned, completedToday 0',
      nextDay.status === 200 &&
        nextDay.body?.data?.state === 'assigned' &&
        nextDay.body.data.completedToday === 0,
      `state=${nextDay.body?.data?.state} completedToday=${nextDay.body?.data?.completedToday}`,
    );

    const c = await cpCharacter('cr');
    const crId = c.id;
    const noQuest = await req('POST', COMPLETE, { pokemonId: 1 });
    check(
      'CATCH-PRO 의뢰 없을 때 complete → 409 CATCH_PRO_NOT_ACTIVE',
      noQuest.status === 409 && noQuest.body?.code === 'CATCH_PRO_NOT_ACTIVE' && cpRows(crId) === 0,
      `status=${noQuest.status} code=${noQuest.body?.code} rows=${cpRows(crId)}`,
    );
    const crTalk = await req('POST', TALK);
    const species = crTalk.body?.data?.quest?.pokedexId;
    const other = species === '0001' ? '0004' : '0001';

    const badBodies = await Promise.all(
      [{}, { pokemonId: 0 }, { pokemonId: 1.5 }, { pokemonId: '7' }].map((b) =>
        req('POST', COMPLETE, b),
      ),
    );
    check(
      'CATCH-PRO complete body 검증 → 400 DTO_INVALID',
      badBodies.every((r) => r.status === 400 && r.body?.code === 'DTO_INVALID'),
      `statuses=${badBodies.map((r) => r.status)} codes=${badBodies.map((r) => r.body?.code)}`,
    );

    const wrongId = cpGive(crId, other);
    const wrong = await req('POST', COMPLETE, { pokemonId: wrongId });
    check(
      'CATCH-PRO 다른 종으로 complete → 400 CATCH_PRO_WRONG_POKEMON',
      wrong.status === 400 && wrong.body?.code === 'CATCH_PRO_WRONG_POKEMON',
      `status=${wrong.status} code=${wrong.body?.code}`,
    );
    const missing = await req('POST', COMPLETE, { pokemonId: 2147483647 });
    check(
      'CATCH-PRO 없는 포켓몬 id로 complete → 404 POKEMON_NOT_FOUND',
      missing.status === 404 && missing.body?.code === 'POKEMON_NOT_FOUND',
      `status=${missing.status} code=${missing.body?.code}`,
    );
    const foreignId = cpGive(id, species);
    const foreign = await req('POST', COMPLETE, { pokemonId: foreignId });
    check(
      'CATCH-PRO 남의 포켓몬으로 complete → 404 POKEMON_NOT_FOUND, 남의 포켓몬 그대로',
      foreign.status === 404 &&
        foreign.body?.code === 'POKEMON_NOT_FOUND' &&
        cpPokemonRows(foreignId) === 1,
      `status=${foreign.status} code=${foreign.body?.code} rows=${cpPokemonRows(foreignId)}`,
    );
    const afterRejects = cpRow(crId);
    check(
      'DB: 거절된 complete는 포켓몬·의뢰·완료 횟수·audit 그대로',
      cpPokemonRows(wrongId) === 1 &&
        afterRejects?.pokedex_id === species &&
        afterRejects?.completed_count === 0 &&
        cpAudit(crId, 'CATCH_PRO_COMPLETE') === 0,
      `row=${JSON.stringify(afterRejects)}`,
    );

    sql(`delete from user_pokemon where account_id=${crId}`);
    const p0 = cpGive(crId, other, { partySlot: 0 });
    const p1 = cpGive(crId, species, {
      partySlot: 1,
      heldItemId: 'mud',
      isShiny: true,
      level: 7,
    });
    const p2 = cpGive(crId, other, { partySlot: 2 });
    sql(
      `insert into user_pokedex (account_id, pokedex_id, caught_count) values (${crId}, '${species}', 3) on conflict (account_id, pokedex_id) do update set caught_count=3`,
    );
    const bag1 = cpBag(crId);
    const exp1 = cpUserExp(crId);
    const handed = await req('POST', COMPLETE, { pokemonId: p1 });
    const h = handed.body?.data;
    check(
      'CATCH-PRO 파티 가운데 칸 의뢰 종 complete → 200, 별·종·지닌 물건·횟수',
      handed.status === 200 &&
        handed.body?.success === true &&
        h?.star === 1 &&
        h?.pokedexId === species &&
        h?.returnedHeldItemId === 'mud' &&
        h?.completedToday === 1 &&
        h?.dailyLimit === 5,
      `status=${handed.status} data=${JSON.stringify(h)}`,
    );
    check(
      'CATCH-PRO complete 응답 reward: 경험치는 1성 값, 아이템은 1성 목록 중 하나',
      h?.reward?.exp === cpStar1.exp && cpIsStar1Item(h?.reward?.item),
      `reward=${JSON.stringify(h?.reward)}`,
    );
    check(
      'DB: 건넨 포켓몬 삭제, 파티 칸이 0·1로 이어짐',
      cpPokemonRows(p1) === 0 && cpParty(crId) === `${p0}:0,${p2}:1`,
      `p1rows=${cpPokemonRows(p1)} party=${cpParty(crId)}`,
    );
    const diff1 = cpBagDiff(bag1, cpBag(crId));
    const mudWant = 1 + (h?.reward?.item?.itemId === 'mud' ? h.reward.item.quantity : 0);
    check(
      'DB: 지닌 물건 mud가 가방으로 돌아옴 (보상이 mud면 그만큼 더)',
      (diff1.mud ?? 0) === mudWant,
      `mud diff=${diff1.mud} want=${mudWant}`,
    );
    check(
      'DB: 가방 변화 = 보상 아이템 + 돌아온 mud 한 번분',
      sameDiff(diff1, cpWantDiff(h?.reward?.item, { itemId: 'mud', quantity: 1 })),
      `diff=${JSON.stringify(diff1)} reward=${JSON.stringify(h?.reward?.item)}`,
    );
    check(
      'CATCH-PRO complete 응답 items = 바뀐 아이템의 DB 최종 수량',
      Array.isArray(h?.items) &&
        h.items.length === Object.keys(diff1).length &&
        h.items.every((i) => Number(qty(crId, i.itemId)) === i.quantity),
      `items=${JSON.stringify(h?.items)}`,
    );
    check(
      'DB: 트레이너 경험치 +보상, 응답 userExp.gained 일치',
      cpUserExp(crId) === exp1 + cpStar1.exp && h?.userExp?.gained === cpStar1.exp,
      `exp ${exp1} → ${cpUserExp(crId)} userExp=${JSON.stringify(h?.userExp)}`,
    );
    const rowDone = cpRow(crId);
    check(
      'DB: 의뢰 비움, completed_count 1, completed_date 오늘',
      rowDone?.star === null &&
        rowDone?.pokedex_id === null &&
        rowDone?.expires_at === null &&
        rowDone?.completed_count === 1 &&
        rowDone?.completed_date === utcDay(0),
      `row=${JSON.stringify(rowDone)}`,
    );
    check(
      '도감 caught_count는 건네도 그대로',
      sql(
        `select caught_count from user_pokedex where account_id=${crId} and pokedex_id='${species}'`,
      ) === '3',
    );
    const completeAudit = cpLastDetail(crId, 'CATCH_PRO_COMPLETE');
    check(
      'DB: audit CATCH_PRO_COMPLETE 1건, 포켓몬·보상 기록',
      cpAudit(crId, 'CATCH_PRO_COMPLETE') === 1 &&
        completeAudit.star === 1 &&
        completeAudit.pokedexId === species &&
        completeAudit.userPokemonId === p1 &&
        completeAudit.isShiny === true &&
        completeAudit.level === 7 &&
        completeAudit.partySlot === 1 &&
        completeAudit.heldItemId === 'mud' &&
        completeAudit.expGained === cpStar1.exp &&
        completeAudit.completedToday === 1 &&
        completeAudit.reward?.exp === cpStar1.exp &&
        JSON.stringify(completeAudit.reward?.item) === JSON.stringify(h?.reward?.item),
      `detail=${JSON.stringify(completeAudit)}`,
    );

    const talk2 = await req('POST', TALK);
    const species2 = talk2.body?.data?.quest?.pokedexId;
    sql(`delete from user_pokemon where account_id=${crId}`);
    const solo = cpGive(crId, species2, { partySlot: 0 });
    const bag2 = cpBag(crId);
    const soloDone = await req('POST', COMPLETE, { pokemonId: solo });
    check(
      'CATCH-PRO 파티에 의뢰 종 1마리뿐일 때 0번 complete → 200, 파티 0마리',
      soloDone.status === 200 &&
        soloDone.body?.data?.returnedHeldItemId === null &&
        cpParty(crId) === '' &&
        cpPokemonRows(solo) === 0 &&
        soloDone.body?.data?.completedToday === 2,
      `status=${soloDone.status} party='${cpParty(crId)}' data=${JSON.stringify(soloDone.body?.data)}`,
    );
    check(
      'DB: 지닌 물건 없으면 가방 변화는 보상 아이템뿐',
      sameDiff(cpBagDiff(bag2, cpBag(crId)), cpWantDiff(soloDone.body?.data?.reward?.item)),
      `diff=${JSON.stringify(cpBagDiff(bag2, cpBag(crId)))}`,
    );

    const talk3 = await req('POST', TALK);
    const species3 = talk3.body?.data?.quest?.pokedexId;
    const twin = cpGive(crId, species3);
    const bag3 = cpBag(crId);
    const exp3 = cpUserExp(crId);
    const auditBefore3 = cpAudit(crId, 'CATCH_PRO_COMPLETE');
    const dup = await Promise.all([
      req('POST', COMPLETE, { pokemonId: twin }),
      req('POST', COMPLETE, { pokemonId: twin }),
    ]);
    const dupWon = dup.filter((r) => r.status === 200);
    const dupLost = dup.filter((r) => r.status !== 200);
    check(
      'CATCH-PRO 같은 포켓몬 complete 2개 동시 → 200 정확히 1개, 나머지 409 CATCH_PRO_NOT_ACTIVE',
      dupWon.length === 1 &&
        dupLost.length === 1 &&
        dupLost[0].status === 409 &&
        dupLost[0].body?.code === 'CATCH_PRO_NOT_ACTIVE',
      `statuses=${dup.map((r) => r.status)} codes=${dup.map((r) => r.body?.code)}`,
    );
    check(
      'DB: 동시 complete 뒤 보상·경험치·횟수·audit 모두 한 번분',
      cpPokemonRows(twin) === 0 &&
        sameDiff(cpBagDiff(bag3, cpBag(crId)), cpWantDiff(dupWon[0]?.body?.data?.reward?.item)) &&
        cpUserExp(crId) === exp3 + cpStar1.exp &&
        cpRow(crId)?.completed_count === 3 &&
        cpAudit(crId, 'CATCH_PRO_COMPLETE') === auditBefore3 + 1,
      `diff=${JSON.stringify(cpBagDiff(bag3, cpBag(crId)))} exp ${exp3} → ${cpUserExp(crId)} count=${cpRow(crId)?.completed_count}`,
    );

    const ROUNDS = 8;
    const raceProblems = [];
    let completeWins = 0;
    let sellWins = 0;
    for (let round = 1; round <= ROUNDS; round += 1) {
      cpSetQuest(crId, species3);
      const boxed = cpGive(crId, species3);
      const bagR = cpBag(crId);
      const expR = cpUserExp(crId);
      const completeAuditR = cpAudit(crId, 'CATCH_PRO_COMPLETE');
      const sellAuditR = cpAudit(crId, 'POKEMON_SELL');
      const [cr, sr] = await Promise.all([
        req('POST', COMPLETE, { pokemonId: boxed }),
        new Promise((wait) => setTimeout(wait, (round - 1) * 4)).then(() =>
          req('POST', SELL, { ids: [boxed] }),
        ),
      ]);
      const completeOk = cr.status === 200;
      const sellOk = sr.status === 200;
      if (completeOk) completeWins += 1;
      if (sellOk) sellWins += 1;
      const wantDiff = completeOk
        ? cpWantDiff(cr.body?.data?.reward?.item)
        : cpWantDiff(...(sr.body?.data?.rewards ?? []));
      const loser = completeOk ? sr : cr;
      const problems = [];
      if (completeOk === sellOk) problems.push(`2xx ${completeOk ? 2 : 0}개`);
      if (cpPokemonRows(boxed) !== 0) problems.push('포켓몬 남음');
      if (loser.status !== 404 || loser.body?.code !== 'POKEMON_NOT_FOUND') {
        problems.push(`진 쪽 ${loser.status}/${loser.body?.code}`);
      }
      if (!sameDiff(cpBagDiff(bagR, cpBag(crId)), wantDiff)) problems.push('가방 변화 불일치');
      if (cpUserExp(crId) !== expR + (completeOk ? cpStar1.exp : 0)) problems.push('경험치 불일치');
      if (cpAudit(crId, 'CATCH_PRO_COMPLETE') !== completeAuditR + (completeOk ? 1 : 0)) {
        problems.push('COMPLETE audit 불일치');
      }
      if (cpAudit(crId, 'POKEMON_SELL') !== sellAuditR + (sellOk ? 1 : 0)) {
        problems.push('SELL audit 불일치');
      }
      if (problems.length) raceProblems.push(`#${round} ${problems.join(', ')}`);
    }
    check(
      `CATCH-PRO complete + 판매 동시 ${ROUNDS}회 → 매번 2xx 정확히 1개, 포켓몬 0개, 보상 한 번`,
      raceProblems.length === 0,
      `complete 승 ${completeWins} / 판매 승 ${sellWins} ${raceProblems.join(' | ')}`,
    );

    cpSetQuest(crId, species3);
    const heldSell = cpGive(crId, species3);
    const bagHeldSell = cpBag(crId);
    const sellAuditHeld = cpAudit(crId, 'POKEMON_SELL');
    const holdSell = await cpHoldDeleted(heldSell, 2);
    const lateSell = await req('POST', SELL, { ids: [heldSell] });
    await holdSell.finished;
    check(
      '판매: 다른 트랜잭션이 먼저 지운 포켓몬 → 404 POKEMON_NOT_FOUND, 사탕·audit 안 늘어남',
      holdSell.held &&
        lateSell.status === 404 &&
        lateSell.body?.code === 'POKEMON_NOT_FOUND' &&
        sameDiff(cpBagDiff(bagHeldSell, cpBag(crId)), {}) &&
        cpAudit(crId, 'POKEMON_SELL') === sellAuditHeld,
      `held=${holdSell.held} status=${lateSell.status} code=${lateSell.body?.code} diff=${JSON.stringify(cpBagDiff(bagHeldSell, cpBag(crId)))}`,
    );

    cpSetQuest(crId, species3);
    const heldComplete = cpGive(crId, species3);
    const bagHeldComplete = cpBag(crId);
    const holdComplete = await cpHoldDeleted(heldComplete, 2);
    const lateComplete = await req('POST', COMPLETE, { pokemonId: heldComplete });
    await holdComplete.finished;
    check(
      'CATCH-PRO 다른 트랜잭션이 먼저 지운 포켓몬 complete → 404 POKEMON_NOT_FOUND, 의뢰·보상 그대로',
      holdComplete.held &&
        lateComplete.status === 404 &&
        lateComplete.body?.code === 'POKEMON_NOT_FOUND' &&
        cpRow(crId)?.pokedex_id === species3 &&
        sameDiff(cpBagDiff(bagHeldComplete, cpBag(crId)), {}),
      `held=${holdComplete.held} status=${lateComplete.status} code=${lateComplete.body?.code} row=${JSON.stringify(cpRow(crId))}`,
    );

    cpSetQuest(crId, species3);
    const stale = cpGive(crId, species3);
    sql(
      `update user_catch_pro set expires_at = now() - interval '1 second' where account_id=${crId}`,
    );
    const bagStale = cpBag(crId);
    const countStale = cpRow(crId).completed_count;
    const expired = await req('POST', COMPLETE, { pokemonId: stale });
    check(
      'CATCH-PRO 마감 지난 의뢰에 complete → 409 CATCH_PRO_EXPIRED, 포켓몬·보상 그대로',
      expired.status === 409 &&
        expired.body?.code === 'CATCH_PRO_EXPIRED' &&
        cpPokemonRows(stale) === 1 &&
        sameDiff(cpBagDiff(bagStale, cpBag(crId)), {}) &&
        cpRow(crId)?.completed_count === countStale,
      `status=${expired.status} code=${expired.body?.code} rows=${cpPokemonRows(stale)}`,
    );

    cpSetQuest(crId, species3, 3, utcDay(-1));
    const rolled = await req('POST', COMPLETE, { pokemonId: stale });
    const rowRolled = cpRow(crId);
    check(
      'CATCH-PRO 어제 3번 완료 상태에서 complete → completed_count 1, completed_date 오늘',
      rolled.status === 200 &&
        rolled.body?.data?.completedToday === 1 &&
        rowRolled?.completed_count === 1 &&
        rowRolled?.completed_date === utcDay(0),
      `status=${rolled.status} completedToday=${rolled.body?.data?.completedToday} row=${JSON.stringify(rowRolled)}`,
    );

    const fifth = cpGive(crId, species3);
    cpSetQuest(crId, species3, 4);
    const fifthDone = await req('POST', COMPLETE, { pokemonId: fifth });
    check(
      'CATCH-PRO 오늘 4번 완료 상태에서 complete → 200, completedToday 5',
      fifthDone.status === 200 &&
        fifthDone.body?.data?.completedToday === 5 &&
        cpRow(crId)?.completed_count === 5,
      `status=${fifthDone.status} completedToday=${fifthDone.body?.data?.completedToday}`,
    );
    const sixth = cpGive(crId, species3);
    cpSetQuest(crId, species3, 5);
    const bagSixth = cpBag(crId);
    const sixthTry = await req('POST', COMPLETE, { pokemonId: sixth });
    check(
      'CATCH-PRO 오늘 5번 완료 상태에서 complete → 409 CATCH_PRO_DAILY_LIMIT, 포켓몬·보상 그대로',
      sixthTry.status === 409 &&
        sixthTry.body?.code === 'CATCH_PRO_DAILY_LIMIT' &&
        cpPokemonRows(sixth) === 1 &&
        sameDiff(cpBagDiff(bagSixth, cpBag(crId)), {}) &&
        cpRow(crId)?.completed_count === 5,
      `status=${sixthTry.status} code=${sixthTry.body?.code}`,
    );
  }
}

// ─────────────────── 요약 ───────────────────
const failed = results.filter((r) => !r.ok);
const skipped = results.filter((r) => r.skipped);
console.log(
  `\n=== 총 ${results.length}건 / 통과 ${results.length - failed.length - skipped.length} / 실패 ${failed.length} / 건너뜀 ${skipped.length} ===`,
);
if (skipped.length) {
  console.log('\n건너뛴 검사:');
  for (const k of skipped) console.log(`  ${k.step}. ${k.name} — ${k.detail}`);
}
if (failed.length) {
  console.log('\n실패 목록:');
  for (const f of failed) console.log(`  ${f.step}. ${f.name} — ${f.detail}`);
}
console.log(`\n테스트 계정: ${uname} (account_id=${accountId})`);
