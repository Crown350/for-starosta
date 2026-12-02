/* Shared journal for v3. Keys live only in this tab's memory and are verified by the server. */
(() => {
  let token = '', revision = 0, ready = false, dirty = false, writing = false, conflict = false, timer;
  let localBackup = null, usePublicSchedule = true, sessionEpoch = 0, refreshPending = null, editVersion = 0;
  let lastError = '', lastSavedAt = '';
  const localCopy = new JournalLocalCopy(store, KEY);

  const safeActions = new Set([
    'back', 'dshift', 'pickday', 'today', 'settodaymode', 'setweekfilter', 'settheme',
    'openatt', 'attfilter', 'attreport', 'daysum',
    'openwork', 'workreport', 'openfund', 'fundreport',
    'openstud', 'msgstud', 'risk',
    'syncbgtu', 'gobgtu', 'goteacherschedule', 'syncteachers', 'tsscope', 'tsweek', 'tsdow', 'tssort', 'tsclear', 'tsmore', 'tsalldays', 'gosemester', 'openbgtu', 'godir', 'gotpl',
    'csvatt', 'csvworks', 'backup', 'cloudlogin', 'cloudtools', 'cloudconflict'
  ]);

  window.cloudHasSession = () => ready && !!token;
  window.cloudCanEdit = () => ready && !!token && !conflict;
  window.cloudScheduleBlocked = () => !!token && (conflict || !usePublicSchedule);
  window.cloudSyncState = () => {
    if (!token) return { kind: 'guest', label: 'Войти', detail: 'Без ключа доступно расписание БГТУ' };
    if (conflict) return { kind: 'conflict', label: `Конфликт v${revision}`, detail: lastError || 'Другое устройство сохранило новую версию' };
    if (writing || dirty) return { kind: 'saving', label: 'Сохранение…', detail: 'Синхронизация с облаком' };
    if (lastError) return { kind: 'error', label: 'Ошибка сети', detail: lastError };
    return { kind: 'ok', label: 'Облако · OK', detail: lastSavedAt ? `Сохранено в ${lastSavedAt}` : 'Синхронизировано' };
  };

  /* 1. Login Bottom Sheet */
  const dlg = document.createElement('dialog');
  dlg.id = 'cloud-login-dialog';
  dlg.className = 'v3-sheet';
  dlg.innerHTML = '<form id="cloud-login" novalidate>'
    + '<div class="sheet-handle" aria-hidden="true"></div>'
    + '<h2>Вход старосты</h2>'
    + '<p class="hint" id="cloud-status" role="status" aria-live="polite">Полный журнал группы откроется после ввода ключа доступа</p>'
    + '<div class="field"><label for="cloud-key">Ключ доступа</label>'
    + '<input id="cloud-key" type="password" autocomplete="off" aria-describedby="cloud-error" placeholder="Вставь ключ доступа" required>'
    + '<p class="field-error" id="cloud-error" hidden></p></div>'
    + '<div class="row dialog-actions">'
    + '<button class="btn ghost grow" type="button" id="cloud-cancel">Отмена</button>'
    + '<button class="btn grow" type="submit">Войти</button>'
    + '</div></form>';
  const closeDlg = (d, v) => (window.closeSheet ? window.closeSheet(d, v) : d.close(v));
  document.body.append(dlg);
  document.getElementById('cloud-cancel').onclick = () => closeDlg(dlg, 'cancel');
  dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(dlg, 'cancel'); });
  dlg.addEventListener('cancel', e => { e.preventDefault(); closeDlg(dlg, 'cancel'); });

  /* 2. Cloud Tools Bottom Sheet */
  const toolsDlg = document.createElement('dialog');
  toolsDlg.id = 'cloud-tools-dialog';
  toolsDlg.className = 'v3-sheet';
  toolsDlg.innerHTML = '<div class="sheet-body">'
    + '<div class="sheet-handle" aria-hidden="true"></div>'
    + '<h2>Облако и синхронизация</h2>'
    + '<p class="hint" id="cloud-tools-status" role="status" aria-live="polite"></p>'
    + '<label class="sheet-check"><input id="cloud-offline" type="checkbox"> <span>Сохранять офлайн-копию на устройстве до выхода</span></label>'
    + '<div class="sheet-menu-list">'
    + '<button type="button" class="btn ghost wide" id="cloud-pull">Загрузить из облака</button>'
    + '<button type="button" class="btn ghost wide" id="cloud-push">Повторить сохранение</button>'
    + '<button type="button" class="btn ghost wide" id="cloud-import">Перенести данные с этого устройства</button>'
    + '<button type="button" class="btn ghost wide" id="cloud-draft">Скачать несохранённое (JSON)</button>'
    + '<button type="button" class="btn ghost wide" id="cloud-device-draft">Скачать черновик устройства</button>'
    + '<button type="button" class="btn danger-ghost wide" id="cloud-logout">Выйти из журнала</button>'
    + '<button type="button" class="btn subtle wide" id="cloud-tools-close">Закрыть</button>'
    + '</div></div>';
  document.body.append(toolsDlg);
  document.getElementById('cloud-tools-close').onclick = () => closeDlg(toolsDlg);
  toolsDlg.addEventListener('click', e => { if (e.target === toolsDlg) closeDlg(toolsDlg); });
  toolsDlg.addEventListener('cancel', e => { e.preventDefault(); closeDlg(toolsDlg); });

  /* 3. Guided 2-Step Conflict (409) Bottom Sheet */
  const conflictDlg = document.createElement('dialog');
  conflictDlg.id = 'cloud-conflict-dialog';
  conflictDlg.className = 'v3-sheet';
  conflictDlg.innerHTML = '<div class="sheet-body">'
    + '<div class="sheet-handle" aria-hidden="true"></div>'
    + '<h2>Конфликт версий (409)</h2>'
    + '<p class="state-error">Другое устройство уже сохранило новую версию журнала. Редактирование временно приостановлено, но ваши изменения не потеряны.</p>'
    + '<div class="sheet-menu-list">'
    + '<button type="button" class="btn ghost wide" id="conflict-download">1. Скачать несохранённый черновик (JSON)</button>'
    + '<button type="button" class="btn wide" id="conflict-pull">2. Загрузить актуальную облачную версию</button>'
    + '<button type="button" class="btn subtle wide" id="conflict-later">Позже (остаться в режиме чтения)</button>'
    + '</div></div>';
  document.body.append(conflictDlg);
  document.getElementById('conflict-later').onclick = () => closeDlg(conflictDlg);
  conflictDlg.addEventListener('click', e => { if (e.target === conflictDlg) closeDlg(conflictDlg); });
  conflictDlg.addEventListener('cancel', e => { e.preventDefault(); closeDlg(conflictDlg); });

  const offline = document.getElementById('cloud-offline');
  offline.onchange = async () => {
    try {
      await localCopy.setEnabled(offline.checked);
      if (offline.checked && ready) {
        if (S.group) await store.set(KEY + '-offline-group', S.group);
        await localCopy.save(JSON.stringify(S));
      } else if (!offline.checked) {
        await store.remove(KEY + '-offline-group');
      }
      toast(offline.checked ? 'Офлайн-копия включена' : 'Офлайн-копия удалена');
    } catch {
      privacyError();
    }
  };

  const privacyError = () => status('Не удалось очистить копию устройства. Очисти данные сайта в браузере.', true);
  function status(message, isErr = false) {
    lastError = isErr ? message : '';
    const s1 = document.getElementById('cloud-status');
    const s2 = document.getElementById('cloud-tools-status');
    if (s1) s1.textContent = message;
    if (s2) s2.textContent = message;
    window.updateCloudPills?.();
  }

  let wasEditor = null;
  function markEditorOnly() {
    document.querySelectorAll('#app [data-act]').forEach(el => {
      if (!safeActions.has(el.dataset.act) && !el.hasAttribute('data-editor-only')) {
        el.setAttribute('data-editor-only', '');
      }
    });
  }
  function permissions() {
    const editing = window.cloudCanEdit();
    document.body.classList.toggle('cloud-reader', !editing);
    document.body.classList.toggle('cloud-editor', editing);
    const changed = wasEditor !== editing;
    if (wasEditor !== null && changed) {
      const app = document.getElementById('app');
      app.classList.remove('reveal'); void app.offsetWidth; app.classList.add('reveal');
    }
    wasEditor = editing;
    markEditorOnly();
    if (changed) window.updateCloudPills?.();
  }

  new MutationObserver(markEditorOnly).observe(document.getElementById('app'), { childList: true, subtree: true });
  for (const type of ['click', 'change', 'input']) {
    document.addEventListener(type, e => {
      const el = e.target.closest('#app [data-act]');
      if (el && !safeActions.has(el.dataset.act) && !window.cloudCanEdit()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toast('Редактирование доступно после входа по ключу');
      }
    }, true);
  }

  async function api(route, options = {}) {
    const sessionToken = token, requestEpoch = sessionEpoch;
    if (window.STAROSTA_SUPABASE_URL) {
      const body = options.body ? JSON.parse(options.body) : {};
      const response = await window.starostaSupabaseFetch('/rest/v1/rpc/starosta_state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: window.STAROSTA_SUPABASE_KEY },
        body: JSON.stringify({
          access_key: token,
          operation: route === '/api/session' ? 'session' : options.method === 'PUT' ? 'write' : 'read',
          expected_revision: body.revision ?? null,
          payload: body.data ?? null
        })
      });
      let result;
      try { result = await response.json(); } catch { throw new Error('Сервис вернул некорректный ответ (' + response.status + ')'); }
      if (sessionToken !== token || requestEpoch !== sessionEpoch) throw new Error('Сессия изменена');
      if (!response.ok) {
        const error = new Error(result?.message || 'Ошибка облачного хранилища');
        error.status = response.status;
        throw error;
      }
      return result;
    }
    const response = await fetch((window.STAROSTA_API || '') + route, {
      ...options,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...options.headers },
      signal: AbortSignal.timeout(20000)
    });
    let data;
    try { data = await response.json(); } catch { throw new Error('Сервер не подключён. Настрой адрес в config.js.'); }
    if (sessionToken !== token || requestEpoch !== sessionEpoch) throw new Error('Сессия изменена');
    if (!response.ok) {
      const error = new Error(data.error || 'Ошибка сервера');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function keepBgtu(next) {
    return usePublicSchedule ? (window.restorePublicBGTU?.(next) || next) : next;
  }

  async function pull() {
    const data = await api('/api/state');
    revision = data.revision;
    usePublicSchedule = data.usePublicSchedule !== false;
    const base = data.data ? (window.sanitizeJournalState ? window.sanitizeJournalState(data.data) : Object.assign(fresh(), data.data)) : fresh();
    S = keepBgtu(base);
    const curGroup = String(S.group || data.groupId || '').trim();
    try {
      const draftGroup = await store.get(KEY + '-offline-group');
      if (draftGroup && curGroup && draftGroup !== curGroup) {
        await localCopy.logout();
        offline.checked = false;
      } else if (offline.checked && curGroup) {
        await store.set(KEY + '-offline-group', curGroup);
      }
    } catch {}
    dirty = false; conflict = false; ready = true;
    lastSavedAt = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    status(data.data ? 'Загружено из облака · редактирование разрешено' : 'Облако пустое · добавь группу или перенеси данные');
    permissions();
    render();
    await loadScheduleSnapshot();
  }

  async function push() {
    if (!dirty || writing || !window.cloudCanEdit()) return;
    writing = true; dirty = false;
    const snapshot = JSON.stringify(S);
    status('Сохраняю в облако…');
    try {
      const data = await api('/api/state', { method: 'PUT', body: JSON.stringify({ revision, data: JSON.parse(snapshot) }) });
      revision = data.revision;
      lastSavedAt = new Date(data.updatedAt || Date.now()).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      status('Сохранено в облаке · ' + lastSavedAt);
    } catch (error) {
      dirty = true;
      if (error.status === 409) {
        conflict = true;
        permissions();
        status(error.message + ' Скачай несохранённое перед загрузкой из облака.', true);
        if (!conflictDlg.open) conflictDlg.showModal();
      } else {
        status(error.message || 'Не удалось сохранить в облако', true);
      }
    } finally {
      writing = false;
      window.updateCloudPills?.();
    }
  }

  window.cloudSave = () => {
    if (!window.cloudCanEdit()) return;
    editVersion++;
    dirty = true;
    window.updateCloudPills?.();
    localCopy.save(JSON.stringify(S)).catch(privacyError);
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (writing) { timer = setTimeout(window.cloudSave, 300); return; }
      await push();
    }, 350);
  };

  window.cloudInit = async () => {
    localBackup = JSON.parse(JSON.stringify(S));
    offline.checked = await localCopy.init();
    S = fresh();
    permissions();
    status('Без ключа доступно расписание БГТУ. Журнал группы откроется после входа.');
    loadScheduleSnapshot();
  };

  window.openCloudLogin = () => {
    if (!dlg.open) {
      dlg.showModal();
      const k = document.getElementById('cloud-key');
      if (k) k.focus();
    }
  };
  window.openCloudTools = () => {
    if (!token) return window.openCloudLogin();
    if (conflict) return window.openCloudConflict();
    if (!toolsDlg.open) toolsDlg.showModal();
  };
  window.openCloudConflict = () => {
    if (!conflictDlg.open) conflictDlg.showModal();
  };

  document.getElementById('cloud-login').onsubmit = async e => {
    e.preventDefault();
    if (dlg._busy) return;
    const keyInput = document.getElementById('cloud-key');
    const err = document.getElementById('cloud-error');
    const entered = keyInput.value.trim();
    if (!entered) {
      err.textContent = 'Введи ключ доступа';
      err.hidden = false;
      if (typeof pulseClass === 'function') pulseClass(keyInput, 'is-shaking', 320);
      keyInput.focus();
      return;
    }
    dlg._busy = true;
    const loginEpoch = ++sessionEpoch;
    ready = false; dirty = false; conflict = false; refreshPending = null; clearTimeout(timer);
    S = fresh(); ctx = {}; scheduleLoading = false;
    token = entered;
    keyInput.value = '';
    status('Проверяю ключ…');
    dlg.setAttribute('aria-busy', 'true');
    try {
      const session = await api('/api/session');
      usePublicSchedule = session.usePublicSchedule !== false;
      status('Загружаю журнал…');
      err.hidden = true;
      await pull();
      if (loginEpoch === sessionEpoch) closeDlg(dlg, 'ok');
    } catch (error) {
      if (loginEpoch !== sessionEpoch) return;
      token = ''; ready = false; usePublicSchedule = true;
      S = keepBgtu(fresh());
      permissions(); render();
      status('Вход старосты', true);
      err.textContent = error.message;
      err.hidden = false;
      if (typeof pulseClass === 'function') pulseClass(keyInput, 'is-shaking', 320);
      keyInput.focus();
    } finally {
      dlg._busy = false;
      if (loginEpoch === sessionEpoch) dlg.removeAttribute('aria-busy');
    }
  };

  async function doPull(closeDialog) {
    if (writing) return status('Дождись завершения сохранения', true);
    if (dirty && !await askConfirm('Заменить несохранённые изменения облачной версией? Сначала можно скачать их.', { danger: true })) return;
    try {
      await pull();
      if (closeDialog?.open) closeDlg(closeDialog);
      toast('Облачная версия загружена');
    } catch (e) {
      status(e.message, true);
    }
  }

  document.getElementById('cloud-pull').onclick = () => doPull(toolsDlg);
  document.getElementById('cloud-push').onclick = () => push();
  document.getElementById('cloud-draft').onclick = () => download('starosta-draft-' + todayISO() + '.json', JSON.stringify(S), 'application/json');
  document.getElementById('cloud-device-draft').onclick = async () => {
    const draft = await store.get(KEY + '-cloud-draft');
    if (!draft) return toast('На этом устройстве черновика нет');
    download('starosta-device-draft.json', draft, 'application/json');
  };
  document.getElementById('cloud-import').onclick = async () => {
    if (!window.cloudCanEdit()) return;
    if (!localBackup || (!localBackup.students?.length && !localBackup.lessons?.length && !localBackup.works?.length && !localBackup.funds?.length)) {
      return toast('На этом устройстве нет локальных данных для переноса');
    }
    if (!await askConfirm('Заменить общий журнал данными, сохранёнными на этом устройстве до входа?', { danger: true })) return;
    S = window.sanitizeJournalState ? window.sanitizeJournalState(localBackup) : JSON.parse(JSON.stringify(localBackup));
    save(); render();
    closeDlg(toolsDlg);
  };
  document.getElementById('cloud-logout').onclick = async () => {
    if (writing) return status('Дождись завершения сохранения', true);
    if (dirty && !await askConfirm('Выйти с несохранёнными изменениями? Сначала можно скачать их.', { danger: true })) return;
    token = ''; ready = false; dirty = false; conflict = false; usePublicSchedule = true;
    sessionEpoch++; refreshPending = null; clearTimeout(timer);
    S = keepBgtu(fresh()); localBackup = null; tab = 'pairs'; view = null; ctx = {}; scheduleLoading = false;
    void loadScheduleSnapshot();
    offline.checked = false;
    try { await store.remove(KEY + '-offline-group'); } catch {}
    if (toolsDlg.open) closeDlg(toolsDlg);
    if (conflictDlg.open) closeDlg(conflictDlg);
    permissions(); render();
    try {
      await localCopy.logout();
      status('Выход выполнен · журнал и копия устройства очищены');
      toast('Выход выполнен');
    } catch {
      privacyError();
    }
  };

  document.getElementById('conflict-download').onclick = () => download('starosta-draft-' + todayISO() + '.json', JSON.stringify(S), 'application/json');
  document.getElementById('conflict-pull').onclick = () => doPull(conflictDlg);

  window.addEventListener('beforeunload', e => {
    if (dirty || writing) { e.preventDefault(); e.returnValue = ''; }
  });

  async function refreshJournal() {
    if (!ready || !token || dirty || writing || conflict || window.modalPending || document.hidden || document.activeElement?.matches('input,textarea,select')) return;
    if (refreshPending) return refreshPending;
    const epoch = sessionEpoch, requestedRevision = revision, edits = editVersion;
    const pending = (async () => {
      try {
        const data = await api('/api/state');
        if (epoch !== sessionEpoch || !ready || dirty || writing || conflict || window.modalPending || document.activeElement?.matches('input,textarea,select') || revision !== requestedRevision || edits !== editVersion) return;
        if (data.revision !== revision) {
          revision = data.revision;
          usePublicSchedule = data.usePublicSchedule !== false;
          S = keepBgtu(data.data ? (window.sanitizeJournalState ? window.sanitizeJournalState(data.data) : Object.assign(fresh(), data.data)) : fresh());
          render();
        }
        status('Данные актуальны');
      } catch {
        if (epoch === sessionEpoch && ready && !dirty && !writing && !conflict) {
          status('Не удалось обновить · показаны последние загруженные данные', true);
        }
      }
    })();
    refreshPending = pending;
    try { await pending; } finally { if (refreshPending === pending) refreshPending = null; }
  }

  setInterval(refreshJournal, 15000);
  document.addEventListener('click', e => { if (e.target.closest('#nav button[data-tab]')) void refreshJournal(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshJournal(); });

  permissions();
  startApp().catch(error => status('Не удалось запустить приложение: ' + error.message, true));
})();
