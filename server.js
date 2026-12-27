require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const YahooFinance = require('yahoo-finance2').default;
const { RSI } = require('technicalindicators');
const readXlsxFile = require('read-excel-file/node');
const { parse } = require('csv-parse/sync');

const app = express();
const PORT = Number(process.env.PORT) || 3002;
const IS_SERVERLESS = process.env.VERCEL === '1';

// Servírování složky public (automaticky načte public/index.html)
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  etag: false,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-store');
  }
}));
app.use(express.json());

const yahooFinance = new YahooFinance({
  suppressNotices: ['yahooSurvey']
});

const TICKER_CACHE_DIR = path.join(__dirname, 'tickers_cache');
const LEGACY_CACHE_FILE = path.join(__dirname, 'tickers_cache.json');
const RESULTS_DIR = path.join(__dirname, 'results');
const LEGACY_RESULTS_FILE = path.join(__dirname, 'results.json');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const TICKER_CACHE_VERSION = 2;

const EXCHANGE_DEFAULTS = {
  NASDAQ: {
    name: 'NASDAQ',
    currency: 'USD',
    tickerSuffix: '',
    sourceUrl: 'https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt'
  },
  NYSE: {
    name: 'New York Stock Exchange',
    currency: 'USD',
    tickerSuffix: '',
    sourceUrl: 'https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt'
  },
  LSE: {
    name: 'London Stock Exchange',
    currency: 'GBP',
    tickerSuffix: '.L',
    sourceUrl: 'https://docs.londonstockexchange.com/reports/instruments/latest.json'
  },
  XETRA: { name: 'XETRA', currency: 'EUR', tickerSuffix: '.DE' },
  Euronext: {
    name: 'Euronext',
    currency: 'EUR',
    tickerSuffix: '.PA',
    sourceUrl: 'https://live.euronext.com/en/product_directory/data/stocks-all-places/download?mics=XPAR'
  },
  XJPX: {
    name: 'Tokyo Stock Exchange',
    currency: 'JPY',
    tickerSuffix: '.T',
    sourceUrl: 'https://www.jpx.co.jp/english/markets/statistics-equities/misc/tvdivq0000001vg2-att/data_e.xlsx'
  },
  XSHG: {
    name: 'Shanghai Stock Exchange',
    currency: 'CNY',
    tickerSuffix: '.SS',
    sourceUrl: 'https://query.sse.com.cn/security/stock/getStockListData2.do?isPagination=true&stockCode=&csrcCode=&areaName=&stockType=1&pageHelp.cacheSize=1&pageHelp.beginPage=1&pageHelp.pageSize=1000&pageHelp.pageNo=1&pageHelp.endPage=1&pageHelp.total=0'
  },
  XLON: {
    name: 'London Stock Exchange (MIC)',
    currency: 'GBP',
    tickerSuffix: '.L',
    sourceUrl: 'https://docs.londonstockexchange.com/reports/instruments/latest.json'
  },
  XHKG: {
    name: 'Hong Kong Stock Exchange',
    currency: 'HKD',
    tickerSuffix: '.HK',
    sourceUrl: 'https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx'
  },
  XBOM: { name: 'Bombay Stock Exchange', currency: 'INR', tickerSuffix: '.BO' }
};

const DEFAULT_SETTINGS = {
  activeExchange: 'LSE',
  cacheMaxAgeDays: 30,
  exchangeSettings: Object.fromEntries(
    Object.entries(EXCHANGE_DEFAULTS).map(([id, exchange]) => [
      id,
      {
        minMarketCap: 100000000,
        currency: exchange.currency,
        tickerSuffix: exchange.tickerSuffix,
        sourceUrl: exchange.sourceUrl || '',
        analysisFilters: {
          search: '',
          minScore: 50,
          maxRsi: '',
          maxPe: '',
          minUpside: ''
        }
      }
    ])
  )
};

function loadSettings() {
  if (!fs.existsSync(SETTINGS_FILE)) return { ...DEFAULT_SETTINGS };

  try {
    const savedSettings = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
    const savedCacheAge = Number(savedSettings.cacheMaxAgeDays);
    const exchangeSettings = {};

    for (const [id, defaults] of Object.entries(EXCHANGE_DEFAULTS)) {
      const savedExchange = savedSettings.exchangeSettings?.[id] || {};
      const savedMarketCap = Number(savedExchange.minMarketCap);
      exchangeSettings[id] = {
        minMarketCap: Number.isFinite(savedMarketCap) && savedMarketCap >= 0
          ? savedMarketCap
          : 100000000,
        currency: typeof savedExchange.currency === 'string'
          ? savedExchange.currency
          : defaults.currency,
        tickerSuffix: id === 'NASDAQ' || id === 'NYSE'
          ? ''
          : typeof savedExchange.tickerSuffix === 'string'
            ? savedExchange.tickerSuffix
            : defaults.tickerSuffix,
        sourceUrl: typeof savedExchange.sourceUrl === 'string' && savedExchange.sourceUrl
          ? savedExchange.sourceUrl
          : defaults.sourceUrl || '',
        analysisFilters: {
          search: typeof savedExchange.analysisFilters?.search === 'string'
            ? savedExchange.analysisFilters.search
            : '',
          minScore: Number(savedExchange.analysisFilters?.minScore) || 50,
          maxRsi: savedExchange.analysisFilters?.maxRsi ?? '',
          maxPe: savedExchange.analysisFilters?.maxPe ?? '',
          minUpside: savedExchange.analysisFilters?.minUpside ?? ''
        }
      };
    }

    return {
      activeExchange: EXCHANGE_DEFAULTS[savedSettings.activeExchange]
        ? savedSettings.activeExchange
        : DEFAULT_SETTINGS.activeExchange,
      cacheMaxAgeDays: Number.isFinite(savedCacheAge) && savedCacheAge > 0
        ? savedCacheAge
        : DEFAULT_SETTINGS.cacheMaxAgeDays,
      exchangeSettings
    };
  } catch (error) {
    console.error('Chyba při načítání nastavení:', error.message);
    return { ...DEFAULT_SETTINGS };
  }
}

let settings = loadSettings();

let isRunning = false;
let runGeneration = 0;
const EMPTY_STATE = {
  status: 'Připraveno ke spuštění',
  progress: 0,
  lastUpdated: '-',
  stocks: []
};

function getResultFile() {
  const exchange = settings.activeExchange;
  const exchangeSettings = settings.exchangeSettings[exchange];
  const safeExchange = exchange.replace(/[^a-z0-9_-]/gi, '_');
  const safeCurrency = exchangeSettings.currency.replace(/[^a-z0-9_-]/gi, '_');
  const safeMarketCap = String(exchangeSettings.minMarketCap).replace(/[^0-9]/g, '');
  return path.join(
    RESULTS_DIR,
    `${safeExchange}-${safeCurrency}-${safeMarketCap}.json`
  );
}

function getResultMetadata() {
  const exchange = settings.activeExchange;
  const exchangeSettings = settings.exchangeSettings[exchange];
  return {
    exchange,
    currency: exchangeSettings.currency,
    minMarketCap: exchangeSettings.minMarketCap
  };
}

function loadCurrentState() {
  const resultFile = getResultFile();
  let sourceFile = fs.existsSync(resultFile) ? resultFile : null;

  if (!sourceFile && !IS_SERVERLESS && fs.existsSync(LEGACY_RESULTS_FILE)) {
    try {
      fs.mkdirSync(RESULTS_DIR, { recursive: true });
      const legacyState = JSON.parse(
        fs.readFileSync(LEGACY_RESULTS_FILE, 'utf-8')
      );
      fs.writeFileSync(
        resultFile,
        JSON.stringify({ ...legacyState, ...getResultMetadata() }, null, 2)
      );
      fs.unlinkSync(LEGACY_RESULTS_FILE);
      sourceFile = resultFile;
    } catch (error) {
      console.error('Chyba při migraci výsledků:', error.message);
    }
  }

  if (!sourceFile) {
    return { ...EMPTY_STATE, ...getResultMetadata() };
  }

  try {
    const loadedState = JSON.parse(fs.readFileSync(sourceFile, 'utf-8'));
    const metadata = getResultMetadata();
    const matchesMetadata =
      loadedState.exchange === metadata.exchange &&
      loadedState.currency === metadata.currency &&
      loadedState.minMarketCap === metadata.minMarketCap;

    if (!matchesMetadata) {
      return { ...EMPTY_STATE, ...metadata };
    }

    return {
      ...loadedState,
      ...metadata,
      status: 'Hotovo (načteno z disku)'
    };
  } catch (error) {
    console.error('Chyba při načítání výsledků:', error.message);
    return { ...EMPTY_STATE, ...getResultMetadata() };
  }
}

function saveCurrentState() {
  if (IS_SERVERLESS) return;

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(
    getResultFile(),
    JSON.stringify({ ...currentState, ...getResultMetadata() }, null, 2)
  );
}

function getTickerCacheFile() {
  const exchange = settings.activeExchange;
  const exchangeSettings = settings.exchangeSettings[exchange];
  const safeExchange = exchange.replace(/[^a-z0-9_-]/gi, '_');
  const safeCurrency = exchangeSettings.currency.replace(/[^a-z0-9_-]/gi, '_');
  const safeMarketCap = String(exchangeSettings.minMarketCap).replace(/[^0-9]/g, '');
  return path.join(
    TICKER_CACHE_DIR,
    `${safeExchange}-${safeCurrency}-${safeMarketCap}.json`
  );
}

function migrateLegacyTickerCache() {
  if (IS_SERVERLESS) return;

  const cacheFile = getTickerCacheFile();
  if (fs.existsSync(cacheFile) || !fs.existsSync(LEGACY_CACHE_FILE)) {
    return;
  }

  try {
    const legacyCache = JSON.parse(
      fs.readFileSync(LEGACY_CACHE_FILE, 'utf-8')
    );
    const metadata = getResultMetadata();

    if (
      legacyCache.exchange === metadata.exchange &&
      legacyCache.currency === metadata.currency &&
      legacyCache.minMarketCap === metadata.minMarketCap
    ) {
      fs.mkdirSync(TICKER_CACHE_DIR, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(legacyCache, null, 2));
      fs.unlinkSync(LEGACY_CACHE_FILE);
    }
  } catch (error) {
    console.error('Chyba při migraci ticker cache:', error.message);
  }
}

let currentState = loadCurrentState();

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const TICKER_ALIASES = [
  'ticker', 'symbol', 'epic', 'tidm', 'ric', 'code', 'instrument', 'scrip',
  'security code', 'security_code_a', 'stock code', 'local code', 'scrip code',
  'instrument code', 'ticker symbol'
];

function extractTicker(row) {
  const entry = Object.entries(row).find(([key]) =>
    TICKER_ALIASES.includes(key.trim().toLowerCase())
  );
  return entry ? String(entry[1]).trim() : '';
}

function rowsToTickers(rows, tickerSuffix, listingExchange) {
  const tickers = rows
    .filter(row => {
      if (!listingExchange) return true;
      const rowExchange = Object.entries(row).find(([key]) =>
        key.trim().toLowerCase() === 'listing exchange'
      )?.[1];
      const isEtf = Object.entries(row).find(([key]) =>
        key.trim().toLowerCase() === 'etf'
      )?.[1];
      const isTestIssue = Object.entries(row).find(([key]) =>
        key.trim().toLowerCase() === 'test issue'
      )?.[1];
      return (
        String(rowExchange || '').trim() === listingExchange &&
        String(isEtf || '').trim() === 'N' &&
        String(isTestIssue || '').trim() === 'N'
      );
    })
    .map(extractTicker)
    .filter(Boolean)
    .map(ticker => ticker.includes('.') ? ticker : `${ticker}${tickerSuffix}`)
    .filter(ticker => /^[A-Z0-9][A-Z0-9.^=-]*$/i.test(ticker));

  return [...new Set(tickers)];
}

function normalizeMarketCap(quote, targetCurrency) {
  if (!quote?.marketCap) return null;

  const quoteCurrency = quote.currency;
  if (targetCurrency === 'GBP' && (quoteCurrency === 'GBp' || quoteCurrency === 'GBX')) {
    return {
      currency: 'GBP',
      marketCap: quote.marketCap / 100
    };
  }

  return {
    currency: quoteCurrency,
    marketCap: quote.marketCap
  };
}

async function getOfficialTickers(sourceUrl, tickerSuffix, listingExchange) {
  const headers = sourceUrl.includes('query.sse.com.cn')
    ? {
        Referer: 'https://www.sse.com.cn/',
        'User-Agent': 'Mozilla/5.0'
      }
    : undefined;
  const response = await fetch(sourceUrl, { headers });
  if (!response.ok) throw new Error(`HTTP chyba ${response.status}`);

  const contentType = response.headers.get('content-type') || '';
  const buffer = Buffer.from(await response.arrayBuffer());
  const text = buffer.toString('utf-8');
  let rows = [];

  if (contentType.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
    const parsed = JSON.parse(text);
    const data = Array.isArray(parsed)
      ? parsed
      : parsed.Data || parsed.data || parsed.pageHelp?.data || parsed.tickers || [];

    if (data.length > 0 && typeof data[0] === 'string') {
      return rowsToTickers(data.map(ticker => ({ ticker })), tickerSuffix);
    }

    if (data.length > 0 && data[0]?.downloadLink) {
      return getOfficialTickers(data[0].downloadLink, tickerSuffix, listingExchange);
    }

    rows = data;
  } else if (sourceUrl.toLowerCase().includes('.xlsx') || contentType.includes('spreadsheet')) {
    const sheets = await readXlsxFile(buffer);
    const sheet = sheets.find(item => item.sheet.includes('All Equity')) || sheets[0];
    const matrix = sheet.data;
    const headerIndex = matrix.findIndex(row =>
      row.some(value =>
        TICKER_ALIASES.includes(String(value || '').trim().toLowerCase())
      )
    );
    if (headerIndex < 0) {
      throw new Error('V XLSX souboru nebyl nalezen sloupec tickeru.');
    }
    const headers = matrix[headerIndex].map(value => String(value).trim());
    const dataRows = matrix.slice(headerIndex + 1);
    rows = dataRows.map(values =>
      Object.fromEntries(headers.map((header, index) => [header, values[index]]))
    );
  } else {
    const lines = text.split(/\r?\n/);
    const headerIndex = lines.findIndex(line =>
      /(^|[;,|])\s*(symbol|ticker|tidm|stock code|local code)\s*([;,|]|$)/i.test(line)
    );
    if (headerIndex < 0) {
      throw new Error('V CSV souboru nebyl nalezen sloupec tickeru.');
    }
    const delimiter = lines[headerIndex]?.includes('|')
      ? '|'
      : lines[headerIndex]?.includes(';')
        ? ';'
        : ',';
    rows = parse(lines.slice(headerIndex).join('\n'), {
      delimiter,
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true
    });
  }

  return rowsToTickers(rows, tickerSuffix, listingExchange);
}

async function getMarketTickers() {
  const activeSettings = settings;
  const exchange = activeSettings.activeExchange;
  const exchangeSettings = activeSettings.exchangeSettings[exchange];
  const cacheFile = getTickerCacheFile();
  migrateLegacyTickerCache();

  if (fs.existsSync(cacheFile)) {
    const stats = fs.statSync(cacheFile);
    const ageInDays = (Date.now() - stats.mtimeMs) / (1000 * 60 * 60 * 24);
    let cachedData;
    try {
      cachedData = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
    } catch (error) {
      console.error('Chyba při načítání cache:', error.message);
    }

    if (cachedData) {
      const tickers = Array.isArray(cachedData) ? cachedData : cachedData.tickers;
      const cachedMarketCap = Array.isArray(cachedData) ? null : cachedData.minMarketCap;
      const cachedExchange = Array.isArray(cachedData) ? null : cachedData.exchange;
      const cachedCurrency = Array.isArray(cachedData) ? null : cachedData.currency;
      const cacheVersion = Array.isArray(cachedData) ? null : cachedData.dataVersion;

      if (
        cacheVersion === TICKER_CACHE_VERSION &&
        cachedMarketCap === exchangeSettings.minMarketCap &&
        cachedExchange === exchange &&
        cachedCurrency === exchangeSettings.currency &&
        ageInDays < activeSettings.cacheMaxAgeDays &&
        tickers?.length > 0
      ) {
        return tickers;
      }
    } else {
      fs.unlinkSync(cacheFile);
    }
  }

  currentState.status = `Stahuji seznam firem z ${EXCHANGE_DEFAULTS[exchange].name}...`;

  try {
    if (!exchangeSettings.sourceUrl) {
      throw new Error(`Chybí URL oficiálního seznamu pro ${exchange}.`);
    }

    const rawTickers = await getOfficialTickers(
      exchangeSettings.sourceUrl,
      exchangeSettings.tickerSuffix,
      exchange === 'NASDAQ' ? 'Q' : exchange === 'NYSE' ? 'N' : null
    );

    const filteredTickers = [];
    const batchSize = 100;

    for (let i = 0; i < rawTickers.length; i += batchSize) {
      const batch = rawTickers.slice(i, i + batchSize);
      currentState.status = `Filtruji velké firmy (${Math.min(i + batchSize, rawTickers.length)}/${rawTickers.length})...`;

      try {
        const quotes = await yahooFinance.quote(batch);
        for (const q of quotes) {
          const normalized = normalizeMarketCap(q, exchangeSettings.currency);
          if (
            normalized &&
            normalized.currency === exchangeSettings.currency &&
            normalized.marketCap >= exchangeSettings.minMarketCap
          ) {
            filteredTickers.push(q.symbol);
          }
        }
      } catch (e) {}
      await sleep(200);
    }

    if (!IS_SERVERLESS && filteredTickers.length > 0) {
      fs.mkdirSync(TICKER_CACHE_DIR, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify({
        dataVersion: TICKER_CACHE_VERSION,
        exchange,
        currency: exchangeSettings.currency,
        minMarketCap: exchangeSettings.minMarketCap,
        tickers: filteredTickers
      }, null, 2));
    }
    return filteredTickers;
  } catch (error) {
    console.error('Chyba při stahování seznamu:', error.message);
    return [];
  }
}

async function analyzeStock(symbol) {
  try {
    const quote = await yahooFinance.quoteSummary(symbol, {
      modules: ['financialData', 'defaultKeyStatistics', 'price']
    });

    const currentPrice = quote.price?.regularMarketPrice;
    const companyName = quote.price?.shortName || symbol;
    const targetPrice = quote.financialData?.targetMeanPrice;
    const peRatio = quote.defaultKeyStatistics?.forwardPE;
    const revenueGrowth = quote.financialData?.revenueGrowth;

    if (!currentPrice) return null;

    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - 100);

    const chartData = await yahooFinance.chart(symbol, {
      period1: startDate.toISOString().split('T')[0],
      period2: endDate.toISOString().split('T')[0],
      interval: '1d'
    });

    const quotes = chartData.quotes || [];
    if (quotes.length < 50) return null;

    const closePrices = quotes.map(day => day.close).filter(price => price != null);
    const rsiValues = RSI.calculate({ values: closePrices, period: 14 });
    const currentRSI = rsiValues[rsiValues.length - 1];

    let score = 0;
    let reasons = [];

    if (peRatio && peRatio > 0 && peRatio < 20) {
      score += 25;
      reasons.push(`Nízké P/E (${peRatio.toFixed(1)})`);
    }
    if (revenueGrowth && revenueGrowth > 0.10) {
      score += 25;
      reasons.push(`Růst tržeb +${(revenueGrowth * 100).toFixed(1)} %`);
    }
    const upside = targetPrice ? ((targetPrice - currentPrice) / currentPrice) : 0;
    if (upside > 0.15) {
      score += 25;
      reasons.push(`Potenciál +${(upside * 100).toFixed(1)} %`);
    }
    if (currentRSI && currentRSI < 40) {
      score += 25;
      reasons.push(`Nízké RSI (${currentRSI.toFixed(1)})`);
    }

    return {
      symbol,
      name: companyName,
      price: currentPrice,
      score,
      rsi: currentRSI ? Number(currentRSI.toFixed(1)) : null,
      pe: peRatio ? Number(peRatio.toFixed(1)) : null,
      upside: upside ? Number((upside * 100).toFixed(1)) : 0,
      reasons
    };
  } catch (error) {
    return null;
  }
}

async function startScreenerProcess() {
  if (isRunning) return;
  isRunning = true;
  const generation = runGeneration;
  currentState.progress = 0;
  currentState.status = 'Inicializuji analýzu...';

  const tickers = await getMarketTickers();
  if (generation !== runGeneration) {
    isRunning = false;
    return;
  }

  if (tickers.length === 0) {
    currentState.status = 'Chyba: Nepodařilo se načíst seznam akcií.';
    isRunning = false;
    return;
  }

  const newResults = [];

  for (let i = 0; i < tickers.length; i++) {
    if (!isRunning || generation !== runGeneration) {
      currentState.status = 'Analýza zastavena uživatelem';
      break;
    }

    const symbol = tickers[i];
    currentState.status = `Analyzuji [${i + 1}/${tickers.length}]: ${symbol}`;
    currentState.progress = Math.round(((i + 1) / tickers.length) * 100);

    const data = await analyzeStock(symbol);
    if (generation !== runGeneration) {
      isRunning = false;
      return;
    }

    if (data) {
      newResults.push(data);
      newResults.sort((a, b) => b.score - a.score);
      currentState.stocks = newResults;
    }

    if (i % 20 === 0 || i === tickers.length - 1) {
      currentState.lastUpdated = new Date().toLocaleString('cs-CZ');
      saveCurrentState();
    }

    await sleep(300);
  }

  if (isRunning) {
    currentState.status = 'Analýza dokončena';
    currentState.lastUpdated = new Date().toLocaleString('cs-CZ');
    saveCurrentState();
  }
  isRunning = false;
}

app.get('/api/results', (req, res) => {
  res.json({ ...currentState, isRunning });
});

app.get('/api/config', (req, res) => {
  res.json({ ...settings, exchanges: EXCHANGE_DEFAULTS });
});

app.post('/api/config', (req, res) => {
  const body = req.body || {};
  const activeExchange = body.activeExchange;
  const exchangeConfig = body.exchangeConfig || {};
  const minMarketCap = Number(exchangeConfig.minMarketCap);
  const cacheMaxAgeDays = Number(body.cacheMaxAgeDays);
  const currency = String(exchangeConfig.currency || '').trim().toUpperCase();
  const tickerSuffix = String(exchangeConfig.tickerSuffix || '').trim();
  const sourceUrl = String(exchangeConfig.sourceUrl || '').trim();
  const analysisFilters = exchangeConfig.analysisFilters || {};

  if (
    !EXCHANGE_DEFAULTS[activeExchange] ||
    !Number.isFinite(minMarketCap) ||
    minMarketCap < 0 ||
    !Number.isFinite(cacheMaxAgeDays) ||
    cacheMaxAgeDays <= 0 ||
    !/^[A-Z]{3}$/.test(currency) ||
    !/^(\.[A-Z0-9]+)?$/.test(tickerSuffix) ||
    (sourceUrl !== '' && !/^https?:\/\/[^\s]+$/i.test(sourceUrl))
  ) {
    return res.status(400).json({
      error: 'Nastavení burzy je neplatné. Zkontrolujte kapitalizaci, měnu, příponu tickeru, URL a stáří cache.'
    });
  }

  settings = {
    activeExchange,
    cacheMaxAgeDays,
    exchangeSettings: {
      ...settings.exchangeSettings,
      [activeExchange]: {
        minMarketCap,
        currency,
        tickerSuffix: activeExchange === 'NASDAQ' || activeExchange === 'NYSE'
          ? ''
          : tickerSuffix,
        sourceUrl,
        analysisFilters: {
          search: String(analysisFilters.search || ''),
          minScore: Number(analysisFilters.minScore) || 50,
          maxRsi: analysisFilters.maxRsi ?? '',
          maxPe: analysisFilters.maxPe ?? '',
          minUpside: analysisFilters.minUpside ?? ''
        }
      }
    }
  };
  if (!IS_SERVERLESS) {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  }
  runGeneration += 1;
  isRunning = false;
  currentState = loadCurrentState();
  res.json({ ...settings, exchanges: EXCHANGE_DEFAULTS });
});

app.post('/api/filters', (req, res) => {
  const body = req.body || {};
  const exchange = settings.activeExchange;
  const analysisFilters = body.analysisFilters || {};

  settings.exchangeSettings[exchange].analysisFilters = {
    search: String(analysisFilters.search || ''),
    minScore: Number(analysisFilters.minScore) || 50,
    maxRsi: analysisFilters.maxRsi ?? '',
    maxPe: analysisFilters.maxPe ?? '',
    minUpside: analysisFilters.minUpside ?? ''
  };
  if (!IS_SERVERLESS) {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  }
  res.json(settings.exchangeSettings[exchange].analysisFilters);
});

app.post('/api/start', (req, res) => {
  if (IS_SERVERLESS) {
    getMarketTickers()
      .then((tickers) => {
        if (tickers.length === 0) {
          return res.status(503).json({
            error: 'Nepodařilo se načíst seznam akcií.'
          });
        }

        res.json({
          serverless: true,
          tickers,
          status: 'Připraveno k analýze',
          progress: 0,
          stocks: []
        });
      })
      .catch((error) => {
        console.error('Chyba při inicializaci analýzy:', error.message);
        res.status(500).json({ error: 'Analýzu se nepodařilo inicializovat.' });
      });
    return;
  }

  if (!isRunning) {
    startScreenerProcess();
  }
  res.json({ ok: true });
});

app.post('/api/analyze-batch', async (req, res) => {
  if (!IS_SERVERLESS) {
    return res.status(404).json({ error: 'Endpoint je dostupný pouze na Vercelu.' });
  }

  const symbols = Array.isArray(req.body?.symbols)
    ? req.body.symbols.slice(0, 10)
    : [];

  if (
    symbols.length === 0 ||
    symbols.some(symbol =>
      typeof symbol !== 'string' ||
      !/^[A-Z0-9][A-Z0-9.^=-]*$/i.test(symbol)
    )
  ) {
    return res.status(400).json({ error: 'Neplatný seznam tickerů.' });
  }

  const stocks = [];
  for (const symbol of symbols) {
    const stock = await analyzeStock(symbol);
    if (stock) stocks.push(stock);
  }

  res.json({ stocks });
});

app.post('/api/stop', (req, res) => {
  isRunning = false;
  res.json({ ok: true });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Webové rozhraní běží na: http://localhost:${PORT}`);
  });
}

module.exports = app;