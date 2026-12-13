import type { UserRole } from './types';

export const APP_ROUTE_NAMES = [
  'home',
  'homeowner',
  'contractor',
  'admin',
  'profile',
  'terms',
  'privacy',
  'acceptable-use',
  'contractor-agreement',
  'trust-safety',
  'invoice-delivery',
  'estimate-delivery',
  'report-delivery',
] as const;

export type AppRouteName = typeof APP_ROUTE_NAMES[number];

type AppRouteQuery = Record<string, string | number | boolean | null | undefined>;
type AppLocationLike = Pick<Location, 'origin' | 'pathname'>;

function currentBrowserLocation(): AppLocationLike {
  if (typeof window === 'undefined') {
    throw new Error('App route URLs require a browser location.');
  }
  // Native Demo links remain web links; do not publish capacitor://localhost URLs.
  if (import.meta.env?.VITE_NATIVE_DEMO === 'true') {
    return { origin: 'https://servsync-demo.vercel.app', pathname: '/' };
  }
  return window.location;
}

export function appWebBaseUrl(location: AppLocationLike = currentBrowserLocation()) {
  const pathname = location.pathname || '/';
  return `${location.origin}${pathname}`;
}

export function appHashRoute(route: AppRouteName, query: AppRouteQuery = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '') return;
    params.set(key, String(value));
  });
  const queryString = params.toString();
  return `#/${route}${queryString ? `?${queryString}` : ''}`;
}

export const publicLoginHref = appHashRoute('home', { mode: 'signin' });

export function appRouteUrl(route: AppRouteName, query: AppRouteQuery = {}, location?: AppLocationLike) {
  return `${appWebBaseUrl(location ?? currentBrowserLocation())}${appHashRoute(route, query)}`;
}

export function passwordResetRouteForRole(role: UserRole): AppRouteName {
  if (role === 'contractor') return 'contractor';
  if (role === 'platform_admin') return 'admin';
  return 'homeowner';
}

export function passwordResetRedirectTo(role: UserRole, location?: AppLocationLike) {
  return appRouteUrl(passwordResetRouteForRole(role), { mode: 'reset-password' }, location);
}

export function homeownerClaimUrl(token: string, location?: AppLocationLike) {
  return appRouteUrl('homeowner', { claim: token }, location);
}

export function homeownerInviteUrl(code: string, location?: AppLocationLike) {
  return appRouteUrl('homeowner', { invite: code }, location);
}

export function contractorTeamInviteUrl(code: string, location?: AppLocationLike) {
  return appRouteUrl('contractor', { team_invite: code }, location);
}

export function contractorProfileUrl(slug: string, location?: AppLocationLike) {
  return appRouteUrl('profile', { slug }, location);
}

export function requestFreeLocalInvoiceUrl(token: string, location?: AppLocationLike) {
  return appRouteUrl('invoice-delivery', { access: token }, location);
}

export function requestFreeLocalEstimateUrl(token: string, location?: AppLocationLike) {
  return appRouteUrl('estimate-delivery', { access: token }, location);
}

export function requestFreeFinalizedReportUrl(token: string, location?: AppLocationLike) {
  return appRouteUrl('report-delivery', { access: token }, location);
}

export function contractorClaimUrl(token: string, location?: AppLocationLike) {
  return appRouteUrl('contractor', { claim_business: token }, location);
}
