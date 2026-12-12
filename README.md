# mteam-daily

青龙定时任务：m-team 趣味盒每日点赞 + 钉钉推送，推送时附带账户统计（用户名、魔力值、分享率、上传量、下载量）。

## 青龙订阅

- 仓库：`https://github.com/ghsssss/mteam-daily`
- 脚本：`mteam-daily.js`
- 定时：`0 8 * * *`（每天 8:00，可在青龙里修改）

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `MT_TOKEN` | 是 | 浏览器 `localStorage.auth`，每次登录会变 |
| `MT_DID` | 是 | 浏览器 `localStorage.did`，设备 ID，长期不变 |
| `MT_VID` | 否 | 浏览器 `localStorage.visitorId` |
| `MT_SECRET` | 否 | 签名密钥，默认已内置，站点前端发版后可能失效 |
| `MT_PATH` | 否 | 设置后走自定义接口模式，默认走趣味盒点赞流程 |
| `MT_METHOD` | 否 | 配合 `MT_PATH`，默认 `POST` |
| `MT_BODY` | 否 | 配合 `MT_PATH`，JSON 对象字符串，默认 `{}` |
| `MT_PROFILE_HOST` | 否 | 用户信息接口域名，默认 `api.m-team.io` |
| `MT_PUSH` | 否 | `on` / `off` / `dry`，默认 `on`；`dry` 只打印不发送 |
| `TYpush` | 否 | 推送总开关，默认 `on` |

## 推送内容示例

```
🍊 m-team 趣味盒 · 每日点赞
2026-12-12 10:05

趣味盒点赞成功 funid=123

用户：example_user
魔力值: 123.4
分享率：1.23
上传量：12.3 GB
下载量：4.56 GB

— mteam-daily.js
```

## 推送方式

只走青龙的 `sendNotify.js`，钉钉等渠道在青龙里统一配置。

## 协议要点

- `_sgin = base64(HMAC-SHA1(`${METHOD}&${path}&${毫秒时间戳}`, SECRET))`
- GET：签名放查询串 `?_timestamp=<ms>&_sgin=<sig>`
- POST：签名放 `multipart/form-data` 的 `_timestamp` / `_sgin` 字段
- 请求头必须带 `ts` / `visitorid` / `version` / `webVersion` / `did`，否则会被判定版本过低或陌生设备
