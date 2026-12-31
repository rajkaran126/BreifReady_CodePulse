/* The brief as a Word file. A .docx is a zip of XML files, so it is written here by hand:
   no library, no server, and the client's text never leaves the browser. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BriefExport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  // Characters XML does not allow would make Word call the file damaged.
  const safe = s => String(s).toWellFormed().replace(/[^\t\n\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const run = t => t.split('\t').map(x => '<w:r><w:t xml:space="preserve">' + safe(x) + '</w:t></w:r>').join('<w:r><w:tab/></w:r>');
  const para = (style, inside) => '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') + inside + '</w:p>';
  function line(t) {
    let m;
    if (!t.trim()) return para('', '');
    if ((m = /^\s*- \[( |x)\] (.*)$/i.exec(t))) return para('BriefItem', run((m[1] === ' ' ? '☐' : '☑') + '\t' + m[2]));
    if ((m = /^\s*[-•] (.*)$/.exec(t))) return para('ListBullet', run(m[1]));
    if ((m = /^\s*(\d{1,3}[.)]) (.*)$/.exec(t))) return para('BriefItem', run(m[1] + '\t' + m[2]));        // the numbers stay exactly as on screen
    return para('', run(t));
  }

  const FONT = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>';
  const heading = (id, name, level, size, before, after) => '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="' + before + '" w:after="' + after + '"/><w:outlineLvl w:val="' + level + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr></w:style>';
  const STYLES = HEAD + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr>' + FONT + '<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + heading('Heading1', 'heading 1', 0, 40, 0, 160) + heading('Heading2', 'heading 2', 1, 26, 280, 80)
    + '<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:spacing w:after="40"/></w:pPr></w:style>'
    + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="BriefItem"><w:name w:val="Brief Item"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="425"/></w:tabs><w:spacing w:after="40"/><w:ind w:left="425" w:hanging="425"/></w:pPr></w:style></w:styles>';
  const LISTS = HEAD + '<w:numbering ' + W + '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="425" w:hanging="425"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';
  const PKG = 'http://schemas.openxmlformats.org/package/2006/', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const TYPES = HEAD + '<Types xmlns="' + PKG + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="' + TYPE + '.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>';
  const RELS = HEAD + '<Relationships xmlns="' + PKG + 'relationships"><Relationship Id="rId1" Type="' + REL + 'officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="' + PKG + 'relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
  const DOCRELS = HEAD + '<Relationships xmlns="' + PKG + 'relationships"><Relationship Id="rId1" Type="' + REL + 'styles" Target="styles.xml"/><Relationship Id="rId2" Type="' + REL + 'numbering" Target="numbering.xml"/></Relationships>';

  /* ---------- zip, without compression ---------- */
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = bytes => { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], index = [];
    let at = 0;
    const record = (size, fields) => { const v = new DataView(new ArrayBuffer(size)); for (const [pos, bytes, value] of fields) v['setUint' + bytes * 8](pos, value, true); return new Uint8Array(v.buffer); };
    for (const [name, text] of files) {
      const n = enc.encode(name), data = enc.encode(text), sum = crc(data);
      const common = p => [[p, 2, 20], [p + 2, 2, 0x0800], [p + 4, 2, 0], [p + 6, 2, 0], [p + 8, 2, 0x21], [p + 10, 4, sum], [p + 14, 4, data.length], [p + 18, 4, data.length], [p + 22, 2, n.length]];
      const local = record(30, [[0, 4, 0x04034b50], ...common(4)]);
      index.push(record(46, [[0, 4, 0x02014b50], [4, 2, 20], ...common(6), [42, 4, at]]), n);
      parts.push(local, n, data);
      at += local.length + n.length + data.length;
    }
    const size = index.reduce((s, x) => s + x.length, 0);
    const all = [...parts, ...index, record(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, at]])];
    const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
    let pos = 0;
    for (const x of all) { out.set(x, pos); pos += x.length; }
    return out;
  }

  /* sections: [{ title, body }], exactly as shown in the brief panel, edits included. Returns the file's bytes. */
  function docx(title, sections, when) {
    const body = para('Heading1', run(title)) + sections.filter(s => s.body.trim()).map(s => para('Heading2', run(s.title)) + s.body.trim().split(/\r?\n/).map(line).join('')).join('');
    const doc = HEAD + '<w:document ' + W + '><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1304" w:right="1304" w:bottom="1304" w:left="1304" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const made = (when || new Date()).toISOString().slice(0, 19) + 'Z';
    const core = HEAD + '<cp:coreProperties xmlns:cp="' + PKG + 'metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + safe(title) + '</dc:title><dc:creator>BriefReady</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + made + '</dcterms:created></cp:coreProperties>';
    return zip([['[Content_Types].xml', TYPES], ['_rels/.rels', RELS], ['word/document.xml', doc], ['word/_rels/document.xml.rels', DOCRELS], ['word/styles.xml', STYLES], ['word/numbering.xml', LISTS], ['docProps/core.xml', core]]);
  }
  return { docx, TYPE };
});
