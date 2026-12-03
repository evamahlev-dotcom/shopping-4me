const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SOURCES = {
  htz_eat: {
    label: 'Eat Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/item/88939/%D7%A9%D7%95%D7%91%D7%A8-EatZone-%D7%91%D7%A9%D7%95%D7%95%D7%99-100-%D7%9C%D7%9E%D7%A1%D7%A2%D7%93%D7%95%D7%AA-%D7%95%D7%91%D7%AA%D7%99-%D7%A7%D7%A4%D7%94',
    minExpected: 50
  },
  htz_gift: {
    label: 'Gift Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/voucher-zone/4',
    minExpected: 200
  },
  htz_allin: {
    label: 'All-In Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/item/107082/%D7%A9%D7%95%D7%91%D7%A8-All-In-Zone-%D7%91%D7%A9%D7%95%D7%95%D7%99-100-%D7%9C%D7%9E%D7%95%D7%AA%D7%92%D7%99%D7%9D-%D7%9E%D7%A1%D7%A2%D7%93%D7%95%D7%AA-%D7%95%D7%91%D7%AA%D7%99-%D7%A1%D7%A4%D7%90',
    minExpected: 200
  },
  htz_chef: {
    label: 'Chef Zone',
    type: 'htzone',
    url: 'https://www.htzone.co.il/item/99864/%D7%A9%D7%95%D7%91%D7%A8-ChefZone-%D7%9C%D7%9E%D7%99%D7%9E%D7%95%D7%A9-%D7%91%D7%9E%D7%A1%D7%A2%D7%93%D7%95%D7%AA-%D7%94%D7%A9%D7%A3-%D7%94%D7%98%D7%95%D7%91%D7%95%D7%AA-%D7%91%D7%99%D7%A9%D7%A8%D7%90%D7%9C',
    minExpected: 30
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
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);

  return await page.evaluate(() => {
    const items = [];
    const seen = new Set();

    // איתור כרטיסיות בתי עסק לפי כפתור "לפרטים נוספים"
    const detailNodes = Array.from(document.querySelectorAll('*')).filter(
      el => el.children.length === 0 && el.textContent.trim() === 'לפרטים נוספים'
    );

    for (const node of detailNodes) {
      const card = node.closest('div, li, article') || node.parentElement;
      if (!card) continue;
      const lines = card.innerText
        .split('\n')
        .map(s => s.replace(/[\u200e\u200f]/g, '').trim())
        .filter(Boolean);

      const isOnline = lines.some(l => l.includes('מכובד באונליין'));
      const nameLine = lines.find(
        l =>
          !l.includes('מכובד באונליין') &&
          l !== 'לפרטים נוספים' &&
          !l.includes('לאתר >') &&
          l.length > 1
      );

      if (nameLine && !seen.has(nameLine)) {
        seen.add(nameLine);
        items.push({ name: nameLine, isOnline });
      }
    }
    return items;
  });
}

async function scrapeShufersal(page, url) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2000);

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
    return Array.from(map.values());
  });
}

async function scrapeRamiLevy(page, url) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2000);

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
    return Array.from(map.values());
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
      let items = [];
      if (cfg.type === 'htzone') items = await scrapeHtzone(page, cfg.url);
      else if (cfg.type === 'shufersal') items = await scrapeShufersal(page, cfg.url);
      else if (cfg.type === 'ramilevy') items = await scrapeRamiLevy(page, cfg.url);

      if (items.length < cfg.minExpected) {
        throw new Error(`חזרו רק ${items.length} תוצאות (מינימום צפוי: ${cfg.minExpected})`);
      }

      result.sources[key] = items;
      result.syncStatus[key] = { ok: true, count: items.length, updatedAt: new Date().toISOString() };
      console.log(`✅ ${cfg.label}: ${items.length} items`);
    } catch (err) {
      console.error(`⚠️ ${cfg.label} failed: ${err.message} (keeping previous data)`);
      result.syncStatus[key] = { ok: false, error: err.message, checkedAt: new Date().toISOString() };
    } finally {
      await page.close();
    }
  }

  await browser.close();
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8');
  console.log('Saved data/scraped_sources.json');
}

main();
