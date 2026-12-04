// tools/build-plantilla-pptx.js
// Genera la plantilla de PowerPoint de la marca (.potx y .pptx), en versión oscura y clara.
//
// Uso (desde la raíz del repo):   node tools/build-plantilla-pptx.js "<carpeta de salida>" [oscuro|claro]
// Requiere jszip, pptxgenjs, sharp y (para validar) saxes: son herramientas de build, NO del sitio ni de la API.
// Instálalas fuera del repo (npm install jszip pptxgenjs sharp saxes) y apunta NODE_PATH a esa carpeta node_modules.
// Validación estructural: node tools/validar-pptx.js "<carpeta de salida>"  (no reemplaza abrirlo en PowerPoint).
// La plantilla NO se guarda en el repo: vive en Materiales\ia-aplicada\Brand Kit Copilot\0 Plantillas (se sube al Brand Kit de Copilot).
//
// Se arma el paquete OOXML a mano para tener un tema real (colores y fuentes), un patrón de diapositivas con
// marcadores y diseños con un propósito cada uno, más una diapositiva de ejemplo por diseño con notas.
const fs = require('fs'), path = require('path');
const JSZip = require('jszip');
const PptxGenJS = require('pptxgenjs');

const REPO = path.join(__dirname, '..') + '/';
const BRAND = REPO + 'assets/img/brand/';
const OUT_DIR = process.argv[2];
const VARIANTES = process.argv[3] ? [process.argv[3]] : ['oscuro', 'claro'];
if (!OUT_DIR) { console.error('Falta la carpeta de salida. Uso: node tools/build-plantilla-pptx.js "<carpeta>" [oscuro|claro]'); process.exit(1); }

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const XMLH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const E = (n) => Math.round(n * 914400);
const clr = (c) => (/^[0-9A-Fa-f]{6}$/.test(c) ? `<a:srgbClr val="${c.toUpperCase()}"/>` : `<a:schemeClr val="${c}"/>`);
const fill = (c) => `<a:solidFill>${clr(c)}</a:solidFill>`;

const FUENTE_TIT = 'Space Grotesk Light SemiBold'; // nombre real del archivo SpaceGrotesk-SemiBold.ttf
const FUENTE_TXT = 'Inter';
const FUENTE_MONO = 'JetBrains Mono';

// ───────────── variantes de color ─────────────
const TEMAS = {
  oscuro: {
    nombre: 'alfredopina.ai oscuro', dk1: '0A0D12', lt1: 'EDF0F4', dk2: '10141B', lt2: 'A4ACB9',
    acentos: ['3D7FFF', '6B9FFF', '06B6D4', 'A78BFA', 'F97316', '22C55E'], hlink: '6B9FFF', fol: 'A78BFA',
    clrMap: { bg1: 'dk1', tx1: 'lt1', bg2: 'dk2', tx2: 'lt2' },
    acTxt: 'accent2', // acento para TEXTO sobre este fondo (azul claro)
    logoP: 'logo-principal-oscuro.png', logoC: 'logo-compacto-oscuro.png',
    ejBg: ['1D1745', '12163A', '0B0F1C'], ejAmbar: 'DFB35A',
    chart: { antes: 'A4ACB9', despues: '6B9FFF', texto: 'EDF0F4', rejilla: '2A3340' },
  },
  claro: {
    nombre: 'alfredopina.ai claro', dk1: '0D1424', lt1: 'FBFCFF', dk2: '586277', lt2: 'EEF2F8',
    acentos: ['1F5FE0', '3D7FFF', '0E7490', '6D3FD8', 'B8500A', '15803D'], hlink: '1F5FE0', fol: '6D3FD8',
    clrMap: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' },
    acTxt: 'accent1',
    logoP: 'logo-principal-claro.png', logoC: 'logo-compacto-claro.png',
    ejBg: ['E1E6FB', 'D8DEF7', 'D2D9F3'], ejAmbar: '8A6A00',
    chart: { antes: '586277', despues: '1F5FE0', texto: '0D1424', rejilla: 'D2D9E6' },
  },
};

// ───────────── piezas XML ─────────────
function rpr(o = {}, tag = 'a:rPr') {
  const at = [`lang="es-MX"`];
  if (o.sz) at.push(`sz="${o.sz}"`);
  if (o.b !== undefined) at.push(`b="${o.b ? 1 : 0}"`);
  if (o.i) at.push('i="1"');
  if (o.cap) at.push(`cap="${o.cap}"`);
  if (o.spc) at.push(`spc="${o.spc}"`);
  at.push('dirty="0"');
  let inner = '';
  if (o.color) inner += fill(o.color);
  if (o.font) inner += `<a:latin typeface="${o.font}"/>`;
  return inner ? `<${tag} ${at.join(' ')}>${inner}</${tag}>` : `<${tag} ${at.join(' ')}/>`;
}
const defrpr = (o) => rpr(o, 'a:defRPr').replace(' lang="es-MX"', '').replace(' dirty="0"', '');

// nivel de párrafo para lstStyle / estilos de texto
function lvl(n, o = {}) {
  const at = [];
  if (o.marL !== undefined) at.push(`marL="${E(o.marL)}"`);
  if (o.indent !== undefined) at.push(`indent="${E(o.indent)}"`);
  if (o.algn) at.push(`algn="${o.algn}"`);
  at.push('defTabSz="914400"');
  let ch = '';
  if (o.lnSpc) ch += `<a:lnSpc><a:spcPct val="${o.lnSpc}"/></a:lnSpc>`;
  if (o.spcBef !== undefined) ch += `<a:spcBef><a:spcPts val="${o.spcBef}"/></a:spcBef>`;
  if (o.spcAft !== undefined) ch += `<a:spcAft><a:spcPts val="${o.spcAft}"/></a:spcAft>`;
  const bu = o.bu;
  if (bu && bu.type === 'none') ch += '<a:buNone/>';
  else if (bu) {
    if (bu.color) ch += `<a:buClr>${clr(bu.color)}</a:buClr>`;
    if (bu.pct) ch += `<a:buSzPct val="${bu.pct}"/>`;
    ch += `<a:buFont typeface="${bu.font || 'Arial'}"/>`;
    ch += bu.type === 'char' ? `<a:buChar char="${bu.char}"/>` : `<a:buAutoNum type="${bu.auto || 'arabicPeriod'}"${bu.startAt ? ` startAt="${bu.startAt}"` : ''}/>`;
  }
  if (o.r) ch += defrpr(o.r);
  return `<a:lvl${n}pPr ${at.join(' ')}>${ch}</a:lvl${n}pPr>`;
}
const lstStyle = (niveles) => `<a:lstStyle>${Object.entries(niveles).map(([n, o]) => lvl(n, o)).join('')}</a:lstStyle>`;

const xfrm = (x, y, w, h) => `<a:xfrm><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm>`;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

// generador de ids únicos por parte
function contador() { let n = 1; return () => ++n; }

// marcador (placeholder). o: {id,name,type,idx,sz,x,y,w,h,anchor,lst,prompt:[texto...],noXfrm}
function ph(o) {
  const attrs = [];
  if (o.type) attrs.push(`type="${o.type}"`);
  if (o.sz) attrs.push(`sz="${o.sz}"`);
  if (o.idx !== undefined) attrs.push(`idx="${o.idx}"`);
  const sp = o.noXfrm ? '<p:spPr/>' : `<p:spPr>${xfrm(o.x, o.y, o.w, o.h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${o.ln ? `<a:ln w="19050">${fill(o.ln)}</a:ln>` : ''}</p:spPr>`;
  const bodyPr = `<a:bodyPr vert="horz" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${o.anchor || 't'}"><a:normAutofit/></a:bodyPr>`;
  const prompt = (o.prompt || ['']).map((t, i) => `<a:p><a:pPr lvl="${o.lvlsPrompt ? o.lvlsPrompt[i] : 0}"/><a:r>${rpr()}<a:t>${esc(t)}</a:t></a:r></a:p>`).join('');
  return `<p:sp><p:nvSpPr><p:cNvPr id="${o.id}" name="${esc(o.name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${attrs.join(' ')}/></p:nvPr></p:nvSpPr>${sp}<p:txBody>${bodyPr}${o.lst ? lstStyle(o.lst) : '<a:lstStyle/>'}${prompt}</p:txBody></p:sp>`;
}

const rect = (id, name, x, y, w, h, color) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill(color)}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;

// cuadro de texto fijo; runs: [{t, ...rpr}]
function caja(id, name, x, y, w, h, runs, o = {}) {
  const ps = (Array.isArray(runs[0]) ? runs : [runs]).map((rs) => `<a:p><a:pPr algn="${o.algn || 'l'}"/>${rs.map((r) => `<a:r>${rpr(r)}<a:t>${esc(r.t)}</a:t></a:r>`).join('')}</a:p>`).join('');
  const sp = o.borde
    ? `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="19050">${fill(o.borde)}</a:ln>`
    : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}${sp}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${o.anchor || 't'}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${ps}</p:txBody></p:sp>`;
}

const pic = (id, name, descr, rid, x, y, w, h, extra = '') =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${esc(name)}" descr="${esc(descr)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr userDrawn="1"/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/>${extra}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

const fldNum = '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="es-MX"/><a:t>‹#›</a:t></a:fld>';

// ───────────── tema ─────────────
function themeXml(T) {
  const sol = (c) => `<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>`;
  const ln = (w) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  const c = (tag, v) => `<a:${tag}><a:srgbClr val="${v}"/></a:${tag}>`;
  return XMLH + `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${esc(T.nombre)}"><a:themeElements>` +
    `<a:clrScheme name="${esc(T.nombre)}">${c('dk1', T.dk1)}${c('lt1', T.lt1)}${c('dk2', T.dk2)}${c('lt2', T.lt2)}` +
    T.acentos.map((v, i) => c('accent' + (i + 1), v)).join('') + c('hlink', T.hlink) + c('folHlink', T.fol) + '</a:clrScheme>' +
    `<a:fontScheme name="alfredopina.ai"><a:majorFont><a:latin typeface="${FUENTE_TIT}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FUENTE_TXT}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="alfredopina.ai"><a:fillStyleLst>${sol()}${sol()}${sol()}</a:fillStyleLst><a:lnStyleLst>${ln(9525)}${ln(19050)}${ln(28575)}</a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst>${sol()}${sol()}${sol()}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

// ───────────── geometría común ─────────────
const MX = 0.75, CW = 13.333 - 1.5, TW = 9.6;
const BUL = (T) => ({ type: 'char', char: '▪', color: T.acTxt, pct: 100000 });

// estilos de texto del patrón
function txStyles(T) {
  const bodyLvl = (n, marL, sz, bu) => lvl(n, { marL, indent: -0.3, lnSpc: 110000, spcBef: n === 1 ? 900 : 400, bu, r: { sz, color: 'tx1', font: '+mn-lt' } });
  const body = bodyLvl(1, 0.3, 2000, BUL(T)) + bodyLvl(2, 0.65, 1800, { type: 'char', char: '–', color: 'tx2' }) + bodyLvl(3, 1.0, 1600, { type: 'char', char: '–', color: 'tx2' }) + bodyLvl(4, 1.35, 1400, { type: 'char', char: '–', color: 'tx2' }) + bodyLvl(5, 1.7, 1400, { type: 'char', char: '–', color: 'tx2' });
  const other = [1, 2, 3, 4, 5].map((n) => lvl(n, { marL: (n - 1) * 0.5, r: { sz: 1800, color: 'tx1', font: '+mn-lt' } })).join('');
  return `<p:txStyles><p:titleStyle>${lvl(1, { algn: 'l', lnSpc: 100000, spcBef: 0, bu: { type: 'none' }, r: { sz: 3200, b: false, color: 'tx1', font: '+mj-lt' } })}</p:titleStyle><p:bodyStyle>${body}</p:bodyStyle><p:otherStyle>${other}</p:otherStyle></p:txStyles>`;
}

// ───────────── patrón de diapositivas ─────────────
function masterXml(T, layoutRids, rLogo) {
  const nid = contador();
  const sp = [
    ph({ id: nid(), name: 'Marcador de título 1', type: 'title', x: MX, y: 0.55, w: TW, h: 1.15 }),
    ph({ id: nid(), name: 'Marcador de texto 2', type: 'body', idx: 1, x: MX, y: 1.95, w: CW, h: 4.55, prompt: ['Texto de primer nivel', 'Segundo nivel', 'Tercer nivel'], lvlsPrompt: [0, 1, 2] }),
    ph({ id: nid(), name: 'Marcador de fecha 3', type: 'dt', sz: 'half', idx: 2, x: 7.2, y: 6.95, w: 3.0, h: 0.3, anchor: 'ctr', lst: { 1: { algn: 'r', bu: { type: 'none' }, r: { sz: 1000, color: 'tx2', font: FUENTE_MONO } } } }),
    ph({ id: nid(), name: 'Marcador de pie de página 4', type: 'ftr', sz: 'quarter', idx: 3, x: MX, y: 6.95, w: 6.0, h: 0.3, anchor: 'ctr', lst: { 1: { algn: 'l', bu: { type: 'none' }, r: { sz: 1000, color: 'tx2', font: FUENTE_MONO } } } }),
    ph({ id: nid(), name: 'Marcador de número de diapositiva 5', type: 'sldNum', sz: 'quarter', idx: 4, x: 11.583, y: 6.95, w: 1.0, h: 0.3, anchor: 'ctr', lst: { 1: { algn: 'r', bu: { type: 'none' }, r: { sz: 1000, color: 'tx2', font: FUENTE_MONO } } } }).replace(/<a:p>.*<\/a:p>/, `<a:p>${fldNum}<a:endParaRPr lang="es-MX"/></a:p>`),
    pic(nid(), 'Logotipo compacto', 'alfredopina.ai', rLogo, 13.333 - MX - 1.9, 0.62, 1.9, 1.9 / 7.246),
  ].join('');
  const cm = T.clrMap;
  return XMLH + `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr>${fill('bg1')}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRP}${sp}</p:spTree></p:cSld>` +
    `<p:clrMap bg1="${cm.bg1}" tx1="${cm.tx1}" bg2="${cm.bg2}" tx2="${cm.tx2}" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst>${layoutRids.map((rid, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${rid}"/>`).join('')}</p:sldLayoutIdLst>${txStyles(T)}</p:sldMaster>`;
}

// marcadores de pie que llevan todos los diseños (menos portada y cierre)
function pie(nid) {
  return [
    ph({ id: nid(), name: 'Marcador de fecha', type: 'dt', sz: 'half', idx: 10, noXfrm: true }),
    ph({ id: nid(), name: 'Marcador de pie de página', type: 'ftr', sz: 'quarter', idx: 11, noXfrm: true }),
    ph({ id: nid(), name: 'Marcador de número de diapositiva', type: 'sldNum', sz: 'quarter', idx: 12, noXfrm: true }).replace(/<a:p>.*<\/a:p>/, `<a:p>${fldNum}<a:endParaRPr lang="es-MX"/></a:p>`),
  ].join('');
}

const SIN_VINETA = { marL: 0, indent: 0, bu: { type: 'none' } };

// definición de los 16 diseños. Cada uno: {nombre, tipo, ocultaPatron, bg, imgs:[claves], build(nid,T,rid)->xml, pie:boolean}
function disenos(T) {
  const ac = T.acTxt;
  const titulo = (nid, extra = {}) => ph({ id: nid(), name: 'Título 1', type: 'title', noXfrm: !extra.x, x: extra.x, y: extra.y, w: extra.w, h: extra.h, anchor: extra.anchor, lst: extra.lst, prompt: extra.prompt || ['Título de la diapositiva'] });
  const col3 = [MX, 4.8665, 8.983];
  const col4 = [MX, 3.794, 6.838, 9.882];
  return [
    {
      nombre: 'Portada', tipo: 'title', oculta: true, pie: false, imgs: ['logoP'],
      build: (nid, rid) => [
        pic(nid(), 'Logotipo principal', 'alfredopina.ai', rid.logoP, MX, 0.7, 3.4, 3.4 / 6.25),
        rect(nid(), 'Regla de acento', MX, 4.62, 0.9, 0.06, 'accent1'),
        ph({ id: nid(), name: 'Título 1', type: 'ctrTitle', x: MX, y: 2.2, w: 10.8, h: 2.25, anchor: 'b', lst: { 1: { algn: 'l', r: { sz: 5400 } } }, prompt: ['Título de la presentación'] }),
        ph({ id: nid(), name: 'Subtítulo 2', type: 'subTitle', idx: 1, x: MX, y: 4.9, w: 9.6, h: 0.95, lst: { 1: { ...SIN_VINETA, algn: 'l', spcBef: 0, r: { sz: 2200, color: 'tx2' } } }, prompt: ['Subtítulo: el alcance en una línea'] }),
        ph({ id: nid(), name: 'Texto 3', type: 'body', sz: 'quarter', idx: 13, x: MX, y: 6.4, w: 9, h: 0.35, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 1200, color: 'tx2', font: FUENTE_MONO } } }, prompt: ['Presentador · Fecha'] }),
      ].join(''),
    },
    {
      nombre: 'Agenda', tipo: 'obj', pie: true,
      build: (nid) => [
        titulo(nid),
        ph({ id: nid(), name: 'Marcador de contenido 2', sz: 'quarter', idx: 1, x: MX, y: 1.95, w: 8.8, h: 4.55, lst: { 1: { marL: 0.7, indent: -0.7, spcBef: 1600, bu: { type: 'auto', auto: 'arabicPeriod', color: ac, font: FUENTE_MONO }, r: { sz: 2400 } }, 2: { marL: 0.7, indent: 0, bu: { type: 'none' }, r: { sz: 1800, color: 'tx2' } } }, prompt: ['Primer punto de la agenda', 'Segundo punto', 'Tercer punto'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Sección', tipo: 'secHead', pie: true,
      build: (nid) => [
        rect(nid(), 'Banda de acento', 0, 0, 0.18, 7.5, 'accent1'),
        ph({ id: nid(), name: 'Etiqueta 3', type: 'body', sz: 'quarter', idx: 13, x: MX, y: 2.3, w: 6, h: 0.4, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 1600, color: ac, font: FUENTE_MONO, cap: 'all', spc: 200 } } }, prompt: ['Tema 1'] }),
        ph({ id: nid(), name: 'Título 1', type: 'title', x: MX, y: 2.85, w: 10.4, h: 1.45, lst: { 1: { r: { sz: 4400 } } }, prompt: ['Título de la sección'] }),
        ph({ id: nid(), name: 'Texto 2', type: 'body', sz: 'quarter', idx: 14, x: MX, y: 4.45, w: 9, h: 1.0, lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 2000, color: 'tx2' } } }, prompt: ['De qué trata esta sección, en una línea'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Contenido', tipo: 'obj', pie: true,
      build: (nid) => [titulo(nid), ph({ id: nid(), name: 'Marcador de contenido 2', sz: 'quarter', idx: 1, noXfrm: true, prompt: ['Texto de primer nivel', 'Segundo nivel'], lvlsPrompt: [0, 1] }), pie(nid)].join(''),
    },
    {
      nombre: 'Puntos clave', tipo: 'obj', pie: true,
      build: (nid) => [
        titulo(nid),
        ph({ id: nid(), name: 'Marcador de contenido 2', sz: 'quarter', idx: 1, x: MX, y: 2.1, w: 10.6, h: 4.4, lst: { 1: { marL: 0.45, indent: -0.45, spcBef: 2000, bu: BUL(T), r: { sz: 2800 } } }, prompt: ['Idea principal', 'Segunda idea', 'Tercera idea'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Dos columnas', tipo: 'twoObj', pie: true,
      build: (nid) => [
        titulo(nid),
        ph({ id: nid(), name: 'Marcador de contenido 2', sz: 'half', idx: 13, x: MX, y: 1.95, w: 5.7, h: 4.55, lst: { 1: { r: { sz: 1800 } }, 2: { r: { sz: 1600 } } }, prompt: ['Texto de la columna izquierda'] }),
        ph({ id: nid(), name: 'Marcador de contenido 3', sz: 'half', idx: 14, x: MX + 6.133, y: 1.95, w: 5.7, h: 4.55, lst: { 1: { r: { sz: 1800 } }, 2: { r: { sz: 1600 } } }, prompt: ['Texto de la columna derecha'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Comparativo', tipo: 'twoTxTwoObj', pie: true,
      build: (nid) => {
        const enc = { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 2200, color: ac, font: '+mj-lt' } } };
        return [
          titulo(nid),
          ph({ id: nid(), name: 'Encabezado izquierdo 2', type: 'body', sz: 'half', idx: 13, x: MX, y: 1.95, w: 5.7, h: 0.5, anchor: 'ctr', lst: enc, prompt: ['Encabezado izquierdo'] }),
          ph({ id: nid(), name: 'Contenido izquierdo 3', sz: 'half', idx: 14, x: MX, y: 2.6, w: 5.7, h: 3.9, lst: { 1: { r: { sz: 1800 } } }, prompt: ['Texto de la columna izquierda'] }),
          ph({ id: nid(), name: 'Encabezado derecho 4', type: 'body', sz: 'half', idx: 15, x: MX + 6.133, y: 1.95, w: 5.7, h: 0.5, anchor: 'ctr', lst: enc, prompt: ['Encabezado derecho'] }),
          ph({ id: nid(), name: 'Contenido derecho 5', sz: 'half', idx: 16, x: MX + 6.133, y: 2.6, w: 5.7, h: 3.9, lst: { 1: { r: { sz: 1800 } } }, prompt: ['Texto de la columna derecha'] }),
          rect(nid(), 'Divisor', 6.6665, 2.0, 0.01, 4.4, 'tx2'),
          pie(nid),
        ].join('');
      },
    },
    {
      nombre: 'Imagen y texto', tipo: 'picTx', pie: true,
      build: (nid) => [
        ph({ id: nid(), name: 'Marcador de imagen 2', type: 'pic', sz: 'quarter', idx: 13, x: 0, y: 0, w: 5.6, h: 7.5, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, algn: 'ctr', r: { sz: 1400, color: 'tx2' } } }, prompt: ['Haz clic para agregar una imagen'] }),
        ph({ id: nid(), name: 'Título 1', type: 'title', x: 6.3, y: 1.2, w: 6.28, h: 1.5, prompt: ['Título de la diapositiva'] }),
        ph({ id: nid(), name: 'Marcador de texto 3', type: 'body', sz: 'half', idx: 14, x: 6.3, y: 2.95, w: 6.28, h: 3.55, prompt: ['Texto de primer nivel', 'Segundo nivel'], lvlsPrompt: [0, 1] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Cifras clave', tipo: 'obj', pie: true,
      build: (nid) => {
        const num = { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 6600, color: ac, font: '+mj-lt' } } };
        const lab = { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 1800, color: 'tx2' } } };
        const cols = col3.flatMap((x, i) => [
          rect(nid(), `Regla ${i + 1}`, x, 2.05, 3.6, 0.04, 'accent1'),
          ph({ id: nid(), name: `Cifra ${i + 1}`, type: 'body', sz: 'quarter', idx: 13 + i * 2, x, y: 2.3, w: 3.6, h: 1.3, anchor: 'b', lst: num, prompt: ['00+'] }),
          ph({ id: nid(), name: `Descripción ${i + 1}`, type: 'body', sz: 'quarter', idx: 14 + i * 2, x, y: 3.75, w: 3.6, h: 1.6, lst: lab, prompt: ['Qué mide esta cifra'] }),
        ]);
        return [titulo(nid), ...cols, pie(nid)].join('');
      },
    },
    {
      nombre: 'Proceso', tipo: 'obj', pie: true,
      build: (nid) => {
        const pasos = col4.map((x, i) => ph({ id: nid(), name: `Paso ${i + 1}`, type: 'body', sz: 'quarter', idx: 13 + i, x, y: 2.75, w: 2.7, h: 3.75,
          lst: { 1: { marL: 0.5, indent: -0.5, spcBef: 0, bu: { type: 'auto', auto: 'arabicPeriod', startAt: i + 1, color: ac, font: FUENTE_MONO }, r: { sz: 2200, font: '+mj-lt' } }, 2: { marL: 0.5, indent: 0, spcBef: 800, bu: { type: 'none' }, r: { sz: 1600, color: 'tx2' } } },
          prompt: ['Nombre del paso', 'Qué se hace en este paso'], lvlsPrompt: [0, 1] }));
        return [titulo(nid), rect(nid(), 'Línea de proceso', MX, 2.4, CW, 0.03, 'accent1'), ...pasos, pie(nid)].join('');
      },
    },
    {
      nombre: 'Cita', tipo: 'obj', pie: true,
      build: (nid) => [
        rect(nid(), 'Cuadrito', MX, 2.35, 0.3, 0.3, 'accent1'),
        ph({ id: nid(), name: 'Cita 1', type: 'body', sz: 'quarter', idx: 13, x: 1.6, y: 2.2, w: 10.4, h: 2.9, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, spcBef: 0, lnSpc: 105000, r: { sz: 3600, font: '+mj-lt' } } }, prompt: ['Una frase que vale la pena recordar'] }),
        ph({ id: nid(), name: 'Autor 2', type: 'body', sz: 'quarter', idx: 14, x: 1.6, y: 5.3, w: 10.4, h: 0.6, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 1400, color: ac, font: FUENTE_MONO, cap: 'all', spc: 150 } } }, prompt: ['Quién lo dijo'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Datos', tipo: 'obj', pie: true,
      build: (nid) => [
        titulo(nid),
        ph({ id: nid(), name: 'Marcador de contenido 2', sz: 'quarter', idx: 13, x: MX, y: 1.95, w: CW, h: 4.1, prompt: ['Gráfica, tabla o diagrama'] }),
        ph({ id: nid(), name: 'Nota 3', type: 'body', sz: 'quarter', idx: 14, x: MX, y: 6.2, w: CW, h: 0.4, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 1100, color: 'tx2', font: FUENTE_MONO } } }, prompt: ['Fuente o nota de la cifra'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Ejercicio', tipo: 'obj', pie: true, bgEj: true,
      build: (nid) => [
        rect(nid(), 'Banda ámbar', 0, 0, 0.18, 7.5, T.ejAmbar),
        ph({ id: nid(), name: 'Etiqueta 3', type: 'body', sz: 'quarter', idx: 13, x: MX, y: 0.55, w: 1.95, h: 0.45, anchor: 'ctr', ln: T.ejAmbar, lst: { 1: { ...SIN_VINETA, algn: 'ctr', spcBef: 0, r: { sz: 1400, b: true, color: T.ejAmbar, font: FUENTE_MONO, spc: 250 } } }, prompt: ['EJERCICIO'] }),
        ph({ id: nid(), name: 'Título 1', type: 'title', x: MX, y: 1.3, w: TW, h: 1.0, prompt: ['Ejercicio - Nombre del ejercicio'] }),
        ph({ id: nid(), name: 'Marcador de contenido 2', sz: 'quarter', idx: 1, x: MX, y: 2.5, w: CW, h: 4.0, lst: { 1: { marL: 0.6, indent: -0.6, spcBef: 1200, bu: { type: 'auto', auto: 'arabicPeriod', color: T.ejAmbar, font: FUENTE_MONO }, r: { sz: 2200 } } }, prompt: ['Primer paso del ejercicio', 'Segundo paso', 'Tercer paso'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Preguntas', tipo: 'obj', pie: true,
      build: (nid) => [
        rect(nid(), 'Cuadrito', MX, 2.1, 0.3, 0.3, 'accent1'),
        ph({ id: nid(), name: 'Título 1', type: 'title', x: MX, y: 2.6, w: 10.6, h: 1.7, anchor: 'ctr', lst: { 1: { r: { sz: 6600 } } }, prompt: ['¿Preguntas?'] }),
        ph({ id: nid(), name: 'Texto 2', type: 'body', sz: 'quarter', idx: 13, x: MX, y: 4.45, w: 9.5, h: 1.2, lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 2200, color: 'tx2' } } }, prompt: ['Cómo y cuándo se pueden hacer'] }),
        pie(nid),
      ].join(''),
    },
    {
      nombre: 'Cierre', tipo: 'obj', oculta: true, pie: false, imgs: ['logoP'],
      build: (nid, rid) => [
        pic(nid(), 'Logotipo principal', 'alfredopina.ai', rid.logoP, MX, 0.7, 3.4, 3.4 / 6.25),
        ph({ id: nid(), name: 'Título 1', type: 'title', x: MX, y: 2.3, w: 10.4, h: 1.5, anchor: 'b', lst: { 1: { r: { sz: 6000 } } }, prompt: ['Gracias'] }),
        ph({ id: nid(), name: 'Texto 2', type: 'body', sz: 'quarter', idx: 13, x: MX, y: 4.0, w: 8.6, h: 1.8, prompt: ['Siguiente paso', 'Dónde encontrarme'] }),
        ph({ id: nid(), name: 'Lema 3', type: 'body', sz: 'quarter', idx: 14, x: MX, y: 6.3, w: 9, h: 0.5, anchor: 'ctr', lst: { 1: { ...SIN_VINETA, spcBef: 0, r: { sz: 2000, color: 'tx1', font: '+mj-lt' } } }, prompt: ['Tu productividad tiene fórmula.'] }),
      ].join(''),
    },
  ];
}

function layoutXml(T, d, nid, rid) {
  const bg = d.bgEj
    ? `<p:bg><p:bgPr><a:gradFill rotWithShape="1"><a:gsLst>${T.ejBg.map((c, i) => `<a:gs pos="${[0, 50000, 100000][i]}">${clr(c)}</a:gs>`).join('')}</a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>`
    : '';
  return XMLH + `<p:sldLayout ${NS} type="${d.tipo}" preserve="1"${d.oculta ? ' showMasterSp="0"' : ''}><p:cSld name="${esc(d.nombre)}">${bg}<p:spTree>${GRP}${d.build(nid, rid)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

// ───────────── diapositivas de ejemplo ─────────────
// cada una: {layout, shapes:[xml], notas, rels:[{id,type,target}]}
const T_REL = {
  layout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  chart: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
  notes: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide',
  master: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  notesMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster',
  presProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps',
  viewProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps',
  tableStyles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles',
};

function parrafos(items) {
  return items.map((it) => {
    const o = typeof it === 'string' ? { t: it } : it;
    const pPr = o.lvl ? `<a:pPr lvl="${o.lvl}"/>` : '';
    const runs = o.runs ? o.runs.map((r) => `<a:r>${rpr(r)}<a:t>${esc(r.t)}</a:t></a:r>`).join('') : `<a:r>${rpr(o.r || {})}<a:t>${esc(o.t)}</a:t></a:r>`;
    return `<a:p>${pPr}${runs}</a:p>`;
  }).join('');
}
// marcador lleno en una diapositiva
function sph(nid, name, type, idx, items, sz) {
  const attrs = [];
  if (type) attrs.push(`type="${type}"`);
  if (sz) attrs.push(`sz="${sz}"`);
  if (idx !== undefined) attrs.push(`idx="${idx}"`);
  return `<p:sp><p:nvSpPr><p:cNvPr id="${nid()}" name="${esc(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${attrs.join(' ')}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${parrafos(items)}</p:txBody></p:sp>`;
}
const snum = (nid) => `<p:sp><p:nvSpPr><p:cNvPr id="${nid()}" name="Marcador de número de diapositiva"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${fldNum}<a:endParaRPr lang="es-MX"/></a:p></p:txBody></p:sp>`;

function tablaXml(nid, T, x, y, w, filas, anchos) {
  const bd = (tag, c, wd) => `<a:${tag} w="${wd}" cap="flat" cmpd="sng" algn="ctr">${fill(c)}<a:prstDash val="solid"/></a:${tag}>`;
  const sinBorde = (tag) => `<a:${tag} w="0"><a:noFill/></a:${tag}>`;
  const celda = (t, enc, ult) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r>${rpr(enc ? { sz: 1400, b: false, color: T.acTxt, font: FUENTE_MONO, cap: 'all', spc: 100 } : { sz: 1600, color: 'tx1', font: '+mn-lt' })}<a:t>${esc(t)}</a:t></a:r></a:p></a:txBody><a:tcPr marL="${E(0.12)}" marR="${E(0.12)}" marT="${E(0.1)}" marB="${E(0.1)}" anchor="ctr">${sinBorde('lnL')}${sinBorde('lnR')}${enc ? sinBorde('lnT') : sinBorde('lnT')}${enc ? bd('lnB', T.acTxt === 'accent2' ? '6B9FFF' : '1F5FE0', 19050) : bd('lnB', 'tx2', 6350)}${enc ? '<a:noFill/>' : '<a:noFill/>'}</a:tcPr></a:tc>`;
  const total = anchos.reduce((a, b) => a + b, 0);
  const grid = anchos.map((a) => `<a:gridCol w="${E(a * w / total)}"/>`).join('');
  const trs = filas.map((f, i) => `<a:tr h="${E(i === 0 ? 0.5 : 0.55)}">${f.map((c) => celda(c, i === 0)).join('')}</a:tr>`).join('');
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${nid()}" name="Tabla" descr="Tabla de ejemplo con tres columnas"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr><p:ph sz="quarter" idx="13"/></p:nvPr></p:nvGraphicFramePr><p:xfrm><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(0.5 + 0.55 * (filas.length - 1))}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function ejemplos(T, nombres) {
  const S = [];
  const add = (layout, notas, fn) => S.push({ layout, notas, fn });
  const pie = (nid) => snum(nid);
  const titulo = (nid, t) => sph(nid, 'Título 1', 'title', undefined, [t]);

  add('Portada', 'Usa esta diapositiva siempre como la primera. Título: el tema de la presentación en una frase. Subtítulo: el alcance en una línea. Última línea: quién presenta y la fecha. No agregues imágenes ni más texto.',
    (nid) => ({ xml: [
      sph(nid, 'Título 1', 'ctrTitle', undefined, ['Reportes que se arman solos']),
      sph(nid, 'Subtítulo 2', 'subTitle', 1, ['Excel y Power Query para dejar de repetir lo mismo cada mes']),
      sph(nid, 'Texto 3', 'body', 13, ['Alfredo Piña · Instructor y consultor'], 'quarter'),
    ].join('') }));

  add('Agenda', 'Úsala justo después de la portada. De tres a cinco puntos, cada uno en una línea. Sin subpuntos.',
    (nid) => ({ xml: [titulo(nid, 'Lo que vamos a ver'),
      sph(nid, 'Marcador de contenido 2', undefined, 1, ['De dónde salen los datos', 'Limpiar sin repetir', 'Un modelo que se actualiza solo', 'El reporte final'], 'quarter'), pie(nid)].join('') }));

  add('Sección', 'Una por cada tema o bloque grande. Etiqueta: "Tema" y su número. Título: de qué trata el bloque. Una línea debajo. No agregues más texto.',
    (nid) => ({ xml: [
      sph(nid, 'Etiqueta 3', 'body', 13, ['Tema 1'], 'quarter'), titulo(nid, 'De dónde salen los datos'),
      sph(nid, 'Texto 2', 'body', 14, ['Fuentes, tablas y por qué el orden importa'], 'quarter'), pie(nid)].join('') }));

  add('Contenido', 'Diapositiva general de densidad media. Título que dice lo que se aprende. Entre tres y cinco viñetas; usa el segundo nivel solo para aclarar.',
    (nid) => ({ xml: [titulo(nid, 'Una tabla bien armada ahorra horas'),
      sph(nid, 'Marcador de contenido 2', undefined, 1, ['Una fila por registro, una columna por dato', { t: 'Sin celdas combinadas ni filas de subtotal en medio', lvl: 1 }, 'Encabezados únicos y sin espacios al final', 'Un formato de tabla para que crezca sola', { t: 'Las fórmulas se copian solas al agregar filas', lvl: 1 }], 'quarter'), pie(nid)].join('') }));

  add('Contenido', 'Misma diapositiva con densidad alta: úsala solo cuando el tema necesita una lista completa, como una revisión paso a paso. Hasta seis viñetas de una o dos líneas.',
    (nid) => ({ xml: [titulo(nid, 'Qué revisar antes de compartir un reporte'),
      sph(nid, 'Marcador de contenido 2', undefined, 1, [
        'Que los totales coincidan con la fuente original, no solo con el reporte del mes pasado',
        { t: 'Compara al menos un total y una fila al azar contra el sistema de origen', lvl: 1 },
        'Que los encabezados digan lo que contienen y no cambien de nombre entre versiones',
        'Que no queden filtros activos ni filas ocultas que cambien el resultado sin avisar',
        { t: 'Revisa en la barra de estado cuántos registros quedan visibles', lvl: 1 },
        'Que las fórmulas apunten a la tabla completa y no a un rango fijo que se queda corto',
        'Que el archivo tenga un nombre y una fecha de corte que cualquiera entienda',
        'Que quien lo recibe sepa qué hacer: decidir, aprobar o solo enterarse'], 'quarter'), pie(nid)].join('') }));

  add('Puntos clave', 'Úsala para resumir o concluir, con densidad ligera. Máximo tres ideas, cada una en una frase.',
    (nid) => ({ xml: [titulo(nid, 'Lo que te llevas'),
      sph(nid, 'Marcador de contenido 2', undefined, 1, ['Los datos ordenados valen más que la fórmula más lista', 'Si lo repites cada mes, se automatiza', 'Un reporte nuevo es solo actualizar'], 'quarter'), pie(nid)].join('') }));

  add('Dos columnas', 'Para contenido denso: dos bloques de texto de igual peso, de tres a cuatro viñetas por columna.',
    (nid) => ({ xml: [titulo(nid, 'Dos formas de actualizar un reporte'),
      sph(nid, 'Marcador de contenido 2', undefined, 13, ['Copiar y pegar cada mes', 'Rápido la primera vez, pero el mismo trabajo manual se repite cada mes', 'Si cambia el orden o el nombre de una columna, el reporte se rompe sin avisar', 'El procedimiento vive en la cabeza de quien lo hizo, no en un documento', { t: 'Cada paso manual es una oportunidad de pegar el dato en el lugar equivocado', lvl: 1 }], 'half'),
      sph(nid, 'Marcador de contenido 3', undefined, 14, ['Conectar y actualizar', 'Se arma una sola vez y después basta con refrescar la conexión', 'Los pasos quedan guardados y cualquiera puede revisarlos o repetirlos', 'Un cambio en los datos de origen se refleja sin volver a copiar nada', { t: 'El tiempo ahorrado se usa en revisar resultados, no en prepararlos', lvl: 1 }], 'half'),
      pie(nid)].join('') }));

  add('Comparativo', 'Para contrastar dos opciones o un antes y un después. Cada columna lleva un encabezado corto y de tres a cuatro viñetas.',
    (nid) => ({ xml: [titulo(nid, 'Antes y después de automatizar'),
      sph(nid, 'Encabezado izquierdo 2', 'body', 13, ['A mano'], 'half'),
      sph(nid, 'Contenido izquierdo 3', undefined, 14, ['Tres horas armando el reporte cada mes', 'Errores de copiado que nadie detecta a tiempo', 'Solo una persona sabe cómo se hace', 'Si esa persona falta, el reporte no sale'], 'half'),
      sph(nid, 'Encabezado derecho 4', 'body', 15, ['Con Power Query'], 'half'),
      sph(nid, 'Contenido derecho 5', undefined, 16, ['Minutos para actualizar el mismo reporte', 'Los mismos pasos cada vez, sin copiar y pegar', 'El proceso queda documentado en la consulta', 'Cualquiera del equipo puede repetirlo'], 'half'),
      pie(nid)].join('') }));

  add('Imagen y texto', 'Una imagen a pantalla completa a la izquierda y el texto a la derecha. Úsala para presentar a una persona. La imagen siempre cubre todo el recuadro.',
    (nid) => ({
      xml: [
        `<p:pic><p:nvPicPr><p:cNvPr id="${nid()}" name="Imagen 2" descr="Retrato de Alfredo Piña, instructor y consultor"/><p:cNvPicPr><a:picLocks noGrp="1" noChangeAspect="1"/></p:cNvPicPr><p:nvPr><p:ph type="pic" sz="quarter" idx="13"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/><a:srcRect l="25200" r="10800"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>`,
        titulo(nid, 'Quién soy'),
        sph(nid, 'Marcador de texto 3', 'body', 14, ['Alfredo Piña, instructor y consultor de Excel, Power BI, Power Platform e IA', '15 años y cientos de empresas capacitadas', 'Ejercicios hechos con los datos de tu área'], 'half'), pie(nid)].join(''),
      rels: [{ id: 'rId3', type: T_REL.image, target: '../media/foto-alfredo.jpg' }],
    }));

  add('Imagen y texto', 'Misma diapositiva con una captura o una ilustración en lugar de una foto. Texto breve a la derecha.',
    (nid) => ({
      xml: [
        `<p:pic><p:nvPicPr><p:cNvPr id="${nid()}" name="Imagen 2" descr="Cuadrícula tipo hoja de cálculo con un rango seleccionado y su cuadro de autorrelleno"/><p:cNvPicPr><a:picLocks noGrp="1" noChangeAspect="1"/></p:cNvPicPr><p:nvPr><p:ph type="pic" sz="quarter" idx="13"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>`,
        titulo(nid, 'Un rango, una fórmula, un resultado'),
        sph(nid, 'Marcador de texto 3', 'body', 14, ['Selecciona el rango antes de dar formato', { t: 'El cuadro de la esquina continúa la serie', lvl: 1 }, 'Una fórmula bien escrita se copia sola', 'Revisa el resultado con una fila de prueba'], 'half'), pie(nid)].join(''),
      rels: [{ id: 'rId3', type: T_REL.image, target: '../media/imagen-muestra.png' }],
    }));

  add('Cifras clave', 'Para tres cifras que sostienen un argumento. Cada cifra va corta (por ejemplo 15+) y su descripción en una línea.',
    (nid) => ({ xml: [titulo(nid, 'Experiencia que se nota en el aula'),
      sph(nid, 'Cifra 1', 'body', 13, ['15+'], 'quarter'), sph(nid, 'Descripción 1', 'body', 14, ['años formando equipos en Excel, Power BI e IA'], 'quarter'),
      sph(nid, 'Cifra 2', 'body', 15, ['150+'], 'quarter'), sph(nid, 'Descripción 2', 'body', 16, ['empresas capacitadas'], 'quarter'),
      sph(nid, 'Cifra 3', 'body', 17, ['10,000+'], 'quarter'), sph(nid, 'Descripción 3', 'body', 18, ['profesionistas formados'], 'quarter'), pie(nid)].join('') }));

  add('Proceso', 'Para un flujo de tres o cuatro pasos. Cada paso lleva un nombre corto en la primera línea y una frase debajo. Los números salen solos.',
    (nid) => ({ xml: [titulo(nid, 'Del dato crudo al reporte'),
      sph(nid, 'Paso 1', 'body', 13, ['Conectar', { t: 'Traer los datos desde su origen', lvl: 1 }], 'quarter'),
      sph(nid, 'Paso 2', 'body', 14, ['Limpiar', { t: 'Quitar lo que estorba, una sola vez', lvl: 1 }], 'quarter'),
      sph(nid, 'Paso 3', 'body', 15, ['Modelar', { t: 'Relacionar las tablas y medir', lvl: 1 }], 'quarter'),
      sph(nid, 'Paso 4', 'body', 16, ['Reportar', { t: 'Mostrar lo que importa y actualizar', lvl: 1 }], 'quarter'), pie(nid)].join('') }));

  add('Cita', 'Para una frase de cierre o una idea que se repite durante la sesión. Una sola frase, y debajo quién la dice.',
    (nid) => ({ xml: [
      sph(nid, 'Cita 1', 'body', 13, ['Menos horas creando reportes. Más horas tomando decisiones.'], 'quarter'),
      sph(nid, 'Autor 2', 'body', 14, ['alfredopina.ai'], 'quarter'), pie(nid)].join('') }));

  add('Datos', 'Para una gráfica, tabla o diagrama. Una sola gráfica por diapositiva, con título que diga la conclusión. Ajusta la gráfica al recuadro. Si hay fuente, va en la línea de abajo.',
    (nid) => ({
      xml: [
        titulo(nid, 'Horas por reporte, antes y después'),
        `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${nid()}" name="Gráfico 2" descr="Gráfica de columnas con las horas por reporte antes y después de automatizar"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr><p:ph sz="quarter" idx="13"/></p:nvPr></p:nvGraphicFramePr><p:xfrm><a:off x="${E(MX)}" y="${E(1.95)}"/><a:ext cx="${E(CW)}" cy="${E(4.1)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId3"/></a:graphicData></a:graphic></p:graphicFrame>`,
        sph(nid, 'Nota 3', 'body', 14, ['Datos de ejemplo'], 'quarter'), pie(nid)].join(''),
      rels: [{ id: 'rId3', type: T_REL.chart, target: '../charts/chart1.xml' }],
    }));

  add('Datos', 'Misma diapositiva con una tabla de densidad alta. Hasta seis filas; si hay más, divide en dos diapositivas.',
    (nid) => ({ xml: [titulo(nid, 'Qué se ve en cada tema'),
      tablaXml(nid, T, MX, 2.0, CW, [['Tema', 'Qué se aprende', 'Entregable'],
        ['T1 · Fuentes de datos', 'Dónde viven los datos y cómo traerlos', 'Una tabla limpia'],
        ['T2 · Power Query', 'Limpiar y transformar sin repetir pasos', 'Un proceso que se repite'],
        ['T3 · Modelo y medidas', 'Relacionar tablas y calcular con DAX', 'Un modelo conectado'],
        ['T4 · Reporte', 'Elegir qué mostrar y a quién', 'Un informe que se actualiza'],
        ['T5 · Publicación', 'Compartir con permisos y programar la actualización', 'Un reporte en línea'],
        ['T6 · Proyecto final', 'Aplicar todo a un caso real de tu área', 'Un proyecto presentado']], [3.6, 4.7, 3.6]),
      sph(nid, 'Nota 3', 'body', 14, ['Ejemplo de temario'], 'quarter'), pie(nid)].join('') }));

  add('Ejercicio', 'Solo para ejercicios: el título siempre empieza con "Ejercicio -" y la etiqueta de arriba dice siempre EJERCICIO. Entre tres y cinco pasos, cada uno con un verbo. No uses esta diapositiva para explicar teoría.',
    (nid) => ({ xml: [
      sph(nid, 'Etiqueta 3', 'body', 13, ['EJERCICIO'], 'quarter'), titulo(nid, 'Ejercicio - Limpia la tabla de ventas'),
      sph(nid, 'Marcador de contenido 2', undefined, 1, ['Abre el archivo de ventas y selecciona la tabla', 'Quita las filas vacías y los totales intermedios', 'Corrige los encabezados repetidos', 'Dale formato de tabla y guarda'], 'quarter'), pie(nid)].join('') }));

  add('Preguntas', 'Úsala antes del cierre. El título es una sola palabra o pregunta; debajo, cómo y cuándo preguntar.',
    (nid) => ({ xml: [titulo(nid, '¿Preguntas?'), sph(nid, 'Texto 2', 'body', 13, ['Escríbelas en el chat o levanta la mano'], 'quarter'), pie(nid)].join('') }));

  add('Cierre', 'Siempre la última. Título: Gracias o la siguiente acción. Debajo, uno o dos pasos para continuar. El lema de abajo siempre es "Tu productividad tiene fórmula." No agregues nada más.',
    (nid) => ({ xml: [titulo(nid, 'Gracias'),
      sph(nid, 'Texto 2', 'body', 13, ['Practica con el proyecto final esta semana', 'Escríbeme si algo no te salió'], 'quarter'),
      sph(nid, 'Lema 3', 'body', 14, ['Tu productividad tiene fórmula.'], 'quarter')].join('') }));
  return S;
}

// ───────────── notas ─────────────
function notesMasterXml(T) {
  return XMLH + `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GRP}` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Marcador de imagen de diapositiva 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Marcador de notas 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="es-MX"/><a:t>Haga clic para modificar los estilos de texto del patrón</a:t></a:r></a:p></p:txBody></p:sp>` +
    `</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:notesStyle><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
}
function notesSlideXml(texto) {
  return XMLH + `<p:notes ${NS}><p:cSld><p:spTree>${GRP}` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Marcador de imagen de diapositiva 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Marcador de notas 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="es-MX" dirty="0"/><a:t>${esc(texto)}</a:t></a:r></a:p></p:txBody></p:sp>` +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

// ───────────── gráfica de ejemplo (la genera pptxgenjs y se injerta) ─────────────
async function partesGrafica(T) {
  const px = new PptxGenJS();
  px.layout = 'LAYOUT_WIDE';
  const s = px.addSlide();
  const c = T.chart;
  s.addChart(px.charts.BAR, [
    { name: 'Antes', labels: ['Ventas', 'Inventario', 'Cobranza', 'Nómina'], values: [6, 4, 5, 3] },
    { name: 'Después', labels: ['Ventas', 'Inventario', 'Cobranza', 'Nómina'], values: [1, 0.5, 1, 0.5] },
  ], {
    x: 0.5, y: 0.5, w: 11, h: 4, barDir: 'col', barGrouping: 'clustered', barGapWidthPct: 60,
    chartColors: [c.antes, c.despues], showLegend: true, legendPos: 'b', legendColor: c.texto, legendFontFace: FUENTE_TXT, legendFontSize: 14,
    catAxisLabelColor: c.texto, catAxisLabelFontFace: FUENTE_TXT, catAxisLabelFontSize: 14, catAxisLineShow: true,
    valAxisLabelColor: c.texto, valAxisLabelFontFace: FUENTE_TXT, valAxisLabelFontSize: 12, valAxisLineShow: false,
    valGridLine: { color: c.rejilla, size: 0.5 }, catGridLine: { style: 'none' },
    showValue: true, dataLabelColor: c.texto, dataLabelFontFace: FUENTE_TXT, dataLabelFontSize: 13, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.0',
    valAxisTitle: 'Horas', showValAxisTitle: true, valAxisTitleColor: c.texto, valAxisTitleFontFace: FUENTE_TXT, valAxisTitleFontSize: 12,
  });
  const buf = await px.write({ outputType: 'nodebuffer' });
  const z = await JSZip.loadAsync(buf);
  const out = {};
  for (const name of Object.keys(z.files)) {
    if (/^ppt\/(charts|embeddings)\//.test(name) && !z.files[name].dir) out[name] = await z.files[name].async('nodebuffer');
  }
  // pptxgenjs numera las gráficas con un contador global: normalizamos a chart1 / Microsoft_Excel_Sheet1
  const res = {};
  const chartN = Object.keys(out).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n));
  const relsN = Object.keys(out).find((n) => /^ppt\/charts\/_rels\/chart\d+\.xml\.rels$/.test(n));
  const embN = Object.keys(out).find((n) => /^ppt\/embeddings\/.+\.xlsx$/.test(n));
  if (!chartN || !relsN || !embN) throw new Error('faltan partes de la gráfica: ' + Object.keys(out).join(', '));
  res['ppt/charts/chart1.xml'] = out[chartN];
  res['ppt/charts/_rels/chart1.xml.rels'] = Buffer.from(out[relsN].toString('utf8').split(path.basename(embN)).join('Microsoft_Excel_Sheet1.xlsx'));
  res['ppt/embeddings/Microsoft_Excel_Sheet1.xlsx'] = out[embN];
  const extra = Object.keys(out).filter((n) => ![chartN, relsN, embN].includes(n));
  if (extra.length) console.log('(partes extra de la gráfica ignoradas: ' + extra.join(', ') + ')');
  return res;
}

// imagen de muestra: una cuadrícula de hoja de cálculo con un rango seleccionado y su cuadro de autorrelleno
async function imagenMuestra(variante) {
  const sharp = require('sharp');
  const oscuro = variante === 'oscuro';
  const c = oscuro ? { b0: '10141B', b1: '0A0D12', linea: '1D2530', ac: '6B9FFF' } : { b0: 'EEF2F8', b1: 'FBFCFF', linea: 'D2D9E6', ac: '1F5FE0' };
  const W = 1120, H = 1500, P = 140;
  let g = '';
  for (let x = 0; x <= W; x += P) g += `<rect x="${x - 1}" y="0" width="2" height="${H}" fill="#${c.linea}"/>`;
  for (let y = 20; y <= H; y += P) g += `<rect x="0" y="${y - 1}" width="${W}" height="2" fill="#${c.linea}"/>`;
  const celdas = [[280, 300], [420, 440], [560, 580], [700, 300]].map(([x, y]) => `<rect x="${x}" y="${y}" width="${P}" height="${P}" fill="#${c.ac}" fill-opacity=".20"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#${c.b0}"/><stop offset="1" stop-color="#${c.b1}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>${g}${celdas}<rect x="280" y="300" width="560" height="420" fill="#${c.ac}" fill-opacity=".08" stroke="#${c.ac}" stroke-width="8"/><rect x="812" y="692" width="56" height="56" fill="#${c.b1}"/><rect x="820" y="700" width="40" height="40" fill="#${c.ac}"/></svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

// ───────────── ensamblado ─────────────
async function construir(variante, formato) {
  const T = TEMAS[variante];
  const archivos = new Map();
  const L = disenos(T);
  const S = ejemplos(T);
  const NL = L.length;
  const parts = []; // [nombre, contenido, tipoContenido|null]
  const put = (n, c) => { archivos.set(n, c); };
  const ct = []; // overrides
  const over = (n, tipo) => ct.push(`<Override PartName="/${n}" ContentType="${tipo}"/>`);
  const CT = {
    pres: formato === 'potx' ? 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    master: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
    layout: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
    slide: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
    notesM: 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml',
    notes: 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml',
    theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
    props: 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml',
    view: 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml',
    tbl: 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml',
    chart: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
    core: 'application/vnd.openxmlformats-package.core-properties+xml',
    app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
  };
  const rels = (items) => XMLH + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;

  // medios
  put('ppt/media/logo-principal.png', fs.readFileSync(BRAND + T.logoP));
  put('ppt/media/logo-compacto.png', fs.readFileSync(BRAND + T.logoC));
  put('ppt/media/imagen-muestra.png', await imagenMuestra(variante));
  put('ppt/media/foto-alfredo.jpg', fs.readFileSync(REPO + 'assets/img/alfredo-hero.jpg'));

  // tema
  put('ppt/theme/theme1.xml', themeXml(T)); over('ppt/theme/theme1.xml', CT.theme);
  put('ppt/theme/theme2.xml', themeXml(T)); over('ppt/theme/theme2.xml', CT.theme);

  // patrón + diseños
  const layoutRids = L.map((_, i) => `rId${i + 1}`);
  const rThemeM = `rId${NL + 1}`, rLogoM = `rId${NL + 2}`;
  put('ppt/slideMasters/slideMaster1.xml', masterXml(T, layoutRids, rLogoM)); over('ppt/slideMasters/slideMaster1.xml', CT.master);
  put('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([
    ...L.map((_, i) => ({ id: layoutRids[i], type: T_REL.layout, target: `../slideLayouts/slideLayout${i + 1}.xml` })),
    { id: rThemeM, type: T_REL.theme, target: '../theme/theme1.xml' },
    { id: rLogoM, type: T_REL.image, target: '../media/logo-compacto.png' },
  ]));
  L.forEach((d, i) => {
    const nid = contador();
    const rid = { logoP: 'rId2' };
    put(`ppt/slideLayouts/slideLayout${i + 1}.xml`, layoutXml(T, d, nid, rid)); over(`ppt/slideLayouts/slideLayout${i + 1}.xml`, CT.layout);
    const rl = [{ id: 'rId1', type: T_REL.master, target: '../slideMasters/slideMaster1.xml' }];
    if (d.imgs) rl.push({ id: 'rId2', type: T_REL.image, target: '../media/logo-principal.png' });
    put(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, rels(rl));
  });

  // notas (patrón)
  put('ppt/notesMasters/notesMaster1.xml', notesMasterXml(T)); over('ppt/notesMasters/notesMaster1.xml', CT.notesM);
  put('ppt/notesMasters/_rels/notesMaster1.xml.rels', rels([{ id: 'rId1', type: T_REL.theme, target: '../theme/theme2.xml' }]));

  // gráfica
  const gr = await partesGrafica(T);
  for (const [n, buf] of Object.entries(gr)) {
    // pptxgenjs numera por posición; la dejamos como chart1
    put(n, buf);
  }
  const chartPart = Object.keys(gr).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n));
  if (!chartPart) throw new Error('no se generó la gráfica');
  if (chartPart !== 'ppt/charts/chart1.xml') throw new Error('nombre de gráfica inesperado: ' + chartPart);
  over('ppt/charts/chart1.xml', CT.chart);

  // diapositivas
  const slideIds = [];
  S.forEach((s, i) => {
    const n = i + 1;
    const nid = contador();
    const li = L.findIndex((d) => d.nombre === s.layout);
    if (li < 0) throw new Error('diseño no encontrado: ' + s.layout);
    const r = s.fn(nid);
    const xml = XMLH + `<p:sld ${NS}><p:cSld><p:spTree>${GRP}${r.xml}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    put(`ppt/slides/slide${n}.xml`, xml); over(`ppt/slides/slide${n}.xml`, CT.slide);
    put(`ppt/slides/_rels/slide${n}.xml.rels`, rels([
      { id: 'rId1', type: T_REL.layout, target: `../slideLayouts/slideLayout${li + 1}.xml` },
      { id: 'rId2', type: T_REL.notes, target: `../notesSlides/notesSlide${n}.xml` },
      ...(r.rels || []),
    ]));
    put(`ppt/notesSlides/notesSlide${n}.xml`, notesSlideXml(s.notas)); over(`ppt/notesSlides/notesSlide${n}.xml`, CT.notes);
    put(`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`, rels([
      { id: 'rId1', type: T_REL.notesMaster, target: '../notesMasters/notesMaster1.xml' },
      { id: 'rId2', type: T_REL.slide, target: `../slides/slide${n}.xml` },
    ]));
    slideIds.push(n);
  });

  // presentación
  const rBase = 6; // rId1 patrón, 2 props, 3 vista, 4 tema, 5 estilos de tabla, 6 patrón de notas
  put('ppt/presentation.xml', XMLH + `<p:presentation ${NS} saveSubsetFonts="1" autoCompressPictures="0"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId6"/></p:notesMasterIdLst><p:sldIdLst>${slideIds.map((n) => `<p:sldId id="${255 + n}" r:id="rId${rBase + n}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="es-MX"/></a:defPPr><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>`);
  over('ppt/presentation.xml', CT.pres);
  put('ppt/_rels/presentation.xml.rels', rels([
    { id: 'rId1', type: T_REL.master, target: 'slideMasters/slideMaster1.xml' },
    { id: 'rId2', type: T_REL.presProps, target: 'presProps.xml' },
    { id: 'rId3', type: T_REL.viewProps, target: 'viewProps.xml' },
    { id: 'rId4', type: T_REL.theme, target: 'theme/theme1.xml' },
    { id: 'rId5', type: T_REL.tableStyles, target: 'tableStyles.xml' },
    { id: 'rId6', type: T_REL.notesMaster, target: 'notesMasters/notesMaster1.xml' },
    ...slideIds.map((n) => ({ id: `rId${rBase + n}`, type: T_REL.slide, target: `slides/slide${n}.xml` })),
  ]));
  put('ppt/presProps.xml', XMLH + `<p:presentationPr ${NS}/>`); over('ppt/presProps.xml', CT.props);
  put('ppt/viewProps.xml', XMLH + `<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr><p:guideLst/></p:cSldViewPr></p:slideViewPr><p:notesTextViewPr><p:cViewPr><p:scale><a:sx n="1" d="1"/><a:sy n="1" d="1"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:notesTextViewPr><p:gridSpacing cx="72008" cy="72008"/></p:viewPr>`); over('ppt/viewProps.xml', CT.view);
  put('ppt/tableStyles.xml', XMLH + `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`); over('ppt/tableStyles.xml', CT.tbl);

  // documento
  const titulo = `Plantilla alfredopina.ai (${variante})`;
  put('docProps/core.xml', XMLH + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(titulo)}</dc:title><dc:creator>alfredopina.ai</dc:creator><cp:lastModifiedBy>alfredopina.ai</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">2026-11-16T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-16T00:00:00Z</dcterms:modified></cp:coreProperties>`); over('docProps/core.xml', CT.core);
  put('docProps/app.xml', XMLH + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><PresentationFormat>Panorámica</PresentationFormat><Slides>${S.length}</Slides><Notes>${S.length}</Notes></Properties>`); over('docProps/app.xml', CT.app);
  put('_rels/.rels', rels([
    { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', target: 'ppt/presentation.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
    { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties', target: 'docProps/app.xml' },
  ]));
  put('[Content_Types].xml', XMLH + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>${ct.join('')}</Types>`);

  const zip = new JSZip();
  zip.file('[Content_Types].xml', archivos.get('[Content_Types].xml'));
  zip.file('_rels/.rels', archivos.get('_rels/.rels'));
  for (const [n, c] of archivos) if (n !== '[Content_Types].xml' && n !== '_rels/.rels') zip.file(n, c);
  const nombre = `Plantilla alfredopina.ai - ${variante === 'oscuro' ? 'Oscura' : 'Clara'}.${formato}`;
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: formato === 'potx' ? 'application/vnd.openxmlformats-officedocument.presentationml.template' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  return { nombre, buf, slides: S.length, layouts: NL };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const v of VARIANTES) {
    for (const f of ['potx', 'pptx']) {
      const r = await construir(v, f);
      fs.writeFileSync(path.join(OUT_DIR, r.nombre), r.buf);
      console.log(`${r.nombre}: ${r.layouts} diseños, ${r.slides} diapositivas, ${(r.buf.length / 1024).toFixed(0)} KB`);
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
