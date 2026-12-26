import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { request } from '../api.js';

const SessionContext = createContext(null);
export const SessionProvider = SessionContext.Provider;

// Permisos de la persona conectada. Si el servidor no responde (versión anterior o sin conexión) no se oculta nada:
// la pantalla solo refleja el permiso; quien decide siempre es el servidor.
export function useCan() {
  const session = useContext(SessionContext);
  return useCallback((capability) => !session?.me || session.me.user.capabilities.includes(capability), [session]);
}

export const useSessionInfo = () => useContext(SessionContext);

export function useSession(token, actingAs) {
  const [me, setMe] = useState(null);
  const [failure, setFailure] = useState(null);
  useEffect(() => {
    if (!token) { setMe(null); setFailure(null); return undefined; }
    let active = true;
    request('/api/auth/me', token).then((response) => response.json()).then((value) => {
      if (active && value?.user?.capabilities) { setMe(value); setFailure(null); }
    }).catch((error) => { if (active) { setMe(null); setFailure(error); } });
    return () => { active = false; };
  }, [token, actingAs]);
  return { me, failure };
}
