# BStocks Live for Mac

一个常驻桌面的 macOS 实时行情小组件，使用 Binance Spot WebSocket 秒级推送。它采用独立桌面窗口而不是 WidgetKit，因为 WidgetKit 会被 macOS 限制后台刷新频率，无法满足实时行情需求。

![BStocks Live macOS 桌面小组件成品界面](assets/screenshots/widget-live.jpg)

配套完整网站：
[zhuangzmr/bstocks-live-dashboard](https://github.com/zhuangzmr/bstocks-live-dashboard)。

## 功能

- 当前全部 25 个 Binance bStocks，并加入 `BTCUSDT` 和 `BNBUSDT`
- 每项行情使用对应公司、ETF、Bitcoin 或 BNB 的本地 logo
- 自定义搜索、添加和移除关注；长按行情卡片后可拖动排序
- 单击行情卡片查看实时详情、24h 指标和 `5m / 15m / 1h` K 线
- K 线支持红绿蜡烛、成交量、十字线、悬停 OHLCV、滚轮缩放和鼠标拖动历史
- 关注和顺序即时保存在本机，并每 2 秒与本地完整网站同步
- 官方原始价格字符串、24h 涨跌、高低价和成交额，全部明确使用 USDT
- `@trade` 逐笔成交即时改价，150ms 界面刷新批处理；24h 指标由 `@ticker` 每秒校准
- 自动重连、网络恢复和窗口重新显示时快照校准
- 常驻所有桌面空间、始终置顶、菜单栏入口
- 登录 Mac 时自动启动

## 安装

```bash
git clone https://github.com/zhuangzmr/bstocks-live-widget.git
cd bstocks-live-widget
chmod +x ./install.sh
./install.sh
```

应用安装至 `~/Applications/BStocks Widget.app`，开机启动配置位于 `~/Library/LaunchAgents/com.local.bstocks.widget.plist`。

可在 Finder 的“个人 -> 应用程序”中双击 `BStocks Widget`，也可点击菜单栏的 BStocks 图标并选择“显示小组件”。如果本机同时运行完整网站，小组件会通过 `http://localhost:4173` 同步自选列表；未运行网站时，实时行情功能仍可独立使用。

目前安装脚本面向 Apple Silicon Mac，并使用 ad-hoc codesign 在本机签名。

## 开源许可

源代码采用 [MIT License](LICENSE)。界面中的公司名称、产品名称、Ticker
和 Logo 归各自权利人所有，详见 [NOTICE.md](NOTICE.md)。
