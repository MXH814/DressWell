# 手机端试搭间

本页实现 [UC-08 只换指定单品](https://github.com/MXH814/DressWell/issues/21)。白衬衫和牛仔裤固定在无脸 2D 人台上，点击「只换鞋」可以在可穿鞋款之间切换。「我的鞋柜」可修改两双示例鞋的状态。没有另一双可穿鞋时，页面提示缺项并保留当前搭配。刷新页面会恢复示例数据。

![同一套白衬衫与牛仔裤，分别搭配乐福鞋和运动鞋](preview.webp)

## 本地运行

在仓库的 `client/` 目录使用 Node.js 24 及以上版本运行：

```sh
npm ci
npm run dev
```

打开 Vite 输出的地址即可试搭。同一局域网的手机可以用 `npm run dev -- --host 0.0.0.0` 启动后访问终端显示的 Network 地址。此页面使用本地示例衣物，无需云服务或账号。

## 验证

```sh
npm test
npm run build
npx playwright install chromium
npm run test:ui
```

浏览器测试会启动生产构建的预览服务，在 320×568 和 390×844 两个视口验证正常换鞋、无备选鞋时的提示，以及鞋款恢复可穿后的再次替换。已安装 Google Chrome 的机器也可运行 `CHROME_CHANNEL=chrome npm run test:ui`。
