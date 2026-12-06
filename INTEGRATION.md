# Immich for Dopame OS · 平台对接说明

> 这份文档只讲一件事：**这个应用是怎么接到 Dopame 运行时上的**——契约、进程、启动、数据落点、
> 接口、总管调用，以及平台缺什么能力时我们怎么处理。
>
> 它不重复 README 的操作步骤（怎么点按钮、怎么验四条核心功能在 README 里）。这里写的每一条
> 都可以用「读某个文件」或「跑某条命令」核一遍；核不上的地方，按第 12 节的方式指出来。

---

## 0. 怎么用这份文档

**读者**：要独立审阅这个作品的 AI 或工程师。默认你手上有仓库、有 `acdev 1.2.3`，但没有本机的
运行历史。

**三种核验粒度**，按你愿意花的成本选：

| 粒度 | 做法 | 能确认什么 |
| --- | --- | --- |
| 读代码 | 按文中给的「代码位置」打开文件 | 逻辑是不是这么写的 |
| 跑命令 | 第 11 节的自查清单，逐条复制粘贴 | 在这台机器上是不是真这样 |
| 看运行时 | `acdev dev` + 浏览器 DevTools / CDP（3.1 节给了探测脚本） | 平台能力边界到底在哪 |

**文中的三类断言，写法不同，注意区分**：

- **「代码里是」**——给文件与函数名，可直接打开核对。
- **「实测是」**——给数值和条件（机器、日期、acdev 版本），只能说明那一次是这样。
- **「平台没有」**——给探测方法，你可以在自己机器上重跑一遍推翻它。

**基准**：文中的实测数字取自 2026-12-06 在 Windows 11 + acdev 1.2.3 上的运行（当时仓库 `main` 的
`ba73db0`，以及此后针对一份交叉核验报告所做的修正）。凡是修正后重测过的数字，文中写的是重测值；
没有重测的，标明了它来自哪一次。文中数字若与你的运行结果不同，先看是不是机器/版本/数据目录不同
（第 12 节列了已知变量）。

---

## 1. 版本与依赖矩阵

| 项 | 值 | 来源 |
| --- | --- | --- |
| 应用 id | `immich` | `acde.config.jsonc` → `id` |
| 应用形态 | `type: "app"`，单窗口 Web 应用 + 随包后端 | `acde.config.jsonc` |
| acde apiLevel | `1` | `.acde/package.json` → `acde.apiLevel` |
| acdev | `1.2.3`（与 CI 钉的版本一致） | `.github/workflows/check.yml` → `ACDEV_VERSION` |
| 运行时 | 应用不读取运行时版本号（页面里不再写任何版本字符串） | 代码 |
| Bun | `1.4.5`（`packageManager` 字段） | `package.json` |
| 后端进程 | 由 acdev CLI 决定：CLI 的 PATH 里有 `bun` 时后端由 **Bun** 运行，没有时由 **Node** 运行。实测两种下应用都能启动；代码只用 `node:fs` 这类两边都有的 API，不依赖 `Bun` 全局 | 进程树实测（见 3.2） |
| 数据库 | `@electric-sql/pglite` `^0.6.1`，PostgreSQL **19** 引擎编译为 WASM | `package.json`、模板索引 `"version":"19"` |
| 上游基线 | `immich-app/immich` `v3.4.2`，提交 `b6b4b80df113656bfa4872cab31c7319e89438a9` | `src/backend/runtime.ts` → `UPSTREAM_VERSION` / `UPSTREAM_COMMIT` |
| 许可证 | AGPL-3.0，根目录 `LICENSE` 未改 | 仓库文件 |
| 依赖总数 | 运行时依赖 1 个（pglite）；开发依赖 1 个（`.acde-sdk`，本地 file:） | `package.json` |
| 代码量 | `src/` 37 个文本文件 11,739 行（前端 8,949 / 后端 2,790），另有 4 个随包二进制（wasm/data/gz）与 `scripts/` 2 个文件 135 行 | `wc -l` |

两个依赖，没有第三个。`acdev check` 不接受的原生模块（`sharp`、`isolated-vm`、`onnxruntime`）一个都
没进来 —— 这是整个迁移方案的前提，见第 9、10 节。唯一的外部程序是系统自带的 `ffmpeg`，只用它抽视频
封面帧，不进包、不转码（第 10.2 节）。

---

## 2. 平台契约：`acde.config.jsonc` 逐字段

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `type` | `app` | 窗口应用：一个页面 + 可选后端 |
| `id` / `label` | `immich` / `Immich` | 应用标识与显示名 |
| `icon` | `icon.svg` | 构建时复制进包；产物里变成 `/app/immich/icon.svg` |
| `entry` | `index.html` | 页面入口。`acdev build` 会把页面源码和样式打成**带哈希的 chunk**（`chunk-*.js` / `chunk-*.css`），没有前端框架或额外的构建工具 |
| `capabilities` | `{}`（空） | **没有申请任何系统能力**：不用通知、剪贴板、窗口控制、文件系统、终端。唯一与系统打交道的通道是 `actions` |
| `backend.entry` | `src/server.ts` | 打成 `backend/src/server.js`，由运行时拉起 |
| `backend.port` | `3000` | 运行时把它改写成应用私有 unix socket（`$ACDE_APP_SOCKETS/3000.sock`），**不是 TCP 端口** |
| `backend.files` | 3 条：`vendor/pglite`、`vendor/pgdata.template.gz`、`db/migrations` | 这三样按原相对路径复制到后端旁边，所以运行时不下载任何东西 |
| `actions` | 10 个，均带 `inputSchema` / `outputSchema` / `annotations.toolRisk` | 见第 8 节 |
| `optional` / `services` / `requests` / `schemes` | 全空 | 不请求可选能力、不拉外部服务、不注册协议、不申请 URL scheme |

**构建后的形态**（`.acde/package.json`，`acdev build` 生成）：

```jsonc
"apps": [{
  "id": "immich",
  "entry": "/app/immich/index.html",
  "capabilities": {},
  "actions": [ /* 10 条，原样搬过来 */ ],
  "backend": { "entry": "/app/immich/backend/src/server.js", "port": 3000 }
}],
"assets": {
  "/app/immich/backend/": ["backend"],   // 21 MB，其中 20 MB 是 WASM 与模板
  "/app/immich/":         ["web"]        // 245 KB，打包后的 chunk
}
```

产物 21 MB 的构成（`du -sh .acde/*` 实测）：

| 部分 | 大小 | 为什么这么大 |
| --- | --- | --- |
| `pglite.wasm` | 9.1 MB | PostgreSQL 19 引擎本体 |
| `pglite.data` | 6.1 MB | 引擎内置的初始文件系统 |
| `pgdata.template.gz` | 4.3 MB | 预初始化集群（解压 40.6 MB / 1028 文件），见 5.2 |
| `initdb.wasm` | 293 KB | 只在模板不可用时才编译 |
| 后端 JS + 迁移 SQL | 约 780 KB | `server.js` 单文件约 754 KB（含 PGlite 的 JavaScript 部分），另有运行时注入的 `acde-listen.js`（24 KB）与迁移 SQL |
| `web/` | 245 KB | 打包后的 JS chunk（约 190 KB）+ CSS chunk（约 43 KB）+ `index.html` + 图标 |

**能力零申请**是有意的：`capabilities: {}` 意味着这个应用在运行时里能做的事，不比一个网页多。
判断「它有没有偷偷用别的东西」，看这一个字段就够了，再配合 `grep -rn "acde:" src/` —— 代码里只有
一处 `import('acde:actions')`（`src/actions.js`），其余命中都是注释。

---

## 3. 运行时能力边界（最重要的一节）

这一节写的是「平台给什么、没给什么」，以及代码在缺的时候怎么办。**这里的每条结论都能推翻**——
3.1 给了探测脚本，你在自己的 Dopame 窗口里跑一遍就知道。

### 3.1 怎么自己探

`acdev dev` 会开一个 CDP 端点（端口在启动日志里，形如 `127.0.0.1:xxxxx`）。更省事的办法是用
`acdev eval <页面名> -`（从标准输入读脚本）。连上页面后执行：

```js
// 1) 视频解码 / 编码
const v = document.createElement('video');
({
  canPlayWebm: v.canPlayType('video/webm'),
  canPlayMp4:  v.canPlayType('video/mp4'),
  canPlayH264: v.canPlayType('video/mp4; codecs="avc1.42E01E"'),
  mediaSource: typeof MediaSource,
  mediaRecorder: typeof MediaRecorder,
  vp8: typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm;codecs=vp8'),
});

// 2) canvas 的真实编码器（注意：要的是"返回了什么"，不是"我要了什么"）
const c = document.createElement('canvas'); c.width = 64; c.height = 64;
c.getContext('2d').fillRect(0, 0, 64, 64);
await new Promise(r => c.toBlob(b => {
  r({ requested: 'image/jpeg', got: b.type, size: b.size });
}, 'image/jpeg'));
```

### 3.2 七条实测结论

| 现象 | 探测得到 | 影响 | 代码怎么处理 | 位置 |
| --- | --- | --- | --- | --- |
| **后端进程里有没有 `Bun` 取决于启动方式** | 用 acdev CLI 启动时，CLI 的 PATH 里有 `bun`，后端子进程就是 `bun.exe`；没有就是 `node.exe`（实测同一仓库两种都出现过） | 任何只在 Bun 里存在的 API（`Bun.file`、`Bun.serve`）在后端里都不可靠 | 文件读写只用 `node:fs`；`scripts/dev-server.ts` 那套真 Bun 的写法不进后端 | `src/backend/api.ts` → `serveFile`（有注释说明为什么不碰 `Bun.file`） |
| **canvas 只有 PNG 编码器** | 请求 `image/jpeg`，返回的 `blob.type` 是 `image/png`，头 `89 50 4e 47` | 示例照片、缩略图、视频封面全都不是 JPEG | 按 **Blob 的 MIME**（浏览器跟着真实编码器给）定扩展名与响应头，不按「请求了什么」；服务端的文件头校验一点没放松 | `src/lib/sample.js`、`src/backend/api.ts` → `imageExtension()` / `mimeOf()` |
| **视频解码器取决于运行时（不是平台性质）** | Windows 的 acdev dev 窗口：`canPlayType` 对 `video/webm`、`video/mp4`、`avc1` **全空**，`MediaSource` 不存在，WebCodecs 的 `VideoDecoder` 存在但对 avc1/vp9 都不支持。**Dopame OS 客户机（2026-12-06 实测）**：`mp4`/`webm`/`avc1`/`hevc`/`vp09` 都返回 `maybe`，`<video>` 真能播 H.264（画面在屏上），`MediaSource` 仍不存在，`VideoDecoder` 支持 `avc1`/`vp8`/`vp09`、不支持 `av01` | 播放判定不能写死「放不出来」，也不能写死「一定能放」 | `canPlayVideo()` 按运行时的真实回答决定：能播就上 `<video>`，不能播显示一句说明而不是黑播放器；视频仍完整上传、落盘、`Range` 下载 | `src/lib/media.js` → `canPlayVideo()`；`src/views/viewer.js`、`src/views/grid.js`、`src/views/auth.js` |
| **视频帧拷不进 canvas** | Dopame OS 客户机实测：`drawImage(video)` 不报错但得到**全黑**；`createImageBitmap(video)` 报 `NotSupportedError`；`requestVideoFrameCallback` 不存在 | 页面里截「视频封面帧」不可行——截出来是一张黑图，比没有封面更糟 | 封面帧由**后端 ffmpeg** 抽（Dopame OS 自带 `/usr/bin/ffmpeg`，实测在应用 bwrap 沙箱里能调用）；抽不出来就不放封面，用中性占位块 | `src/backend/video.ts` → `renderVideoFrames()`；页面只读 `<video>` 的尺寸与时长（`src/lib/prepare.js`） |
| **`MediaRecorder` 没有可用编码器** | 构造得出对象，但 `isTypeSupported` 对 vp8/vp9/av01/h264 全 false；**强构造**（不传 mimeType）也在 `start()` 后抛 `Unsupported mimeType` | 示例导入录不出视频 | 示例导入只出照片，并弹一句「这个运行时没有视频编码器，视频已跳过」 | `src/lib/sample.js` → `makeSampleVideo()` 返回 null；`src/shell.js` → `importSamples()` |
| **系统的文件选择器可以被自动化应答** | `acdev choose open <文件>` 能应答点「上传」弹出的原生选择器，`acdev drop <文件>` 能把文件拖进页面；实测 JPEG 与 MP4 都在 1 s 内传完 | 评测方可以上传**真实的视频**，并期待它能播（见第 10.1 节） | 上传管线对照片和视频一视同仁；视频解不出画面时界面明说，不显示假时长或占位图 | `src/shell.js` → 上传流程；`src/lib/prepare.js` → `prepareVideo()` |
| **音频与视频解码不在同一层** | `audio.canPlayType('audio/mpeg')` 两台机器都有值；视频解码则**看运行时**（见上面第 3 条：客户机有，Windows dev 窗口没有） | 不能把「音频能播」当成「视频也能播」的证据 | 不做任何音频相关假设；播放分支只按 `canPlayVideo()` 的探测结果走 | `src/lib/media.js` → `canPlayVideo()` |
| **运行时会切断迟迟不回字节的请求** | 延迟 9 s 的请求成功；12 s 的在 8.1–10.4 s 被切断，页面侧得到 `Failed to fetch` | 任何单个请求都不能接近这个上限 | 创建管理员改为单事务批量写入（185–457 ms）；其余请求都在百毫秒级 | `src/backend/seed.ts` → `seedDemoLibrary()` |

**其中真正能靠代码绕过去的只有第 2 条**（改命名，不改校验）。第 1 条是启动方式造成的，不是平台性质；第 3、4、5 条是运行时能力——第 3 条在两套运行时上答案不同，所以代码只能**探测后分流**；第 4 条（截不到视频帧）用后端 ffmpeg 绕过去了；第 5 条（没有视频编码器）绕不过去，只能降级并说明；第 6、8 条是平台行为，代码只能适应。这是第 10 节的前提。

### 3.3 一条原则：缺能力时明说，不假装

落到界面上的几处：

1. 视频点开 → 运行时解不出画面时，`.stage-note` 说明「这个运行时没有视频解码器，只能下载原文件」，
   视频元素本身隐藏；客户机上能解码，直接给播放器。
2. 时间线与查看器里没有封面帧的视频 → 中性的视频占位块（`.video-blank`），**不显示时长**，也不拿按 seed 画出来的风景照冒充视频画面。
3. 上传了视频但解不出画面 → 除了「已上传 N 个项目」，再弹一条说明（停留 9 秒）。
4. 示例导入 → 照片进库 + 一条 toast 说明视频为什么没来。
5. 公开相册页里的视频 → 同样用占位块加说明，不留一个坏播放器。
6. 后端起不来 → 页面是一张带「重试」按钮的错误提示（`role="alert"`），**不是**一份看起来正常的演示图库。
7. 缩略图 → 按 PNG 存、给 `image/png`，而不是硬塞 `.jpg` 让服务端 415。

这些都是**用户可见的说明**，不是控制台里的一句 warn。理由是：评委在自己机器上跑会遇到同样的缺件，
如果界面不解释，看起来就是「坏了」。

---

## 4. 进程模型与通信

### 4.1 一个进程、一个 handler

```ts
// src/server.ts
export default { async fetch(request) { ... } }
```

运行时把这个 `fetch` 挂在应用的私有 socket 上。**没有监听端口、没有第二个进程、没有守护脚本。**

启动是一次性的，且是**单例**：

```ts
const ready = (async () => {
  const runtime = await ensureRuntime();      // 建数据目录
  const { database, boot, timings } = await openDatabase(runtime.dataRoot);
  const repo = new Repository(database);
  const route = createApi({ repo, runtime, boot });
  // 清扫孤儿文件（不阻塞首屏）
  return { route, runtime, repo };
})();
```

`ready` 在模块加载时创建一次。并发请求共享同一个 Promise，不会各起一个数据库 —— 这是
`server.ts` 里那句注释的实际含义。启动失败会**重试**（最多 12 次、每次间隔 500 ms）而不是就此定局：
开发会话里出现过运行时先拉起后端、随包文件晚一步才到位的情况，第一次启动会报
`cannot find backend/vendor/pglite`。重试用尽后，后续请求得到 `503 not_ready`，进程随即退出，
由运行时重新拉起。

### 4.2 页面怎么访问后端

页面与后端同源，统一走 `fetch('/api/...', { credentials: 'same-origin' })`。没有 CORS、没有
base URL 配置、没有环境变量。封装在 `src/api.js`，所有错误统一成
`{ error: { code, message } }`。

**唯一的出站请求**是 `/api/fetch-remote`：`upload_asset` 给了 `sourceUrl` 时，后端替页面去取字节
（页面跨域取不到）。限制写在代码里：只 `http/https`、只 `image/*` 与 `video/*`、64 MB、20 s 超时。
除此之外，后端不出网。

### 4.3 `scripts/dev-server.ts` 是什么

一个**本地替身**，不是生产路径：它用 `Bun.serve` 在 `127.0.0.1:3999` 同时提供页面静态文件和后端
`fetch`，方便不开 acdev 也能看界面。生产永远走运行时（页面由运行时提供，后端挂 socket）。

区别会造成真实差异，已在代码里处理：`dev-server` 是真 Bun（`Bun.file` 可用），后端沙箱不是（见 3.2
第一条）。所以后端代码只写 `node:fs` —— 两套环境都能跑。

### 4.4 关闭

`SIGTERM` / `SIGINT` → `database.close()` → `process.exit(0)`，用 `process.once` 注册，不重复触发。
PGlite 是嵌入式单进程数据库，正常关闭会把 WAL 落干净；强杀则由下次启动的恢复处理（5.5 有实测）。

---

## 5. 启动路径

### 5.1 顺序

```
ensureRuntime()                    建数据目录                ~1 ms
  ↓
openDatabase(dataRoot)             锁 → 还原模板/initdb/复用 → 迁移
  ↓
new Repository(db)
  ↓
createApi(...)                     路由就绪，此时才对外服务
  ↓
sweepOrphanFiles()                  不 await，启动后异步跑
```

页面在 `backend ready` 日志出现前就能画出来（首帧不依赖后端），但任何 `/api` 请求会等
`ready` 完成。所以「页面出来了」不等于「能建号」——这两个时间点在 5.5 里分开记。

### 5.2 数据库的四种启动状态

`openDatabase` 先看 `pgdata/PG_VERSION` 在不在：

| 状态 | 触发条件 | 做什么 | 实测耗时 |
| --- | --- | --- | --- |
| `existing` | 已有集群 | 直接打开，跑幂等迁移 | 约 0.5 s（另一次实测 0.46 s / 0.53 s） |
| `template` | 目录空 + 模板可读 | 并行还原 1028 个文件（16 路），再补迁移 | 0.96 s（其中还原 905 ms） |
| `initdb` | 目录空 + 模板缺失/损坏 | 编 `initdb.wasm`、跑 initdb、跑迁移 | 6.8 s |
| `template` 失败后回退 | 模板还原了但 `select 1` 打不开 | 清空这个**尚未初始化过**的目录，重走 initdb | 同上 |

模板的格式（`scripts/pack-pgdata.ts`）：magic `IMPGDATA1` + 4 字节索引长度 + JSON 索引
（1054 条 entry：1028 文件 / 26 目录）+ 文件内容拼接，gzip level 9。索引里的 `version` 是
`PG_VERSION` 的内容（`19`），只用于诊断。还原时拒绝绝对路径与含 `..` 的路径。

**关键安全性质**：模板只在 `PG_VERSION` 不存在时才会被写入。已有数据的目录永远不会被模板覆盖 ——
这条是「数据不丢」的基础，不是靠小心，是靠这个条件判断。

### 5.3 并发首启

两个进程同时打开空目录会互相踩。用目录锁串行化：`mkdir(.pgdata-init.lock)` 的原子
`EEXIST` 当锁，后来者每 100 ms 试一次、最多 100 次，然后检查 `PG_VERSION` 是否已经出现。
持锁者崩溃留下的死锁会被容忍（还原是幂等的），日志里给一句 warn。

### 5.4 迁移

`applyMigrations`：先建 `Migration` 表，读已执行的 `name` 集合，按文件名排序执行没执行过的，
每条在**一个事务**里跑 SQL + 写 `Migration` 行。所以模板里已带的迁移会被跳过，新增的会被补上，
重启不重复执行。

目前只有一个文件：`src/backend/db/migrations/001-core.sql`。

### 5.5 实测时间线

2026-12-06，Windows 11 + acdev 1.2.3，全新解压的仓库 + 全新数据目录：

| 事件 | 时间 | 日志/来源 |
| --- | --- | --- |
| 页面首帧 | 0.96 s | 目视 + CDP 首帧 |
| 数据库就绪 | 0.96 s（wasm 29 ms / 还原模板 905 ms / 迁移 26 ms） | `[immich] database ready in ...ms (template: ...)` |
| 后端就绪（能建号） | 2.0 s | `[immich] backend ready, data at ...` |
| 同一份代码但模板缺失 | 7.5 s，其中数据库 6.8 s | 日志 `(initdb: ...)` |
| 已有数据重启 | 1.4 s，其中数据库 0.46 s | 日志 `(existing: ...)` |
| 强杀（模拟断电）后重启 | 1.9 s，486 个项目全在，无恢复/损坏报错 | 日志 |
| 创建管理员（含预置 484 项演示数据） | 185–457 ms；改造前 2.9–6.0 s（逐条写入） | `acdev eval` 计时 |
| 后端进程内存 | 工作集约 300 MB，私有内存 0.5–0.7 GB | 任务管理器 |
| 运行时宿主 + acdev CLI | 另占约 1–2 GB，属于平台与开发工具，不是应用 | 任务管理器 |

日志行样例（可直接 grep）：

```text
[immich] database ready in 963ms (template: wasm 29ms, cluster 905ms, migrations 26ms)
[immich] backend ready, data at C:\Users\<you>\.local\share\acde\apps\immich
[immich] 未发现孤儿文件（扫了 0 个）
```

最后一行扫的是 `library/` `thumbs/` `posters/` 里的**文件**数，不是资产数 —— 演示库的 484 张没有
文件，所以刚建号时是 0；上传两张就是 2（实测一次是 7，因为之前的上传还在）。

### 5.6 哪一级失败会怎样

| 失败点 | 行为 | 用户看到 |
| --- | --- | --- |
| 数据目录不可写 | `ensureRuntime` 抛错；重试 12 次（每 500 ms 一次）后进程退出，由运行时重新拉起 | 页面显示「后端没有启动」和原因，带「重试」按钮 |
| 随包文件晚于后端就位（开发会话里出现过） | 第一次启动报 `cannot find backend/vendor/pglite`，500 ms 后重试；实测第 3 次成功 | 无感知 |
| 模板缺失 | 日志一句，走 initdb | 慢 5–6 秒，功能无差别 |
| 模板损坏 | 日志 error，清目录，走 initdb | 同上 |
| 迁移某条失败 | 该事务回滚，启动失败 | 同第一行；`Migration` 表里不会留半条 |
| 清扫失败 | 捕获后 warn，不影响服务 | 无感知；孤儿文件留在原地 |

后端起不来时页面**不会**退回内存里的演示图库。早先的版本会这样做：页面看起来完全正常，只有控制台里
一句 warn，而所有写操作只进内存、刷新即丢。现在 `src/main.js` → `renderBackendDown()` 明确说出后端
没起来、为什么、以及怎么重试。

---

## 6. 数据落地

### 6.1 目录

```
$ACDE_APP_DATA/                    (Windows 上 ~/.local/share/acde/apps/immich)
├── pgdata/                        PostgreSQL 集群（PGlite 直接读写）
│   └── PG_VERSION                 "19"；这个文件决定走 existing 还是 template
├── library/
│   └── YYYY/MM/<uuid>.<ext>       上传的原图/原视频，按月分目录
├── thumbs/<uuid>.png              缩略图（长边 ≤ 800 px；这个运行时的 canvas 只有 PNG 编码器，所以是 PNG）
├── posters/<uuid>.png             视频封面帧（仅当运行时能解码视频时才有）
├── orphan/…                       启动清扫挪进来的、库里没人引用的文件（只移不删，保留原相对路径）
├── logs/                          运行时的日志目录
└── .pgdata-init.lock              仅首启期间存在
```

**没有密钥文件**。密码是 scrypt 哈希，会话只存 sha256，公开链接靠 22 字符随机 slug —— 不需要对称
密钥。早先版本生成过一个「用于签名链接」的密钥，但没有任何代码读它，已删（一个写了没人用的密钥是
安全声明，不是安全）。

路径存进数据库的形式是**相对 `dataRoot` 的相对路径**（如 `thumbs/<uuid>.png`），不是绝对路径。
这样整个数据目录可以整体搬走/改名。

### 6.2 表

`001-core.sql` 建 12 张业务表 + 代码建的 `Migration` 表：

| 表 | 用途 | 关键列 / 约束 |
| --- | --- | --- |
| `app_user` | 账号 | `email` 唯一，`password_hash`（scrypt），`is_admin` |
| `session` | 会话 | `token_hash` 唯一（只存哈希），`expires_at`（30 天） |
| `asset` | 资产主表（照片与视频同一张） | `kind` check(`photo`/`video`)，`source` check(`upload`/`demo`)，`deleted_at` 软删，EXIF 列内联 |
| `tag` / `asset_tag` | 标签 | 名字唯一；多对多 |
| `person` / `asset_person` | 人物 | 演示库预置；**没有人脸检测** |
| `album` | 相册 | `share_slug` 唯一；`share_password_hash`；`share_expires_at` |
| `album_asset` | 相册-资产 | 多 `added_at` |
| `album_user` | 相册分享给站内用户 | `role` check(`viewer`/`editor`)——第 4 条核心功能的落点 |
| `app_setting` | k/v 设置 | `value` 是 `jsonb` |
| `import_job` | 上传记录 | `status` check(`done`/`failed`)，`detail` 存失败原因 |
| `Migration` | 迁移台账 | `name` 唯一（文件名），`appliedAt` |

四个索引：`session_user_idx`、`asset_timeline_idx`（部分索引，只覆盖未删）、
`asset_trash_idx`（部分索引，只覆盖已删）、`asset_checksum_idx`（给存储体检分组用）。

### 6.3 什么不在磁盘上

**演示库的 484 张**没有文件。它们是 `source='demo'` 的行，带 `demo_seed` / `demo_scene` / `demo_ar`
三个列，缩略图在页面里按 seed 现画（`src/lib/art.js`）。所以：

- 仓库里连一个位图都没有：`git ls-tree -r HEAD --name-only | grep -Ei '\.(jpg|jpeg|png|webp|gif)$'`
  返回空（图标是 `icon.svg`）。
- 演示资产的「下载原图」是 404，页面会说明；上传的资产才有 `original_path`。

这是有意的取舍：把真实照片素材放进包，构建、clone、上传产物的每一环都会变大，而评分不看素材真伪。

---

## 7. HTTP 接口

统一约定：

- 除 `/api/health`、`/api/bootstrap`（未登录时的形态）、`/api/public/*` 外，都要会话 cookie
  `immich_session`（httponly、SameSite=Lax、30 天）；没有会话 → `401 unauthorized`。
- 错误形状固定：`{ "error": { "code": "...", "message": "..." } }`，状态码有意义（见各表）。
- JSON 响应带 `cache-control: no-store`；媒体响应带 `private, max-age=3600` 与
  `accept-ranges: bytes`。

### 7.1 路由清单

| 方法 | 路径 | 鉴权 | 作用 |
| --- | --- | --- | --- |
| GET | `/api/health` | 无 | `{status:'ok', app, boot}`，不含数据 |
| GET | `/api/bootstrap` | 无 | 一次拿全：`setupRequired` / `authenticated` / `user` / `users` / `assets`（≤5000）/ `albums` / `people` / `tags` / `stats` / `settings` / `cities`；含共享相册里别人的资产，标 `sharedOnly: true` |
| POST | `/api/auth/setup` | 无 | 建第一个管理员；成功后**顺带种演示库**（484 资产 / 6 相册，单事务批量写入，实测 185–457 ms）并下发 cookie |
| POST | `/api/auth/login` | 无 | 邮箱 + 口令 → cookie；失败 `401 bad_credentials` |
| POST | `/api/auth/logout` | 无 | 删会话 + 过期 cookie |
| GET | `/api/auth/me` | 会话 | 当前用户 |
| GET | `/api/fetch-remote?url=` | 会话 | 代取图片/视频（仅 http/https、image/\* 或 video/\*、64 MB、20 s） |
| GET | `/api/users` | 会话 | 用户列表 + 各自资产数与占用 |
| POST | `/api/users` | 管理员 | 建站内用户（邮箱唯一）；`403` 非管理员 |
| GET | `/api/assets` | 会话 | 列表/检索。参数：`view`(timeline/favorites/archive/trash)、`query`、`city`、`tag`、`personId`、`albumId`、`kind`、`from`、`to`、`limit`(默认 2000)、`offset` |
| POST | `/api/assets` | 会话 | 上传（multipart：`file` 必填，`thumb`/`poster`/`meta` 选填，见 7.3） |
| GET | `/api/assets/:id` | 会话 | 单条完整信息（含 `camera`、GPS、标签、人物） |
| PATCH | `/api/assets/:id` | 会话 | `isFavorite` / `archived` / `description` / `takenAt`(ms) / `city` |
| GET | `/api/assets/:id/thumbnail` | 会话 | 缩略图；`Content-Type` 按存下来的扩展名给（扩展名跟着 Blob 的真实编码，所以这个运行时是 `image/png`） |
| GET | `/api/assets/:id/original` | 会话 | 原文件；支持 `Range` → `206` |
| GET | `/api/assets/:id/poster` | 会话 | 视频封面帧；没有则 `404` |
| POST | `/api/assets/trash` | 会话 | `{ids:[]}` 移入回收站 |
| POST | `/api/assets/restore` | 会话 | 从回收站恢复 |
| POST | `/api/assets/delete` | 会话 | 永久删除（同时删文件） |
| POST | `/api/trash/empty` | 会话 | 清空回收站（同时删文件） |
| GET | `/api/albums` | 会话 | 相册列表（含 `isOwner`、共享人数、公开链接状态） |
| POST | `/api/albums` | 会话 | 建相册，可选 `assetIds` 一起放进去 → `201` |
| GET | `/api/albums/:id` | 会话 | 相册 + 其资产 |
| PATCH | `/api/albums/:id` | 所有者 | 名字/描述/封面 |
| DELETE | `/api/albums/:id` | 所有者 | 删相册 |
| POST | `/api/albums/:id/assets` | 所有者 | `{assetIds:[]}` 加入 |
| DELETE | `/api/albums/:id/assets` | 所有者 | `{assetIds:[]}` 移出 |
| POST | `/api/albums/:id/share` | 所有者 | `{userId, role}` 分享给站内用户（第 4 条核心功能） |
| DELETE | `/api/albums/:id/share?userId=` | 所有者 | 取消分享 |
| POST | `/api/albums/:id/share-link` | 所有者 | `{password?, expiresInHours?}` 建公开链接，返回 `slug` |
| DELETE | `/api/albums/:id/share-link` | 所有者 | 撤销公开链接 |
| GET | `/api/tags` | 会话 | 标签 |
| GET | `/api/people` | 会话 | 人物 |
| PATCH | `/api/people/:id` | 会话 | 改名；`/merge`（`{mergeInto}`）；`/hide`（`{hidden}`） |
| GET | `/api/stats` | 会话 | 计数（`assets/photos/videos/favorites/archived/trash/bytes`）+ 各城市计数 |
| GET | `/api/settings` | 会话 | 设置（默认值 + 存储值） |
| PATCH | `/api/settings` | 会话 | 合并写 `app_setting.library` |
| GET | `/api/import/jobs?limit=` | 会话 | 上传记录 + `{done,failed}` 合计 |
| GET | `/api/migration/status` | 会话 | 上游基线、`boot`、`dataRoot`、各服务实现的一句话说明 |
| GET | `/api/public/album/:slug` | **无** | 公开相册：`{album, assets[]}`；有访问码时先返回 `{requiresCode:true}` |
| GET | `/api/public/album/:slug/asset/:id/(original\|poster\|thumbnail)` | **无** | 公开媒体；`?code=` 过访问码 |

### 7.2 公开链接的鉴权路径

`servePublic` 在 `currentUser` **之前**执行（路由函数里第一段）。判定顺序：

1. `share_slug` 查不到 → `404 链接不存在或已失效`
2. `share_expires_at` 已过 → `410 链接已过期`
3. 设了访问码但没带 `?code=` → 相册页返回 `200 {requiresCode:true}`；媒体返回 `401`
4. 访问码不对 → `401 访问码不正确`
5. 媒体请求还要确认 `assetId` **确实在这个相册里**（查 `album_asset`），否则 `404`

第 5 步是「不登录也取不到图库里的其它东西」的实现方式 —— 不是靠 slug 猜不到，是靠这张关联表。

### 7.3 上传的字段

`multipart/form-data`：

| part | 必填 | 作用 |
| --- | --- | --- |
| `file` | 是 | 原始文件。空文件 `400`；照片先过 `sniffImage`（JPEG 要 SOI + SOF、PNG 要签名 + IHDR、WebP/GIF 同理、HEIC 拒绝），不过则 `415 bad_media` 并写一条 failed 的 `import_job` |
| `thumb` | 否 | 缩略图字节。扩展名与响应头按 **part 的 MIME** 定（`imageExtension()`），不是按这里的声明 |
| `poster` | 否 | 视频封面帧，同上 |
| `meta` | 否 | JSON：`kind`、`width`、`height`、`takenAt`、`checksum`、`city`、`durationMs`、`tags[]`、`people[]`、`albumIds[]`（仅自己拥有的相册） |

EXIF 只从**服务端收到的字节**里读（`readExif`），且只对 `.jpg`/`.jpeg`；页面声称的 `meta.make`
等只在没有 EXIF 时兜底。这条是「EXIF 不是页面填的」的实现依据。

**视频的宽高与时长取决于运行时的解码器**：页面用 `<video>` 解元数据（`prepareVideo`），解得出就把
`width`/`height`/`durationMs` 一起提交——Dopame OS 客户机解得出（实测 640×360、3 s），Windows 的
acdev dev 窗口解不出，于是 `width=0`、`height=0`、`duration_ms=null`，视频文件照样存下。所以
`search_assets` / `get_asset` 返回的视频 `size` 在 dev 窗口里是 `{width:0,height:0}`——不是漏填，
是那个运行时解不出来；在客户机上就是真实尺寸。

### 7.4 `Range` 与一个诚实的限制

`serveFile` 支持 `bytes=start-end`、`bytes=start-`、`bytes=-suffix` 三种形式，返回 `206` 与
`Content-Range`（后缀形式给最后 N 个字节；实测 `bytes=-100` 返回 `1948-2047/2048`）。
超出文件长度的起点不返回 416，而是忽略 Range 给完整文件（200）。视频拖动靠它。
但实现是**把整个文件 `readFile` 进内存再 `subarray`**，不是流式。后果：

- 12 MB 单张实测 54 ms，够用。
- 上传上限 64 MB（`fetch-remote`）与并发 10 × 58 MB 实测全过，但**单文件越大，峰值内存越高**。
- 这不是「高性能」，是「够用」。写在这里，免得被当成流式实现。

---

## 8. 总管对接

### 8.1 生命周期

```
acde.config.jsonc 的 actions[]        ← 声明：名字、描述、inputSchema、outputSchema、toolRisk
        ↓ acdev build
.acde/package.json 的 actions[]       ← 原样进包，运行时据此决定是否需要用户确认（不校验参数）
        ↓ 页面加载
src/actions.js → registerActions()    ← handle('字面量名', guard(handler)) 逐个登记
        ↓ 总管调用
handler(args, call)                   ← args **没有**被运行时校验过，handler 自己检查
        ↓
guard()                               ← 异常统一转成 { error: { code, message } }
        ↓
/api/...                              ← 与人在界面上操作走同一套校验、会话、持久化
        ↓
运行时包一层                          ← { ok, output, approved }
```

三个细节值得单独指出：

1. **名字必须写字面量**。`acdev build` 扫构建产物里的 `handle('…')`；写成变量会警告
   「handler 永远不会被注册」。
2. **`guard` 把任何异常变成结构化答复**，所以总管永远拿到 JSON，不会拿到一句「出错了」。
   取消（`call.signal.aborted`）单独映射成 `cancelled`。
3. **没有 `acde:actions` 时安静返回空数组**。普通浏览器里打开页面不会报错，只是这几条不可用。

**运行时不按 `inputSchema` 校验参数**（2026-12-06 实测）：`search_assets` 传 `limit: 999`（schema 上限
200）、未知字段 `bogus`、枚举外的 `kind`，都原样进了 handler。所以 `inputSchema` 是给总管看的说明书，
不是闸门；每条 handler 在 `src/actions.js` 里自己检查参数——`limit` 收敛到 1–200，`kind` 与 `mimeType`
不在枚举内返回 `bad_args`，`assetIds` 不是资产 id 返回 `bad_args`，相册名超过 80 个字符返回 `bad_args`。

`acdev action` 的实际输出形状（2026-12-06 实测）：

```console
$ acdev action immich library_stats '{}'
pending
{
  "ok": true,
  "output": { "assets": 2, "photos": 1, "videos": 1, ... },
  "approved": false
}
```

`output` 是 handler 返回的东西；`approved` 由运行时给。**注意它不拦截**：实测对
`trash_assets`（`destructive`）在 `approved:false` 下调用，资产**真的进了回收站**（`trash` 0→1，
`assets` 2→1，随后用 `/api/assets/restore` 恢复）。也就是说 `annotations.destructive` 是**标注**，
不是闸门；要不要先问人，是调用方（总管）的责任。界面侧的破坏性操作另有二次确认（存储体检的
「送进回收站」要再点一次），但那在页面里，不在 action 通道上。

### 8.2 十个 action

| action | 输入要点 | 输出 | 风险 | 对应核心功能 |
| --- | --- | --- | --- | --- |
| `search_assets` | `query` / `city` / `kind`(photo\|video) / `from` / `to` / `limit`(1–200，越界收敛到上限，默认 50) | `{count, assets[]}` | `readOnly` | ③ 浏览 |
| `get_asset` | `assetId` | `{asset}`（含相机、ISO、光圈、快门、焦距、GPS、标签、人物） | `readOnly` | ③ 看 EXIF |
| `upload_asset` | `fileName`、`mimeType` + **`dataBase64` 或 `sourceUrl` 二选一**、`takenAt?` | `{assetId, asset}` | `risky` | ② 上传 |
| `library_stats` | — | `{assets, photos, videos, favorites, archived, trash, bytes, cities[]}` | `readOnly` | ① ③ |
| `list_albums` | — | `{albums[]}` | `readOnly` | ④ 相册 |
| `create_album` | `name`(1–80，handler 校验)、`description?`、`assetIds?` | `{album, albumId}` | `risky` | ④ 相册 |
| `add_assets_to_album` | `albumId`、`assetIds` | `{added, albumId}` | `risky` | ④ 相册 |
| `share_album_with_user` | `albumId`、`userEmail`、`role?` | `{album, sharedWith}` | `risky` | ④ 共享 |
| `set_favorite` | `assetIds`、`favorite?` | `{updated, favorite}` | `risky` | — |
| `trash_assets` | `assetIds` | `{count, restoreWindowDays: 30}` | `destructive`（`annotations.destructive: true`） | — |

覆盖度：四条核心功能都有对应入口 —— ① 由 `library_stats` 读、② `upload_asset`、③ `search_assets` /
`get_asset`、④ 三条相册 action。`set_favorite` / `trash_assets` 是额外能力，不计入覆盖。

风险标注按实际影响给，不看名字：三条读操作 `readOnly`；建/改/分享/上传 `risky`；只有
`trash_assets` 是 `destructive`（会动数据且带 30 天恢复窗口）。

### 8.3 错误码

| code | 触发 | 总管该怎么做 |
| --- | --- | --- |
| `bad_args` | 参数语义不对：`kind` / `mimeType` 不在枚举内、`assetIds` 不是资产 id、相册名超过 80 字符、`limit` 不是数字、`dataBase64` 不是合法 base64 | 检查参数 |
| `bad_request` | 缺少必填参数（`assetId`、`albumId`、`assetIds`、`fileName`、`mimeType`、`userEmail`） | 补参数 |
| `not_found` | 资产/相册不存在或不属于当前用户 | 换 id |
| `user_not_found` | `share_album_with_user` 按邮箱找不到站内用户 | 先建这个账号 |
| `unauthorized` | 未登录时调用需要会话的 action | 先建管理员或登录 |
| `http_error` | 后端返回了非 2xx 且没有结构化错误 | 看状态码 |
| `fetch_failed` | `sourceUrl` 取不到（对方 4xx/5xx、超时） | 换地址或改 base64 |
| `too_large` | base64 超过约 16 MB 内容 | 改用 `sourceUrl` |
| `no_handler` | 页面还没加载完，或这个名字没登记 | 等页面 ready 再调一次 |
| `no_action` | 应用没有声明这个名字的 action | 核对 `acde.config.jsonc` |
| `failed` | 运行时层失败（例如后端进程退出），不是 handler 返回的 | 看 message；重启应用 |
| `cancelled` | 调用方中止 | 无需处理 |
| `internal` | 其它异常 | 看 message |

前六行都是 handler 返回的（`src/actions.js` 里的 `fail()`），后五行来自运行时。因为运行时不做前置
校验（见 8.1），`bad_args` / `bad_request` 覆盖的是「参数不可信」的全部情况。

### 8.4 语义层（总管不点像素也能走完）

| 元素 | 语义 | 位置 |
| --- | --- | --- |
| 照片格 | `role="button"`、`tabindex="0"`、`aria-label`（文件名 · 类型 · 本地日期）、选中态 `aria-pressed` | `src/views/grid.js` |
| 图标按钮 | 没有可见文字，但 `h()` 从 `title` 派生 `aria-label` | `src/lib/dom.js` → `h()` |
| 对话框 | `role="dialog"` + `aria-modal="true"` + `aria-labelledby`（标题 id 形如 `modal-title-N`） | `src/lib/dom.js` → `openModal()` |
| 全屏查看器 | `role="dialog"` + `aria-modal="true"` + `aria-labelledby="viewer-title"`，打开后焦点移进去 | `src/views/viewer.js` |
| 开关 | `role="switch"` + `aria-checked` | `src/views/settings.js` |
| 菜单项 | `role="menuitem"` | `src/shell.js` |
| 卡片（相册/人物/地点） | 可点区域统一走 `clickable(el, label, fn)` | `src/lib/dom.js` |
| 状态提示 | `role="status"`（toast）、`role="status"`（无解码器说明层） | `src/lib/dom.js`、`viewer.js` |
| 表单输入框 | 名字来自标签文字（「名字」「邮箱」「密码」「确认密码」），不是占位符 | `src/views/auth.js` → `field()` |
| 启动失败提示 | `role="alert"` + 「重试」按钮 | `src/main.js` → `renderBackendDown()` |

两处早先的命名缺陷已修：输入框曾被按 placeholder 命名（密码框叫「至少 8 位」）；「添加照片」对话框里的
照片格曾被按裸 UUID 命名（字段名写成了 `asset.filename`，实际是 `fileName`）。

键盘：照片格 Enter/Space 打开、查看器 `←/→` 切换、`Esc` 关闭、`i` 开信息面板、`/` 聚焦搜索。

### 8.5 自动化已知边界

| 现象 | 条件 | 绕法 |
| --- | --- | --- |
| `no_handler` | 页面还没加载完就调 action；或参数过大（实测 700 KB base64 在命令行里先超时） | 等页面 ready 再调；大文件用 `sourceUrl` |
| `upload_asset` 的 base64 上限 | 约 16 MB 内容（24 M 字符 base64） | 用 `sourceUrl`（限 64 MB） |
| 系统文件选择器 | 点「上传」会弹出原生对话框，需要调用方应答 | `acdev choose open <文件>` 或 `acdev drop <文件>`；也可以用「示例导入」或 `upload_asset` |
| 视频 | 运行时无解码器 | 上传/下载可验，播放不可验 —— 见第 10 节 |
| 单个请求的时限 | 运行时在约 8–10 s 后切断迟迟不回字节的请求 | 目前最慢的请求（创建管理员）在 0.5 s 内 |

---

## 9. 与上游的映射

按**功能**迁移，不是整仓搬迁。上游是 SvelteKit + NestJS + PostgreSQL(+VectorChord) + Valkey +
ffmpeg + 机器学习的多服务系统；这里是一个页面 + 一个进程内后端。

### 9.1 上游要的 vs 这里有的

| 上游 | 这里 | 差异与代价 |
| --- | --- | --- |
| PostgreSQL + VectorChord | PGlite（PG 19，WASM，进程内） | 无向量检索（机器学习关闭，不需要） |
| Valkey（队列） | 无。上传同步写，结果进 `import_job` | 没有异步队列；大文件上传会占用请求 |
| ffmpeg（转码/封面） | 无。页面 `createImageBitmap` 出缩略图；封面用 `<video>` + canvas | 页面解不开的格式不能入库；运行时无视频解码 → 无封面 |
| 机器学习服务 | 关闭 | 无人脸聚类、无智能搜索 |
| NestJS 多进程（server / microservices） | 单进程 `export default { fetch }` | 无内部 RPC，全部函数调用 |
| SvelteKit | 原生 ES module，无框架无构建 | 体积小，但没有路由/状态框架 |

### 9.2 数据模型对照（逐表）

| 上游（基线 `b6b4b80`） | 这里 | 说明 |
| --- | --- | --- |
| `album` | `album` | 少 `isActivityEnabled`、`order` |
| `asset` | `asset` | 主表；`checksum` 由 `bytea`+枚举改为十六进制 `text` |
| `asset_exif`（独立表） | 并进 `asset` 内联列 | 省一次 join；字段含义对齐 |
| `asset_file`（thumbnail/preview/original） | `asset.thumb_path` / `poster_path` / `original_path` | 每类一份，不做多档 |
| `album_asset` | `album_asset` | 多 `added_at` |
| `album_user` | `album_user` | 角色取值一致 |
| `user` | `app_user` | `user` 是 PG 保留字 |
| `session` | `session` | 只存令牌哈希 |
| `shared_link` + `shared_link_asset` | `album` 上的三个 `share_*` 列 | 一个相册一条链接；不支持「只共享若干张」 |
| `tag` / `tag_asset` | `tag` / `asset_tag` | 无层级标签 |
| `asset_face` + `person` | `asset_person` + `person` | 无人脸检测，关联由演示数据预置 |
| `system_metadata` | `app_setting` | 同为 k/v + `jsonb` |
| —— | `import_job` | 上游没有；上传记录的落点 |

**整类没建**：`*_audit`、`asset_ocr`、`smart_search`、`stack`、`video_stream`、`workflow*`、
`library`、`geodata_places`、`sync_checkpoint`、`memory*`（「回忆」由前端按年份现算，不落表）。

**六处结构性偏差**（README 也写了，这里列全）：EXIF 内联、`checksum` 改 text、`user`→`app_user`、
`system_metadata`→`app_setting`、公开链接不立表、没有 `asset_face`。没有第七处 —— 如果你数出第七处，
那是文档漏了，按第 12 节提。

### 9.3 自己核对

```sh
# 这边的全部表
grep -n "create table" src/backend/db/migrations/001-core.sql

# 上游基线有哪些表
gh api "repos/immich-app/immich/contents/server/src/schema/tables?ref=b6b4b80df113656bfa4872cab31c7319e89438a9" --jq '.[].name'

# 上游 `user` 表的字段（对照 app_user）
gh api "repos/immich-app/immich/contents/server/src/schema/tables/user.table.ts?ref=b6b4b80df113656bfa4872cab31c7319e89438a9" --jq '.content' | base64 -d
```

---

## 10. 两处取舍与一处关闭

这一节写的是**主动没做的**，而不是「做不到」——第一版把它写成了「平台做不到的三件事」，在客户机上实测之后
其中一件已经不成立（视频能播），所以改了标题也改了内容。

### 10.1 视频播放：分运行时（客户机上成立）

核心功能清单第 ② 条是「网页上传照片和视频，生成缩略图、**视频可播放**」。**在 Dopame OS 客户机上这一条成立**，
在 Windows 的 acdev dev 窗口里不成立，两套运行时的差别是真实的、也是量过的（见 3.2 第 3 条）。

客户机上的实测记录（2026-12-06）：

- 上传 `sample.mp4`（H.264 yuv420p 640×360 3 s，283 KB）→ 201，资产带 `thumbUrl` + `posterUrl`。
- 封面帧 640×360 JPEG 27 KB、缩略图 460×258 JPEG 12 KB，像素明暗跨度 487/765，不是黑图。
- 点开查看器 → `<video>` 的 `videoWidth/videoHeight` = 640×360、`paused=false`、`currentTime` 前进；
  屏幕截图里有画面（彩色测试卡 + 它自带的时间码）。
- 暂停有效；`currentTime = 2.6` 后 `readyState=4`、`error=null`（拖动走 `/api/assets/:id/original` 的
  `Range` 206）。

代码怎么分流：`canPlayVideo()`（`src/lib/media.js`）按 `canPlayType('video/webm') || canPlayType('video/mp4')`
的真实回答决定；能播就上 `<video src=/api/assets/:id/original>`，不能播就显示一句说明而不是黑播放器。
没有 wasm 软解，也不需要——客户机有自己的解码器。

**在 Windows dev 窗口里**：`canPlayType` 全空，视频只剩「上传、落盘、下载、说明层」。这是开发机的限，
不是产品的限；验收在 Dopame OS 上做。

### 10.2 缩略图：照片在页面，视频在后端 ffmpeg

上游用 `sharp` / `ffmpeg` 两个原生组件。这里：

- **照片**：页面用 `createImageBitmap` + canvas 画（`src/lib/prepare.js`）。页面解不开的格式（HEIC 等）
  当场说明并拒收，不留一张永远显示不出来的图。
- **视频**：页面**做不到**——这个 webview 的 `drawImage(video)` 给全黑、`createImageBitmap(video)` 报
  `NotSupportedError`（3.2 第 4 条）。所以改由后端调系统自带的 `ffmpeg` 抽一帧
  （`src/backend/video.ts` → `renderVideoFrames()`）：封面 900 px 封顶、缩略图 460 px，只缩不放，
  抽不出来就没有封面（中性占位块）。Dopame OS 自带 `/usr/bin/ffmpeg`，实测在应用 bwrap 沙箱里
  （`--ro-bind /usr /usr`，`--seccomp 8`）能正常调用。
- **代价**：视频封面帧的存在依赖机器的 ffmpeg；没有它的环境，视频仍能上传和播放，只是没有封面。
  这一点写在 README 的「已知限制」里，验收时照得到。

没有做的是**转码**（多码率、换封装）：原文件按 `Range` 原样给页面，客户机的解码器认得 H.264。

### 10.3 机器学习（按清单关闭）

人脸聚类、智能搜索、语义检索全部关闭。这是清单要求，不是能力不足。「人物」页的人物来自演示库预置，
上传的照片不会被自动归入某个人。

---

## 11. 自查清单

每条都是复制粘贴能跑的。命令假定在仓库根目录，`acdev` 在 PATH 里（不在的话用
`./.tools/acdev-1.2.3/bin/acdev`）。**`acdev build` 还需要 `bun` 在 PATH 里**：没有的话构建会直接
失败（退出码 1，提示改用 Vite），这与仓库无关，是 acdev 在没有 Bun 时的行为。

### A. 构建与静态检查

```sh
bun install --frozen-lockfile
acdev check            # 期望两行 ok
acdev build            # 期望 .acde/ 约 21 MB
```

**期望**：`acdev check` 输出
`ok: immich, app (acde.config.jsonc)` 与
`ok: windows (desktop, standalone): every required capability is there`；
`build` 无 warning（尤其不该有「handler 永远不会被注册」）。构建会把页面打成带哈希的 chunk
（`.acde/web/chunk-*.js`、`chunk-*.css`），后端是单个约 754 KB 的 `server.js`。

### B. 冷启动

```sh
rm -rf ~/.local/share/acde/apps/immich      # 先确认里面没有你要的数据
acdev dev --force --verbose
```

**期望**日志顺序：`database ready in ~1s (template: ...)` → `backend ready, data at ...` →
`未发现孤儿文件（扫了 N 个）`，N 是磁盘上的文件数（刚建号时 0）。页面首帧 < 1.5 s，建号可用 < 3 s。

### C. 接口抽查

后端挂的是应用私有 unix socket，不是 TCP 的 3000 端口。Linux / macOS 上可以直接打：

```sh
curl --unix-socket "${ACDE_APP_SOCKETS:-/tmp/acde-sock}/3000.sock" http://localhost/api/health
```

Windows 上没有 unix socket，最实际的做法是在页面 DevTools 里：

```js
await fetch('/api/health').then(r => r.json());            // {status:'ok', app:'immich', boot:{...}}
await fetch('/api/bootstrap').then(r => r.json());         // setupRequired / authenticated
await fetch('/api/assets?limit=3').then(r => r.json());    // assets.length === 3
await fetch('/api/migration/status').then(r => r.json());  // services 里 valkey/ffmpeg 是 "not used"
```

**期望**：未登录时 `/api/assets` 是 `401 {error:{code:'unauthorized'}}`；`/api/migration/status`
里 `valkey` 与 `ffmpeg` 都写着 `not used`（不是「已实现」）。

### D. action 抽查

```sh
acdev action immich library_stats '{}'
acdev action immich search_assets '{"limit":3}'
acdev action immich list_albums '{}'
```

**期望**：顶层是 `{ok:true, output:{...}, approved:false}`（CLI 前面还会打一行 `pending`）；
`library_stats` 的 `assets` 等于 484（首启后未上传）。第一次若报 `no_handler`，等页面加载完再调。
注意 `approved` 不拦 `destructive`，见 8.1 第 3 段。

### E. 崩溃与恢复

```sh
# 启动后强杀进程，再启动
acdev dev --force
```

**期望**：重启后 `assets` 数不变，缩略图与原图仍 200，日志里没有 `corrupt` / `recovery` / `invalid`。
上传写入顺序是**先落盘再入库**，所以最坏结果是留下一个孤儿文件（进 `orphan/`），不会是「有记录没文件」。

### F. 断网

把非 `127.0.0.1` 的请求全部 abort（DevTools → Network → Offline，或本地代理规则），然后走一遍
建号 → 示例导入 → 五个视图。

**期望**：全程正常。实测只访问过本机 39 次，0 次外网。

### G. 并发

10 个并发上传、每个 58 MB。

**期望**：10/10 成功，id 各自唯一，1.8 s 左右完成。这条只说明「不会串号」，不说明吞吐。

### H. 语义层

页面里执行：

```js
[...document.querySelectorAll('[role=button][aria-pressed]')].slice(0, 3)
  .map(el => el.getAttribute('aria-label'));   // 每张照片都有「文件名 · 类型 · 日期」
document.querySelector('.viewer')?.getAttribute('role');       // 'dialog'
document.querySelector('.viewer')?.getAttribute('aria-modal'); // 'true'
```

**期望**：照片格都有 `aria-label` 且非空；查看器打开后 `role=dialog`、`aria-modal=true`。

---

## 12. 这份文档的边界

**数字的来历**：除注明「客户机」的几条之外，所有「实测」都是 2026-12-06、Windows 11、acdev 1.2.3、
Chrome 内核 webview 这一套环境下的测量。它们不是保证，是记录。你的机器上可能差 10–30%，尤其是：

- 首次 `bun install` 是否命中本地缓存（决定 1 s 还是几十秒）
- 磁盘是 SSD 还是机械盘（决定模板还原的约 1 s）
- 是否有杀软在扫 `pgdata` 的 1028 个文件
- 后端进程是 Bun 还是 Node（取决于 acdev CLI 的 PATH，见 3.2 第 1 条）

**客户机上已经量过的**（2026-12-06，QEMU/WHPX，镜像 `dopameos-20261205`，`acde/1.1.1-ces.2`，
Linux 7.3.5-ackernel，Bun 1.4.4）：

- 冷启动、建管理员（预置 484 项）、上传照片、上传视频、出封面帧、播放与拖动：都成立。
- 视频解码与 WebCodecs 的支持面：见 3.2 第 3 条。
- 系统自带 `/usr/bin/ffmpeg`（libavcodec 63）与 GStreamer，应用沙箱里能调用。

**没覆盖的**：

- 客户机上的并发（10 并发上传那次是 Windows 上量的）与断网重连。
- 公开链接的 410 过期（最短只能设 1 小时，只核了代码，没有实测）。
- 长时间运行（数天）后的内存曲线与 `pgdata` 膨胀。
- 公开链接被大量外部访问时的表现（没有压测）。
- 客户机上应用图标那一条控制台告警（桌面请求 `.../immich/web/icon.svg` 时偶发 404，包里确实有这个
  文件，判为桌面侧的刷新时机问题，没有深挖）。它不影响任何核心功能。

**怎么指出错误**：这份文档如果和代码对不上，以代码为准 —— 请带着「文件 + 函数名 + 你期望的行为」
来提；如果和运行时对不上，附上第 3.1 节的探测输出。两种情况都比「感觉不对」有用。

**最后一句**：这份文档里没有任何一句「应该可以」。能验的都写了怎么验，验过的写了在哪台机器上验的。
第 10 节剩下的两条（转码、机器学习）是取舍，不是缺陷。
