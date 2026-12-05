# Immich for Dopame OS

> 迁移自 [immich-app/immich](https://github.com/immich-app/immich)，自托管照片与视频管理。
> 现在是一个能装、能用的应用：首次创建管理员、网页上传照片与视频、时间线看 EXIF、建相册并分享给另一个用户，四条都在随包后端上跑通。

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

**后端**（`src/server.ts`，随包打成一个 Bun 进程）

`export default { fetch }` 挂在应用的 unix socket 上，全部数据落在 `ACDE_APP_DATA`：

- 数据库就是 PostgreSQL：PGlite（PostgreSQL 19 编译成 WebAssembly）跑在后端进程内，集群在 `pgdata/`，迁移在 `src/backend/db/migrations/`。
- 首次启动不用跑 `initdb`：`backend/vendor/pgdata.template.gz` 是 `scripts/pack-pgdata.ts` 预先打包好的空集群（4.3 MB），首启还原后按需补迁移（幂等）。本机实测：模板路径 1.3 s，退回 `initdb` 路径 6 s 以上。
- 账号与会话：`scrypt` 口令哈希，会话 cookie（httponly、SameSite=Lax、30 天）存在 `session` 表。
- 媒体：上传的文件写 `library/YYYY/MM/`，缩略图与视频封面帧写 `thumbs/` `posters/`；下载支持 `Range`（206），所以视频能拖进度。
- EXIF 由后端从收到的字节里解析（`src/backend/exif.ts`，TIFF/Exif 2.3：IFD0 / ExifIFD / GPS IFD），不采信页面声明。

**不迁移的部分**，如实说明：机器学习、智能搜索、人脸聚类关闭（清单要求）；没有手机 App、OAuth、伙伴图库同步、服务端转码（`sharp` / `ffmpeg` 是原生二进制，装不进包）。

## 服务

一个都不用到机器上装。

| 上游要的 | 这里怎么解决 |
| --- | --- |
| PostgreSQL（+ VectorChord 扩展） | PGlite 0.6.1（PostgreSQL 19 → WebAssembly）随包带，进程内，数据在 `ACDE_APP_DATA/pgdata`。用不到向量检索，所以没有 VectorChord |
| Valkey | 不需要。没有独立队列进程：上传是同步写，导入记录直接进 `import_job` 表 |
| ffmpeg | 不需要。视频不转码：浏览器直接解码播放，后端用 `Range` 流式给文件；封面帧由页面用 `<video>` 定位 + canvas 取一帧 |
| 机器学习服务 | 关闭，且不在验收项内 |

代价写在明处：能播什么取决于浏览器支持哪些编码（H.264/VP9/AV1 都行，HEVC 多数不行）；缩略图在页面里渲染，所以是「浏览器能解码的格式」才能进库。

## 核心功能怎么验

四条按顺序点一遍即可，装完不用改配置。

**1. 首次创建管理员**

打开应用 → 欢迎页 → 填名字、邮箱（如 `admin@immich.local`）、密码（至少 8 位，两次一致）→ 「创建管理员账户」。
应看到：直接进入「照片」页，侧栏底部出现你的名字与「管理员」，并提示「已预置 484 张演示照片」（`GET /api/bootstrap` 返回 `seeded: {assets: 484, albums: 6}`）。之后再打开是登录页，不再出现创建页。

**2. 网页上传照片和视频，生成缩略图、视频可播放**

右上「上传」选文件，或把文件拖进窗口（多选、混合都行）。
应看到：底部进度条走完 → 提示「已上传 N 个项目」→ 新照片出现在时间线今天的日期组里，缩略图是这张照片本身；视频那张带时长角标与播放按钮。点开视频，查看器里能直接播放、能拖进度。刷新页面、甚至重启应用后都还在（文件在 `library/`，元数据在库里）。
上传一张带 EXIF 的 JPEG，查看器右侧信息面板会显示相机、镜头、ISO、光圈、快门、焦距、GPS——这些是后端从上传字节里解析出来的，不是页面填的。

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

原项目没有的两条，都能在界面上手点到。

**① 带访问码与有效期的公开链接**

用途：给不在站内的人看一个相册，不用给对方建账号；可以加访问码、设 1/7/30 天过期，随时撤销。
怎么验：相册 → 「共享…」→ 下半部分「公开链接」→ 填访问码（可留空）、选有效期 → 「创建链接」→ 复制。
打开形如 `?share=<slug>` 的地址：没带访问码时只看到「这个相册需要访问码」和一个输入框；输入访问码后展示该相册的照片与视频（视频可播放），页面上标明相册名、共享者与项目数。
撤销后再打开同一地址 → 「链接不存在或已失效」；过期后 → 「链接已过期」（HTTP 410）。链接只暴露这个相册里的对象，媒体走 `/api/public/album/:slug/asset/:id/...`，不登录也取不到图库里的其它东西。

**② 上传记录**

用途：每次导入都留一行账（`import_job` 表），成功和失败都在，失败带原因，用来回答「这张图为什么没进来」。
怎么验：设置页 → 「上传记录」，或管理页 →「任务队列」（接后端时这里列的是真实导入记录，不是假任务）。每行是文件名、类型/大小/尺寸、状态、时间；后端写文件或入库失败时（例如磁盘满、图片损坏到无法解析 EXIF），会多一行「失败」并写明原因，写了一半的文件也会被清掉。
浏览器解不开的格式（如 HEIC）在上传那一刻就被挡掉，弹「这个格式浏览器解不开…」，不会进库——为的是别让图库里躺着一张永远显示不出来的图。

## 总管

`acde.config.jsonc` 里声明了 9 个 action，页面在 `src/actions.js` 里用 `acde:actions` 的 `handle('名字', handler)` 逐个登记（名字写字面量，否则 `acdev build` 会警告「handler 永远不会被注册」）。handler 拿到的是已按 `inputSchema` 校验过的参数，返回 `{ok: true, output}` 或 `{error: {code, message}}`；真正的读写走随包后端的 `/api`，所以总管做的和人在界面上做的是同一件事。

| action | 做什么 | 对应核心功能 |
| --- | --- | --- |
| `search_assets` | 按关键词/城市/类型/起止日期找图，返回 id、文件名、拍摄时间、城市、相机、标签 | ③ 时间线浏览 |
| `get_asset` | 一张图/视频的完整信息：尺寸、相机、镜头、ISO、光圈、快门、焦距、GPS、标签、人物 | ③ 看 EXIF |
| `library_stats` | 图库总览：项目/照片/视频/收藏/归档/回收站数与占用字节，各城市计数 | ① ③ |
| `list_albums` | 相册列表：名字、项目数、是否所有者、已共享人数、公开链接 | ④ 相册 |
| `create_album` | 新建相册，可顺带把 `assetIds` 放进去 | ④ 相册 |
| `add_assets_to_album` | 把若干资产加进已有相册 | ④ 相册 |
| `share_album_with_user` | 按邮箱把一个相册分享给站内另一个用户（`viewer` / `editor`） | ④ 相册共享 |
| `set_favorite` | 批量收藏 / 取消收藏 | — |
| `trash_assets` | 批量移入回收站（30 天内可恢复） | — |

风险标注按实际影响给：三条读操作是 `readOnly`，建/改/分享是 `risky`，移入回收站是 `destructive`。

本地验证（需要 `acdev dev` 在跑）：

```sh
acdev action immich search_assets '{"city":"杭州","limit":3}'
acdev action immich library_stats '{}'
acdev action immich list_albums '{}'
acdev action immich create_album '{"name":"来自总管","assetIds":["<assetId>"]}'
acdev action immich share_album_with_user '{"albumId":"<albumId>","userEmail":"lin2@immich.local"}'
```

九条都用这个方式在 1.2.3 运行时里跑通过（本机记录：`search_assets` 返回 3 条含城市与标签的记录；`get_asset` 返回 `Canon EOS R5 / 1/250 s / f2.8 / ISO 400 / GPS 31.228611,121.480833`；`create_album` + `add_assets_to_album` + `share_album_with_user` 之后第二个账号能在相册里看到它）。

## AI 工具

- WorkBuddy（内置 Agent，模型 DeepSeek-V4.1-Flash）：界面与绘图代码、后端与迁移、演示数据生成、回归脚本（Puppeteer 走完首启→上传→查看器→相册共享→公开链接）。
- 上游代码未改写：`upstream/` 只作参考（本项目按功能重写，没有 fork 上游源码），因此不存在与上游同步冲突的问题。

## 已知限制

- 没有服务端转码与缩略图生成，浏览器解不开的格式（如 HEIC）会导入失败并在「上传记录」里写明原因。
- 没有机器学习：不做人脸聚类、智能搜索；「人物」页是演示库里预置的人。
- 单机单进程：数据只在本机的 `ACDE_APP_DATA` 下，没有多端同步。
- 演示库的照片是程序化绘制的（没有真实文件），所以它们的「原始文件」下载不可用；上传的照片与视频是真实文件。
