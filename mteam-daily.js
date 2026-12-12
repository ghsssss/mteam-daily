/**
 * cron: 0 8 * * *
 * name: mteam 趣味盒每日点赞
 *
 * 青龙定时任务：m-team 趣味盒每日点赞 + 钉钉推送
 *
 * 环境变量：
 *   MT_TOKEN   必填，浏览器 localStorage.auth（每次登录会变）
 *   MT_DID     必填，浏览器 localStorage.did（设备 ID，长期不变）
 *   MT_VID     可选，浏览器 localStorage.visitorId
 *   MT_SECRET  可选，签名密钥，默认已内置（站点前端发版后可能失效）
 *   MT_PATH    可选；设置后走原来的「自定义接口」模式，默认走趣味盒点赞流程
 *   MT_METHOD  可选，配合 MT_PATH 使用，默认 POST
 *   MT_BODY    可选，配合 MT_PATH 使用，JSON 对象字符串，默认 {}
 *   MT_PUSH    on/off/dry 推送开关，默认 on；dry 只打印不发送
 *   TYpush     on/off 推送总开关（其他脚本共用）
 *   MT_PROFILE_HOST  可选，用户信息接口域名，默认 api.m-team.io
 *
 * 推送方式（参考 OPPO 脚本写法）：
 *   只走青龙的 sendNotify.js，钉钉在青龙里统一配置。
 *
 * 趣味盒流程（前端 JS 实测）：
 *   1) POST /api/fun/first  -> data.fun.id、data.voted
 *   2) POST /api/fun/vote   -> form: funid=<当天的 id>&opinion=true
 *   已点过赞（voted=true）时直接跳过，避免重复请求。
 *
 * 协议要点：
 *   _sgin = base64(HMAC-SHA1(`${METHOD}&${path}&${毫秒时间戳}`, SECRET))
 *   GET  -> 签名放查询串 ?_timestamp=<ms>&_sgin=<sig>
 *   POST -> 签名放 multipart/form-data 的 _timestamp / _sgin 字段
 *   请求头必须带 ts / visitorid / version / webVersion / did，否则会被判定版本过低或陌生设备
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const HOST = 'api.m-team.cc';
const PROFILE_HOST = process.env.MT_PROFILE_HOST || 'api.m-team.io';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0';
const VERSION = '2.0.0';
const WEB_VERSION = '2000';

const token = process.env.MT_TOKEN;
const did = process.env.MT_DID;
const visitorId = process.env.MT_VID || 'ded40f6fbc6d64d600189c7e201bd450';
const secret = process.env.MT_SECRET || 'HLkPcWmycL57mfJt';
const apiPath = process.env.MT_PATH || '/api/member/profile';
const method = (process.env.MT_METHOD || 'POST').toUpperCase();

const flag = (name, dft = 'on') =>
  !/^(0|off|false|no|n)$/i.test(String(process.env[name] === undefined ? dft : process.env[name]).trim());

function fmtTime(d) {
  const p = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes())
  );
}

function request(pathName, reqMethod, fields, hostname = HOST) {
  return new Promise((resolve, reject) => {
    const ms = Date.now();
    const ts = String(Math.floor(ms / 1000));
    const sgin = crypto.createHmac('sha1', secret).update(`${reqMethod}&${pathName}&${ms}`).digest('base64');

    const headers = {
      'User-Agent': UA,
      Origin: 'https://kp.m-team.cc',
      Referer: 'https://kp.m-team.cc/index',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Dnt: '1',
      Priority: 'u=1, i',
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'cross-site',
      authorization: token,
      did,
      ts,
      visitorid: visitorId,
      version: VERSION,
      webVersion: WEB_VERSION,
    };

    let reqPath = pathName;
    let payload = null;

    if (reqMethod === 'GET') {
      const qs = new URLSearchParams({ ...fields, _timestamp: String(ms), _sgin: sgin });
      reqPath = `${pathName}?${qs.toString()}`;
    } else {
      const boundary = '----WebKitFormBoundary' + crypto.randomBytes(8).toString('hex');
      const parts = [];
      for (const [k, v] of Object.entries(fields)) {
        parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
      }
      parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="_timestamp"\r\n\r\n${ms}\r\n`);
      parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="_sgin"\r\n\r\n${sgin}\r\n`);
      parts.push(`--${boundary}--\r\n`);
      payload = Buffer.from(parts.join(''), 'utf8');
      headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
      headers['Content-Length'] = payload.length;
    }

    const req = https.request({ hostname: hostname || HOST, path: reqPath, method: reqMethod, timeout: 30000, headers }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(raw);
        } catch (e) {
          reject(new Error(`响应非 JSON，status=${res.statusCode}：${raw.slice(0, 200)}`));
          return;
        }
        if (String(json.code) !== '0') {
          const hint = String(json.code) === '401' ? '（会话失效，请重新登录并更新 MT_TOKEN）' : '';
          reject(new Error(`请求失败 code=${json.code} message=${json.message}${hint}`));
          return;
        }
        resolve(json.data);
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('请求超时'));
    });
    req.on('error', (e) => reject(new Error('网络错误: ' + e.message)));

    if (payload) req.write(payload);
    req.end();
  });
}

let profileData = null;

async function fetchProfile() {
  const data = await request('/api/member/profile', 'POST', {}, PROFILE_HOST);
  if (!data || !data.memberCount) throw new Error('用户信息响应缺少 memberCount');
  return data;
}

async function loadProfile() {
  if (profileData) return profileData;
  try {
    profileData = await fetchProfile();
    console.log(`[mteam] 已获取用户信息：${profileData.username || profileData.id || ''}`);
  } catch (e) {
    console.warn(`[mteam] 获取用户信息失败，推送将不含账户统计：${e.message}`);
  }
  return profileData;
}

function trunc(n, digits) {
  const f = 10 ** digits;
  return (Math.floor(Number(n) * f) / f).toFixed(digits);
}

function fmtGB(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n)) return '';
  const gb = n / 1024 ** 3;
  return `${trunc(gb, gb >= 100 ? 1 : 2)} GB`;
}

function buildProfileLines(p) {
  if (!p || !p.memberCount) return [];
  const mc = p.memberCount;
  const lines = [];
  if (p.username) lines.push(`用户：${p.username}`);
  if (mc.bonus != null) lines.push(`魔力值: ${mc.bonus}`);
  if (mc.shareRate != null) lines.push(`分享率：${trunc(mc.shareRate, 2)}`);
  const up = fmtGB(mc.uploaded);
  if (up) lines.push(`上传量：${up}`);
  const down = fmtGB(mc.downloaded);
  if (down) lines.push(`下载量：${down}`);
  return lines;
}

function buildPushText(msg, failed = false) {
  const out = [];
  out.push(failed ? '🔑 m-team 趣味盒 · 执行失败' : '🍊 m-team 趣味盒 · 每日点赞');
  out.push(fmtTime(new Date()));
  out.push('');
  out.push(msg);
  const stats = buildProfileLines(profileData);
  if (stats.length) {
    out.push('');
    out.push(...stats);
  }
  if (failed) {
    out.push('');
    out.push('👉 检查青龙变量 MT_TOKEN / MT_DID');
  }
  out.push('');
  out.push('— mteam-daily.js');
  return out.join('\n');
}

async function pushNotify(title, text) {
  const pv = String(process.env.MT_PUSH === undefined ? 'on' : process.env.MT_PUSH).trim().toLowerCase();
  if (pv === 'off') {
    console.log('\n📴 推送已关闭（MT_PUSH=off）');
    return;
  }
  if (!flag('TYpush', 'on')) {
    console.log('\n📴 推送总开关关闭（TYpush=off）');
    return;
  }
  if (pv === 'dry') {
    console.log('\n📮 推送内容预览（dry，未发送）：');
    console.log('');
    console.log(text.split('\n').map((x) => '   ' + x).join('\n'));
    return;
  }

  const notifyPaths = [
    process.env.QL_DIR ? path.join(process.env.QL_DIR, 'data', 'scripts', 'sendNotify.js') : '',
    path.join(__dirname, 'sendNotify.js'),
    '/ql/data/scripts/sendNotify.js',
    '/ql/scripts/sendNotify.js',
    path.join(process.cwd(), 'sendNotify.js'),
  ].filter(Boolean);

  const seen = new Set();
  for (const p of notifyPaths) {
    if (seen.has(p)) continue;
    seen.add(p);
    if (!fs.existsSync(p)) continue;
    try {
      const mod = require(p);
      const sendNotify = mod.sendNotify || mod.default || mod;
      if (typeof sendNotify !== 'function') continue;
      await sendNotify(title, text);
      console.log('\n📮 推送完成：sendNotify.js（' + p + '）');
      return;
    } catch (err) {
      console.error('[mteam] sendNotify.js 推送失败（' + p + '）：' + err.message);
    }
  }

  console.log('\n⚠️  推送未发送：没找到可用的 sendNotify.js');
}

async function likeFunbox() {
  const first = await request('/api/fun/first', 'POST', {});
  if (first && first.voted) return '今日趣味盒已点赞，跳过';

  const funid = first && first.fun && first.fun.id;
  if (!funid) throw new Error('/api/fun/first 未返回 fun.id，可能站点未开启趣味盒');

  const data = await request('/api/fun/vote', 'POST', { funid: String(funid), opinion: 'true' });
  const vote = data && data.vote;
  return (
    `趣味盒点赞成功 funid=${funid}` +
    (vote ? `（当前 ${vote.count} 赞 / ${vote.fun} 踩）` : '')
  );
}

async function main() {
  if (!token) throw new Error('缺少环境变量 MT_TOKEN');
  if (!did) throw new Error('缺少环境变量 MT_DID，不带 did 会被判定为陌生设备');

  let bodyObj = {};
  try {
    bodyObj = JSON.parse(process.env.MT_BODY || '{}');
  } catch (e) {
    throw new Error('MT_BODY 不是合法 JSON');
  }

  // JWT 有效期自检
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
    if (payload.exp) {
      const leftDays = Math.floor((payload.exp * 1000 - Date.now()) / 86400000);
      console.log(`[mteam] token 剩余 ${leftDays} 天（${new Date(payload.exp * 1000).toLocaleString('zh-CN')} 过期）`);
      if (leftDays < 0) throw new Error('token 已过期，请重新登录后更新 MT_TOKEN');
      if (leftDays <= 3) console.error(`[mteam] 警告：token 仅剩 ${leftDays} 天`);
    }
  } catch (e) {
    if (e.message && e.message.includes('token')) throw e;
  }

  if (process.env.MT_PATH) {
    const data = await request(apiPath, method, bodyObj, apiPath === '/api/member/profile' ? PROFILE_HOST : HOST);
    const brief = Array.isArray(data)
      ? `数组长度=${data.length}`
      : data && typeof data === 'object'
      ? `字段数=${Object.keys(data).length}`
      : String(data).slice(0, 100);
    const msg = `成功 ${method} ${apiPath} -> ${brief}`;
    console.log(`[mteam] ${msg}`);
    if (data && data.username) console.log(`[mteam] 用户=${data.username}`);
    if (apiPath === '/api/member/profile' && method === 'POST') profileData = data;
    return msg;
  }

  const msg = await likeFunbox();
  console.log(`[mteam] ${msg}`);
  return msg;
}

main()
  .then(async (msg) => {
    await loadProfile();
    await pushNotify('mteam 趣味盒 完成', buildPushText(msg));
    process.exit(0);
  })
  .catch(async (e) => {
    const reason = e && e.message ? e.message : String(e);
    console.error(`[mteam] ${reason}`);
    await loadProfile();
    await pushNotify('mteam 趣味盒 失败', buildPushText(reason, true));
    process.exit(1);
  });
