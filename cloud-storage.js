(function () {
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  let cloudEnabled = false;

  async function hydrateFromCloud() {
    if (!isHttp) return false;
    try {
      const res = await fetch('/api/storage', { cache: 'no-store' });
      if (!res.ok) return false;
      const json = await res.json();
      if (!json || !json.ok || !json.configured) return false;

      cloudEnabled = true;
      window.isCloudConnected = true;

      const serverData = json.data || {};
      const serverKeys = Object.keys(serverData);

      if (serverKeys.length > 0) {
        // Hydrate localStorage with live server data
        for (const [k, v] of Object.entries(serverData)) {
          try {
            localStorage.setItem(k, v);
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
      return true;
    } catch (e) {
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
    if (!cloudEnabled) return;
    try {
      await fetch('/api/storage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bulk: bulkObj }),
      });
    } catch (e) {}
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
