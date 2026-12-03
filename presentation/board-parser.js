/* ============================================================
   Parser tabule Správy železnic
   Používá ho server (server.mjs) i testy,
   aby testy ověřovaly přesně ten kód, který běží v provozu.
   ============================================================ */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s) {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] && e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : ' ';
  });
}

export function textOf(html) {
  return decodeEntities(String(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

export function parseBoard(html, mode) {
  const arrival = mode === 'arr';
  const title = /<title>\s*([\s\S]*?)\s*\((?:odjezdy|p[řr][íi]jezdy)\)/i.exec(html);
  const station = title ? decodeEntities(title[1]).trim() : '';
  const rows = [];
  const rowRe = /<tr id="[^"]*DXDataRow\d+"[^>]*>([\s\S]*?)<\/tr>/g;
  /* kolik řádků stránka vůbec nabídla – prázdná tabule není chyba,
     ale když zmizí i mřížka nebo název stanice, web SŽ změnil vzhled */
  const matched = (String(html).match(/<tr id="[^"]*DXDataRow\d+"/g) || []).length;
  const grid = /DXMainTable/.test(String(html));
  let m;
  while ((m = rowRe.exec(html)) !== null) {
    const cells = [...m[1].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)].map((c) => ({ attrs: c[1], html: c[2] }));
    if (!cells.length) continue;

    /* řádek s výlukou (nepravidelností) je přes celou tabuli a patří k vlaku nad sebou */
    const firstSpan = /colspan="(\d+)"/.exec(cells[0].attrs || '');
    const firstText = textOf(cells[0].html);
    if (firstSpan && Number(firstSpan[1]) >= 10 && firstText) {
      const prev = rows[rows.length - 1];
      if (prev) prev.note = prev.note ? prev.note + ' ' + firstText : firstText;
      continue;
    }
    if (cells.length < (arrival ? 8 : 10)) continue;

    /* příjezdy mají jiné pořadí sloupců než odjezdy */
    const time = textOf(cells[arrival ? 2 : 0].html);
    if (!/^\d{1,2}[:.]\d{2}$/.test(time)) continue;

    const trainCellHtml = cells[arrival ? 5 : 3].html;
    const trainDivs = [...trainCellHtml.matchAll(/<div[^>]*>([\s\S]*?)<\/div>/g)].map((d) => textOf(d[1]));
    const line = textOf(cells[arrival ? 1 : 4].html);
    const platform = textOf(cells[arrival ? 7 : 9].html);
    const row = {
      time: time.replace('.', ':'),
      expected: textOf(cells[arrival ? 3 : 1].html).replace('.', ':'),
      train: trainDivs[0] || textOf(trainCellHtml),
      carrier: trainDivs[1] || '',
      line: line === '–' || line === '-' ? '' : line,
      platform: platform === '–' || platform === '-' ? '' : platform
    };
    if (arrival) {
      row.origin = textOf(cells[0].html);
    } else {
      row.dest = textOf(cells[6].html);
      row.via = textOf(cells[7].html).replace(/\s*—\s*/g, ' – ');
    }
    rows.push(row);
  }
  return {
    station,
    rows,
    matched,
    grid,
    drift: !grid || !station
  };
}
