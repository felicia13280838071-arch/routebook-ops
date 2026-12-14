[![Routebook Ops · 点击开始现场演练](docs/cover.jpg)](https://felicia13280838071-arch.github.io/routebook-ops/)

# Routebook Ops · 路书运营台

同一天，两支车队从伊宁出发。果子沟突发管制，谁要改线？哪几项约定必须保留？十分钟后接班的同事能拿到哪个版本？

**Routebook Ops** 把文档规划、高德路线和现场交接放在一个工作台。适合试驾活动、外景拍摄和团队考察。中文界面，完整服务在本机运行。

[**▶ 在线演练 · 无需登录或密钥**](https://felicia13280838071-arch.github.io/routebook-ops/)　·　[下载离线版](https://github.com/felicia13280838071-arch/routebook-ops/raw/refs/heads/main/docs/index.html)　·　[本地启动](#quickstart)　·　[场景手册](docs/playbook.md)　·　[架构与数据流](docs/architecture.md)　·　[English](README.en.md)

## 用一次封路演练了解产品

直接[打开在线演练](https://felicia13280838071-arch.github.io/routebook-ops/)，或将 [docs/index.html](docs/index.html) 下载到电脑后离线打开。两个版本都使用模拟数据，刷新后重置。需要上传文档和规划真实路线时，请[启动完整版](#quickstart)。

1. 在「冬季试驾」选 A 线，点击「模拟果子沟临时封路」。切到 B 线查看为什么北京组仍可按原计划走。
2. 切回 A 线，核对备选条件并勾选确认。应用后 A 线变为 V2，保留早上的车辆交接和晚上的还车约定。B 线仍为 V1。
3. 在「版本记录」核对变化，调整「出发前核对」里的负责人。点「导出执行单」下载 TXT，或复制给接班同事。
4. 切到「外景拍摄」或「团队考察」，体验机位取消和场地临时关闭。每个场景可以单独重置。

| 使用场景 | 现场变更 | 要确认的事项 |
| --- | --- | --- |
| 冬季试驾 | 果子沟管制，A 线改为市区棚拍 | 摄影棚、车辆交接、拍摄时段 |
| 外景拍摄 | 栈道许可变更，改为室内窗景 | 室内许可、供电、反光控制 |
| 团队考察 | 草场关闭，改为展馆访谈 | 接待方、开放时段、无障碍通道 |

## 完整版能做什么

- **从立项到路线**　输入需求，或上传一份 Word（.docx）或文字版 PDF，单份不超过 10 MB。先在本机预览、删改正文，再发给模型。支持追问补充、分组和分天规划，一次最多 6 条线路，每条 2–8 个地点。
- **逐段算路**　高德支持范围内的驾车或步行线路可查看快照、途经顺序、里程、预计时长和可用的预估过路费。快照失败时保留轨迹示意。航班、铁路和车辆运输单独记录。
- **分组处置**　保存到运营台后，调整站点和停留时间、登记通告、记录处理过程。每次改线保存旧版本，分工重新核对。支持按项目检索车型手册原文和章节、登记异常、记录备用车调度。
- **带条件核价**　人工登记住宿、门票和交通的含税总价。仅比较同版、同商品、同日期、同条件且有效可订的报价，每个来源取最新一次。旧版自动标为待复核。当前未接入旅游平台实时库存或下单。
- **交接**　把当前路线、版本、岗位、时间、未解决风险与参考来源合并为执行单。报价明细、上传原件及手册正文不会随单导出。

<a id="quickstart"></a>

## 在本机启动

推荐 macOS 或 Linux、Bash、Python 3.14、Node.js 24、npm 11。首次启动需要联网安装锁定的依赖。Windows 可使用 WSL。

```sh
git clone https://github.com/felicia13280838071-arch/routebook-ops.git
cd routebook-ops
bash scripts/start.sh --demo
```

打开 [本地首页](http://127.0.0.1:3005/) 或 [运营台](http://127.0.0.1:3005/workspace)。用「填入测试示例」或运营台内置项目，可不配密钥。**只有指定示例使用模拟规划**，其他需求仍调用已配置的服务。仅想离线体验时直接打开 `docs/index.html`。

### 规划自己的行程

1. 先按 Ctrl+C 停止演练。启动脚本仅在根目录缺少 `.env` 时从 [空配置](.env.example) 创建它。
2. 在 `.env` 填入高德 Web 服务密钥 `AMAP_WEB_SERVICE_KEY` 和模型密钥 `KIMI_API_KEY` 或 `DEEPSEEK_API_KEY`。两者都有时优先使用 DeepSeek。可用 `KIMI_MODEL` 或 `DEEPSEEK_MODEL` 指定账户已开通的模型。用量与费用由各服务商计算。
3. 运行 `bash scripts/start.sh`，打开首页。正式模式默认无示例、无预填内容。输入一段脱敏需求，核实地点后再保存到运营台。

> 杭州一日踏勘。上午 9 点从杭州东站出发，A 组驾车到良渚博物院停留 90 分钟，B 组驾车到浙江省博物馆之江馆停留 60 分钟。各自返回杭州东站。分两条线，列出需要提前核实的预约和停车条件。

**监测范围**　有计划日期时可开启每 15 分钟一次的本机查询。后端运行期间检查沿途行政区短期天气和高德复算候选路况。复算线路可能和原路书不同。交管公告、景区准入、远期气温和现场条件需人工核实。演练中的自动备选只用于预设案例，实际项目可手动调整路线并复算。

**使用边界**　个人项目，演练中的人、车、事件和数据均为虚构，不代表任何企业。完整版面向单机使用，尚无账号、项目权限或团队数据隔离。请勿直接开放公网端口。规划会向外部模型提交需求、近期对话和已审阅的正文，高德接收位置与路线查询。关闭「搜索公开资料」只会关闭额外的搜索请求。请先删除敏感信息，使用经授权的材料。

[查看数据保存、接口与排障](docs/architecture.md) · [提交脱敏场景建议](https://github.com/felicia13280838071-arch/routebook-ops/issues/new?template=scenario.yml)

如果你愿意在下一场活动再用这份路书，欢迎给项目一个 Star。也欢迎留下你在现场遇到的例外情况。

## 图片来源

照片许可参见 [Unsplash License](https://unsplash.com/license) 与各原始页面。

- 赛里木湖雪景 · [Yiwen Li](https://unsplash.com/photos/vs9FCIo9Wtc)。
- 赛里木湖畔 · [Sammy Wong](https://unsplash.com/photos/Fl2mqgt5c0U)。
- 那拉提草原公路 · [leoon liang](https://unsplash.com/photos/wpyI21uYsCY)。
- 吉林市江畔夜景 · [Hyory Liu](https://unsplash.com/photos/MA7y4_80D2M)。
- 松花湖 · [Shizhao](https://commons.wikimedia.org/wiki/File:Songhuahu.JPG)，[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)。

页面为适配相框裁切显示照片。

代码暂未指定开源许可。图片及第三方依赖沿用各自许可，离线演练内附所打包运行库的许可声明。
