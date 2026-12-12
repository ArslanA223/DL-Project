import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { LOCAL_API, supabase } from './lib';

const HealthContext = createContext(null);

/** Polls the local gateway's /api/health so every page knows what is online. */
export function HealthProvider({ children }) {
  const [health, setHealth] = useState({ checked: false, gateway: false });

  const check = useCallback(async () => {
    const db = await supabase.from('workers').select('id', { count: 'exact', head: true })
      .then((r) => !r.error, () => false);
    try {
      const res = await fetch(`${LOCAL_API}/api/health`, { signal: AbortSignal.timeout(4000) });
      const body = await res.json();
      setHealth({ checked: true, gateway: true, db, ...body });
    } catch {
      setHealth({ checked: true, gateway: false, db });
    }
  }, []);

  useEffect(() => {
    check();
    const id = setInterval(check, 10000);
    return () => clearInterval(id);
  }, [check]);

  return <HealthContext.Provider value={{ ...health, refresh: check }}>{children}</HealthContext.Provider>;
}

export const useHealth = () => useContext(HealthContext);

export const aiOnline = (h) => h.gateway && h.ai_service?.online;
export const llmOnline = (h) => h.gateway && h.ollama?.online;
