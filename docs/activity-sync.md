# 轨迹数据接入

博客的跑步和徒步数据来自 Health Auto Export 的 Workouts JSON v2。真实数据不会提交到仓库；GitHub Actions 在构建时从 Google Drive 读取 JSON，生成 `public/data/activities.json`，再部署 GitHub Pages。

导入器只记录户外跑步和徒步。`Indoor Run` 及标记为室内的跑步不会导入；`Outdoor Walk` 是户外步行，也不会归入徒步。手动导出的 ZIP 可能同时包含 JSON 和 GPX；目前同步流程读取其中的 Workouts JSON，不需要 FIT 或 GPX 文件。

## 准备 Google Drive

1. 在 Health Auto Export 中创建 Google Drive 自动导出，选择 **Workouts / JSON / v2**，并开启路线导出。户内运动通常没有 GPS 路线。
2. 为导出文件创建独立的 Google Drive 文件夹。
3. 创建启用 Google Drive API 的服务账号，并把该文件夹以“查看者”身份分享给服务账号邮箱。
4. 在 GitHub 仓库 Secrets 中设置 `HAE_DRIVE_SERVICE_ACCOUNT_JSON`（服务账号 JSON 全文）和 `HAE_DRIVE_FOLDER_ID`（文件夹 ID）。

部署工作流每天运行一次，也支持在 Actions 中手动运行。定时同步缺少凭据时会失败，避免把空数据部署到已接入的站点。

## 路线数据

导入器会保留导出文件中的完整 GPS 路线，不做起终点裁剪。

本地可以设置 `HAE_INPUT_DIR` 指向 Health Auto Export JSON 文件夹，运行 `pnpm sync:activities`。没有输入时，生产页面显示空状态；开发页面和 `?demo=1` 显示明确标注的预览数据。

地图会按当前类别和年份显示所有路线，并汇总每座城市的活动次数。城市位置由导出记录中的可选 `city` 字段提供；没有该字段时，导入脚本用 [activity-cities.json](../scripts/activity-cities.json) 中的经纬度范围匹配有 GPS 路线的活动。范围是近似值，可以按实际活动地点调整或补充。没有路线且没有城市字段的活动仍会计入活动统计，但不会显示城市标记。

地图缩小到省级视角时，按活动位置高亮到过的地区并隐藏路线；放大后隐藏面高亮，显示路线。边界数据来自 [geoBoundaries CHN ADM1](https://github.com/wmgeolab/geoBoundaries/tree/main/releaseData/gbOpen/CHN/ADM1)，源数据标记为 Public Domain；仓库将数据中的 `Guangzhou Province` 名称更正为 `Guangdong Province`。

飞行记录的数据结构样例见 [flights.example.json](flights.example.json)。等确定实际来源后再实现飞行导入和展示。
