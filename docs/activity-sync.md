# 轨迹数据接入

Health Auto Export 将 Workouts JSON v2 发给 homelab 的 Health Activity Relay。悦跑圈的 TCX 可以在 relay 管理页导入。博客消费 relay 提供的统一活动列表，短于 2 公里的导入活动也会显示。

## GitHub Pages 自动更新

在博客仓库的 **Settings → Secrets and variables → Actions** 中设置两个 Repository Secrets。

| Secret | 值 |
| --- | --- |
| `ACTIVITY_FEED_URL` | Relay 的完整 HTTPS 读取地址，路径以 `/activities.json` 结尾。 |
| `ACTIVITY_FEED_TOKEN` | Relay Secret 中的 `READ_TOKEN`。 |

`main` 有新提交、手动运行 **Deploy to GitHub Pages**，或每天北京时间 00:00（UTC 16:00）定时运行时，Astro 会在静态构建中用 Secrets 直接读取 relay feed。同步会重试临时网络错误。认证失败、响应格式不正确或重试耗尽时，本次构建停止，线上保留上一次成功发布的版本。PR 的同步测试和浏览器测试使用合成数据。

## 路线数据与时区

Astro 在构建进程内复用同一份 feed，生成活动列表和本站的单条路线文件。Pages 会发布这些静态产物。原始 Health Auto Export JSON 和 TCX 文件保存在 relay 的存储里。

对于只有城市名的路线，Astro 会在正式构建时从 OpenFreeMap 地图瓦片匹配公园、海湾或街区。已经有具体地名的活动直接使用已有名称，瓦片服务不可用时仍可用原城市名构建。PR 继续使用本地合成数据。

博客的文章日期、活动日期和年度分组统一按北京时间（`Asia/Shanghai`，UTC+8）展示。活动时间戳保留来源的原始时刻。

本地可设置 `ACTIVITY_FEED_URL` 和 `ACTIVITY_FEED_TOKEN` 后运行 `bun run build`。使用合成数据预览时，可以用 `ACTIVITY_FIXTURE_PATH=tests/e2e/activities.fixture.json bun run build`。旧的 Health Auto Export 转换工具把 JSON 输出到标准输出，例如 `HAE_INPUT_DIR=/path/to/exports bun scripts/sync-activities.ts > /tmp/activities.json`。

地图会按当前类别和年份显示所有路线，并汇总每座城市的活动次数。城市位置由导出记录中的可选 `city` 字段提供；本地 JSON 导入也会用 [activity-cities.json](../scripts/activity-cities.json) 中的经纬度范围匹配有 GPS 路线的活动。范围是近似值，可以按实际活动地点调整或补充。没有路线且没有城市字段的活动仍会计入活动统计，但不会显示城市标记。

地图缩小到省级视角时，按活动位置高亮到过的地区并隐藏路线；放大后隐藏面高亮，显示路线。省界数据取自 [running_page 的中国省界数据](https://github.com/yihong0618/running_page/blob/master/src/assets/china-provinces.json)，保留了 34 个省级地区的完整多边形，仅将属性转为页面所用的 `shapeID` 和 `shapeName`。原项目采用 MIT 许可，许可文本见 [china-provinces.LICENSE.txt](../public/data/china-provinces.LICENSE.txt)。

飞行记录的数据结构样例见 [flights.example.json](flights.example.json)。等确定实际来源后再实现飞行导入和展示。

每条已发布活动在构建时有独立的 `/activities/<id>/` 页面和中文 `preview.png`。iMessage 等客户端直接读取页面里的 Open Graph 元数据。GitHub Pages 静态发布无法按请求语言切换元数据。详情页用 `noindex` 排除搜索索引，也不会列入 sitemap。活动数据保留可用的 `placeEn` 与 `city.nameEn`，供日后的英文活动页面使用。分享图使用 OpenFreeMap 的 OpenStreetMap 底图。瓦片不可用时，图片仍会生成并保留已有轨迹。含中文的 Linux 构建需要 Noto CJK 字体，GitHub Actions 已安装 `fonts-noto-cjk`。
