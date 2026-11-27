// Validaciones estructurales de un .pptx/.potx generado a mano (no reemplaza abrirlo en PowerPoint).
const fs = require('fs'), path = require('path');
const JSZip = require('jszip');
const { SaxesParser } = require('saxes');

async function validar(archivo) {
  const errores = [], avisos = [];
  const z = await JSZip.loadAsync(fs.readFileSync(archivo));
  const nombres = Object.keys(z.files).filter((n) => !z.files[n].dir);
  const txt = {};
  for (const n of nombres) if (/\.(xml|rels)$/.test(n)) txt[n] = await z.files[n].async('string');

  // 1) bien formado
  for (const [n, t] of Object.entries(txt)) {
    const p = new SaxesParser({ xmlns: true });
    let msg = null;
    p.on('error', (e) => { if (!msg) msg = e.message.split('\n')[0]; });
    p.write(t).close();
    if (msg) errores.push(`XML mal formado en ${n}: ${msg}`);
  }

  // 2) relaciones: el destino existe
  for (const [n, t] of Object.entries(txt)) {
    if (!n.endsWith('.rels')) continue;
    const base = n.replace('_rels/', '').replace(/\.rels$/, '');
    const dir = path.posix.dirname(base);
    const ids = new Set();
    for (const m of t.matchAll(/<Relationship\s+Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
      if (ids.has(m[1])) errores.push(`${n}: Id repetido ${m[1]}`);
      ids.add(m[1]);
      const destino = m[2].startsWith('/') ? m[2].slice(1) : path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, m[2]));
      if (!z.files[destino]) errores.push(`${n}: ${m[1]} apunta a ${destino}, que no existe`);
    }
  }

  // 3) tipos de contenido
  const ct = txt['[Content_Types].xml'];
  const overrides = new Set([...ct.matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]));
  const defaults = new Set([...ct.matchAll(/Default Extension="([^"]+)"/g)].map((m) => m[1]));
  for (const n of nombres) {
    if (n === '[Content_Types].xml' || n.endsWith('.rels')) continue;
    const ext = n.split('.').pop();
    if (ext === 'xml' && !overrides.has(n)) errores.push(`sin tipo de contenido (Override): ${n}`);
    if (ext !== 'xml' && !defaults.has(ext)) errores.push(`extensión sin Default: ${n}`);
  }
  for (const o of overrides) if (!z.files[o]) errores.push(`Override a una parte inexistente: ${o}`);
  if (nombres[0] !== '[Content_Types].xml') avisos.push('[Content_Types].xml no es la primera entrada del zip');

  // 4) ids de formas únicos en cada parte
  for (const [n, t] of Object.entries(txt)) {
    if (!/^ppt\/(slides|slideLayouts|slideMasters|notesSlides|notesMasters)\/[^/]+\.xml$/.test(n)) continue;
    const ids = [...t.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    if (dup.length) errores.push(`${n}: ids de forma repetidos ${[...new Set(dup)].join(',')}`);
  }

  // 5) cada marcador de una diapositiva existe en su diseño
  const phDe = (t) => [...t.matchAll(/<p:ph\b([^/]*)\/>/g)].map((m) => ({
    type: (m[1].match(/type="([^"]+)"/) || [])[1] || 'obj',
    idx: (m[1].match(/idx="(\d+)"/) || [])[1] ?? '0',
  }));
  const slides = nombres.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  let revisados = 0;
  for (const s of slides) {
    const rel = txt[s.replace('slides/', 'slides/_rels/') + '.rels'];
    const lay = rel.match(/Target="\.\.\/slideLayouts\/(slideLayout\d+\.xml)"/)[1];
    const lt = txt['ppt/slideLayouts/' + lay];
    const lphs = phDe(lt);
    const nombreDiseno = (lt.match(/<p:cSld name="([^"]+)"/) || [])[1];
    for (const p of phDe(txt[s])) {
      revisados++;
      const ok = lphs.some((l) => l.idx === p.idx && (l.type === p.type || (p.type === 'ctrTitle' && l.type === 'ctrTitle') || (l.type === 'obj' && p.type === 'obj')));
      if (!ok) errores.push(`${s}: marcador type=${p.type} idx=${p.idx} no existe en el diseño "${nombreDiseno}" (${lay})`);
    }
  }

  // 6) diseños listados en el patrón = diseños del paquete
  const master = txt['ppt/slideMasters/slideMaster1.xml'];
  const idsM = [...master.matchAll(/<p:sldLayoutId id="(\d+)" r:id="([^"]+)"/g)];
  const layouts = nombres.filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
  if (idsM.length !== layouts.length) errores.push(`el patrón lista ${idsM.length} diseños y hay ${layouts.length}`);
  const usados = new Set(); for (const s of slides) usados.add(txt[s.replace('slides/', 'slides/_rels/') + '.rels'].match(/slideLayout\d+/)[0]);
  const sinEjemplo = layouts.map((l) => l.match(/slideLayout\d+/)[0]).filter((l) => !usados.has(l));
  if (sinEjemplo.length) avisos.push('diseños sin diapositiva de ejemplo: ' + sinEjemplo.join(', '));

  return { archivo: path.basename(archivo), partes: nombres.length, diapositivas: slides.length, diseños: layouts.length, marcadoresRevisados: revisados, errores, avisos };
}

(async () => {
  const dir = process.argv[2];
  let mal = 0;
  for (const f of fs.readdirSync(dir).filter((x) => /\.(pptx|potx)$/.test(x))) {
    const r = await validar(path.join(dir, f));
    console.log(`${r.archivo}: ${r.partes} partes, ${r.diseños} diseños, ${r.diapositivas} diapositivas, ${r.marcadoresRevisados} marcadores revisados → ${r.errores.length} errores, ${r.avisos.length} avisos`);
    r.errores.forEach((e) => console.log('   ERROR: ' + e));
    r.avisos.forEach((e) => console.log('   aviso: ' + e));
    mal += r.errores.length;
  }
  process.exit(mal ? 1 : 0);
})();
