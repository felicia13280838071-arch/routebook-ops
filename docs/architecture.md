# 一个问题怎样变成一张执行单

[返回项目首页](../README.md) · [场景手册](playbook.md)

## 规划阶段

```mermaid
flowchart LR
    U[需求或文档] --> P[本机提取和人工审阅]
    P --> L[模型提取结构化条件]
    L --> V{条件足够吗}
    V -->|补充地点或时间| U
    V -->|可定位| G[高德地点与逐段算路]
    L -->|可选| S[搜索公开来源]
    S --> D[待确认草稿]
    G --> A[沿线换电站与各点天气]
    A --> K[模型复核路线与约束]
    S --> K
    K --> D
    D -->|用户保存| R[项目与路线版本]
    R --> W[分工与风险核实]
    W -->|改线或调车| R
    W --> H[按组交接执行单]
```

- [文档读取](../backend/app/brief_reader.py)在本机解析 DOCX 和含文字层的 PDF。预览内容可修改，手机号、身份证号和邮箱可按常见格式替换，仍需人工检查。扫描件请先在可信环境中提取文字。
- [模型适配](../backend/app/providers.py)请求结构化结果，[输入约束](../backend/app/planner_models.py)校验线路、站点、停留时间和日期。[规划器](../backend/app/planner.py)把缺失信息及无法确认的要求写入问题或待核实项。网页结果保留来源，通行、许可和气候条件仍需核实。
- [地图适配](../backend/app/amap.py)负责定位和路径查询。[行程生成](../backend/app/itinerary.py)供首次规划和后续复算共用。行车时间与停留时间分别记录，未确认的停留可能使后续时刻待定。地图快照通过后端获取，浏览器无需持有高德密钥。

## 现场变更

[沿途查询](../backend/app/along.py)按高德轨迹长度划分采样区间，约每 18 公里一个中心，每条驾车路线最多 16 个中心，每次最多返回 25 个候选。用站点到折线的最近距离过滤 5 公里以外的地点，按高德地点编号去重、沿线位置排序。长距离行程和密集城区可能漏站。步行跳过换电站查询。

同轮查询按行政区去重，分别读取天气实况和短期预报，跨日到达时按当地计划日匹配预报。站点、实况或预报查询失败时保留可用结果并提示缺口。自动监测每轮会重新查询，可能消耗高德配额。模型复核会接收已提取的约束、地点、地图结果、天气、站点候选及网页资料。刷新沿途信息时不再次请求模型。

[运营逻辑](../backend/app/operations.py)按项目、路线、时段、道路名称、方向、车辆类别等匹配事件。时间不完整时会保留可能受影响的情况。路名依赖输入与算路结果的一致性，未匹配到风险并不代表道路开放。

以同一项目的 A、B 两组为例。核实后调整 A 的站点，系统先复算，再在写入时核对路线版本。A 新增 V2，原版本可追溯。A 的任务需重新勾选，旧报价待复核。B 的路线与分工独立保存。[执行板](../frontend/app/field/desk.tsx)还会提交任务修订号，后端发现过期更新会提示刷新。

[核价](../frontend/app/field/model.ts)以人民币分存储总价。同一路线版本下按类别、商品、使用日期和完整条款分组。每个来源只取最新一条。缺少有效期、过期、售罄或待确认的记录不能参与最低价比较。导出前可预览全文，检查地点、岗位、来源和现场备注是否适合分享。

## 三种运行方式

| 模式 | 入口 | 数据和外部调用 |
| --- | --- | --- |
| 单文件演练 | `docs/index.html` | 浏览器内存，模拟三个场景，不请求模型或地图，刷新重置 |
| 完整演练 | `bash scripts/start.sh --demo` | 默认 `backend/data/routebook-demo.sqlite3`。使用预设示例和演练项目。其他规划与主动查询仍可能发起外部请求 |
| 正式本机 | `bash scripts/start.sh` | 默认 `backend/data/routebook.sqlite3`。前后端仅监听回环地址，真实规划需配置服务 |

使用自定义 `ROUTEBOOK_DB_PATH` 时请给演练和正式模式指定不同位置。草稿有效期 24 小时，过期草稿在服务启动和新建草稿时清理。已保存的路线、事件、报价及手册保留在本机。手册可粘贴或从 TXT、Markdown 导入，在本机查找匹配章节与行号。原始立项附件不作为文件归档，路线提取结果仍可能包含敏感信息。

开启监测后，[任务循环](../backend/app/monitoring.py)在后端运行时约每 15 分钟查询计划项目。行政区预报只覆盖有限日期。路况来自当次小客车候选路线，可能与保存的路径不一致。停止后端即停止轮询。真实道路公告由人工录入。系统不自动发通知、不替人确认放行。

## 复现与排障

- 安装完整依赖后运行 `bash scripts/dev-local.sh` 可直接重新构建并启动。修改 `.env` 后需重启。端口冲突时可用 `ROUTEBOOK_UI_PORT=3010 ROUTEBOOK_API_PORT=8010 bash scripts/start.sh`。
- 在默认端口打开 [API 说明](http://127.0.0.1:8000/docs) 和 [服务配置状态](http://127.0.0.1:8000/api/health)。配置状态只能确认是否已填密钥。遇到拒绝访问时检查账户权限、模型名、额度与高德 Web 服务权限。网页搜索可单独关闭。
- 只构建前端可用 `npm --prefix frontend run build`。发布单文件演练前，在根目录执行 `node frontend/scripts/build-demo.mjs --release`，由相同组件生成 `docs/index.html`。单文件演练的事件和备选是预设剧本，真实的事件匹配由后端完成。
- [在线演练](https://felicia13280838071-arch.github.io/routebook-ops/) 的发布源是独立的 `gh-pages` 分支，根目录仅有 `index.html` 和 `.nojekyll`。更新演练时，需将生成的 `docs/index.html` 同步到该分支根目录的 `index.html`，再发布分支。请保留两个分支的独立历史。
- 团队共用前还需身份认证、项目权限、数据留存管理、备份和审计，并确认外部服务适合承载所用信息。请勿将本机服务直接映射到公网。

## 外部接口参考

[高德地点搜索](https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch) · [路径规划](https://lbs.amap.com/api/webservice/guide/api/newroute) · [静态地图](https://lbs.amap.com/api/webservice/guide/api/staticmaps) · [天气](https://lbs.amap.com/api/webservice/guide/api/weatherinfo) · [Kimi 搜索](https://platform.kimi.com/docs/guide/best-practices-for-web-search) · [DeepSeek 搜索](https://api-docs.deepseek.com/guides/search/)
