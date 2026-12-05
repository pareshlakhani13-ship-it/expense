(function () {
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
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

      window.isCloudConnected = true;

      const serverData = json.data || {};
      const serverKeys = Object.keys(serverData);
      let changed = false;

      if (serverKeys.length > 0) {
        // Update/add keys from MongoDB
        for (const [k, v] of Object.entries(serverData)) {
          try {
            if (localStorage.getItem(k) !== v) {
              localStorage.setItem(k, v);
              changed = true;
            }
          } catch (e) {}
        }
        // Remove local keys that were deleted on another device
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
        // First time on live server: if localStorage already has data, push it up automatically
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
    setInterval(() => {
      if (document.visibilityState === 'visible') syncFromCloud(true);
    }, 5000);
  }

  window.cloudSet = async function (key, value) {
    if (!isHttp) return;
    try {
      await fetch('/api/storage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
    } catch (e) {}
  };

  window.cloudBulkSet = async function (bulkObj) {
    if (!isHttp) return false;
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
    if (!isHttp) return;
    try {
      await fetch('/api/storage?key=' + encodeURIComponent(key), {
        method: 'DELETE',
      });
    } catch (e) {}
  };
})();
