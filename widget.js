const stocks = [
  ['BTCUSDT', 'BTC', 'Bitcoin'],
  ['BNBUSDT', 'BNB', 'BNB'],
  ['CRCLBUSDT', 'CRCL', 'Circle Internet Group'], ['MUBUSDT', 'MU', 'Micron'],
  ['NVDABUSDT', 'NVDA', 'NVIDIA'], ['SNDKBUSDT', 'SNDK', 'SanDisk'],
  ['TSLABUSDT', 'TSLA', 'Tesla'], ['SPCXBUSDT', 'SPCX', 'SpaceX'],
  ['AMDBUSDT', 'AMD', 'Advanced Micro Devices'], ['EWYBUSDT', 'EWY', 'iShares MSCI South Korea ETF'],
  ['INTCBUSDT', 'INTC', 'Intel'], ['MSTRBUSDT', 'MSTR', 'Strategy'],
  ['LITEBUSDT', 'LITE', 'Lumentum'], ['METABUSDT', 'META', 'Meta'],
  ['MSFTBUSDT', 'MSFT', 'Microsoft'], ['PLTRBUSDT', 'PLTR', 'Palantir'],
  ['QQQBUSDT', 'QQQ', 'Invesco QQQ Trust'], ['CBRSBUSDT', 'CBRS', 'Cerebras Systems'],
  ['COINBUSDT', 'COIN', 'Coinbase Global'], ['DRAMBUSDT', 'DRAM', 'Roundhill Memory ETF'],
  ['GLWBUSDT', 'GLW', 'Corning'], ['GOOGLBUSDT', 'GOOGL', 'Alphabet'],
  ['NBISBUSDT', 'NBIS', 'Nebius Group'], ['QCOMBUSDT', 'QCOM', 'Qualcomm'],
  ['SOXLBUSDT', 'SOXL', 'Direxion Daily Semiconductor Bull 3X ETF'],
  ['SPYBUSDT', 'SPY', 'SPDR S&P 500 ETF'], ['WDCBUSDT', 'WDC', 'Western Digital'],
].map(([symbol, ticker, name]) => ({ symbol, ticker, name, logo: `logos/${ticker}.png` }));

const defaults = ['BTCUSDT', 'BNBUSDT', 'SPYBUSDT', 'NVDABUSDT', 'TSLABUSDT', 'GOOGLBUSDT', 'COINBUSDT'];
const favoriteKey = 'bstocks-widget-favorites';
const favoriteUpdatedKey = 'bstocks-widget-favorites-updated-at';
const btcMigrationKey = 'bstocks-widget-btc-migration-v1';
const bnbMigrationKey = 'bstocks-widget-bnb-migration-v1';
const preferencesUrl = 'http://localhost:4173/api/preferences';
const knownSymbols = new Set(stocks.map((stock) => stock.symbol));

function normalizeFavorites(value) {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.filter((symbol) => typeof symbol === 'string' && knownSymbols.has(symbol)))];
}

function readStoredFavorites() {
  const raw = localStorage.getItem(favoriteKey);
  if (raw === null) return null;
  try {
    return normalizeFavorites(JSON.parse(raw));
  } catch {
    return null;
  }
}

const storedFavorites = readStoredFavorites();
let favorites = storedFavorites === null ? [...defaults] : storedFavorites;
let favoritesUpdatedAt = Number(localStorage.getItem(favoriteUpdatedKey)) || 0;
let localRevision = 0;

// Add BTC once to an existing pre-BTC list. A fresh install must first pull any
// shared website favorites instead of treating the defaults as a newer edit.
if (localStorage.getItem(btcMigrationKey) !== '1') {
  if (storedFavorites !== null && !favorites.includes('BTCUSDT')) {
    favorites = ['BTCUSDT', ...favorites];
    favoritesUpdatedAt = Date.now();
    localStorage.setItem(favoriteKey, JSON.stringify(favorites));
    localStorage.setItem(favoriteUpdatedKey, String(favoritesUpdatedAt));
  }
  localStorage.setItem(btcMigrationKey, '1');
}

// Add BNB once without disturbing the user's existing order. Keeping it next
// to BTC makes both crypto spot markets easy to scan.
if (localStorage.getItem(bnbMigrationKey) !== '1') {
  if (storedFavorites !== null && !favorites.includes('BNBUSDT')) {
    const btcIndex = favorites.indexOf('BTCUSDT');
    favorites.splice(btcIndex >= 0 ? btcIndex + 1 : 0, 0, 'BNBUSDT');
    favoritesUpdatedAt = Date.now();
    localStorage.setItem(favoriteKey, JSON.stringify(favorites));
    localStorage.setItem(favoriteUpdatedKey, String(favoritesUpdatedAt));
  }
  localStorage.setItem(bnbMigrationKey, '1');
}

const quotes = new Map();
const restBases = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api-gcp.binance.com'];
const socketBases = [
  'wss://data-stream.binance.vision:443/stream?streams=',
  'wss://stream.binance.com:443/stream?streams=',
  'wss://stream.binance.com:9443/stream?streams=',
];

let socket;
let reconnectTimer;
let reconnectAttempt = 0;
let renderTimer;
let connectionState = 'connecting';
let lastUpdated = null;
let dragState = null;
let renderAfterDrag = false;
let preferenceSyncInFlight = false;
let preferencePushInFlight = false;
let preferencePushQueued = false;
let detailRenderTimer;
let previousDetailPrice;

const intervalDurations = { '5m': 300_000, '15m': 900_000, '1h': 3_600_000 };
const minimumVisibleCandles = 12;
const chartState = {
  symbol: null,
  interval: '5m',
  candles: [],
  hoveredIndex: null,
  pointerY: null,
  visibleCount: null,
  rightOffset: 0,
  pan: null,
  requestId: 0,
  loadedAt: 0,
  status: 'idle',
};

const watchlist = document.querySelector('#watchlist');
const picker = document.querySelector('#picker');
const stockList = document.querySelector('#stock-list');
const stockSearch = document.querySelector('#stock-search');
const statusDot = document.querySelector('#status-dot');
const statusText = document.querySelector('#status-text');
const updatedText = document.querySelector('#last-updated');
const detailView = document.querySelector('#detail-view');
const detailLogo = document.querySelector('#detail-logo');
const detailTicker = document.querySelector('#detail-ticker');
const detailName = document.querySelector('#detail-name');
const detailPrice = document.querySelector('#detail-price');
const detailChange = document.querySelector('#detail-change');
const detailHigh = document.querySelector('#detail-high');
const detailLow = document.querySelector('#detail-low');
const detailVolume = document.querySelector('#detail-volume');
const detailFavorite = document.querySelector('#detail-favorite');
const detailPriceSection = document.querySelector('.detail-price');
const detailStatusDot = document.querySelector('#detail-status-dot');
const detailStatus = document.querySelector('#detail-status');
const detailUpdated = document.querySelector('#detail-updated');
const chartCanvas = document.querySelector('#kline-chart');
const chartShell = document.querySelector('#chart-shell');
const chartStateElement = document.querySelector('#chart-state');
const chartStateText = document.querySelector('#chart-state-text');
const chartRetry = document.querySelector('#chart-retry');
const candleTime = document.querySelector('#candle-time');
const candleOpen = document.querySelector('#candle-open');
const candleHigh = document.querySelector('#candle-high');
const candleLow = document.querySelector('#candle-low');
const candleClose = document.querySelector('#candle-close');
const candleVolume = document.querySelector('#candle-volume');

function officialPrice(raw) {
  if (!raw || Number(raw) <= 0) return '--';
  let value = String(raw);
  if (!value.includes('.')) return `${value}.00`;
  while (value.endsWith('0') && value.split('.')[1].length > 2) value = value.slice(0, -1);
  if (value.split('.')[1].length === 1) value += '0';
  return value;
}

function compact(value) {
  if (value === undefined || value === null) return '--';
  const number = Number(value || 0);
  if (Math.abs(number) >= 1e9) return `${(number / 1e9).toFixed(2)}B USDT`;
  if (Math.abs(number) >= 1e6) return `${(number / 1e6).toFixed(2)}M USDT`;
  if (Math.abs(number) >= 1e3) return `${(number / 1e3).toFixed(2)}K USDT`;
  return `${number.toFixed(2)} USDT`;
}

function quoteFrom(raw, previous = {}) {
  const price = raw.c ?? raw.lastPrice ?? previous.price ?? '0';
  const open = Number(raw.o ?? raw.openPrice ?? 0);
  const change = raw.P ?? raw.priceChangePercent ?? (open ? ((Number(price) - open) / open) * 100 : 0);
  return {
    symbol: raw.s ?? raw.symbol,
    price: String(price),
    change: Number(change),
    open: String(raw.o ?? raw.openPrice ?? previous.open ?? '0'),
    high: String(raw.h ?? raw.highPrice ?? previous.high ?? '0'),
    low: String(raw.l ?? raw.lowPrice ?? previous.low ?? '0'),
    volume: String(raw.q ?? raw.quoteVolume ?? previous.volume ?? '0'),
    baseVolume: String(raw.v ?? raw.volume ?? previous.baseVolume ?? '0'),
    eventTime: Number(raw.E ?? raw.closeTime ?? Date.now()),
  };
}

function logoMarkup(stock, pickerLogo = false) {
  return `<span class="symbol-logo${pickerLogo ? ' picker-logo' : ''}"><img src="${stock.logo}" alt="${stock.name} logo" draggable="false" /></span>`;
}

function setStatus(state) {
  connectionState = state;
  const config = {
    connecting: ['连接中', '#f4b942'], live: ['实时', '#20c997'],
    reconnecting: ['重连中', '#f4b942'], offline: ['已离线', '#ff5c67'],
  }[state];
  statusText.textContent = config[0];
  statusText.style.color = config[1];
  statusDot.style.background = config[1];
  detailStatus.textContent = config[0];
  detailStatus.style.color = config[1];
  detailStatusDot.style.background = config[1];
}

function scheduleRender() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    renderWatchlist();
  }, 150);
}

function scheduleDetailRender() {
  if (detailView.hidden || detailRenderTimer) return;
  detailRenderTimer = setTimeout(() => {
    detailRenderTimer = null;
    renderDetailQuote();
    drawChart();
  }, 100);
}

function renderWatchlist() {
  // Keep the pressed card connected while the long-press timer is running.
  if (dragState) {
    renderAfterDrag = true;
    return;
  }

  updatedText.textContent = lastUpdated ? new Date(lastUpdated).toLocaleTimeString('zh-CN', { hour12: false }) : '';
  if (!favorites.length) {
    watchlist.innerHTML = '<div class="empty"><span>还没有关注的行情</span><button type="button" id="empty-add">添加关注</button></div>';
    document.querySelector('#empty-add').addEventListener('click', openPicker);
    return;
  }

  watchlist.innerHTML = favorites.map((symbol) => {
    const stock = stocks.find((item) => item.symbol === symbol);
    const quote = quotes.get(symbol);
    const change = quote?.change ?? 0;
    return `<article class="stock-card" data-symbol="${symbol}" tabindex="0" aria-label="${stock.ticker}，点击查看行情，长按后可拖动排序">
      <div class="stock-main">
        ${logoMarkup(stock)}
        <span class="identity"><strong>${stock.ticker}<small>/USDT</small></strong><span>${stock.name}</span></span>
        <span class="quote"><strong>${officialPrice(quote?.price)}<small>USDT</small></strong><span class="${change >= 0 ? 'positive' : 'negative'}">${change >= 0 ? '+' : ''}${change.toFixed(2)}%</span></span>
        <button class="remove" type="button" data-remove="${symbol}" title="取消关注" aria-label="取消关注 ${stock.ticker}">×</button>
      </div>
      <div class="metrics">
        <span class="metric"><span>24h 高</span><strong>${officialPrice(quote?.high)}<small> USDT</small></strong></span>
        <span class="metric"><span>24h 低</span><strong>${officialPrice(quote?.low)}<small> USDT</small></strong></span>
        <span class="metric"><span>成交额</span><strong>${compact(quote?.volume)}</strong></span>
      </div>
    </article>`;
  }).join('');

  document.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', () => toggleFavorite(button.dataset.remove));
  });
}

function persistFavorites() {
  localStorage.setItem(favoriteKey, JSON.stringify(favorites));
  localStorage.setItem(favoriteUpdatedKey, String(favoritesUpdatedAt));
}

function sameFavorites(left, right) {
  return left.length === right.length && left.every((symbol, index) => symbol === right[index]);
}

function commitFavorites() {
  favoritesUpdatedAt = Date.now();
  localRevision += 1;
  persistFavorites();
  renderWatchlist();
  renderDetailQuote();
  if (picker.open) renderPicker(stockSearch.value);
  enqueuePreferencePush();
}

function toggleFavorite(symbol) {
  favorites = favorites.includes(symbol) ? favorites.filter((item) => item !== symbol) : [...favorites, symbol];
  commitFavorites();
}

function renderPicker(query = '') {
  const needle = query.trim().toLowerCase();
  const filtered = stocks.filter((stock) => !needle || `${stock.ticker} ${stock.name}`.toLowerCase().includes(needle));
  stockList.innerHTML = filtered.map((stock) => `<div class="picker-row" data-symbol="${stock.symbol}">
    ${logoMarkup(stock, true)}<span class="picker-identity"><strong>${stock.ticker}<small>/USDT</small></strong><span>${stock.name}</span></span><button type="button" aria-label="${favorites.includes(stock.symbol) ? '取消' : '添加'} ${stock.ticker}">${favorites.includes(stock.symbol) ? '✓' : '+'}</button>
  </div>`).join('');
  document.querySelectorAll('.picker-row').forEach((row) => row.addEventListener('click', () => toggleFavorite(row.dataset.symbol)));
}

function openPicker() {
  stockSearch.value = '';
  renderPicker();
  picker.showModal();
  stockSearch.focus();
}

function chartPrice(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  const digits = Math.abs(number) >= 1000 ? 2 : Math.abs(number) >= 1 ? 4 : 6;
  return number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

function candleDate(timestamp, includeDate = true) {
  if (!Number.isFinite(timestamp)) return '--';
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: includeDate ? '2-digit' : undefined,
    day: includeDate ? '2-digit' : undefined,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function renderCandleReadout(candle) {
  candleTime.textContent = candle ? candleDate(candle.openTime) : '--';
  candleOpen.textContent = candle ? chartPrice(candle.open) : '--';
  candleHigh.textContent = candle ? chartPrice(candle.high) : '--';
  candleLow.textContent = candle ? chartPrice(candle.low) : '--';
  candleClose.textContent = candle ? chartPrice(candle.close) : '--';
  candleVolume.textContent = candle ? compact(candle.quoteVolume) : '--';
}

function renderDetailQuote() {
  if (!chartState.symbol) return;
  const stock = stocks.find((item) => item.symbol === chartState.symbol);
  const quote = quotes.get(chartState.symbol);
  if (!stock) return;

  const numericPrice = Number(quote?.price);
  if (Number.isFinite(numericPrice) && Number.isFinite(previousDetailPrice) && numericPrice !== previousDetailPrice) {
    detailPriceSection.classList.remove('tick-up', 'tick-down');
    void detailPriceSection.offsetWidth;
    detailPriceSection.classList.add(numericPrice > previousDetailPrice ? 'tick-up' : 'tick-down');
  }
  if (Number.isFinite(numericPrice)) previousDetailPrice = numericPrice;

  const change = quote?.change ?? 0;
  detailPrice.textContent = officialPrice(quote?.price);
  detailChange.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
  detailChange.className = change >= 0 ? 'positive' : 'negative';
  detailHigh.textContent = `${officialPrice(quote?.high)} USDT`;
  detailLow.textContent = `${officialPrice(quote?.low)} USDT`;
  detailVolume.textContent = compact(quote?.volume);
  detailUpdated.textContent = lastUpdated
    ? `更新 ${new Date(lastUpdated).toLocaleTimeString('zh-CN', { hour12: false })}`
    : '等待行情';
  const isFavorite = favorites.includes(chartState.symbol);
  detailFavorite.textContent = isFavorite ? '★' : '☆';
  detailFavorite.classList.toggle('is-favorite', isFavorite);
  detailFavorite.setAttribute('aria-label', `${isFavorite ? '取消关注' : '添加关注'} ${stock.ticker}`);
  detailFavorite.title = isFavorite ? '取消关注' : '添加关注';
}

function setChartStatus(status, message = '') {
  chartState.status = status;
  const visible = status !== 'ready';
  chartStateElement.hidden = !visible;
  chartStateText.textContent = message;
  chartRetry.hidden = status !== 'error';
}

async function loadCandles() {
  if (!chartState.symbol) return;
  const requestId = ++chartState.requestId;
  const symbol = chartState.symbol;
  const interval = chartState.interval;
  chartState.candles = [];
  chartState.hoveredIndex = null;
  chartState.pointerY = null;
  chartState.visibleCount = null;
  chartState.rightOffset = 0;
  chartState.pan = null;
  chartCanvas.classList.remove('panning');
  renderCandleReadout(null);
  setChartStatus('loading', '正在加载 K 线');
  drawChart();

  try {
    const rows = await fetchJson(`/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=120`);
    if (requestId !== chartState.requestId || symbol !== chartState.symbol || interval !== chartState.interval) return;
    chartState.candles = rows.map((row) => ({
      openTime: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      closeTime: Number(row[6]),
      quoteVolume: Number(row[7]),
    })).filter((candle) => Number.isFinite(candle.openTime) && Number.isFinite(candle.close));
    chartState.loadedAt = Date.now();
    if (!chartState.candles.length) {
      setChartStatus('empty', '暂无 K 线数据');
      renderCandleReadout(null);
    } else {
      setChartStatus('ready');
      renderCandleReadout(chartState.candles.at(-1));
    }
    drawChart();
  } catch {
    if (requestId !== chartState.requestId) return;
    setChartStatus('error', navigator.onLine ? 'K 线加载失败' : '网络已断开');
    drawChart();
  }
}

function openDetail(symbol) {
  const stock = stocks.find((item) => item.symbol === symbol);
  if (!stock) return;
  chartState.symbol = symbol;
  chartState.hoveredIndex = null;
  chartState.pointerY = null;
  chartState.visibleCount = null;
  chartState.rightOffset = 0;
  previousDetailPrice = Number(quotes.get(symbol)?.price);
  detailLogo.innerHTML = `<img src="${stock.logo}" alt="${stock.name} logo" draggable="false" />`;
  detailTicker.innerHTML = `${stock.ticker}<small>/USDT</small>`;
  detailName.textContent = stock.name;
  detailView.hidden = false;
  document.querySelectorAll('[data-interval]').forEach((button) => {
    button.classList.toggle('active', button.dataset.interval === chartState.interval);
  });
  renderDetailQuote();
  loadCandles();
  requestAnimationFrame(() => {
    drawChart();
    document.querySelector('#detail-back').focus({ preventScroll: true });
  });
}

function closeDetail() {
  if (detailView.hidden) return;
  const symbol = chartState.symbol;
  chartState.requestId += 1;
  chartState.symbol = null;
  chartState.candles = [];
  chartState.hoveredIndex = null;
  chartState.pointerY = null;
  chartState.visibleCount = null;
  chartState.rightOffset = 0;
  chartState.pan = null;
  chartCanvas.classList.remove('panning');
  detailView.hidden = true;
  previousDetailPrice = undefined;
  requestAnimationFrame(() => watchlist.querySelector(`[data-symbol="${symbol}"]`)?.focus({ preventScroll: true }));
}

function updateSelectedCandle(raw) {
  if (!chartState.symbol || raw.s !== chartState.symbol || raw.e !== 'trade' || !chartState.candles.length) return;
  const eventTime = Number(raw.T ?? raw.E ?? Date.now());
  if (eventTime < chartState.loadedAt) return;
  const duration = intervalDurations[chartState.interval];
  const openTime = Math.floor(eventTime / duration) * duration;
  const price = Number(raw.p);
  const baseVolume = Number(raw.q ?? 0);
  if (!Number.isFinite(price)) return;
  let candle = chartState.candles.at(-1);
  if (openTime < candle.openTime) return;
  if (openTime > candle.openTime) {
    candle = {
      openTime,
      closeTime: openTime + duration - 1,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: baseVolume,
      quoteVolume: baseVolume * price,
    };
    chartState.candles.push(candle);
    if (chartState.candles.length > 120) chartState.candles.shift();
    if (chartState.rightOffset > 0) chartState.rightOffset += 1;
  } else {
    candle.high = Math.max(candle.high, price);
    candle.low = Math.min(candle.low, price);
    candle.close = price;
    candle.volume += baseVolume;
    candle.quoteVolume += baseVolume * price;
  }
  if (chartState.hoveredIndex === null) renderCandleReadout(candle);
  scheduleDetailRender();
}

function visibleCandles(width) {
  const total = chartState.candles.length;
  if (!total) return { candles: [], offset: 0, count: 0, rightOffset: 0 };
  const automaticCount = Math.max(36, Math.floor((width - 70) / 4));
  const requestedCount = chartState.visibleCount ?? automaticCount;
  const count = Math.min(total, Math.max(Math.min(minimumVisibleCandles, total), Math.round(requestedCount)));
  const maxRightOffset = Math.max(0, total - count);
  const rightOffset = Math.max(0, Math.min(maxRightOffset, Math.round(chartState.rightOffset)));
  const offset = total - count - rightOffset;
  chartState.rightOffset = rightOffset;
  return { candles: chartState.candles.slice(offset, offset + count), offset, count, rightOffset };
}

function chartGeometry() {
  const bounds = chartCanvas.getBoundingClientRect();
  const left = 7;
  const right = 60;
  return { bounds, left, right, plotWidth: Math.max(1, bounds.width - left - right) };
}

function updateChartHover(event) {
  if (!chartState.candles.length || chartState.pan?.moved) return;
  const { bounds, left, plotWidth } = chartGeometry();
  const { candles, offset } = visibleCandles(bounds.width);
  if (!candles.length) return;
  const ratio = Math.max(0, Math.min(0.999999, (event.clientX - bounds.left - left) / plotWidth));
  const localIndex = Math.min(candles.length - 1, Math.floor(ratio * candles.length));
  chartState.hoveredIndex = offset + localIndex;
  chartState.pointerY = event.clientY - bounds.top;
  renderCandleReadout(chartState.candles[chartState.hoveredIndex]);
}

function finishChartPan(event) {
  const pan = chartState.pan;
  if (!pan || (event && event.pointerId !== pan.pointerId)) return;
  try { chartCanvas.releasePointerCapture(pan.pointerId); } catch { /* Pointer capture is optional. */ }
  chartState.pan = null;
  chartCanvas.classList.remove('panning');
  if (event?.type === 'pointerup') updateChartHover(event);
  drawChart();
}

function drawChart() {
  if (detailView.hidden) return;
  const bounds = chartCanvas.getBoundingClientRect();
  if (bounds.width < 10 || bounds.height < 10) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(bounds.width * ratio);
  const pixelHeight = Math.round(bounds.height * ratio);
  if (chartCanvas.width !== pixelWidth || chartCanvas.height !== pixelHeight) {
    chartCanvas.width = pixelWidth;
    chartCanvas.height = pixelHeight;
  }
  const context = chartCanvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, bounds.width, bounds.height);
  if (!chartState.candles.length) return;

  const width = bounds.width;
  const height = bounds.height;
  const left = 7;
  const right = 60;
  const top = 8;
  const bottom = 18;
  const plotRight = width - right;
  const priceBottom = Math.max(80, Math.floor(height * 0.7));
  const volumeTop = priceBottom + 12;
  const volumeBottom = height - bottom;
  const plotWidth = plotRight - left;
  const { candles, offset } = visibleCandles(width);
  const high = Math.max(...candles.map((candle) => candle.high));
  const low = Math.min(...candles.map((candle) => candle.low));
  const rawRange = high - low || Math.max(high * 0.002, 0.01);
  const maxPrice = high + rawRange * 0.08;
  const minPrice = low - rawRange * 0.08;
  const priceRange = maxPrice - minPrice;
  const maxVolume = Math.max(...candles.map((candle) => candle.quoteVolume), 1);
  const step = plotWidth / candles.length;
  const bodyWidth = Math.max(1, Math.min(5, step * 0.65));
  const priceY = (price) => top + ((maxPrice - price) / priceRange) * (priceBottom - top);

  context.strokeStyle = '#242b28';
  context.fillStyle = '#68736f';
  context.lineWidth = 1;
  context.font = '8px -apple-system, BlinkMacSystemFont, sans-serif';
  context.textBaseline = 'middle';
  for (let line = 0; line <= 3; line += 1) {
    const y = top + ((priceBottom - top) * line) / 3;
    context.beginPath();
    context.moveTo(left, Math.round(y) + 0.5);
    context.lineTo(plotRight, Math.round(y) + 0.5);
    context.stroke();
    const value = maxPrice - (priceRange * line) / 3;
    context.fillText(chartPrice(value), plotRight + 5, y);
  }

  candles.forEach((candle, index) => {
    const x = left + step * (index + 0.5);
    const rising = candle.close >= candle.open;
    const color = rising ? '#20c997' : '#ff5c67';
    const openY = priceY(candle.open);
    const closeY = priceY(candle.close);
    const highY = priceY(candle.high);
    const lowY = priceY(candle.low);
    context.strokeStyle = color;
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(Math.round(x) + 0.5, highY);
    context.lineTo(Math.round(x) + 0.5, lowY);
    context.stroke();
    context.fillRect(x - bodyWidth / 2, Math.min(openY, closeY), bodyWidth, Math.max(1, Math.abs(closeY - openY)));
    const volumeHeight = ((candle.quoteVolume || 0) / maxVolume) * Math.max(1, volumeBottom - volumeTop);
    context.globalAlpha = 0.55;
    context.fillRect(x - bodyWidth / 2, volumeBottom - volumeHeight, bodyWidth, volumeHeight);
    context.globalAlpha = 1;
  });

  context.fillStyle = '#68736f';
  context.textBaseline = 'bottom';
  [0, Math.floor((candles.length - 1) / 2), candles.length - 1].forEach((index, labelIndex) => {
    const x = left + step * (index + 0.5);
    const label = candleDate(candles[index].openTime, false);
    context.textAlign = labelIndex === 0 ? 'left' : labelIndex === 2 ? 'right' : 'center';
    context.fillText(label, x, height - 2);
  });

  const hovered = chartState.hoveredIndex;
  if (hovered === null || hovered < offset || hovered >= offset + candles.length) return;
  const localIndex = hovered - offset;
  const candle = candles[localIndex];
  const x = left + step * (localIndex + 0.5);
  const y = Math.max(top, Math.min(priceBottom, chartState.pointerY ?? priceY(candle.close)));
  context.save();
  context.setLineDash([3, 3]);
  context.strokeStyle = '#8c9793';
  context.beginPath();
  context.moveTo(x, top);
  context.lineTo(x, volumeBottom);
  context.moveTo(left, y);
  context.lineTo(plotRight, y);
  context.stroke();
  context.restore();
  const hoverPrice = maxPrice - ((y - top) / (priceBottom - top)) * priceRange;
  context.fillStyle = '#4a5551';
  context.fillRect(plotRight, y - 8, right, 16);
  context.fillStyle = '#f2f5f4';
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.fillText(chartPrice(hoverPrice), plotRight + 5, y);
}

function cancelLongPress() {
  if (!dragState) return;
  clearTimeout(dragState.timer);
  dragState.card.classList.remove('pressing');
  dragState = null;
  if (renderAfterDrag) {
    renderAfterDrag = false;
    renderWatchlist();
  }
}

function beginDrag(state) {
  if (dragState !== state || !state.card.isConnected) return;
  state.active = true;
  state.card.classList.remove('pressing');
  state.card.classList.add('dragging');
  watchlist.classList.add('sorting');
  try { state.card.setPointerCapture(state.pointerId); } catch { /* Pointer may have ended at the timer boundary. */ }
}

function dragInsertionPoint(clientY) {
  const cards = [...watchlist.querySelectorAll('.stock-card:not(.dragging)')];
  return cards.reduce((closest, card) => {
    const box = card.getBoundingClientRect();
    const offset = clientY - box.top - box.height / 2;
    return offset < 0 && offset > closest.offset ? { offset, card } : closest;
  }, { offset: Number.NEGATIVE_INFINITY, card: null }).card;
}

function handlePointerDown(event) {
  const card = event.target.closest('.stock-card');
  if (!card || dragState || event.target.closest('button, a, input') || (event.pointerType === 'mouse' && event.button !== 0)) return;
  dragState = {
    card,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    active: false,
  };
  card.classList.add('pressing');
  dragState.timer = setTimeout(() => beginDrag(dragState), 420);
}

function handlePointerMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  if (!dragState.active) {
    if (Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY) > 9) cancelLongPress();
    return;
  }

  event.preventDefault();
  const insertionPoint = dragInsertionPoint(event.clientY);
  if (insertionPoint) watchlist.insertBefore(dragState.card, insertionPoint);
  else watchlist.appendChild(dragState.card);

  const bounds = watchlist.getBoundingClientRect();
  if (event.clientY < bounds.top + 42) watchlist.scrollTop -= 10;
  else if (event.clientY > bounds.bottom - 42) watchlist.scrollTop += 10;
}

function finishDrag(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  const state = dragState;
  const selectedSymbol = state.card.dataset.symbol;
  clearTimeout(state.timer);
  state.card.classList.remove('pressing', 'dragging');
  watchlist.classList.remove('sorting');
  try { state.card.releasePointerCapture(state.pointerId); } catch { /* Capture is optional. */ }
  dragState = null;

  if (!state.active) {
    if (renderAfterDrag) {
      renderAfterDrag = false;
      renderWatchlist();
    }
    if (event.type === 'pointerup') openDetail(selectedSymbol);
    return;
  }
  const nextOrder = [...watchlist.querySelectorAll('.stock-card')].map((card) => card.dataset.symbol);
  if (!sameFavorites(favorites, nextOrder)) {
    favorites = nextOrder;
    commitFavorites();
  } else if (renderAfterDrag) {
    renderWatchlist();
  }
  renderAfterDrag = false;
}

async function fetchPreferenceJson(method = 'GET', body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(preferencesUrl, {
      method,
      body: body ? JSON.stringify(body) : undefined,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Preferences HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function enqueuePreferencePush() {
  preferencePushQueued = true;
  if (preferencePushInFlight) return;
  preferencePushInFlight = true;
  try {
    while (preferencePushQueued) {
      preferencePushQueued = false;
      const revision = localRevision;
      const outgoing = [...favorites];
      try {
        const result = await fetchPreferenceJson('PUT', { favorites: outgoing });
        if (revision === localRevision && sameFavorites(outgoing, favorites) && Number(result?.updatedAt) > 0) {
          favoritesUpdatedAt = Number(result.updatedAt);
          persistFavorites();
        }
      } catch { /* The widget remains fully usable with localStorage only. */ }
      if (revision !== localRevision) preferencePushQueued = true;
    }
  } finally {
    preferencePushInFlight = false;
  }
}

async function syncPreferences() {
  if (preferenceSyncInFlight || preferencePushInFlight || dragState) return;
  preferenceSyncInFlight = true;
  const revision = localRevision;
  try {
    const result = await fetchPreferenceJson();
    if (revision !== localRevision) {
      enqueuePreferencePush();
      return;
    }

    const remoteFavorites = normalizeFavorites(result?.favorites);
    const remoteUpdatedAt = Number(result?.updatedAt) || 0;
    if (remoteFavorites === null) {
      enqueuePreferencePush();
      return;
    }

    if (remoteUpdatedAt > favoritesUpdatedAt) {
      if (!sameFavorites(favorites, remoteFavorites)) {
        favorites = remoteFavorites;
        localRevision += 1;
        favoritesUpdatedAt = remoteUpdatedAt;
        persistFavorites();
        renderWatchlist();
        renderDetailQuote();
        if (picker.open) renderPicker(stockSearch.value);
      } else {
        favoritesUpdatedAt = remoteUpdatedAt;
        persistFavorites();
      }
    } else if (!sameFavorites(favorites, remoteFavorites) || favoritesUpdatedAt > remoteUpdatedAt) {
      enqueuePreferencePush();
    }
  } catch { /* The local website may be stopped; retry quietly on the next poll. */ }
  finally {
    preferenceSyncInFlight = false;
  }
}

async function fetchJson(path) {
  let lastError;
  for (const base of restBases) {
    try {
      const response = await fetch(`${base}${path}`, { cache: 'no-store' });
      if (!response.ok) {
        const error = new Error(`Binance HTTP ${response.status}`);
        error.terminal = response.status < 500;
        throw error;
      }
      return await response.json();
    } catch (error) {
      if (error.terminal) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

async function loadSnapshot() {
  try {
    const symbols = stocks.map((stock) => stock.symbol);
    for (const batch of [symbols.slice(0, 20), symbols.slice(20)]) {
      const rows = await fetchJson(`/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(batch))}`);
      rows.forEach((raw) => {
        const next = quoteFrom(raw, quotes.get(raw.symbol));
        if (next.eventTime >= (quotes.get(next.symbol)?.eventTime ?? 0)) quotes.set(next.symbol, next);
      });
    }
    lastUpdated = Date.now();
    scheduleRender();
    scheduleDetailRender();
  } catch {
    if (connectionState !== 'live') setStatus(navigator.onLine ? 'reconnecting' : 'offline');
  }
}

function connect() {
  if (!navigator.onLine) { setStatus('offline'); return; }
  clearTimeout(reconnectTimer);
  setStatus(reconnectAttempt ? 'reconnecting' : 'connecting');
  const streams = stocks.flatMap((stock) => [
    `${stock.symbol.toLowerCase()}@ticker`,
    `${stock.symbol.toLowerCase()}@trade`,
  ]).join('/');
  const current = new WebSocket(`${socketBases[reconnectAttempt % socketBases.length]}${streams}`);
  socket = current;
  current.onopen = () => { reconnectAttempt = 0; setStatus('live'); };
  current.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      const raw = message.data ?? message;
      if (raw.e === 'serverShutdown' || message.stream === '!serverShutdown') { current.close(); return; }
      if (!raw.s) return;
      const previous = quotes.get(raw.s);
      const next = raw.e === 'trade'
        ? previous
          ? { ...previous, price: String(raw.p), eventTime: Number(raw.E ?? raw.T ?? Date.now()) }
          : {
              symbol: raw.s, price: String(raw.p), change: 0, open: '0', high: '0', low: '0',
              volume: '0', baseVolume: '0', eventTime: Number(raw.E ?? raw.T ?? Date.now()),
            }
        : quoteFrom(raw, previous);
      if (!previous || next.eventTime >= previous.eventTime) quotes.set(next.symbol, next);
      updateSelectedCandle(raw);
      lastUpdated = Date.now();
      scheduleRender();
      scheduleDetailRender();
    } catch { /* Ignore one malformed event and keep the stream alive. */ }
  };
  current.onerror = () => current.close();
  current.onclose = () => {
    if (socket !== current) return;
    setStatus(navigator.onLine ? 'reconnecting' : 'offline');
    reconnectAttempt += 1;
    const delay = Math.min(30000, 1000 * 2 ** Math.min(reconnectAttempt, 5));
    reconnectTimer = setTimeout(async () => { await loadSnapshot(); connect(); }, delay + Math.random() * 400);
  };
}

function forceReconnect() {
  reconnectAttempt = 0;
  const previous = socket;
  socket = null;
  previous?.close();
  loadSnapshot();
  connect();
}

document.querySelector('#refresh').addEventListener('click', forceReconnect);
document.querySelector('#add').addEventListener('click', openPicker);
document.querySelector('#picker-close').addEventListener('click', () => picker.close());
stockSearch.addEventListener('input', () => renderPicker(stockSearch.value));
watchlist.addEventListener('pointerdown', handlePointerDown);
watchlist.addEventListener('keydown', (event) => {
  const card = event.target.closest('.stock-card');
  if (!card || !['Enter', ' '].includes(event.key)) return;
  event.preventDefault();
  openDetail(card.dataset.symbol);
});
window.addEventListener('pointermove', handlePointerMove, { passive: false });
window.addEventListener('pointerup', finishDrag);
window.addEventListener('pointercancel', finishDrag);
document.querySelector('#detail-back').addEventListener('click', closeDetail);
document.querySelector('#detail-refresh').addEventListener('click', () => {
  forceReconnect();
  loadCandles();
});
detailFavorite.addEventListener('click', () => {
  if (chartState.symbol) toggleFavorite(chartState.symbol);
});
document.querySelectorAll('[data-interval]').forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.interval === chartState.interval) return;
    chartState.interval = button.dataset.interval;
    document.querySelectorAll('[data-interval]').forEach((item) => item.classList.toggle('active', item === button));
    loadCandles();
  });
});
chartRetry.addEventListener('click', loadCandles);
chartCanvas.addEventListener('pointermove', (event) => {
  if (!chartState.candles.length) return;
  const pan = chartState.pan;
  if (pan && event.pointerId === pan.pointerId) {
    const deltaX = event.clientX - pan.startX;
    if (Math.abs(deltaX) >= 3) pan.moved = true;
    if (pan.moved) {
      event.preventDefault();
      const { bounds } = chartGeometry();
      const { count } = visibleCandles(bounds.width);
      const step = pan.plotWidth / Math.max(1, count);
      chartState.rightOffset = pan.startRightOffset + Math.round(deltaX / Math.max(1, step));
      chartState.hoveredIndex = null;
      chartState.pointerY = null;
      visibleCandles(bounds.width);
      drawChart();
      return;
    }
  }
  updateChartHover(event);
  drawChart();
});
chartCanvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !chartState.candles.length) return;
  const { bounds, plotWidth } = chartGeometry();
  const { rightOffset } = visibleCandles(bounds.width);
  chartState.pan = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startRightOffset: rightOffset,
    plotWidth,
    moved: false,
  };
  chartCanvas.classList.add('panning');
  try { chartCanvas.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
  event.preventDefault();
});
chartCanvas.addEventListener('pointerup', finishChartPan);
chartCanvas.addEventListener('pointercancel', finishChartPan);
chartCanvas.addEventListener('wheel', (event) => {
  if (!chartState.candles.length) return;
  event.preventDefault();
  const { bounds, left, plotWidth } = chartGeometry();
  const current = visibleCandles(bounds.width);
  const direction = event.deltaY > 0 ? 1 : -1;
  const delta = Math.max(2, Math.round(current.count * 0.16));
  const nextCount = Math.max(
    Math.min(minimumVisibleCandles, chartState.candles.length),
    Math.min(chartState.candles.length, current.count + direction * delta),
  );
  if (nextCount === current.count) return;

  const pointerRatio = Math.max(0, Math.min(1, (event.clientX - bounds.left - left) / plotWidth));
  const anchorIndex = current.offset + pointerRatio * Math.max(0, current.count - 1);
  const maxStart = chartState.candles.length - nextCount;
  const nextStart = Math.max(0, Math.min(maxStart, Math.round(anchorIndex - pointerRatio * Math.max(0, nextCount - 1))));
  chartState.visibleCount = nextCount;
  chartState.rightOffset = chartState.candles.length - nextCount - nextStart;
  updateChartHover(event);
  drawChart();
}, { passive: false });
chartCanvas.addEventListener('pointerleave', () => {
  if (chartState.pan) return;
  chartState.hoveredIndex = null;
  chartState.pointerY = null;
  renderCandleReadout(chartState.candles.at(-1));
  drawChart();
});
new ResizeObserver(drawChart).observe(chartShell);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || picker.open) return;
  closeDetail();
});
window.addEventListener('online', () => { forceReconnect(); syncPreferences(); });
window.addEventListener('offline', () => {
  setStatus('offline');
  if (!detailView.hidden && !chartState.candles.length) setChartStatus('error', '网络已断开');
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    forceReconnect();
    syncPreferences();
  }
});

renderWatchlist();
loadSnapshot();
connect();
syncPreferences();
setInterval(syncPreferences, 2000);
