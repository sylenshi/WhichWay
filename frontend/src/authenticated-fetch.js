export const sessionExpiredEvent = "whichway-session-expired";

export async function authenticatedFetch(url, options) {
  const response = await fetch(url, { ...options, credentials: "same-origin" });
  if (import.meta.env?.VITE_CLOUD_ACCOUNTS === "1" && response.status === 401) {
    window.dispatchEvent(new Event(sessionExpiredEvent));
  }
  return response;
}
