(function () {
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  let cloudEnabled = false;
  window.cloudStatus = 'local';
  window.cloudStatusMessage = 'Opened locally (file://)';

  async function hydrateFromCloud() {
    if (!isHttp) return false;
    try {
      const res = await fetch('/api/storage', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok || !json.configured) {
        window.cloudStatus = 'error';
        window.cloudStatusMessage = (json && json.error) ? json.error : `Server error (${res.status})`;
        return false;
      }

      cloudEnabled = true;
      window.isCloudConnected = true;
      window.cloudStatus = 'connected';
      window.cloudStatusMessage = 'Connected to MongoDB Live';

      const serverData = json.data || {};
      const serverKeys = Object.keys(serverData);

      if (serverKeys.length > 0) {
        for (const [k, v] of Object.entries(serverData)) {
          try {
            localStorage.setItem(k, v);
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
      return true;
    } catch (e) {
      window.cloudStatus = 'error';
      window.cloudStatusMessage = e.message || 'Could not reach /api/storage';
      return false;
    }
  }

  window.cloudStorageReady = hydrateFromCloud();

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
