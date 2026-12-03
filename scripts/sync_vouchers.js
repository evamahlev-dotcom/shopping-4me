const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SOURCES = {
  htz_eat: {
    label: 'Eat Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/item/88939/%D7%A9%D7%95%D7%91%D7%A8-EatZone-%D7%91%D7%A9%D7%95%D7%95%D7%99-100-%D7%9C%D7%9E%D7%A1%D7%A2%D7%93%D7%95%D7%AA-%D7%95%D7%91%D7%AA%D7%99-%D7%A7%D7%A4%D7%94',
    minExpected: 30
  },
  htz_gift: {
    label: 'Gift Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/voucher-zone/4',
    minExpected: 100
  },
  htz_allin: {
    label: 'All-In Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/item/107082/%D7%A9%D7%95%D7%91%D7%A8-All-In-Zone-%D7%91%D7%A9%D7%95%D7%95%D7%99-100-%D7%9C%D7%9E%D7%95%D7%AA%D7%92%D7%99%D7%9D-%D7%9E%D7%A1%D7%A2%D7%93%D7%95%D7%AA-%D7%95%D7%91%D7%AA%D7%99-%D7%A1%D7%A4%D7%90',
    minExpected: 100
  },
  htz_chef: {
    label: 'Chef Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/item/99864/%D7%A9%D7%95%D7%91%D7%A8-ChefZone-%D7%9C%D7%9E%D7%99%D7%9E%D7%95%D7%A9-%D7%91%D7%9E%D7%A1%D7%A2%D7%93%D7%95%D7%AA-%D7%94%D7%A9%D7%A3-%D7%94%D7%98%D7%95%D7%91%D7%95%D7%AA-%D7%91%D7%99%D7%A9%D7%A8%D7%90%D7%9C',
    minExpected: 20
  },
  tav_hazahav: {
    label: 'תו הזהב (שופרסל)',
    type: 'shufersal',
    url: 'https://tavhazahav.shufersal.co.il/tavhazahav/',
    minExpected: 20
  },
  rami_levy: {
    label: 'התו המלא (רמי לוי)',
    type: 'ramilevy',
    url: 'https://tav.rami-levy.co.il/',
    minExpected: 20
  }
};

async function scrapeHtzone(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(5000);

  return await page.evaluate(() => {
    const items = [];
    const seen = new Set();
    const bodyText = document.body.innerText || '';

    // מוצא את האזור שמתחיל אחרי "תוצאות החיפוש שלך"
    const startIdx = bodyText.indexOf('תוצאות החיפוש שלך');
    if (startIdx === -1) {
      return { debugTitle: document.title, debugSnippet: bodyText.slice(0, 300), items: [] };
    }

    const listText = bodyText.slice(startIdx);
    const blocks = listText.split('לפרטים נוספים');

    for (let i = 0; i < blocks.length - 1; i++) {
      const lines = blocks[i]
        .split('\n')
        .map(s => s.replace(/[\u200e\u200f]/g, '').trim())
        .filter(Boolean);

      if (!lines.length) continue;
      const isOnline = lines.some(l => l.includes('מכובד באונליין'));
      // שם בית העסק הוא השורה האחרונה שלפני "לפרטים נוספים" (שאינה תגית אונליין/סינון)
      const candidates = lines.filter(
        l =>
          !l.includes('מכובד באונליין') &&
          !l.includes('תוצאות החיפוש') &&
          !l.includes('סינון לפי') &&
          !l.includes('להזמנת השובר') &&
          l !== 'הכל' && l !== 'כשר' && l !== 'Take Away' && l !== 'חדר פרטי' && l !== 'כשר למהדרין'
      );

      const name = candidates[candidates.length - 1];
      if (name && name.length > 1 && !seen.has(name)) {
        seen.add(name);
        items.push({ name, isOnline });
      }
    }
    return { items };
  });
}

async function scrapeShufersal(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(4000);

  return await page.evaluate(() => {
    const map = new Map();
    const imgs = document.querySelectorAll('img[alt*="לוגו"]');
    for (const img of imgs) {
      let raw = (img.getAttribute('alt') || '').replace(/^לוגו\s+/, '').trim();
      if (!raw || raw.includes('תו הזהב') || raw.includes('שופרסל לוגו')) continue;
      const isOnline = /אונליין|אוננליין|online/i.test(raw);
      const name = raw.replace(/\s*(אונליין|אוננליין|online)\s*/gi, '').trim();
      if (name.length < 2) continue;
      if (!map.has(name)) map.set(name, { name, isOnline });
      else if (isOnline) map.get(name).isOnline = true;
    }
    return { items: Array.from(map.values()), debugTitle: document.title };
  });
}

async function scrapeRamiLevy(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(4000);

  return await page.evaluate(() => {
    const text = document.body.innerText || '';
    const map = new Map();

    const onlineMatch = text.match(/רשתות למימוש באונליין([\s\S]*?)התו המלא ניתן למימוש/i);
    const onlineSet = new Set();
    if (onlineMatch) {
      onlineMatch[1].split('\n').map(s => s.trim()).filter(s => s.length >= 2 && s !== 'לאתר')
        .forEach(s => onlineSet.add(s.toLowerCase()));
    }

    const mainMatch = text.match(/התו המלא ניתן למימוש במגוון רשתות מובחרות([\s\S]*?)ולא רק מותגים/i);
    if (mainMatch) {
      mainMatch[1].split('\n').map(s => s.trim()).forEach(raw => {
        if (!raw || raw === 'לאתר' || raw.length < 2 || raw.length > 50) return;
        const name = raw.replace(/__+/g, ' ').trim();
        const isOnline = onlineSet.has(name.toLowerCase()) || /באינטרנט|אונליין|online/i.test(name);
        if (!map.has(name)) map.set(name, { name, isOnline });
        else if (isOnline) map.get(name).isOnline = true;
      });
    }
    return { items: Array.from(map.values()), debugTitle: document.title };
  });
}

async function main() {
  const outDir = path.join(__dirname, '..', 'data');
  const outFile = path.join(outDir, 'scraped_sources.json');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  let previousData = { updatedAt: null, sources: {} };
  if (fs.existsSync(outFile)) {
    try { previousData = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch {}
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'he-IL'
  });

  const result = {
    updatedAt: new Date().toISOString(),
    sources: { ...previousData.sources },
    syncStatus: {}
  };

  for (const [key, cfg] of Object.entries(SOURCES)) {
    const page = await context.newPage();
    try {
      console.log(`Scraping ${cfg.label}...`);
      let res = { items: [] };
      if (cfg.type === 'htzone') res = await scrapeHtzone(page, cfg.url);
      else if (cfg.type === 'shufersal') res = await scrapeShufersal(page, cfg.url);
      else if (cfg.type === 'ramilevy') res = await scrapeRamiLevy(page, cfg.url);

      if (res.debugTitle) console.log(`Page title (${cfg.label}): ${res.debugTitle}`);
      if (res.debugSnippet) console.log(`Snippet (${cfg.label}): ${res.debugSnippet}`);

      if (res.items.length < cfg.minExpected) {
        throw new Error(`חזרו רק ${res.items.length} תוצאות (כותרת דף: ${res.debugTitle || 'ללא'})`);
      }

      result.sources[key] = res.items;
      result.syncStatus[key] = { ok: true, count: res.items.length, updatedAt: new Date().toISOString() };
      console.log(`✅ ${cfg.label}: ${res.items.length} items`);
    } catch (err) {
      console.error(`⚠️ ${cfg.label} failed: ${err.message}`);
      result.syncStatus[key] = { ok: false, error: err.message, checkedAt: new Date().toISOString() };
    } finally {
      await page.close();
    }
  }

  await browser.close();
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8');
}

main();
