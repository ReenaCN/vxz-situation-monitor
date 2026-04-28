/**
 * Minimal auth launcher -- wraps Clerk.openSignIn() / openSignUp().
 * Replaces the custom OTP modal. Clerk handles all UI.
 */
export class AuthLauncher {
  public open(): void {
    // private build: auth disabled
  }

  public openSignUp(): void {
    // private build: auth disabled
  }

  public close(): void {
    // Clerk manages its own modal lifecycle
  }

  public destroy(): void {
    // Nothing to clean up -- Clerk manages its own resources
  }
}
