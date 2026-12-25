// Which of the screens to show, from permission, app state and what the camera reports.

export type CameraEvent = 'started' | 'stopped' | 'interrupted' | 'interruptionEnded' | 'failed' | 'retry';
export type CameraHealth = 'starting' | 'running' | 'interrupted' | 'failed';

export function nextHealth(health: CameraHealth, event: CameraEvent): CameraHealth {
  switch (event) {
    case 'started':
      return 'running';
    case 'interrupted':
      return 'interrupted';
    case 'failed':
      return 'failed';
    case 'interruptionEnded':
      // CameraX reopens the camera by itself; 'started' may arrive before or after this event.
      return health === 'interrupted' ? 'starting' : health;
    case 'stopped':
      // Losing the camera also stops it. Keep the reason on screen.
      return health === 'interrupted' || health === 'failed' ? health : 'starting';
    case 'retry':
      return 'starting';
  }
}

export type Permission = 'not-determined' | 'authorized' | 'denied' | 'restricted';
export type Screen = 'askPermission' | 'openSettings' | 'noCamera' | CameraHealth;

export function screenFor(permission: Permission, hasDevice: boolean, health: CameraHealth): Screen {
  if (permission === 'not-determined') return 'askPermission';
  if (permission !== 'authorized') return 'openSettings';
  if (!hasDevice) return 'noCamera';
  return health;
}

/** The camera may only be open while the user can see it. */
export function shouldRun(permission: Permission, appState: string, health: CameraHealth): boolean {
  return permission === 'authorized' && appState === 'active' && health !== 'failed';
}
