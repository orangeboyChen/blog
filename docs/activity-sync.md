# 轨迹数据接入

Health Auto Export 将 Workouts JSON v2 发给 homelab 的 Health Activity Relay。悦跑圈的 TCX 可以在 relay 管理页导入。博客消费 relay 提供的统一活动列表，短于 2 公里的导入活动也会显示。

## GitHub Pages 自动更新

在博客仓库的 **Settings → Secrets and variables → Actions** 中设置两个 Repository Secrets。

| Secret | 值 |
| --- | --- |
| `ACTIVITY_FEED_URL` | Relay 的完整 HTTPS 读取地址，路径以 `/activities.json` 结尾。 |
| `ACTIVITY_FEED_TOKEN` | Relay Secret 中的 `READ_TOKEN`。 |

`main` 有新提交、手动运行 **Deploy to GitHub Pages**，或每天北京时间 00:17 定时运行时，部署会在 Astro 构建前同步 feed。同步会重试临时网络错误。认证失败、响应格式不正确或重试耗尽时，本次部署停止，线上保留上一次成功发布的版本。PR 的同步测试和浏览器测试使用合成数据。

## 路线数据

同步生成的 `public/data/activities.json` 由 Git 忽略。GitHub Pages 会公开发布这份标准化的活动 JSON，其中包含用于地图显示的 GPS 路线。原始 Health Auto Export JSON 和 TCX 文件保存在 relay 的存储里。

本地可以用 `ACTIVITY_FEED_URL` 和 `ACTIVITY_FEED_TOKEN` 运行 `bun run sync:activity-feed`。也可以将 `HAE_INPUT_DIR` 指向 Health Auto Export JSON 文件夹，运行 `bun run sync:activities` 从本地导出生成预览。

地图会按当前类别和年份显示所有路线，并汇总每座城市的活动次数。城市位置由导出记录中的可选 `city` 字段提供；本地 JSON 导入也会用 [activity-cities.json](../scripts/activity-cities.json) 中的经纬度范围匹配有 GPS 路线的活动。范围是近似值，可以按实际活动地点调整或补充。没有路线且没有城市字段的活动仍会计入活动统计，但不会显示城市标记。

地图缩小到省级视角时，按活动位置高亮到过的地区并隐藏路线；放大后隐藏面高亮，显示路线。省界数据取自 [running_page 的中国省界数据](https://github.com/yihong0618/running_page/blob/master/src/assets/china-provinces.json)，保留了 34 个省级地区的完整多边形，仅将属性转为页面所用的 `shapeID` 和 `shapeName`。原项目采用 MIT 许可，许可文本见 [china-provinces.LICENSE.txt](../public/data/china-provinces.LICENSE.txt)。

飞行记录的数据结构样例见 [flights.example.json](flights.example.json)。等确定实际来源后再实现飞行导入和展示。
