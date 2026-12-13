import { useCallback, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../supabaseClient';
import type { Profile } from '../../types';
import { userFacingError } from '../reliability/userFacingError';

type Lookup = { userId: string; phase: 'loading' | 'failed' | 'missing' | 'ready' };

// Keep the existing profile read. Only the shared login uses the additional
// presentation state to distinguish "not read yet" from a confirmed empty result.
export function useProfileLookup() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authMessage, setAuthMessage] = useState('');
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const latest = useRef(0);

  const loadProfile = useCallback(async (activeSession: Session | null, fromSessionEvent = false) => {
    if (!supabase || !activeSession?.user) {
      // Only a session event confirms sign-out. A form callback can still
      // hold the null session captured before a successful sign-in.
      if (fromSessionEvent) latest.current++;
      setLookup(null);
      setProfile(null);
      return;
    }

    const request = ++latest.current;
    const userId = activeSession.user.id;
    setLookup({ userId, phase: 'loading' });
    try {
      const { data, error, status } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (request !== latest.current) return;
      if (error) throw error;
      setAuthMessage('');
      setProfile((data as Profile | null) || null);
      const phase = data ? 'ready' : data === null && status === 200 ? 'missing' : 'failed';
      setLookup({ userId, phase });
    } catch (error) {
      if (request !== latest.current) return;
      setAuthMessage(userFacingError(error, 'ServSync could not load your account. Please try signing in again.'));
      setProfile(null);
      setLookup({ userId, phase: 'failed' });
    }
  }, []);

  return { profile, setProfile, authMessage, loadProfile, lookup };
}
