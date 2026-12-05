(function () {
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  let cloudEnabled = false;
  let syncing = false;

  async function syncFromCloud(emitEvent) {
    if (!isHttp || syncing) return false;
    syncing = true;
    try {
      const res = await fetch('/api/storage', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok || !json.configured) {
        return false;
      }

      cloudEnabled = true;
      window.isCloudConnected = true;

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
  }

  window.cloudSet = async function (key, value) {
    if (!cloudEnabled) return;
    try {
      await fetch('/api/storage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
    } catch (e) {}
  };

  window.cloudBulkSet = async function (bulkObj) {
    if (!cloudEnabled) return false;
    try {
      const res = await fetch('/api/storage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bulk: bulkObj }),
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  };

  window.cloudRemove = async function (key) {
    if (!cloudEnabled) return;
    try {
      await fetch('/api/storage?key=' + encodeURIComponent(key), {
        method: 'DELETE',
      });
    } catch (e) {}
  };
})();
