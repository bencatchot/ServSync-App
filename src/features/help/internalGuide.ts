// A public Preview and the standard TestFlight/App Store artifact always use
// release navigation. Only the explicitly configured native test shells opt in.
export const internalGuide = import.meta.env?.VITE_IOS_APP_STORE !== 'true'
  && import.meta.env?.VITE_ANDROID_QA !== 'true'
  && (import.meta.env?.VITE_NATIVE_DEMO === 'true' || import.meta.env?.VITE_IOS_INTERNAL_BETA === 'true');
