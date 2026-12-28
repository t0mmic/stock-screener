# Stock Screener Dashboard

Webová aplikace pro hledání potenciálně podhodnocených akcií. Filtruje firmy podle minimální tržní kapitalizace, vypočítává RSI a hodnotí P/E, růst tržeb a cílovou cenu analytiků.

## Požadavky

- Node.js 22 nebo novější
- Přístup k internetu (oficiální seznamy burz a Yahoo Finance)

## Instalace

1. Otevřete terminál ve složce projektu.
2. Nainstalujte závislosti:

   ```bash
   npm install
   ```

3. Spusťte aplikaci:

   ```bash
   npm start
   ```

4. Otevřete v prohlížeči:

   ```text
   http://localhost:3002
   ```

Port lze změnit v souboru `.env`:

```text
PORT=3002
```

## Vercel

Projekt lze nasadit na Vercel jako statický dashboard s API routami. Analýza
se na Vercelu provádí po menších dávkách, aby nepřekročila serverless timeout.
Výsledky jsou uchovány pouze v otevřené stránce a po obnovení stránky zmizí.
Lokální `npm start` stále nabízí trvalé ukládání nastavení a výsledků.
Někdy je nutné stránku obnovit. Při načítání analýzy se počet výsledků může
vrátit o pár kusů zpět a zase se o něco posunout vpřed, než se načte vše.
Toto chování není dokonalé.

Soubor `.env.example` obsahuje výchozí hodnotu. `.env` je v `.gitignore`, takže se nebude ukládat do Git repozitáře.

Při prvním spuštění se automaticky vytvoří seznam firem a výsledky analýzy. Pokud už jsou uložené výsledky, první analýzu je nutné spustit tlačítkem v rozhraní.

### Automatické noční analýzy

Při spuštění serveru se pro burzy NYSE, NYSE American, NASDAQ, Euronext a LSE
nastaví denní analýza ve 2:00 podle pražského času. Pokud server v tu dobu neběžel,
analýza se spustí při dalším spuštění serveru. Jedna konfigurace se zpracuje jen
jednou za daný den.

Analýzy probíhají postupně a zapisují se do jednoho aktuálního souboru pro burzu
a měnu. Automatické spouštění lze vypnout proměnnou
`DISABLE_SCHEDULED_ANALYSIS=1`.

## Nastavení burzy a kapitalizace

V horní části stránky lze vybrat burzu a nastavit:

- **Měnu kapitalizace** – například `GBP`, `EUR`, `JPY`, `CNY`, `HKD` nebo `INR`.
- **Minimální kapitalizaci** – hodnota se zadává přímo v měně zvolené burzy.
- **Yahoo příponu tickeru** – například `.L` pro Londýn, `.DE` pro XETRA nebo `.T` pro Tokio.
- **Přímou URL oficiálního seznamu** – CSV, JSON nebo XLSX.
- **Maximální stáří cache (dny)** – například `30` pro měsíční cache.

Po kliknutí na **Uložit nastavení** se hodnoty uloží do `settings.json`. Změna burzy, měny, kapitalizace nebo URL zneplatní starou cache; při příštím spuštění analýzy se načte nový seznam.

Přepnutí burzy v rozbalovacím seznamu uloží nastavení automaticky a ihned načte výsledky této burzy, pokud už existují.

Filtry tabulky se ukládají zvlášť pro každou burzu. Po přepnutí burzy se obnoví naposledy použité hodnoty.

Analýza se automaticky nespouští při spuštění serveru. Spustí se až po kliknutí na **Spustit novou analýzu**.

### Přednastavené zdroje

- NASDAQ: `https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt`
- NYSE: `https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt`
- NYSE American: `https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt`
- LSE / XLON: `https://docs.londonstockexchange.com/reports/instruments/latest.json`
- Euronext Paris: `https://live.euronext.com/en/product_directory/data/stocks-all-places/download?mics=XPAR`
- JPX: `https://www.jpx.co.jp/english/markets/statistics-equities/misc/tvdivq0000001vg2-att/data_e.xlsx`
- Shanghai: oficiální SSE JSON API `getStockListData2.do`
- HKEX: `https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx`

Pro XETRA a BSE není spolehlivý přímý endpoint, který lze přednastavit. Pro tyto burzy je nutné vložit vlastní ověřenou URL.

Do aplikace musí být vložena **přímá URL datového souboru**, nikoliv jen stránka. Například LSE nabízí JSON, který aplikace automaticky převede na odkaz ke stažení XLSX.

### Oficiální informační stránky

- [Nasdaq Trader Symbol Directory](https://nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt)
- [London Stock Exchange](https://www.londonstockexchange.com/en/reports/issuers-and-instruments)
- [Euronext Paris](https://live.euronext.com/en/products/equities/list)
- [Japan Exchange Group](https://www.jpx.co.jp/english/markets/statistics-equities/misc/01.html)
- [Shanghai Stock Exchange](https://query.sse.com.cn/security/stock/getStockListData2.do)
- [Hong Kong Exchanges](https://www.hkex.com.hk/eng/services/trading/securities/securitieslists/ListOfSecurities.xlsx)

## Vysvětlení filtrů

### Minimální skóre

Aplikace hodnotí každou firmu podle čtyř kritérií:

- nízké Forward P/E,
- růst tržeb,
- potenciál růstu podle analytiků,
- nízké RSI.

Za každé splněné kritérium získá akcie 25 bodů:

- **50 bodů** – alespoň dvě podmínky, základní výběr.
- **75 bodů** – tři ze čtyř podmínek, velmi zajímavá akcie.
- **100 bodů** – všechny čtyři podmínky.

### Maximální RSI

RSI měří pohyb ceny za posledních 14 dní na stupnici 0 až 100:

- **Pod 30** – akcie je přeprodána, může být dočasně ve slevě.
- **30 až 70** – běžný stav bez extrémního pohybu.
- **Nad 70** – akcie je překoupena a může být přehřátá.

Například hodnota **35** nebo **40** může vyhledat firmy, které dočasně zlevnily.

### Maximální Forward P/E

Forward P/E porovnává cenu akcie s očekávaným ziskem za příštích 12 měsíců:

- **Nízké číslo, například pod 15 až 20** – akcie je levná vzhledem k očekávaným ziskům.
- **Vysoké číslo, například 50 a více** – akcie je drahá a investoři očekávají rychlý růst.

Například hodnota **20** vyřadí předražené firmy; u některých bank nebo průmyslových firem může být vhodnější **12**.

### Minimální potenciál

Potenciál porovnává aktuální cenu akcie s průměrnou cílovou cenou analytiků na příštích 12 měsíců.

Pokud akcie stojí 100 USD a analytici očekávají 125 USD, je potenciál **+25 %**. Hodnota **15** nebo **20** vybere firmy s větším očekávaným růstem.

## Příklady kombinací filtrů

### Levné firmy v dočasné slevě

- Minimální skóre: `75+ bodů`
- Max. RSI: `35`
- Max. Forward P/E: `18`
- Min. potenciál: `15`

### Největší očekávaný růst

- Minimální skóre: `75+ bodů`
- Max. RSI: *(nechte prázdné)*
- Max. Forward P/E: `25`
- Min. potenciál: `30`

## Ovládání

- **Spustit novou analýzu** – spustí nebo obnoví analýzu.
- **Zastavit analýzu** – zastaví probíhající analýzu.
- Filtry `Ticker / Název`, `Minimální skóre`, `Max. RSI`, `Max. Forward P/E` a `Min. potenciál` filtrují výsledky v tabulce.
- Kliknutím na záhlaví tabulky lze výsledky seřadit.
- Tlačítko `Yahoo` otevře detail akcie na Yahoo Finance.

## Důležité soubory

- `settings.json` – uložené nastavení burz, měn, kapitalizace a cache.
- `tickers_cache/` – samostatné seznamy firem pro jednotlivé burzy, měny a limity kapitalizace.
- `tickers_cache.json` – starý globální soubor; při prvním spuštění se přesune do `tickers_cache/`.
- `results/` – jeden aktuální soubor výsledků pro každou burzu a měnu; změna limitu kapitalizace přepíše tento soubor.
- `results.json` – starý soubor; při prvním spuštění se automaticky přesune do `results/`.

## Upozornění

Aplikace je analytický nástroj, nikoliv investiční doporučení. Před investičním rozhodnutím ověřte aktuální údaje a zprávy o firmě.

Anglický návod: [README.en.md](README.en.md)
