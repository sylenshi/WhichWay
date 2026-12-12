export const sessionExpiredEvent = "whichway-session-expired";

export async function authenticatedFetch(url, options) {
  const response = await fetch(url, { ...options, credentials: "same-origin" });
  if (response.status === 401) {
    window.dispatchEvent(new Event(sessionExpiredEvent));
  }
  return response;
}
