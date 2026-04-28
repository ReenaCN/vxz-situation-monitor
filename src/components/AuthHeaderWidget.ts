/** Kaihuang private build: upstream auth/register UI disabled. */
export class AuthHeaderWidget {
  private container: HTMLElement;

  constructor(_onSignInClick?: () => void, _onSettingsClick?: () => void) {
    this.container = document.createElement('div');
    this.container.className = 'auth-header-widget private-mode-hidden';
    this.container.style.display = 'none';
  }

  public getElement(): HTMLElement { return this.container; }
  public destroy(): void {}
}
