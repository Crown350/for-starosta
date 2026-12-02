// Bottom-sheet form dialogs with inline validation, blur checks, and error summary.
(() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const modal = document.createElement('dialog');
  modal.id = 'entry-dialog';
  modal.className = 'v3-sheet';
  modal.innerHTML = '<form id="entry-form" novalidate>'
    + '<div class="sheet-handle" aria-hidden="true"></div>'
    + '<h2 id="entry-title"></h2>'
    + '<div id="entry-error" class="state-error" role="alert" hidden></div>'
    + '<div id="entry-fields"></div>'
    + '<div class="row dialog-actions">'
    + '<button class="btn ghost grow" type="button" id="entry-cancel">Отмена</button>'
    + '<button class="btn grow" type="submit" id="entry-submit">Сохранить</button>'
    + '</div></form>';
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  window.closeSheet = (dialog, returnValue) => {
    if (!dialog || !dialog.open) return;
    if (reducedMotion()) { dialog.close(returnValue); return; }
    if (dialog.classList.contains('is-closing')) return;
    dialog.classList.add('is-closing');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      dialog.classList.remove('is-closing');
      if (dialog.open) dialog.close(returnValue);
    };
    dialog.addEventListener('animationend', e => { if (e.target === dialog) finish(); }, { once: true });
    setTimeout(finish, 180);
  };
  const shake = el => {
    if (!el || reducedMotion()) return;
    el.classList.remove('is-shaking');
    void el.offsetWidth;
    el.classList.add('is-shaking');
    el.addEventListener('animationend', () => el.classList.remove('is-shaking'), { once: true });
  };

  document.body.append(modal);
  document.getElementById('entry-cancel').onclick = () => window.closeSheet(modal, 'cancel');
  modal.addEventListener('click', e => { if (e.target === modal) window.closeSheet(modal, 'cancel'); });
  modal.addEventListener('cancel', e => { e.preventDefault(); window.closeSheet(modal, 'cancel'); });

  const fieldHtml = f => {
    const id = 'ef-' + f.name;
    const req = f.required ? ' <span class="req" aria-hidden="true">*</span>' : '';
    const hasLabel = !!f.label;
    const named = hasLabel ? '' : ' aria-labelledby="entry-title"';
    const labelHtml = hasLabel ? '<label for="' + id + '">' + esc(f.label) + req + '</label>' : '';
    let ctrl;
    if (f.type === 'select') {
      ctrl = '<select id="' + id + '" name="' + esc(f.name) + '"'
        + (f.required ? ' aria-required="true"' : '') + named + '>'
        + (f.options || []).map(o => '<option value="' + esc(o.value) + '"'
          + (String(o.value) === String(f.value ?? '') ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('')
        + '</select>';
    } else if (f.type === 'textarea') {
      ctrl = '<textarea id="' + id + '" name="' + esc(f.name) + '"'
        + (f.required ? ' aria-required="true"' : '') + named
        + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '')
        + (f.rows ? ' rows="' + f.rows + '"' : '') + '>' + esc(f.value ?? '') + '</textarea>';
    } else {
      ctrl = '<input id="' + id + '" name="' + esc(f.name) + '" type="' + esc(f.type || 'text') + '"'
        + (f.value != null ? ' value="' + esc(f.value) + '"' : '')
        + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '')
        + (f.required ? ' aria-required="true"' : '') + named
        + (f.min != null ? ' min="' + f.min + '"' : '')
        + (f.max != null ? ' max="' + f.max + '"' : '')
        + (f.maxlength ? ' maxlength="' + f.maxlength + '"' : '')
        + (f.inputmode ? ' inputmode="' + esc(f.inputmode) + '"' : '')
        + (f.autocomplete ? ' autocomplete="' + esc(f.autocomplete) + '"' : '') + '>';
    }
    return '<div class="field">' + labelHtml + ctrl
      + (f.hint ? '<p class="hint">' + esc(f.hint) + '</p>' : '')
      + '<p class="field-error" hidden></p></div>';
  };

  const messageFor = (f, el) => {
    const v = String(el.value ?? '').trim();
    if (f.required && !v) return 'Заполни это поле';
    if (!v) return '';
    if (f.type === 'number') {
      const n = +v.replace(',', '.');
      if (!Number.isFinite(n)) return 'Нужно число';
      if (f.min != null && n < +f.min) return 'Минимум ' + f.min;
      if (f.max != null && n > +f.max) return 'Максимум ' + f.max;
    }
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'Формат: ГГГГ-ММ-ДД';
    if (f.type === 'tel' && !/^[\d\s()+-]{5,20}$/.test(v)) return 'Похоже, это не телефон';
    if (f.maxlength && v.length > +f.maxlength) return 'Не длиннее ' + f.maxlength + ' символов';
    return '';
  };

  const validateOne = (f, el) => {
    const msg = messageFor(f, el);
    const fe = el.closest('.field').querySelector('.field-error');
    if (msg) { fe.textContent = msg; fe.hidden = false; el.setAttribute('aria-invalid', 'true'); return false; }
    fe.hidden = true; el.removeAttribute('aria-invalid'); return true;
  };

  const collect = fields => {
    const out = {};
    for (const f of fields) {
      const el = document.getElementById('ef-' + f.name);
      if (el.type === 'checkbox') out[f.name] = el.checked;
      else if (f.type === 'number') out[f.name] = String(el.value ?? '').trim().replace(',', '.');
      else out[f.name] = el.value;
    }
    return out;
  };

  window.askForm = ({ title = '', submit = 'Сохранить', fields = [], error = '', danger = false } = {}) => new Promise(resolve => {
    if (modal.open) { resolve(null); return; }
    window.modalPending = true;
    modal.returnValue = 'cancel';
    document.getElementById('entry-title').textContent = title;
    const submitBtn = document.getElementById('entry-submit');
    submitBtn.textContent = submit;
    submitBtn.classList.toggle('danger', !!danger);
    const errBox = document.getElementById('entry-error');
    errBox.hidden = !error;
    errBox.textContent = error;
    const box = document.getElementById('entry-fields');
    box.innerHTML = fields.map(fieldHtml).join('');
    for (const f of fields) {
      const el = document.getElementById('ef-' + f.name);
      if (el) el.addEventListener('blur', () => validateOne(f, el));
    }
    const form = document.getElementById('entry-form');
    modal.onclose = () => {
      window.modalPending = false;
      resolve(modal.returnValue === 'ok' ? collect(fields) : null);
    };
    form.onsubmit = e => {
      e.preventDefault();
      let firstBad = null;
      for (const f of fields) {
        const el = document.getElementById('ef-' + f.name);
        if (!validateOne(f, el) && !firstBad) firstBad = el;
      }
      if (firstBad) {
        errBox.hidden = false;
        errBox.textContent = 'Проверь выделенные поля — часть данных не заполнена.';
        shake(errBox);
        shake(firstBad);
        firstBad.focus();
        return;
      }
      modal.returnValue = 'ok';
      window.closeSheet(modal, 'ok');
    };
    modal.showModal();
    const first = box.querySelector('input,select,textarea');
    if (first) {
      first.focus();
      if (first.tagName === 'INPUT' && first.type !== 'date' && first.type !== 'number') first.select();
    }
  });

  window.askText = (message, value = '') => window.askForm({
    title: message, submit: 'Продолжить',
    fields: [{ name: 'value', label: '', type: 'text', value }]
  }).then(r => r === null ? null : r.value);

  window.askConfirm = (message, opts = {}) => window.askForm({
    title: message, submit: opts.submit || 'Подтвердить', fields: [], danger: !!opts.danger
  }).then(r => r !== null);
})();
