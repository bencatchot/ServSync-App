import { createContext } from 'react';

// Keep the one expense controller (and its retry state) mounted in the
// toolbar. Only the private review controls move outside the document.
export const JobActionTarget = createContext<HTMLDivElement | null | undefined>(undefined);
