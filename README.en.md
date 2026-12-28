# Stock Screener Dashboard

A web application for finding potentially undervalued stocks. It filters companies by minimum market capitalization, calculates RSI, and evaluates P/E, revenue growth, and analyst target price.

## Requirements

- Node.js 22 or newer
- Internet access (official exchange lists and Yahoo Finance)

## Installation

1. Open a terminal in the project directory.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Start the application:

   ```bash
   npm start
   ```

4. Open this address in a browser:

   ```text
   http://localhost:3002
   ```

The port can be changed in `.env`:

```text
PORT=3002
```

## Vercel

The project can be deployed to Vercel as a static dashboard with API routes.
On Vercel, analysis runs in small batches so it stays within the serverless
timeout. Results are kept only in the open page and disappear after reload.
Local `npm start` still provides persistent settings and results.
Sometimes the page needs to be refreshed. While analysis is loading, the
result count can move back by a few items and then forward again before all
results are loaded. This behavior is not perfect.

`.env.example` contains the default value. `.env` is listed in `.gitignore`, so it will not be committed to a Git repository.

On the first run, the application automatically creates a company list and analysis results. If saved results already exist, start the first analysis with the button in the dashboard.

### Automatic nightly analyses

When the server starts, it schedules a daily analysis at 02:00 Prague time for
NYSE, NYSE American, NASDAQ, Euronext, and LSE. If the server was not running at
that time, the analysis runs when the server starts next. Each configuration is
processed only once per day.

Analyses run sequentially and write to one current results file per exchange and
currency. Automatic scheduling can be disabled with
`DISABLE_SCHEDULED_ANALYSIS=1`.

## Exchange and market-cap settings

The top of the page lets you select an exchange and configure:

- **Market-cap currency** – for example `GBP`, `EUR`, `JPY`, `CNY`, `HKD`, or `INR`.
- **Minimum market capitalization** – entered directly in the selected exchange's currency.
- **Yahoo ticker suffix** – for example `.L` for London, `.DE` for XETRA, or `.T` for Tokyo.
- **Official list URL** – a direct CSV, JSON, or XLSX URL.
- **Maximum cache age (days)** – for example `30` for a monthly cache.

Click **Save settings** to store the values in `settings.json`. Changing the exchange, currency, market-cap threshold, or URL invalidates the old company list; the next analysis run downloads a new list.

Changing the exchange in the dropdown saves the settings automatically and immediately loads that exchange's existing results.

Table filters are saved separately for each exchange. Switching exchanges restores the most recently used values.

The analysis does not start automatically when the server starts. It starts only after clicking **Start new analysis**.

### Preconfigured sources

- NASDAQ: `https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt`
- NYSE: `https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt`
- NYSE American: `https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt`
- LSE / XLON: `https://docs.londonstockexchange.com/reports/instruments/latest.json`
- Euronext Paris: `https://live.euronext.com/en/product_directory/data/stocks-all-places/download?mics=XPAR`
- JPX: `https://www.jpx.co.jp/english/markets/statistics-equities/misc/tvdivq0000001vg2-att/data_e.xlsx`
- Shanghai: official SSE JSON API `getStockListData2.do`
- HKEX: `https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx`

There is no reliable direct endpoint that can be preconfigured for XETRA or BSE. For these exchanges, enter your own verified URL.

The application needs the **direct data-file URL**, not only the page URL. For example, LSE exposes a JSON file that the application automatically follows to the XLSX download.

### Official information pages

- [Nasdaq Trader Symbol Directory](https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt)
- [London Stock Exchange](https://www.londonstockexchange.com/en/reports/issuers-and-instruments)
- [Euronext Paris](https://live.euronext.com/en/products/equities/list)
- [Japan Exchange Group](https://www.jpx.co.jp/english/markets/statistics-equities/misc/01.html)
- [Shanghai Stock Exchange](https://query.sse.com.cn/security/stock/getStockListData2.do)
- [Hong Kong Exchanges](https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx)

## Filter explanations

### Minimum score

The application evaluates each company against four criteria:

- low Forward P/E,
- revenue growth,
- analyst target-price upside,
- low RSI.

Each fulfilled criterion adds 25 points:

- **50 points** – at least two criteria, basic selection.
- **75 points** – three of four criteria, a highly interesting stock.
- **100 points** – all four criteria.

### Maximum RSI

RSI measures price movement over the last 14 days on a scale from 0 to 100:

- **Below 30** – the stock is oversold and may be temporarily discounted.
- **30 to 70** – normal state without extreme movement.
- **Above 70** – the stock is overbought and may be overheated.

For example, **35** or **40** can find companies that have temporarily fallen in price.

### Maximum Forward P/E

Forward P/E compares the share price with expected earnings over the next 12 months:

- **Low number, for example below 15 to 20** – the stock is inexpensive relative to expected earnings.
- **High number, for example 50 or more** – the stock is expensive and investors expect rapid growth.

For example, **20** excludes expensive companies; for some banks or industrial companies, **12** may be more suitable.

### Minimum upside

Upside compares the current share price with the average analyst target price for the next 12 months.

If a stock is priced at 100 USD and analysts expect 125 USD, the upside is **+25 %**. A value of **15** or **20** selects companies with a larger expected increase.

## Example filter combinations

### Low-priced companies in a temporary discount

- Minimum score: `75+ points`
- Max RSI: `35`
- Max Forward P/E: `18`
- Min upside: `15`

### Largest expected growth

- Minimum score: `75+ points`
- Max RSI: *(leave blank)*
- Max Forward P/E: `25`
- Min upside: `30`

## Controls

- **Start new analysis** – starts or refreshes the analysis.
- **Stop analysis** – stops a running analysis.
- The `Ticker / Name`, `Minimum score`, `Max RSI`, `Max Forward P/E`, and `Min upside` controls filter the table.
- Click a table heading to sort results.
- The `Yahoo` button opens the stock detail on Yahoo Finance.

## Important files

- `settings.json` – saved exchange, currency, market-cap, and cache settings.
- `tickers_cache/` – separate company lists for each exchange, currency, and market-cap threshold.
- `tickers_cache.json` – legacy global file; on first startup it is moved into `tickers_cache/`.
- `results/` – one current results file for each exchange and currency; changing the market-cap threshold overwrites that file.
- `results.json` – legacy file; on first startup it is automatically moved into `results/`.

## Disclaimer

This application is an analytical tool, not investment advice. Verify current data and company news before making an investment decision.

Czech guide: [README.cs.md](README.cs.md)
