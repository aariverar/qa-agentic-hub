// Inicio de sesión con GitHub mediante «device flow»: no necesita secreto ni redirecciones, así que sirve para una aplicación local.
// Solo requiere el Client ID de una OAuth App con «Enable Device Flow». No se pide ningún permiso (scope) y el token de GitHub
// se usa una vez para saber quién es la persona y se descarta.
const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'tsoft-qa-agentic-hub' };

export function createGithubAuth({ getClientId, fetchImpl = fetch } = {}) {
  const clientId = () => getClientId?.() || '';
  const post = async (url, body) => {
    const response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok && !data.error) throw new Error(`GitHub respondió ${response.status}.`);
    return data;
  };

  return {
    enabled: () => Boolean(clientId()),

    async startDevice() {
      const data = await post('https://github.com/login/device/code', { client_id: clientId(), scope: '' });
      if (!data.device_code) {
        throw new Error(data.error === 'device_flow_disabled'
          ? 'La OAuth App no tiene activado «Enable Device Flow».'
          : `GitHub rechazó el Client ID (${data.error_description || data.error || 'sin detalle'}).`);
      }
      return { deviceCode: data.device_code, userCode: data.user_code, verificationUri: data.verification_uri, expiresIn: data.expires_in, interval: data.interval ?? 5 };
    },

    // { status: 'pending' | 'slow_down' | 'denied' | 'expired' | 'ok', accessToken? }
    async pollDevice(deviceCode) {
      const data = await post('https://github.com/login/oauth/access_token', {
        client_id: clientId(), device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      });
      if (data.access_token) return { status: 'ok', accessToken: data.access_token };
      if (data.error === 'authorization_pending') return { status: 'pending' };
      if (data.error === 'slow_down') return { status: 'slow_down' };
      if (data.error === 'access_denied') return { status: 'denied' };
      if (data.error === 'expired_token') return { status: 'expired' };
      throw new Error(data.error_description || data.error || 'GitHub no devolvió un resultado válido.');
    },

    async fetchUser(accessToken) {
      const response = await fetchImpl('https://api.github.com/user', { headers: { ...headers, Authorization: `Bearer ${accessToken}` } });
      if (!response.ok) throw new Error(`No se pudo identificar la cuenta de GitHub (${response.status}).`);
      const user = await response.json();
      if (!user?.id || typeof user.login !== 'string') throw new Error('GitHub no devolvió la identidad de la cuenta.');
      return { id: user.id, login: user.login, name: user.name || '' };
    },
  };
}
