import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { listingsService } from '../services/listingsService';
import { errorText } from '../ui/kit';

/** Saved homes. The heart changes at once, and changes back if saving fails. */
export function useSaved() {
  const { user } = useAuth();
  const [ids, setIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    listingsService.loadFavorites().then((x) => { if (live) { setIds(x); setLoaded(true); } }).catch((e) => { if (live) { setError(errorText(e, 'Your saved homes did not load.')); setLoaded(true); } });
    return () => { live = false; };
  }, [user?.id]);
  const toggle = (id: string) => {
    const flip = (list: string[]) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    setError(''); setIds(flip);
    void listingsService.setFavorite(id, !ids.includes(id)).catch((e) => { setIds(flip); setError(errorText(e, 'That did not save.')); });
  };
  return { ids, loaded, error, toggle, has: (id: string) => ids.includes(id) };
}
