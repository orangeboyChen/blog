# 轨迹数据接入

博客的跑步和徒步数据可从 Health Auto Export 的 Workouts JSON v2 导入。当前仅在本地预览真实轨迹；`public/data/activities.json` 被 Git 忽略，GitHub Pages 构建不会同步或发布活动数据。页面也不内置演示轨迹。

导入器只记录户外跑步和徒步。`Indoor Run` 及标记为室内的跑步不会导入；`Outdoor Walk` 是户外步行，也不会归入徒步。手动导出的 ZIP 可能同时包含 JSON 和 GPX；目前同步流程读取其中的 Workouts JSON，不需要 FIT 或 GPX 文件。

## 后续接入 Google Drive

1. 在 Health Auto Export 中创建 Google Drive 自动导出，选择 **Workouts / JSON / v2**，并开启路线导出。户内运动通常没有 GPS 路线。
2. 为导出文件创建独立的 Google Drive 文件夹。
3. 创建启用 Google Drive API 的服务账号，并把该文件夹以“查看者”身份分享给服务账号邮箱。
4. 后续决定公开轨迹时，才在 GitHub 仓库 Secrets 中设置 `HAE_DRIVE_SERVICE_ACCOUNT_JSON`（服务账号 JSON 全文）和 `HAE_DRIVE_FOLDER_ID`（文件夹 ID），并单独启用构建时同步。

目前部署工作流不执行同步，定时同步也未启用。

## 路线数据

导入器会保留导出文件中的完整 GPS 路线，不做起终点裁剪。

本地可以设置 `HAE_INPUT_DIR` 指向 Health Auto Export JSON 文件夹，运行 `bun run sync:activities`。本地生成的文件仅用于预览；没有输入时，页面显示空状态。

地图会按当前类别和年份显示所有路线，并汇总每座城市的活动次数。城市位置由导出记录中的可选 `city` 字段提供；没有该字段时，导入脚本用 [activity-cities.json](../scripts/activity-cities.json) 中的经纬度范围匹配有 GPS 路线的活动。范围是近似值，可以按实际活动地点调整或补充。没有路线且没有城市字段的活动仍会计入活动统计，但不会显示城市标记。

地图缩小到省级视角时，按活动位置高亮到过的地区并隐藏路线；放大后隐藏面高亮，显示路线。省界数据取自 [running_page 的中国省界数据](https://github.com/yihong0618/running_page/blob/master/src/assets/china-provinces.json)，保留了 34 个省级地区的完整多边形，仅将属性转为页面所用的 `shapeID` 和 `shapeName`。原项目采用 MIT 许可，许可文本见 [china-provinces.LICENSE.txt](../public/data/china-provinces.LICENSE.txt)。

飞行记录的数据结构样例见 [flights.example.json](flights.example.json)。等确定实际来源后再实现飞行导入和展示。
