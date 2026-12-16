/* RPKPS modal pilot: fetched on demand, rendered as text/nodes, cached per visit. */
(function () {
  'use strict';
  if (window.gfRpkpsModal) return;
  var courseCache = new Map();
  var assetCache = new Map();
  var activeRequest = 0;
  var controller;
  var opener;
  var previousOverflow;
  var dialog;
  var title;
  var subtitle;
  var teachers;
  var coverInfo;
  var status;
  var error;
  var layout;
  var nav;
  var content;
  var download;
  var pdfFilename;
  var pdfCover;
  var saveButton;
  var sourceAssets;

  var exporterPromise;
  var scriptBase = new URL('./', document.currentScript ? document.currentScript.src : document.baseURI).href;
  function loadExporter() {
    if (window.gfRpkpsPdf) return Promise.resolve(window.gfRpkpsPdf);
    if (exporterPromise) return exporterPromise;
    exporterPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var timer = window.setTimeout(function () { script.remove(); reject(new Error('PDF export timeout')); }, 20000);
      script.src = new URL('rpkps-pdf.js', scriptBase).href;
      script.onload = function () { window.clearTimeout(timer); window.gfRpkpsPdf ? resolve(window.gfRpkpsPdf) : reject(new Error('PDF exporter unavailable')); };
      script.onerror = function () { window.clearTimeout(timer); script.remove(); reject(new Error('PDF exporter unavailable')); };
      document.head.appendChild(script);
    }).catch(function (error) { exporterPromise = null; throw error; });
    return exporterPromise;
  }
  async function savePdf() {
    var sourceTable = content.querySelector('.gf-rpkps-document-table');
    if (!sourceTable || !pdfFilename || saveButton.disabled) return;
    var table = sourceTable.cloneNode(true);
    var filename = pdfFilename;
    var cover = pdfCover;
    var request = activeRequest;
    saveButton.disabled = true;
    saveButton.textContent = 'Menyiapkan PDF...';
    status.hidden = true;
    try {
      var exporter = await loadExporter();
      await exporter.download(table, filename, cover);
    } catch (failure) {
      if (request === activeRequest && dialog.open) {
        status.textContent = 'PDF belum dapat disimpan. Periksa koneksi Anda, lalu pilih Unduh PDF kembali.';
        status.hidden = false;
      }
    } finally {
      if (request === activeRequest) {
        saveButton.textContent = 'Unduh PDF';
        saveButton.disabled = false;
      }
    }
  }

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function fieldLabel(element, text) {
    text = text.replace(/(Capaian Pembelajaran Lulusan\s*\(CPL\)\s*yang Dibebankan pada)\s*MK\b/gi, '$1 Mata Kuliah');
    text = text.replace(/\bsks\b/gi, 'SKS').replace(/Koordinator Bidang Keahlian\s*\(Jika Ada\)/gi, 'Koordinator Bidang Keahlian');
    var start = text.search(/\(+\s*(?:Brief|Course|Program|Learning|Student|Access|Blueprint|Reference|Team|Authorization|Evaluation|Credit|Semester|Prerequisite|Date|Coordinator|Head|Time)\b/);
    if (start === -1) { element.textContent = text; return; }
    element.textContent = text.slice(0, start).trim();
  }
  function safeUrl(value, base) {
    var url = new URL(value, base || document.baseURI);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid URL');
    return url.href;
  }
  function validate(data, code) {
    if (!data || data.schema_version !== 1 || data.course_code !== code || typeof data.title !== 'string' || !Array.isArray(data.sections) || !data.sections.length) throw new Error('Invalid course');
    var ids = new Set();
    data.sections.forEach(function (section) {
      if (!section || typeof section.id !== 'string' || ids.has(section.id) || typeof section.title !== 'string' || !Array.isArray(section.blocks)) throw new Error('Invalid section');
      ids.add(section.id);
      if (section.original_label && typeof section.original_label.text !== 'string') throw new Error('Invalid label');
      section.blocks.forEach(checkBlock);
    });
    function checkBlock(block) {
        if (!block || typeof block.type !== 'string') throw new Error('Invalid block');
        if (block.type === 'paragraph') {
          if (typeof block.text !== 'string') throw new Error('Invalid paragraph');
        } else if (['ordered_list', 'unordered_list'].includes(block.type)) {
          if (!Array.isArray(block.items) || block.items.some(function (item) { return typeof item.text !== 'string'; })) throw new Error('Invalid list');
        } else if (block.type === 'table') {
          if (!Array.isArray(block.rows) || !block.rows.length) throw new Error('Invalid table');
          block.rows.forEach(function (row) {
            if (!Array.isArray(row)) throw new Error('Invalid row');
            row.forEach(function (cell) {
              if (typeof cell.text !== 'string') throw new Error('Invalid cell');
              ['rowspan', 'colspan'].forEach(function (key) {
                if (cell[key] !== undefined && (!Number.isInteger(cell[key]) || Math.sign(cell[key]) !== 1 || cell[key] > 1000)) throw new Error('Invalid span');
              });
              if (cell.blocks) cell.blocks.forEach(checkBlock);
            });
          });
        } else if (block.type === 'image') {
          if (typeof block.shared_asset_id !== 'string') throw new Error('Unsupported image');
        } else {
          // Never silently omit an unsupported source-content block.
          throw new Error('Unsupported content');
        }
    }
    if (data.document_blocks) data.document_blocks.forEach(checkBlock);
    if (data.presentation_blocks) data.presentation_blocks.forEach(checkBlock);
    return data;
  }
  function restore() {
    activeRequest += 1;
    if (controller) controller.abort();
    document.body.style.overflow = previousOverflow || '';
    if (opener && opener.isConnected) opener.focus();
  }
  function createDialog() {
    if (dialog) return;
    dialog = node('dialog', 'gf-rpkps-dialog');
    dialog.setAttribute('aria-labelledby', 'gf-rpkps-dialog-title');
    dialog.setAttribute('aria-describedby', 'gf-rpkps-dialog-subtitle');
    var header = node('div', 'gf-rpkps-header');
    var heading = node('div', 'gf-rpkps-header-info');
    title = node('h2', 'gf-rpkps-title');
    title.id = 'gf-rpkps-dialog-title';
    subtitle = node('p', 'gf-rpkps-subtitle');
    subtitle.id = 'gf-rpkps-dialog-subtitle';
    teachers = node('p', 'gf-rpkps-teachers');
    teachers.hidden = true;
    coverInfo = node('div', 'gf-rpkps-cover-info');
    heading.append(title, subtitle);
    var close = node('button', 'gf-rpkps-button gf-rpkps-close', 'Tutup');
    close.type = 'button';
    close.setAttribute('aria-label', 'Tutup RPKPS');
    close.autofocus = true;
    close.addEventListener('click', function () { dialog.close(); });
    var actions = node('div', 'gf-rpkps-header-actions');
    saveButton = node('button', 'gf-rpkps-button gf-rpkps-save', 'Unduh PDF');
    saveButton.type = 'button';
    saveButton.disabled = true;
    saveButton.addEventListener('click', savePdf);
    actions.append(saveButton, close);
    header.append(heading, coverInfo, actions, teachers);
    status = node('p', 'gf-rpkps-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    error = node('div', 'gf-rpkps-error');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    layout = node('div', 'gf-rpkps-layout');
    layout.hidden = true;
    nav = node('nav', 'gf-rpkps-nav');
    nav.setAttribute('aria-label', 'Bagian RPKPS');
    content = node('div', 'gf-rpkps-content');
    content.tabIndex = 0;
    content.setAttribute('role', 'region');
    content.setAttribute('aria-label', 'Tabel lengkap RPKPS — dapat digulir');
    layout.append(nav, content);
    var footer = node('div', 'gf-rpkps-footer');
    download = node('a', 'gf-rpkps-button', 'Unduh PDF');
    download.target = '_blank';
    download.rel = 'noopener noreferrer';
    download.hidden = true;
    footer.appendChild(download);
    footer.hidden = true;
    dialog.append(header, status, error, layout, footer);
    dialog.addEventListener('close', restore);
    dialog.addEventListener('click', function (event) {
      if (event.target !== dialog) return;
      var rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab') return;
      var items = Array.from(dialog.querySelectorAll('button,a[href],[tabindex="0"]')).filter(function (item) { return !item.disabled && item.getClientRects().length; });
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    document.body.appendChild(dialog);
  }
  function renderTable(block, caption, prefix, renderCell) {
    var wrap = node('div', 'gf-rpkps-table-wrap');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', caption + ' — tabel dapat digulir');
    var table = node('table', 'gf-rpkps-table');
    if (block.presentation_role === 'identity') table.className += ' gf-rpkps-normalized-identity';
    if (block.presentation_role && /^[a-z-]+$/.test(block.presentation_role)) table.className += ' gf-rpkps-role-' + block.presentation_role;
    if (block.column_weights && block.column_weights.length) {
      var cols = node('colgroup');
      var total = block.column_weights.reduce(function (a, b) { return a + b; }, 0);
      block.column_weights.forEach(function (weight) { var col = node('col'); col.style.width = (weight / total * 100) + '%'; cols.appendChild(col); });
      table.appendChild(cols);
    }
    table.appendChild(node('caption', 'gf-rpkps-sr', caption));
    var grid = [];
    var entries = [];
    block.rows.forEach(function (row, ri) {
      if (!grid[ri]) grid[ri] = [];
      var ci = 0;
      row.forEach(function (cell) {
        while (grid[ri][ci]) ci += 1;
        var entry = {cell: cell, row: ri, col: ci, width: cell.colspan || 1, height: cell.rowspan || 1};
        for (var dy = 0; dy !== entry.height; dy += 1) {
          if (!grid[ri + dy]) grid[ri + dy] = [];
          for (var dx = 0; dx !== entry.width; dx += 1) {
            if (grid[ri + dy][ci + dx]) throw new Error('Overlapping table cells');
            grid[ri + dy][ci + dx] = entry;
          }
        }
        entry.rowHeader = !cell.header && ci === 0 && !!cell.text && !prefix.includes('authorization') && !prefix.includes('gf-rpkps-document-');
        entry.element = node(cell.header || entry.rowHeader ? 'th' : 'td');
        if (cell.presentation_role && /^[a-z-]+$/.test(cell.presentation_role)) entry.element.className = 'gf-rpkps-role-' + cell.presentation_role;
        if (cell.presentation_role === 'logo') entry.element.className = 'gf-rpkps-normalized-logo';
        if (cell.presentation_role === 'institution') entry.element.className = 'gf-rpkps-normalized-institution';
        if (!cell.header && ci === 0 && prefix.includes('authorization')) entry.element.className = 'gf-rpkps-date-cell';
        if (cell.display_text !== undefined) { entry.element.textContent = cell.display_text; entry.element.style.whiteSpace = 'pre-line'; }
        else if (cell.blocks && cell.blocks.some(function (block) { return block.type === 'table'; }) && renderCell) renderCell(entry.element,cell.blocks,prefix+'-cell-'+entries.length);
        else if (cell.header) fieldLabel(entry.element, cell.text);
        else if (cell.positioned_words && cell.source_size) {
          var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('viewBox', '0 0 ' + cell.source_size.join(' '));
          svg.setAttribute('class', 'gf-rpkps-source-svg');
          svg.setAttribute('role', 'img');
          svg.setAttribute('aria-label', cell.text);
          cell.positioned_words.forEach(function (word) {
            if (word.text === '\u2713') {
              var mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
              mark.setAttribute('d', 'M' + word.x + ',' + (word.y-3) + ' l2,2 l5,-6');
              mark.setAttribute('fill', 'none'); mark.setAttribute('stroke', '#000'); mark.setAttribute('stroke-width', '.7'); svg.appendChild(mark);
            } else {
              var text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
              text.setAttribute('x', word.x); text.setAttribute('y', word.y);
              text.setAttribute('font-size', word.size); text.setAttribute('font-family', 'OpenSans');
              text.setAttribute('fill', '#000000'); text.setAttribute('textLength', word.width);
              text.setAttribute('lengthAdjust', 'spacingAndGlyphs'); text.textContent = word.text; svg.appendChild(text);
            }
          });
          entry.element.appendChild(svg);
        } else if (cell.blocks && cell.blocks.length && renderCell) renderCell(entry.element, cell.blocks, prefix + '-cell-' + entries.length);
        else entry.element.textContent = cell.text;
        if (cell.preserve_lines && !cell.positioned_words && cell.display_text === undefined && !cell.header) entry.element.className += ' gf-rpkps-source-lines';
        if (cell.section_title) {
          entry.element.setAttribute('data-rpkps-section-title', cell.section_title);
          entry.element.id = prefix + '-section-' + entries.length;
          entry.element.tabIndex = -1;
        }
        if (cell.colspan) entry.element.colSpan = cell.colspan;
        if (cell.rowspan) entry.element.rowSpan = cell.rowspan;
        if (cell.header || entry.rowHeader) {
          if (!entry.element.id) entry.element.id = prefix + '-h' + entries.length;
          var rowLabel = ['row-code','section-label'].includes(cell.presentation_role) || entry.rowHeader;
          entry.element.setAttribute('scope', rowLabel ? (entry.height === 1 ? 'row' : 'rowgroup') : (entry.width === 1 ? 'col' : 'colgroup'));
        }
        entries.push(entry);
        ci += entry.width;
      });
    });
    var expectedWidth = grid[0].length;
    if (grid.length !== block.rows.length || grid.some(function (row) { return row.length !== expectedWidth || Array.from(row).some(function (cell) { return !cell; }); })) throw new Error('Invalid table layout');
    var body = node('tbody');
    block.rows.forEach(function (_, ri) {
      var row = node('tr');
      entries.filter(function (entry) { return entry.row === ri; }).forEach(function (entry) {
        if (!entry.cell.header) {
          var headers = entries.filter(function (other) {
            if (other === entry) return false;
            if (other.rowHeader) return other.row <= entry.row && entry.row < other.row + other.height;
            return other.cell.header && other.row < entry.row && other.col < entry.col + entry.width && entry.col < other.col + other.width;
          }).map(function (other) { return other.element.id; });
          if (headers.length) entry.element.setAttribute('headers', headers.join(' '));
        }
        row.appendChild(entry.element);
      });
      body.appendChild(row);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }
  function render(data, shared) {
    sourceAssets = shared;
    var fragment = document.createDocumentFragment();
    var navigation = document.createDocumentFragment();
    navigation.appendChild(node('p', '', 'Isi RPKPS'));
    function image(block) {
      var asset = shared.assets && shared.assets[block.shared_asset_id];
      if (!asset || !asset.url) throw new Error('Missing shared asset');
      var img = node('img', 'gf-rpkps-logo');
      img.src = safeUrl(asset.url);
      img.alt = asset.alt || '';
      img.loading = 'lazy';
      img.decoding = 'async';
      return img;
    }
    function appendBlock(parent, block, section, index) {
      if (block.type === 'paragraph') parent.appendChild(node('p', '', block.text.replace(/\s*\(After completing the course, students are expected to be able to:\)/g, '').trim()));
      else if (block.type === 'table') parent.appendChild(renderTable(block, section.title, 'gf-rpkps-' + section.id + '-' + index, function (cell, blocks, prefix) {
        blocks.forEach(function (nested, ni) { appendBlock(cell, nested, {id: prefix, title: section.title}, ni); });
      }));
      else if (block.type === 'image') parent.appendChild(image(block));
      else {
        var list = node(block.type === 'ordered_list' ? 'ol' : 'ul', block.source_numbering_in_text ? 'gf-rpkps-list' : '');
        block.items.forEach(function (item) { list.appendChild(node('li', '', item.text)); });
        parent.appendChild(list);
      }
    }
    var coverFragment = document.createDocumentFragment();
    var info = data.cover_information || {};
    var meta = data.metadata || {};
    var summary = node('div', 'gf-rpkps-summary');
    function pill(text) { summary.appendChild(node('span', 'gf-rpkps-pill', text)); }
    if (data.curriculum_year) pill('Kurikulum ' + data.curriculum_year);
    if (meta.total_credits || meta.credits) pill((meta.total_credits || meta.credits.theory + meta.credits.practical) + ' SKS');
    var classifications = meta.classifications || {};
    var requirement = classifications.requirement_status;
    if (requirement) pill(requirement.code === 'MKW' ? 'Wajib' : requirement.code === 'MKP' ? 'Pilihan' : requirement.name);
    var term = (data.academic_term || '').match(/(?:^|\s)(Gasal|Genap)(?:\s|$)/i);
    if (!term && meta.semester_from_description_and_curriculum) term = ['', Number(meta.semester_from_description_and_curriculum) % 2 ? 'Gasal' : 'Genap'];
    if (term) pill('Semester ' + term[1]);
    if (meta.semester_from_description_and_curriculum) pill('Semester ' + meta.semester_from_description_and_curriculum);
    if (meta.credits) pill('Teori ' + meta.credits.theory + ' SKS \u00b7 Praktik ' + meta.credits.practical + ' SKS');
    coverFragment.appendChild(summary);
    if (data.document_blocks) {
      var sourceDocument = node('div', 'gf-rpkps-source-document');
      (data.presentation_blocks || data.document_blocks).forEach(function (block, index) { appendBlock(sourceDocument, block, {id: 'document-' + index, title: 'RPKPS'}, index); });
      var mainTables = sourceDocument.querySelectorAll('table');
      Array.from(mainTables).forEach(function (table) { table.className += ' gf-rpkps-original-table'; });
      var targets = sourceDocument.querySelectorAll('[data-rpkps-section-title]');
      var seenTitles = new Set();
      Array.from(targets).forEach(function (target) {
        var label = target.getAttribute('data-rpkps-section-title');
        if (seenTitles.has(label)) return;
        seenTitles.add(label);
        var button = node('button', '', label); button.type = 'button';
        button.addEventListener('click', function () { content.scrollTop = target.offsetTop - content.offsetTop; target.focus({preventScroll:true}); });
        navigation.appendChild(button);
      });
      // The PDF export accepts a wrapper containing source table(s) and retained text.
      sourceDocument.className += ' gf-rpkps-document-table';
      fragment.appendChild(sourceDocument);
    } else {
    var table = node('table', 'gf-rpkps-document-table');
    table.appendChild(node('caption', 'gf-rpkps-sr', 'Rencana Program dan Kegiatan Pembelajaran Semester \u2014 ' + data.title));
    var columns = node('colgroup');
    ['12.5%', '24%', '6%', '6%', '8%', '22.5%', '21%'].forEach(function (width) {
      var col = node('col'); col.style.width = width; columns.appendChild(col);
    });
    table.appendChild(columns);
    data.sections.filter(function (section) { return section.id !== 'cover'; }).forEach(function (section, si) {
      var group = node('tbody', 'gf-rpkps-document-group');
      group.id = 'gf-rpkps-section-' + si;
      var target;
      if (section.id === 'document-header') {
        var row = node('tr');
        var logoCell = node('td', 'gf-rpkps-document-logo-cell');
        var schoolCell = node('td', 'gf-rpkps-institution-cell'); schoolCell.colSpan = 5;
        var codeCell = node('td', 'gf-rpkps-document-code'); codeCell.colSpan = 1;
        section.blocks.forEach(function (block, bi) {
          if (block.type === 'image') logoCell.appendChild(image(block));
          else if (block.type === 'table') appendBlock(codeCell, block, section, bi);
          else if (bi === 0) {
            var lines = block.text.match(/^(Universitas Gadjah Mada)\s+(Fakultas.*?)\s+(Program Studi.*?)\s+(Semester (?:Gasal|Genap))/i);
            if (lines) lines.slice(1).forEach(function (line) { schoolCell.appendChild(node('p', 'gf-rpkps-institution-line', line)); });
            else appendBlock(schoolCell, block, section, bi);
          }
        });
        row.append(logoCell, schoolCell, codeCell);
        group.appendChild(row);
        var banner = node('tr'); var bannerCell = node('th'); bannerCell.colSpan = 7;
        section.blocks.filter(function (block, index) { return block.type === 'paragraph' && index !== 0; }).forEach(function (block, index) { appendBlock(bannerCell, block, section, index); });
        banner.appendChild(bannerCell); group.appendChild(banner);
        target = bannerCell;
      } else if (section.id === 'identity') {
        var identityBlock = JSON.parse(JSON.stringify(section.blocks[0]));
        if (!identityBlock.rows[1][4].text.trim() && meta.semester_from_description_and_curriculum) {
          identityBlock.rows[1][4].text = String(meta.semester_from_description_and_curriculum);
        }
        var statuses = Object.values(classifications).filter(function (classification) {
          return classification && classification.code && classification.name;
        }).map(function (classification) { return classification.code + ' \u2014 ' + classification.name; });
        if (statuses.length) identityBlock.rows[1][5].text = statuses.join('\n');
        var wrapped = renderTable(identityBlock, section.title, 'gf-rpkps-identity');
        var identityBody = wrapped.querySelector('tbody');
        identityBody.children[0].children[3].className = 'gf-rpkps-semester-heading';
        identityBody.children[1].children[0].className = 'gf-rpkps-course-code-cell';
        identityBody.children[1].children[5].className = 'gf-rpkps-status-cell';
        identityBody.children[1].children[4].className = 'gf-rpkps-semester-cell';
        Array.from(identityBody.children).forEach(function (row) { group.appendChild(row); });
        target = group.querySelector('th');
      } else {
        var row = node('tr');
        var label = node('th', 'gf-rpkps-document-label');
        fieldLabel(label, section.original_label ? section.original_label.text : section.title);
        label.setAttribute('scope', 'row');
        var body = node('td', 'gf-rpkps-document-cell');
        body.colSpan = 6;
        section.blocks.forEach(function (block, index) { appendBlock(body, block, section, index); });
        row.append(label, body); group.appendChild(row);
        target = label;
      }
      target.tabIndex = -1;
      var navigationLabels = {
        'cpl': 'Capaian Pembelajaran Lulusan (CPL)',
        'cpmk': 'Capaian Pembelajaran Mata Kuliah (CPMK)',
        'weekly-plan': 'Pengalaman Belajar Mahasiswa',
        'media': 'Media Pembelajaran, Persentase Luring/Daring',
        'assessment': 'Penilaian Mata Kuliah'
      };
      var button = node('button', '', navigationLabels[section.id] || section.title);
      button.type = 'button';
      button.setAttribute('aria-controls', group.id);
      button.addEventListener('click', function () {
        Array.from(nav.querySelectorAll('button')).forEach(function (other) { other.removeAttribute('aria-current'); });
        button.setAttribute('aria-current', 'true');
        content.scrollTop = group.offsetTop - content.offsetTop;
        target.focus({preventScroll: true});
      });
      navigation.appendChild(button);
      table.appendChild(group);
    });
    var documentWrap = node('div', 'gf-rpkps-document-scroll');
    documentWrap.appendChild(table);
    fragment.appendChild(documentWrap);
    }
    content.replaceChildren(fragment);
    coverInfo.replaceChildren(coverFragment);
    nav.replaceChildren(navigation);
    content.scrollTop = 0;
    title.textContent = data.title;
    pdfFilename = ('RPKPS ' + data.curriculum_year + ' - ' + data.course_code + ' ' + data.title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim();
    pdfCover = {
      program: info.program || 'S1 GEOFISIKA',
      title: data.title,
      course_code: data.course_code,
      credits: meta.total_credits || (meta.credits ? meta.credits.theory + meta.credits.practical : null),
      semester: term ? 'Semester ' + term[1] : '',
      teachers: (info.teachers || []).slice(),
      year: info.year || String(data.curriculum_year)
    };
    subtitle.textContent = data.course_code;
    teachers.hidden = !(info.teachers && info.teachers.length);
    teachers.textContent = teachers.hidden ? '' : 'Tim Pengampu: ' + info.teachers.join('; ');
    download.hidden = true;
    download.parentElement.hidden = true;
    saveButton.disabled = false;
    if (data.source && data.source.public_url) {
      download.href = safeUrl(data.source.public_url);
      download.hidden = false;
      download.parentElement.hidden = false;
    }
  }
  async function fetchJson(url, cache, signal) {
    if (cache.has(url)) return cache.get(url);
    var response = await fetch(url, {signal: signal, credentials: 'omit', cache: 'no-cache'});
    if (!response.ok) throw new Error('Download failed');
    var data = await response.json();
    return data;
  }
  async function open(button) {
    createDialog();
    if (controller) controller.abort();
    var request = ++activeRequest;
    controller = new AbortController();
    var signal = controller.signal;
    var timer = window.setTimeout(function () { controller.abort(); }, 15000);
    opener = button;
    title.textContent = button.dataset.rpkpsTitle || 'RPKPS';
    subtitle.textContent = button.dataset.rpkpsCode + ' · Rencana Program dan Kegiatan Pembelajaran Semester';
    coverInfo.replaceChildren();
    saveButton.disabled = true;
    saveButton.textContent = 'Unduh PDF';
    teachers.textContent = '';
    teachers.hidden = true;
    status.textContent = 'Memuat RPKPS…';
    status.hidden = false;
    error.hidden = true;
    error.replaceChildren();
    layout.hidden = true;
    download.parentElement.hidden = true;
    dialog.setAttribute('aria-busy', 'true');
    if (!dialog.open) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      dialog.showModal();
    }
    try {
      var config = document.querySelector('[data-rpkps-modal-config]');
      if (!config || !config.dataset.sharedAssetsUrl) throw new Error('Missing configuration');
      var courseUrl = safeUrl(button.dataset.rpkpsUrl);
      var assetsUrl = safeUrl(config.dataset.sharedAssetsUrl);
      var result = await Promise.all([fetchJson(courseUrl, courseCache, signal), fetchJson(assetsUrl, assetCache, signal)]);
      if (request !== activeRequest || !dialog.open) return;
      var data = validate(result[0], button.dataset.rpkpsCode);
      if (!result[1] || result[1].schema_version !== 1 || !result[1].assets) throw new Error('Invalid shared assets');
      render(data, result[1]);
      courseCache.set(courseUrl, data);
      assetCache.set(assetsUrl, result[1]);
      status.hidden = true;
      layout.hidden = false;
    } catch (failure) {
      if (request !== activeRequest || !dialog.open) return;
      status.hidden = true;
      error.hidden = false;
      error.appendChild(node('p', '', 'RPKPS belum dapat dimuat. Periksa koneksi Anda, lalu coba lagi.'));
      var retry = node('button', 'gf-rpkps-button', 'Coba lagi');
      retry.type = 'button';
      retry.addEventListener('click', function () { open(button); });
      error.appendChild(retry);
      // A retry replaces this focused button; return focus to a persistent control.
      dialog.querySelector('.gf-rpkps-close').focus();
    } finally {
      window.clearTimeout(timer);
      if (request === activeRequest) dialog.removeAttribute('aria-busy');
    }
  }
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-rpkps-code][data-rpkps-url]');
    if (!button) return;
    event.preventDefault();
    open(button);
  });
  window.gfRpkpsModal = {open: open};
})();
