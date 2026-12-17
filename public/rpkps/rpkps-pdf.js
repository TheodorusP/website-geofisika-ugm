/* Loaded only on PDF export. Searchable text, nested tables and embedded Open Sans. */
(function () {
  'use strict';
  if (window.gfRpkpsPdf) return;
  var base = new URL('./', document.currentScript ? document.currentScript.src : document.baseURI).href;
  var resources;
  var imageCache = new Map();
  function tag(element) { return element.tagName.toLowerCase(); }
  function hasClass(element, name) { return (element.className || '').split(/\s+/).includes(name); }
  function children(element, name) { return Array.from(element.children).filter(function (child) { return tag(child) === name; }); }
  function grid(element) {
    var rows = [];
    Array.from(element.children).forEach(function (child) {
      if (['tbody', 'thead', 'tfoot'].includes(tag(child))) rows.push.apply(rows, children(child, 'tr'));
      else if (tag(child) === 'tr') rows.push(child);
    });
    var occupied = [];
    var entries = [];
    rows.forEach(function (row, ri) {
      if (!occupied[ri]) occupied[ri] = [];
      var ci = 0;
      Array.from(row.children).filter(function (cell) { return ['th', 'td'].includes(tag(cell)); }).forEach(function (cell) {
        while (occupied[ri][ci]) ci += 1;
        var width = cell.colSpan || 1;
        var height = cell.rowSpan || 1;
        entries.push({element: cell, row: ri, col: ci, width: width, height: height});
        for (var y = 0; y !== height; y += 1) {
          if (!occupied[ri + y]) occupied[ri + y] = [];
          for (var x = 0; x !== width; x += 1) {
            if (occupied[ri + y][ci + x]) throw new Error('Overlapping PDF cells');
            occupied[ri + y][ci + x] = true;
          }
        }
        ci += width;
      });
    });
    if (!rows.length) throw new Error('Empty PDF table');
    var count = occupied[0].length;
    if (occupied.length !== rows.length || occupied.some(function (row) { return row.length !== count || Array.from(row).some(function (cell) { return !cell; }); })) throw new Error('Invalid PDF grid');
    return {rows: rows, count: count, entries: entries};
  }
  var layout = {
    hLineWidth: function () { return 0.45; }, vLineWidth: function () { return 0.45; },
    hLineColor: function () { return '#b9cddc'; }, vLineColor: function () { return '#b9cddc'; },
    paddingLeft: function () { return 3; }, paddingRight: function () { return 3; },
    paddingTop: function () { return 3; }, paddingBottom: function () { return 3; }
  };
  function content(element, availableWidth) {
    if (tag(element) === 'table') return makeTable(element, availableWidth);
    if (tag(element) === 'svg') return {svg: new XMLSerializer().serializeToString(element), width: availableWidth};
    if (hasClass(element, 'gf-rpkps-institution-cell')) return {
      text: Array.from(element.children).map(function (line) { return line.textContent; }).join('\n'),
      margin: [0, 0, 0, 0]
    };
    if (hasClass(element, 'gf-rpkps-document-logo-cell') || hasClass(element, 'gf-rpkps-normalized-logo')) return {
      image: 'ugmLogo', fit: [availableWidth, 44], alignment: 'center', margin: [0, 1.5, 0, 1.5]
    };
    if (tag(element) === 'img') return {image: 'ugmLogo', fit: [32, 32], alignment: 'center', margin: [0, 1, 0, 1]};
    if (['p', 'li'].includes(tag(element))) return {text: element.textContent, margin: [0, 0, 0, 4]};
    if (!element.children.length) {
      // Open Sans has no checkmark glyph. Draw the original matrix mark as a
      // vector instead of substituting a font or silently losing the symbol.
      if (element.textContent.trim() === '\u2713') return {
        canvas: [
          {type: 'line', x1: 1, y1: 4, x2: 4, y2: 7, lineWidth: 0.8, lineColor: '#000000'},
          {type: 'line', x1: 4, y1: 7, x2: 9, y2: 1, lineWidth: 0.8, lineColor: '#000000'}
        ], margin: [Math.max(0, (availableWidth - 10) / 2), 1, 0, 1]
      };
      return {text: element.textContent};
    }
    return {stack: Array.from(element.children).filter(function (child) { return tag(child) !== 'caption' && tag(child) !== 'colgroup'; }).map(function (child) { return content(child, availableWidth); })};
  }
  function makeTable(element, availableWidth) {
    var structure = grid(element);
    // Subtract PDF table padding and border widths before allocating columns.
    var usable = availableWidth - structure.count * 6.45 - 0.45;
    var widths;
    var cols = children(element, 'colgroup');
    if (cols.length) {
      var weights = Array.from(cols[0].children).map(function (col) { return parseFloat(col.style.width) || 1; });
      var sum = weights.reduce(function (a, b) { return a + b; }, 0);
      widths = weights.map(function (weight) { return usable * weight / sum; });
    } else if (structure.count === 2) {
      var first = structure.entries[0].element.textContent;
      var labelWidth = /^CPL\b/.test(first) ? 36 : /^PAGF\d/.test(first) ? 70 : usable * 0.28;
      widths = [Math.min(labelWidth, usable * 0.35), usable - Math.min(labelWidth, usable * 0.35)];
    } else if (structure.count === 4 && structure.entries.some(function (entry) { return /Materi Pembelajaran/.test(entry.element.textContent); })) {
      widths = [0.17, 0.40, 0.25, 0.18].map(function (ratio) { return ratio * usable; });
    } else {
      widths = Array(structure.count).fill(usable / structure.count);
    }
    if (widths.length !== structure.count || widths.some(function (width) { return width <= 0; })) throw new Error('Invalid PDF widths');
    var body = structure.rows.map(function () { return Array.from({length: structure.count}, function () { return {}; }); });
    structure.entries.forEach(function (entry) {
      var cellWidth = widths.slice(entry.col, entry.col + entry.width).reduce(function (a, b) { return a + b; }, 0) + (entry.width - 1) * 6.45;
      var cell = content(entry.element, cellWidth);
      cell.colSpan = entry.width;
      cell.rowSpan = entry.height;
      if (tag(entry.element) === 'th' && !hasClass(entry.element, 'gf-rpkps-course-code-cell')) {
        cell.bold = true; cell.color = '#073c64'; cell.fillColor = '#f2f6f9';
      } else {
        cell.color = '#000000';
      }
      body[entry.row][entry.col] = cell;
    });
    return {table: {widths: widths, body: body, dontBreakRows: false}, layout: layout};
  }
  function coverPage(cover) {
    var width = 595.28 - 56.7;
    function block(stack, top) {
      return {stack: stack, absolutePosition: {x: 28.35, y: top}, width: width, alignment: 'center'};
    }
    return [
      block([
        {text: 'RENCANA PROGRAM DAN\nKEGIATAN PEMBELAJARAN SEMESTER\n(RPKPS)', fontSize: 16, bold: true, lineHeight: 1.15},
        {text: cover.semester, fontSize: 16, bold: true, margin: [0, 5, 0, 0]}
      ], 44),
      {image: 'ugmLogo', fit: [170, 170], absolutePosition: {x: (595.28 - 170) / 2, y: 205}},
      block([
        {text: cover.program, fontSize: 12},
        {text: cover.title, fontSize: 12, margin: [0, 4, 0, 0]},
        {text: cover.course_code + (cover.credits !== null ? ' (' + cover.credits + ' SKS)' : ''), fontSize: 12, margin: [0, 4, 0, 0]}
      ], 420),
      block([
        {text: 'Tim Pengampu:', fontSize: 12, margin: [0, 0, 0, 5]},
        {text: cover.teachers.join('\n'), fontSize: 12, lineHeight: 1.15}
      ], 520),
      block([
        {text: 'UNIVERSITAS GADJAH MADA', fontSize: 13, bold: true},
        {text: 'FAKULTAS MATEMATIKA DAN ILMU PENGETAHUAN ALAM', fontSize: 13, bold: true, margin: [0, 4, 0, 0]},
        {text: cover.year, fontSize: 13, bold: true, margin: [0, 4, 0, 0]}
      ], 670)
    ];
  }
  function buildDefinition(table, logo, filename, cover) {
    var bodyBlocks = [];
    function appendDocument(element) {
      if (['table','p','ul','ol','img','svg'].includes(tag(element))) bodyBlocks.push(content(element,595.28-56.7));
      else Array.from(element.children).forEach(appendDocument);
    }
    appendDocument(table);
    var documentContent = bodyBlocks.slice();
    if (cover) {
      if (!logo) throw new Error('Missing cover logo');
      documentContent = coverPage(cover);
      documentContent[documentContent.length - 1].pageBreak = 'after';
      documentContent.push.apply(documentContent,bodyBlocks);
    }
    var definition = {
      pageSize: 'A4', pageOrientation: 'portrait', pageMargins: [28.35, 28.35, 28.35, 28.35],
      info: {title: filename, subject: 'Rencana Program dan Kegiatan Pembelajaran Semester'},
      defaultStyle: {font: 'OpenSans', fontSize: 7.5, lineHeight: 1.15, color: '#000000'},
      content: documentContent, images: {}, compress: true
    };
    if (cover || table.querySelectorAll('img').length) {
      if (!logo) throw new Error('Missing PDF logo');
      definition.images.ugmLogo = logo;
    }
    return definition;
  }
  function fetchWithTimeout(url, type) {
    var controller = new AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, 20000);
    return fetch(url, {signal: controller.signal, credentials: 'omit', cache: 'force-cache'}).then(function (response) {
      if (!response.ok) throw new Error('PDF resource unavailable');
      return type === 'json' ? response.json() : response.blob();
    }).finally(function () { window.clearTimeout(timer); });
  }
  function loadResources() {
    if (resources) return resources;
    resources = Promise.all([
      new Promise(function (resolve, reject) {
        if (window.pdfMake) { resolve(window.pdfMake); return; }
        var script = document.createElement('script');
        var timer = window.setTimeout(function () { script.remove(); reject(new Error('PDF library timeout')); }, 20000);
        script.src = new URL('vendor/pdfmake-0.2.20.min.js', base).href;
        script.onload = function () { window.clearTimeout(timer); window.pdfMake ? resolve(window.pdfMake) : reject(new Error('PDF library unavailable')); };
        script.onerror = function () { window.clearTimeout(timer); script.remove(); reject(new Error('PDF library unavailable')); };
        document.head.appendChild(script);
      }),
      fetchWithTimeout(new URL('vendor/open-sans-vfs.json', base).href, 'json')
    ]).catch(function (error) { resources = null; throw error; });
    return resources;
  }
  function logoData(url) {
    if (!imageCache.has(url)) imageCache.set(url, fetchWithTimeout(url, 'blob').then(function (blob) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(new Error('PDF logo unavailable')); };
        reader.readAsDataURL(blob);
      });
    }).catch(function (error) { imageCache.delete(url); throw error; }));
    return imageCache.get(url);
  }
  async function download(table, filename, cover) {
    var image = table.querySelector('img');
    var result = await Promise.all([loadResources(), image ? logoData(image.src) : Promise.resolve(null)]);
    var pdf = result[0][0];
    var vfs = result[0][1];
    var fonts = {OpenSans: {normal: 'OpenSans-Regular.ttf', bold: 'OpenSans-Bold.ttf', italics: 'OpenSans-Regular.ttf', bolditalics: 'OpenSans-Bold.ttf'}};
    var definition = buildDefinition(table, result[1], filename, cover);
    return new Promise(function (resolve, reject) {
      try { pdf.createPdf(definition, null, fonts, vfs).download(filename + '.pdf', resolve); }
      catch (error) { reject(error); }
    });
  }
  window.gfRpkpsPdf = {download: download, buildDefinition: buildDefinition};
})();
