export const createApiHelper = (getAccessToken, refreshAccessToken, logout) => ({
  fetch: async (url, options = {}) => {
    let token = getAccessToken();

    const makeRequest = async (accessToken) => {
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          ...options.headers
        }
      });
      return res;
    };

    let res = await makeRequest(token);

    // If unauthorized, try to refresh and retry
    if (res.status === 401) {
      const newToken = await refreshAccessToken();
      if (newToken) {
        res = await makeRequest(newToken);
      } else {
        logout();
        throw new Error('Session expired');
      }
    }

    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(error.error || 'Request failed');
    }

    return res.json();
  }
});

export default createApiHelper;
