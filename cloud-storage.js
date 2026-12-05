(function () {
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  let syncing = false;
  let activeWrites = 0;
  let lastWriteAt = 0;
  window.cloudError = null;

  function hasLocalKhataData() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('khata:day:')) {
          const parsed = JSON.parse(localStorage.getItem(k) || '{}');
          if ((parsed.income && parsed.income.length > 0) || (parsed.expense && parsed.expense.length > 0)) {
            return true;
          }
        }
        if (k === 'khata:accounts' || k === 'khata:master_entries') {
          const arr = JSON.parse(localStorage.getItem(k) || '[]');
          if (Array.isArray(arr) && arr.length > 0) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  async function fallbackSeedLocal() {
    if (!isHttp || hasLocalKhataData()) return false;
    try {
      const res = await fetch('/seed_data.json', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) return false;
      const json = await res.json().catch(() => null);
      const seedData = json && json.data ? json.data : null;
      if (!seedData) return false;
      for (const [k, v] of Object.entries(seedData)) {
        const strVal = typeof v === 'string' ? v : JSON.stringify(v);
        try {
          localStorage.setItem(k, strVal);
        } catch (e) {}
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  async function syncFromCloud(emitEvent) {
    if (!isHttp || syncing) return false;
    if (emitEvent && (activeWrites > 0 || Date.now() - lastWriteAt < 4000)) {
      return false;
    }
    syncing = true;
    try {
      const res = await fetch('/api/storage?t=' + Date.now(), {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok || !json.configured) {
        window.cloudError = (json && json.error)
          ? json.error
          : `API returned ${res.status} (check MONGO_URI & Redeploy)`;
        if (!emitEvent) await fallbackSeedLocal();
        return false;
      }

      window.cloudError = null;
      window.isCloudConnected = true;

      if (emitEvent && (activeWrites > 0 || Date.now() - lastWriteAt < 4000)) {
        return false;
      }

      const serverData = json.data || {};
      const serverKeys = Object.keys(serverData);
      let changed = false;

      if (serverKeys.length > 0) {
        for (const [k, v] of Object.entries(serverData)) {
          try {
            if (localStorage.getItem(k) !== v) {
              localStorage.setItem(k, v);
              changed = true;
            }
          } catch (e) {}
        }
        const toRemove = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith('khata:') || k === 'khata_pagar_data') && !(k in serverData)) {
            toRemove.push(k);
          }
        }
        for (const k of toRemove) {
          try {
            localStorage.removeItem(k);
            changed = true;
          } catch (e) {}
        }
      } else {
        const localBulk = {};
        let hasLocal = false;
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith('khata:') || k === 'khata_pagar_data')) {
            localBulk[k] = localStorage.getItem(k);
            hasLocal = true;
          }
        }
        if (hasLocal) {
          await fetch('/api/storage', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bulk: localBulk }),
          });
        }
      }

      if (emitEvent && changed) {
        window.dispatchEvent(new CustomEvent('cloud-updated'));
      }
      return true;
    } catch (e) {
      window.cloudError = e.message || 'Network error';
      if (!emitEvent) await fallbackSeedLocal();
      return false;
    } finally {
      syncing = false;
    }
  }

  window.cloudStorageReady = syncFromCloud(false);

  if (isHttp) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncFromCloud(true);
    });
    window.addEventListener('focus', () => syncFromCloud(true));
    setInterval(() => {
      if (document.visibilityState === 'visible') syncFromCloud(true);
    }, 5000);
  }

  window.cloudSet = async function (key, value) {
    if (!isHttp) return true;
    activeWrites++;
    lastWriteAt = Date.now();
    try {
      const res = await fetch('/api/storage', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok) {
        window.cloudError = (json && json.error) ? json.error : `Save error (${res.status})`;
        return false;
      }
      window.cloudError = null;
      return true;
    } catch (e) {
      window.cloudError = e.message || 'Network error';
      return false;
    } finally {
      activeWrites--;
      lastWriteAt = Date.now();
    }
  };

  window.cloudBulkSet = async function (bulkObj) {
    if (!isHttp) return false;
    activeWrites++;
    lastWriteAt = Date.now();
    try {
      const res = await fetch('/api/storage', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bulk: bulkObj }),
      });
      return res.ok;
    } catch (e) {
      return false;
    } finally {
      activeWrites--;
      lastWriteAt = Date.now();
    }
  };

  window.cloudRemove = async function (key) {
    if (!isHttp) return;
    activeWrites++;
    lastWriteAt = Date.now();
    try {
      await fetch('/api/storage?key=' + encodeURIComponent(key), {
        method: 'DELETE',
        credentials: 'same-origin',
      });
    } catch (e) {
    } finally {
      activeWrites--;
      lastWriteAt = Date.now();
    }
  };
})();
