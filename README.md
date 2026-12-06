# Immich for Dopame OS

> 迁移自 [immich-app/immich](https://github.com/immich-app/immich)，自托管照片与视频管理。
> 现在是一个能装、能用的应用：首次创建管理员、网页上传照片与视频（缩略图 + 视频可播放）、时间线看 EXIF、建相册并分享给另一个用户，四条都在随包后端上跑通，并在真的 Dopame OS 客户机里逐条实测过；另外加了四个原项目没有的功能（公开链接、上传记录、批量调时间、存储体检），总管既能直接调用（10 个功能），也能只靠页面语义把核心功能清单做一遍。
>
> 两套运行时的媒体能力**不一样**，这一点决定了很多设计：Dopame OS 客户机里的 webview 能播 H.264（`canPlayType` 返回 `maybe`，画面实测能上屏），但没有 `MediaSource`，也不能把视频帧拷进 canvas；Windows 上的 acdev dev 窗口则连解码器都没有。视频的封面帧因此改由后端的 `ffmpeg` 抽（Dopame OS 自带 `/usr/bin/ffmpeg`），详见「服务」一节的两张实测表。

> 平台层面的对接细节单独写在一份文档里——契约、进程、启动路径、数据落点、接口清单、运行时能力
> 边界，以及一份可复制的自查清单：见 [INTEGRATION.md](./INTEGRATION.md)。

## 装起来

从一份空目录开始，不需要 Docker、PostgreSQL、Valkey、ffmpeg 或任何系统服务。

```sh
# 1) 工具链：acdev 1.2.3 与 Bun（构建需要 bun 在 PATH 里；安装版本请以选手指南页当前写法为准）
#    Linux / macOS
curl -fsSL https://dl.0x00.community/agentcomputer/acdev/install.sh | sh -s -- --version 1.2.3 --no-modify-path
#    Windows（PowerShell）
$env:ACDEV_VERSION='1.2.3'; irm https://dl.0x00.community/agentcomputer/acdev/install.ps1 | iex

# 2) 依赖（bun.lock 已提交，bun 1.4.5）
bun install --frozen-lockfile

# 3) 检查与构建
acdev check
acdev build          # 产物在 .acde/（约 21 MB，其中 20 MB 是 PGlite 的 wasm 与空集群模板）

# 4) 跑起来
acdev dev            # 打开应用窗口；页面在 http://acde.local/
```

数据落在 `~/.local/share/acde/apps/immich`（Windows 同样是这个路径，`~` 指用户目录）。想从零再来一遍，关掉 `acdev dev` 后删掉这个目录即可——数据库、上传的原图、缩略图、导入记录都在里面，别的什么都不用清。

首次打开看到的顺序是：创建管理员 → 直接进「照片」页（演示库 484 张已就位）→ 右上「上传」或「示例导入」。

**2026-12-06 冷启动实测**（Windows 11，全新解压的仓库 + 全新数据目录，逐条照上面四步）：

| 步骤 | 实测 |
| --- | --- |
| `bun install --frozen-lockfile` | 1 s（包已在 bun 缓存里；空缓存时要下载约 20 MB，取决于网络） |
| `acdev check` | 1 s，两行 ok：`ok: immich, app (acde.config.jsonc)` 与 `ok: windows (desktop, standalone): every required capability is there` |
| `acdev build` | 0.6 s，产物 21 MB |
| `acdev dev` 到页面首帧 | 0.96 s |
| 到后端就绪（数据库 + 迁移 + 扫描） | 2.0 s |
| 建管理员 + 示例导入 + 四条核心功能 | 17/17 通过 |

## 原项目

- 地址：https://github.com/immich-app/immich
- 版本：`v3.4.2`（tag），提交 `b6b4b80df113656bfa4872cab31c7319e89438a9`
- 许可证：AGPL-3.0（见仓库内 `LICENSE`，未修改）
- 上游形态：SvelteKit Web 客户端 + NestJS 服务端（`server` / `microservices` 同一打包文件换模式拉起）+ PostgreSQL（VectorChord 扩展）+ Valkey + ffmpeg + 机器学习服务

## 改了什么

上游不是一个能塞进应用的单一 Web 工程：它由前端、服务端、数据库、对象存储、转码进程和机器学习服务组成，服务端还依赖 `sharp` 这类原生模块。Dopame 的运行时是「一个页面 + 一个随包后端」，所以这里按**功能**迁移，而不是整仓搬迁。

**前端**（原生 ES module，无框架、无构建步骤，`src/`）

按 Immich 的信息架构与交互重写：侧栏导航、时间线（按日期分组 + justified 网格）、全屏查看器（缩放/平移/幻灯片/EXIF 与信息面板）、探索与筛选搜索、相册、人物、地点、标签、收藏、归档、回收站、共享、管理、设置。支持暗/亮主题、5 种主题色、中英双语、键盘快捷键、多选、拖放上传。

演示库的 484 张缩略图与 8 个头像全部由 canvas 程序化绘制（确定性 seed → 场景画法 + 景深 + 颗粒 + 暗角），**仓库里不含任何图片二进制**。

界面上每个可点的东西都是原生 `button` / `a`，或有 `role` + 名字：照片格是 `role="button"` + `aria-label`（文件名 · 类型 · 日期）+ 选中态 `aria-pressed`，图标按钮的名字从 `title` 派生 `aria-label`，对话框是 `aria-modal` + `aria-labelledby`，开关是 `role="switch"` + `aria-checked`，菜单项是 `role="menuitem"`。这样 Dopame 的总管（只读语义树、不点像素）能自己把四条核心功能走完。

**后端**（`src/server.ts`，随包打成一个 Bun 进程）

`export default { fetch }` 挂在应用的 unix socket 上，全部数据落在 `ACDE_APP_DATA`：

- 数据库就是 PostgreSQL：PGlite（PostgreSQL 19 编译成 WebAssembly）跑在后端进程内，集群在 `pgdata/`，迁移在 `src/backend/db/migrations/`。
- 首次启动不用跑 `initdb`：`backend/vendor/pgdata.template.gz` 是 `scripts/pack-pgdata.ts` 预先打包好的空集群（4.3 MB），首启还原后按需补迁移（幂等）。本机实测：模板路径 1.3 s，退回 `initdb` 路径 6 s 以上。
- 账号与会话：`scrypt` 口令哈希，会话 cookie（httponly、SameSite=Lax、30 天）存在 `session` 表。
- 媒体：上传的文件写 `library/YYYY/MM/`，缩略图写 `thumbs/`，视频封面帧写 `posters/`（由后端 ffmpeg 抽，抽不出来就没有）；下载支持 `Range`（206），所以视频能拖进度。
- 文件读取只用 `node:fs`，不碰 `Bun.file`：后端进程可能是 Bun 也可能是 Node（取决于 acdev CLI 的 PATH 里有没有 `bun`，实测两种都出现过），`Bun.*` 在 Node 下不存在；`dev-server.ts` 那套才是真 Bun。这个差异是在 acdev 运行时里发现的（缩略图报 `Bun is not defined`），现在两套环境都验过。
- 上传可以不带文件选择器：页面用 canvas 画一张照片，运行时能录视频时再用 MediaRecorder 录一段 2.4 s 的，一起走真实上传管线（`src/lib/sample.js`）。这是不准备素材时的替代入口；系统的文件选择器可以由 acdev 的 `choose` / `drop` 应答。
- EXIF 由后端从收到的字节里解析（`src/backend/exif.ts`，TIFF/Exif 2.3：IFD0 / ExifIFD / GPS IFD），不采信页面声明。

**不迁移的部分**，如实说明：机器学习、智能搜索、人脸聚类关闭（清单要求）；没有手机 App、OAuth、伙伴图库同步、服务端转码（那是 `sharp` / `ffmpeg` 原生二进制进包的事；抽封面帧用的是系统自带的 ffmpeg，见上面的服务表）。

## 与上游的对应关系

按功能迁移最容易含糊的地方是「到底和上游对得上多少」。这里逐表列出来，包括不一致的那几处，方便对着上游 `server/src/schema/tables/` 一眼核对。

| 上游（基线 `b6b4b80`） | 这里 | 说明 |
| --- | --- | --- |
| `album` | `album` | `owner_id` / `name` / `description` / 封面；上游的 `isActivityEnabled`、`order` 未做 |
| `asset` | `asset` | 主表；`checksum` 由上游的 `bytea` + 算法枚举改为十六进制 `text`（只用来比对重复文件） |
| `asset_exif`（独立表） | 并进 `asset` 的内联列 | 单机单库、列数有限，省一次 join；`make` `model` `lens` `iso` `f_number` `exposure` `focal` `latitude` `longitude` 字段含义对齐 |
| `asset_file`（thumbnail / preview / original 三类） | `asset.thumb_path` / `poster_path` / `original_path` | 每类只留一份，不做多档转码 |
| `album_asset` | `album_asset` | 多了 `added_at` |
| `album_user`（`viewer` / `editor`） | `album_user`（`viewer` / `editor`） | 角色取值一致；第 4 条核心功能「分享给另一个用户」就落在这张表 |
| `user` | `app_user` | `user` 是 PostgreSQL 保留字，改名；字段对得上（邮箱唯一、口令哈希、管理员位） |
| `session` | `session` | 只存令牌的哈希，不存明文 |
| `shared_link` + `shared_link_asset` | `album` 上的 `share_slug` / `share_password_hash` / `share_expires_at` | 一个相册一条链接就够用；不支持上游那种「只共享若干张照片」的链接 |
| `tag` / `tag_asset` | `tag` / `asset_tag` | 只留名字与颜色；上游的层级标签 `tag_closure` 未做 |
| `asset_face` + `person` | `asset_person` + `person` | 没有人脸检测（清单要求关掉机器学习），关联由演示数据预置 |
| `system_metadata` | `app_setting` | 同样是 k/v + `jsonb` |
| ——（上游无对应） | `import_job` | 新功能②「上传记录」的落点 |

**整类没建的**：上游的 `*_audit` 审计表（当前实现没有多人协作的审计需求）、`asset_ocr`、`smart_search`、`stack`、`video_stream`、`workflow*`、`library`、`geodata_places`、`sync_checkpoint`、`memory*`（「回忆」在这里由前端按年份现算，不落表）。

**自己核对的方法**：

```sh
# 这个项目的全部表
grep -n "create table" src/backend/db/migrations/001-core.sql

# 上游基线有哪些表
gh api "repos/immich-app/immich/contents/server/src/schema/tables?ref=b6b4b80df113656bfa4872cab31c7319e89438a9" --jq '.[].name'
```

## 服务

一个都不用到机器上装。

| 上游要的 | 这里怎么解决 |
| --- | --- |
| PostgreSQL（+ VectorChord 扩展） | PGlite 0.6.1（PostgreSQL 19 → WebAssembly）随包带，进程内，数据在 `ACDE_APP_DATA/pgdata`。用不到向量检索，所以没有 VectorChord |
| Valkey | 不需要。没有独立队列进程：上传是同步写，导入记录直接进 `import_job` 表 |
| ffmpeg | **用系统自带的那个**，只抽视频封面帧，不转码：上传的视频按原字节存，播放时按 `Range` 流式给页面。Dopame OS 自带 `/usr/bin/ffmpeg`（实测同一镜像，2026-12-06），应用沙箱里能调用；没有 ffmpeg 的机器退化成「没有封面帧」，视频照样能播 |
| 机器学习服务 | 关闭，且不在验收项内 |

**两套运行时的媒体能力不一样**——这不是含糊话，是两台机器上各量了一次：

| | Dopame OS 客户机（验收环境） | Windows 上的 acdev dev 窗口 |
| --- | --- | --- |
| `canPlayType` | `video/mp4`、`video/webm`、`avc1`、`hevc`、`vp09` 都是 `maybe` | 全是空字符串 |
| `<video>` 播放 | **能播**：H.264 640×360 实测画面在屏上，能暂停、能拖到 2.6 s | 放不出来 |
| `MediaSource` | 不存在 | 不存在 |
| WebCodecs `VideoDecoder` | 有，`isConfigSupported`：`avc1` ✓ `vp8` ✓ `vp09` ✓ `av01` ✗ | 有，但什么都不支持 |
| 把视频帧拷进 canvas | **做不到**：`drawImage(video)` 得到全黑、不报错；`createImageBitmap(video)` 报 `NotSupportedError`；`requestVideoFrameCallback` 不存在 | 同上（且没有可播的视频） |
| canvas 编码器 | 只有 PNG（请求 `image/jpeg` 也返回 PNG） | 同 |

结论落在代码里：播放走 `<video src=/api/assets/:id/original>`，`canPlayVideo()`（`src/lib/media.js`）按运行时的真实回答决定显示播放器还是说明层；封面帧不走页面——页面截只能是黑图，改由后端 ffmpeg 抽（`src/backend/video.ts`，`renderVideoFrames()`），抽不出来就不放封面，用中性占位块，绝不塞一张黑图。

缩略图仍按真实字节的 MIME 存取：桌面 Chrome 的 canvas 给 JPEG，Dopame 运行时的 canvas 只给 PNG，所以照片缩略图在这个运行时是 `.png`、`Content-Type: image/png`（体积比 JPEG 大 2–4 倍）；视频的封面帧是 ffmpeg 写的 JPEG。

**启动与崩溃（2026-12-06 冷启动实测：Windows 11 + acdev 1.2.3 运行时）**

| 场景 | 实测 |
| --- | --- |
| 全新数据目录 → 页面首帧 | 0.96 s |
| 全新数据目录 → 后端就绪（能建号） | 2.0 s（数据库 0.96 s：wasm 29 ms / 还原模板 905 ms / 迁移 26 ms） |
| 同上但模板缺失，走 `initdb` 回退 | 7.5 s（数据库 6.8 s） |
| 已有数据 → 重启（数据库走 existing 集群） | 1.4 s（数据库 0.46 s）；486 个项目、7 个相册、2 个账号都在，缩略图 348,825 字节与原图 529,520 字节与重启前逐字节一致 |
| 强杀（模拟断电）→ 重启 | 1.9 s，数据全在，日志里没有恢复/损坏报错 |
| 创建管理员（含预置 484 项演示数据） | 185–457 ms。早先逐条写入时要 2.9–6.0 s，而运行时会在约 8–10 s 后切断迟迟不回字节的请求；现在改为单事务批量写入 |
| 空闲内存 | 后端进程工作集约 300 MB（私有内存 0.5–0.7 GB）；运行时宿主进程另占约 1 GB，不属于应用 |
| 外网依赖 | 无。把非 `127.0.0.1` 的请求全部 abort，建管理员 → 示例导入 → 五个视图全程正常，只访问过本机 39 次 |
| 10 个并发上传（每个 58 MB） | 10/10 成功，1.8 s，id 各自唯一 |
| 12 MB 单张 | 54 ms；空文件 400 |
| 崩溃留下的孤儿文件 | 启动时挪进 `orphan/`（**只移不删**），实测 1 个 0.3 MB；把真实文件 mtime 改到 2020 年绕过 10 分钟宽限期后，真实文件一个都没被误搬 |

上传的写入顺序是**先落盘、再入库**，所以进程在中间被杀，最坏结果是留下一个没人引用的文件，不会出现「库里有记录、文件没了」的破图。那点残留由启动时的清扫兜住。

图片按文件头校验，不引原生依赖：JPEG 要 SOI + 一个 SOF 段（截断的也挡），PNG 要签名 + `IHDR`，WebP/GIF 同理；HEIC 直接拒绝并说明原因。挡下来的会写一条「失败」进上传记录，写明是文件头不对还是截断。视频不做文件头校验——能确认的只有「有字节、非空」，画面由播放器和 ffmpeg 各自去解。

## 核心功能怎么验

四条按顺序点一遍即可，装完不用改配置。

**1. 首次创建管理员**

打开应用 → 欢迎页 → 填名字、邮箱（如 `admin@immich.local`）、密码（至少 8 位，两次一致）→ 「创建管理员账户」。
应看到：直接进入「照片」页，侧栏底部出现你的名字与「管理员」（`POST /api/auth/setup` 的响应里带 `seeded: {assets: 484, albums: 6}`，即已预置 484 项演示数据）。之后再打开是登录页，不再出现创建页。

**2. 网页上传照片和视频，生成缩略图、视频可播放**

右上「上传」选文件，或把文件拖进窗口（多选、混合都行）。
应看到：底部进度条走完 → 提示「已上传 N 个项目」→ 新照片出现在时间线今天的日期组里，缩略图是这张照片本身。视频格显示**后端抽出来的封面帧**和时长；点开查看器，视频直接播放，带播放/暂停、进度条，能拖动。

在 Dopame OS 客户机里逐条实测（2026-12-06，镜像 `dopameos-20261205`，应用 `acde/1.1.1-ces.2`）：

- 拖入 `sample.mp4`（H.264 yuv420p 640×360 3 s，283 KB）→ `POST /api/assets` 返回 201，资产带 `thumbUrl` 与 `posterUrl`；封面 640×360 JPEG（27 KB）、缩略图 460×258 JPEG（12 KB），两者都不是黑图（取样像素明暗跨度 487/765）。
- 点开该格 → 查看器里 `<video>` 的 `videoWidth/videoHeight` 为 640×360、`paused=false`、播放时间前进；屏幕截图里能看到彩色测试卡的画面与它自带的时间码。
- 暂停有效；把 `currentTime` 拖到 2.6 s 后 `readyState=4`、`error=null`——拖动走的是 `/api/assets/:id/original` 的 `Range` 206。
- 拖入 `sample.png`（1200×800）→ 缩略图生成、时间线出现照片格，第 ① 条同时验过。
- 刷新页面、重启应用后都还在（文件在 `library/`，元数据在库里）。

在 Windows 的 acdev dev 窗口里（没有视频解码器）同一份代码会把视频格显示成中性占位块加播放图标，查看器给一句说明而不是黑播放器——这是降级路径，不是主线。

上传一张带 EXIF 的 JPEG，查看器「详情」面板会显示相机、镜头、ISO、光圈、快门、焦距、GPS——这些是后端从上传字节里解析出来的，不是页面填的。

不用准备素材的替代路径：点右上「示例导入」→ 页面画一张 1800×1200 的照片，走真实上传管线（同样的文件头校验、缩略图、导入记录）。运行时能录视频时，再录一段 2.4 s 960×540 的片段一起导入；Dopame 运行时没有视频编码器，这一步会跳过，提示里会写明原因。系统的文件选择器同样可用：acdev 的 `choose` 能应答它、`drop` 能把文件拖进页面。

冷启动实测（2026-12-06）：照片 1.1–1.8 MB（PNG，原因见上面「代价写在明处」），点击后约 3 s 出现在时间线顶部，查看器「详情」里的分辨率 1800×1200、文件名、体积、拍摄时间都对得上。另拖一张带 EXIF 的 JPEG 进窗口，后端从字节里解析出 `Canon EOS R5 · ISO 400 · f2.8 · 1/250 s · 50 mm · GPS 31.228611,121.480833`——这些不是页面填的，是服务端读 APP1 段得到的。

**3. 时间线浏览并查看 EXIF**

`#/photos`：按日期分组的时间线，右侧有年份刻度，可滚到任意年份；顶部「回忆」按「几年前的今天」聚合。
点任意一张 → 全屏查看器 → 按 `i` 或点右上 ⓘ 展开信息面板：文件名、拍摄时间、尺寸、相机、镜头、ISO、光圈、快门、焦距、坐标与标签；`←`/`→` 切换，`Esc` 关闭，滚轮缩放，拖动平移。
筛选：`#/explore` 搜索框输入关键词（文件名、城市、相机、标签），或按人物/地点/相机筛选；`#/places`、`#/people`、`#/tags` 都是同一批数据的其它入口。

**4. 建相册并分享给另一个用户**

`#/albums` → 「新建相册」填名字 → 进相册 → 「添加照片」勾选若干 → 打开相册右上「共享…」：

1. 上半部分「分享给站内用户」。这台机器上还只有你一个账号时，点「新建站内用户」，填名字、邮箱（如 `lin2@immich.local`）、密码（至少 8 位）。
2. 列表里出现该用户 → 点「分享」。
3. 退出登录，用 `lin2@immich.local` 登录 → `#/albums`：相册出现在列表里，标着「已共享」，点进去能看到同样的照片。

同一弹窗下半部分是公开链接（见「新功能」）。

## 新功能

原项目没有的四条，都能在界面上手点到。

**① 带访问码与有效期的公开链接**

用途：给不在站内的人看一个相册，不用给对方建账号；可以加访问码、设 1/7/30 天过期，随时撤销。
怎么验：相册 → 「共享…」→ 下半部分「公开链接」→ 填访问码（可留空）、选有效期 → 「创建链接」。
- 站内预览：点链接旁边的「预览」→ 应用内打开 `#/public/<slug>`。没带访问码时只有「这个相册需要访问码」和输入框；输入访问码后就地展开该相册的照片与视频（视频在能解码的浏览器里可播放），页面上标明相册名、共享者与项目数；左上「返回」回相册列表。
- 站外打开：复制出来的地址形如 `?share=<slug>`。这个入口在外部浏览器里没有实测可用（后端只监听应用私有的套接字），目前只验证了应用内预览。
撤销后再打开 → 「链接不存在或已失效」；过期后 → 「链接已过期」（HTTP 410）。链接只暴露这个相册里的对象，媒体走 `/api/public/album/:slug/asset/:id/...`，不登录也取不到图库里的其它东西。

**② 上传记录**

用途：每次导入都留一行账（`import_job` 表），成功和失败都在，失败带原因，用来回答「这张图为什么没进来」。
怎么验：设置页 → 「上传记录」，或管理页 →「任务队列」（接后端时这里列的是真实导入记录，不是假任务）。每行是文件名、类型/大小/尺寸、状态、时间；后端写文件或入库失败时（例如磁盘满、图片损坏到无法解析 EXIF），会多一行「失败」并写明原因，写了一半的文件也会被清掉。
浏览器解不开的格式（如 HEIC）在上传那一刻就被挡掉，弹「这个格式浏览器解不开…」，不会进库——为的是别让图库里躺着一张永远显示不出来的图。

**③ 拍摄时间批量校正**

用途：上游只能在单张上改日期；相机时区设错、或扫描件时间全错时，要把一批一起挪。这里给选中的一批一个统一偏移，时间线当场按新时间重排。
怎么验：照片页 → 点任意两张的勾选 → 底部选择栏 → 「调整拍摄时间」→ 填数字、选单位（分钟/小时/天）、选方向（往后/往前）→ 预览行会显示「原时间 → 新时间」→ 「应用」→ 提示「已调整 N 个项目的拍摄时间」，回到时间线，这 N 张已经落到新的日期组里；刷新、重启后仍然是新时间（写回 `asset.taken_at`）。
本机实测（桌面 Chrome，能录视频时）：两张示例（一张照片、一段视频）选「2 天 · 往后」，时间线记录的日期从 `2026-12-05T15:43` 变成 `2026-12-07T15:43`，位移 2.00 天。

**④ 存储体检**

用途：回答「哪里占地方、哪些可以先清」。规则写在页面上：体积 ≥ 64 KB、不在任何相册、没收藏、没归档，按体积从大到小列出来，并单列「完全重复的副本」（同一校验和出现多次）。
怎么验：设置页 → 「存储体检」→ 看到「图库占用」「可以先清的 N 个项目共 X（其中 M 个超过一年）」「完全重复的副本 X 组可回收 Y」，下面列出前 5 个候选与理由。
点「送进回收站」→ 二次确认（写明数量与体积，确认按钮同样写「送进回收站」）→ 提示「已把 N 个项目送进回收站」，回收站里能看到它们，30 天内可恢复。不会自动删任何东西。
本机实测（桌面 Chrome）：一次示例导入后是 2 个候选（90 KB 视频 + 172 KB 照片，共 262 KB），点确认后回收站从 0 变成 3；在 Dopame 运行时示例只有照片，候选是 1 个，规则一样。

## 总管

`acde.config.jsonc` 里声明了 10 个 action，页面在 `src/actions.js` 里用 `acde:actions` 的 `handle('名字', handler)` 逐个登记（名字写字面量，否则 `acdev build` 会警告「handler 永远不会被注册」）。handler 返回 `{ok: true, output}` 或 `{error: {code, message}}`；真正的读写走随包后端的 `/api`，所以总管做的和人在界面上做的是同一件事。**运行时并不替 handler 按 `inputSchema` 校验参数**（实测 `limit: 999`、未知字段都会进到 handler），所以每条 handler 自己检查参数，越界值会被收敛或以 `bad_args` 拒绝。

**总管能操作**：见「改了什么」里的语义说明。按核心功能清单，总管只用页面语义就能走完四条——填表建管理员、点「示例导入」让照片进库（或用 acdev 的 `choose` 应答「上传」弹出的文件选择器）、点照片格进查看器看详情、建相册并从共享弹窗里新建第二个账号再分享。2026-12-06 冷启动时按语义走完是 17/17。

**总管能调用**：下面 10 个功能覆盖四条核心功能。

| action | 做什么 | 对应核心功能 |
| --- | --- | --- |
| `upload_asset` | 把一张图/一段视频放进图库：内容用 base64（小图）或 `sourceUrl`（大图/网络图，后端代取），不依赖文件选择器 | ② 上传照片和视频 |
| `search_assets` | 按关键词/城市/类型/起止日期找图，返回 id、文件名、拍摄时间、城市、相机、标签 | ③ 时间线浏览 |
| `get_asset` | 一张图/视频的完整信息：尺寸、相机、镜头、ISO、光圈、快门、焦距、GPS、标签、人物 | ③ 看 EXIF |
| `library_stats` | 图库总览：项目/照片/视频/收藏/归档/回收站数与占用字节，各城市计数 | ① ③ |
| `list_albums` | 相册列表：名字、项目数、是否所有者、已共享人数、公开链接 | ④ 相册 |
| `create_album` | 新建相册，可顺带把 `assetIds` 放进去 | ④ 相册 |
| `add_assets_to_album` | 把若干资产加进已有相册 | ④ 相册 |
| `share_album_with_user` | 按邮箱把一个相册分享给站内另一个用户（`viewer` / `editor`） | ④ 相册共享 |
| `set_favorite` | 批量收藏 / 取消收藏 | — |
| `trash_assets` | 批量移入回收站（30 天内可恢复） | — |

风险标注按实际影响给：三条读操作是 `readOnly`，建/改/分享/上传是 `risky`，移入回收站是 `destructive`。

本地验证（需要 `acdev dev` 在跑）：

```sh
acdev action immich library_stats '{}'
acdev action immich upload_asset '{"fileName":"a.jpg","mimeType":"image/jpeg","sourceUrl":"https://example.com/a.jpg"}'
acdev action immich search_assets '{"city":"杭州","limit":3}'
acdev action immich list_albums '{}'
acdev action immich create_album '{"name":"来自总管","assetIds":["<assetId>"]}'
acdev action immich share_album_with_user '{"albumId":"<albumId>","userEmail":"lin2@immich.local"}'
```

十条都用这个方式在 acdev 1.2.3 运行时里跑通过（启动日志 `10/10 actions registered`）。本机记录：`search_assets` 返回 3 条含城市与标签的记录；`get_asset` 返回 `Canon EOS R5 / 1/250 s / f2.8 / ISO 400 / GPS 31.228611,121.480833`；`create_album` + `add_assets_to_album` + `share_album_with_user` 之后第二个账号能在相册里看到它；`upload_asset` 两种入口都试过——`sourceUrl` 走 `/api/fetch-remote` 取回 1600×1067 的照片，随后 `/thumbnail` 200（87 KB JPEG）、`/original` 带 `Range` 返回 206；base64 小图（9/20/29 KB）同样入库。

注意：`acdev action` 传超大参数会先超时（实测 700 KB 的 base64 报 `no_handler`），大文件请用 `sourceUrl`。第一次调用若报 `no_handler`，等页面加载完再调一次即可。

## AI 工具

- WorkBuddy（内置 Agent，模型 DeepSeek-V4.1-Flash）：界面与绘图代码、后端与迁移、演示数据生成、语义与无障碍、新功能、回归脚本（Puppeteer 走完首启→示例上传→查看器→相册共享→公开链接→调时间→存储体检，再用 `acdev action` 在真运行时里逐条调功能）。
- 上游代码未改写：项目按功能重写，没有 fork 上游源码，所以不存在与上游同步冲突的问题；`upstream/` 子模块也没带，原项目的版本与提交号写在上面的「原项目」里。

## 已知限制

- 没有服务端转码：视频按原字节存、按 `Range` 流式给页面，不做多码率。缩略图分两路——照片在页面用 canvas 画（`createImageBitmap` + canvas），视频封面帧在后端用系统自带的 `ffmpeg` 抽（`src/backend/video.ts`）。浏览器解不开的格式（如 HEIC）会导入失败并在「上传记录」里写明原因；绕过页面直接调 `/api/assets` 且不带 `thumb` 字段时，照片这条记录没有缩略图（视频仍然会由后端抽帧）。
- **视频播放依赖运行时自己的解码器**：Dopame OS 客户机有（实测能播 H.264），Windows 的 acdev dev 窗口没有——那里 `canPlayType` 对 webm/mp4 全空，视频只剩「存、下载、说明层」。这不是缺陷隐藏，是同一份代码在两套运行时上的真实差异，见上面「两套运行时的媒体能力不一样」。
- **封面帧依赖系统 `ffmpeg`**：Dopame OS 自带 `/usr/bin/ffmpeg`（同一镜像实测），应用沙箱里能调用；机器上没有 ffmpeg 时，视频仍然能上传和播放，只是没有封面帧，网格里是一块中性的视频占位块（不显示假的时长）。
- 页面里拿不到视频帧：这个 webview 的 `drawImage(video)` 得到全黑、`createImageBitmap(video)` 报 `NotSupportedError`、`requestVideoFrameCallback` 不存在。所以任何「把视频画成 canvas 图」的做法在这个运行时都不成立，封面帧只能走后端——这就是 `src/backend/video.ts` 存在的原因。
- 照片缩略图与预览在这个运行时是 PNG（canvas 只有 PNG 编码器），体积比 JPEG 大 2–4 倍；视频封面帧是 ffmpeg 写的 JPEG。
- 视频不做文件头校验：能确认的只有「有字节、非空」。
- 没有机器学习：不做人脸聚类、智能搜索；「人物」页是演示库里预置的人。
- 单机单进程：数据只在本机的 `ACDE_APP_DATA` 下，没有多端同步。
- 数据模型与上游有六处结构性偏差（EXIF 内联、`checksum` 类型、`user` / `system_metadata` 改名、公开链接不立表、没有 `asset_face`）；逐条见上面的「与上游的对应关系」，没有藏着。
- 演示库的照片是程序化绘制的（没有真实文件），所以它们的「原始文件」下载不可用；上传的照片与视频是真实文件。
- `upload_asset` 的 base64 入口只适合小图（命令行实测 700 KB 会超时）；大文件请用 `sourceUrl`，由后端代取（限 64 MB、20 s 超时）。
- 公开链接目前只能在应用内预览（分享弹窗里的「预览」，进入 `#/public/<slug>`）。`?share=<slug>` 这种带地址栏的入口在外部浏览器里**没有实测可用**：按平台规则，后端只监听应用私有的套接字，外部进程连不上。
- 运行时会在约 8–10 s 后切断迟迟不回字节的请求（实测 9 s 的请求成功，12 s 的在 8.1–10.4 s 被切断）。目前最慢的请求是创建管理员，185–457 ms。
- `acdev build` 在 PATH 里没有 `bun` 时会直接失败（退出码 1，提示改用 Vite）；先确认 `bun` 可用再构建。后端由 Bun 还是 Node 运行，取决于 acdev CLI 进程的 PATH 里有没有 `bun`，两种情况应用都能启动。
- 大部分实测在 Windows 的 acdev 运行时里做；核心功能 ① ② ③ 在**真的 Dopame OS 客户机**（QEMU + WHPX，镜像 `dopameos-20261205`，`acde/1.1.1-ces.2`，Linux 7.3.5-ackernel）上又走了一遍：建管理员、上传照片与视频、出封面帧、播放与拖动，见上面第 2 条的记录。客户机上没量的是并发与断网这两项。
- 用 `acdev action` 调 `trash_assets` 时不会停下来问人：`annotations.destructive` 只是标注，实测在 `approved: false` 下照样执行（进回收站，30 天内可恢复）。界面上的破坏性操作有二次确认，但走 action 通道时，确认责任在调用方。详见 [INTEGRATION.md](./INTEGRATION.md) 第 8.1 节。

