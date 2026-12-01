export function shouldRedirectSignedOut(view: string, signOutStarted: boolean) {
  return view === "signed-out" && !signOutStarted;
}

/** Revoke the server session, always clear local authenticated state, then navigate once. */
export async function finishSignOut(actions: {
  stopStreams: () => void;
  revokeSession: () => Promise<unknown>;
  clearLocalState: () => void;
  redirectToLogin: () => void;
}) {
  actions.stopStreams();
  try {
    await actions.revokeSession();
  } catch {
    // Logout must still clear this browser's state and return to login if the server is unavailable.
  }
  actions.clearLocalState();
  actions.redirectToLogin();
}
