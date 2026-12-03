const fs = require('fs');
const path = require('path');

const SHEET_ID = '17goHkbhZU8XSf2N9LPw8XuTjak89eLvyB-XswJRedEM';

function parseGvizJson(rawText) {
  const match = rawText.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?/);
  if (!match) throw new Error('תגובה לא תקינה מ-Google Sheets');
  const payload = JSON.parse(match[1]);
  if (payload.status !== 'ok') {
    throw new Error(`שגיאת גישה לגיליון: ${JSON.stringify(payload.errors || payload.status)}`);
  }

  const cols = payload.table.cols.map((c, idx) => (c.label || c.id || `col_${idx}`).trim());
  const rows = payload.table.rows || [];

  let headerRow = cols;
  let dataStartIndex = 0;
  if (cols.every(c => /^col_\d+$/.test(c)) && rows.length > 0) {
    headerRow = rows[0].c.map((cell, idx) => (cell && cell.v != null ? String(cell.v).trim() : `col_${idx}`));
    dataStartIndex = 1;
  }

  const records = [];
  for (let i = dataStartIndex; i < rows.length; i++) {
    const cells = rows[i].c || [];
    const obj = {};
    let hasValue = false;
    headerRow.forEach((key, idx) => {
      if (!key) return;
      const cell = cells[idx];
      const val = cell ? (cell.f !== undefined && cell.f !== null && typeof cell.v === 'number' && key.includes('pct') ? cell.f : cell.v) : null;
      if (val !== null && val !== '') hasValue = true;
      obj[key] = val;
    });
    if (hasValue) records.push(obj);
  }
  return records;
}

async function fetchTab(tabName) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(tabName)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} בטעינת ${tabName}`);
  return parseGvizJson(await res.text());
}

async function main() {
  const outDir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const db = {
    updatedAt: new Date().toISOString(),
    vouchers: await fetchTab('Vouchers_Config'),
    brands: await fetchTab('Brands_Master'),
    loyaltyClubs: await fetchTab('Loyalty_Clubs')
  };

  if (!db.brands.length) {
    throw new Error('לא נמצאו שורות ב-Brands_Master — בדקי הרשאת צפייה בגיליון');
  }

  fs.writeFileSync(path.join(outDir, 'db.json'), JSON.stringify(db, null, 2), 'utf8');
  console.log(`✅ נשמר data/db.json (${db.brands.length} מותגים, ${db.vouchers.length} שוברים)`);
}

main().catch(err => {
  console.error('❌ שגיאה:', err.message);
  process.exit(1);
});
