import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from './supabase.js';

const defaults = {
  caregiver_region_price: 8.99,
  agency_region_price: 49.99,
  contact_pack_price: 8.99,
  contact_pack_size: 10,
  free_contacts_per_post: 10,
  family_post_cooldown_days: 14,
  caregiver_trial_days: 14,
  post_edit_flag_after: 3,
};

const SettingsContext = createContext(defaults);
const settingsChanged = 'k4l-settings-changed';

export function refreshSettings() {
  window.dispatchEvent(new Event(settingsChanged));
}

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(defaults);
  useEffect(() => {
    let request;
    const load = async () => {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      const { data } = await supabase.from('app_settings').select('key,value').abortSignal(signal);
      if (!data || signal.aborted) return;
      const next = { ...defaults };
      for (const { key, value } of data) {
        if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) continue;
        const number = Number(value);
        if (Number.isFinite(number) && number >= 0) next[key] = number;
      }
      setSettings(prev => Object.keys(next).length === Object.keys(prev).length
        && Object.keys(next).every(k => prev[k] === next[k]) ? prev : next);
    };
    const refreshVisible = () => { if (!document.hidden) load(); };
    const timer = setInterval(refreshVisible, 30000);
    document.addEventListener('visibilitychange', refreshVisible);
    load();
    window.addEventListener(settingsChanged, load);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      request?.abort();
      window.removeEventListener(settingsChanged, load);
      window.removeEventListener('focus', load);
    };
  }, []);
  return <SettingsContext.Provider value={settings}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);
