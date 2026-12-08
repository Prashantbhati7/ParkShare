import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authApi } from '../../services/api';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              type?: 'standard' | 'icon';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              logo_alignment?: 'left' | 'center';
              width?: number;
            }
          ) => void;
        };
      };
    };
  }
}

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
let gisScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services requires a browser environment'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Google Sign-In script')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Unable to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

export interface GoogleSignInButtonProps {
  disabled?: boolean;
  onCredential: (idToken: string) => Promise<void> | void;
  onError?: (message: string) => void;
}

export function GoogleSignInButton({
  disabled = false,
  onCredential,
  onError,
}: GoogleSignInButtonProps) {
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  const [scriptError, setScriptError] = useState<string | null>(null);
  const [rendered, setRendered] = useState(false);

  const envClientId =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_GOOGLE_CLIENT_ID
      ? String(import.meta.env.VITE_GOOGLE_CLIENT_ID).trim()
      : '';

  const oauthConfigQuery = useQuery({
    queryKey: ['oauth-config'],
    queryFn: () => authApi.getOAuthConfig(),
    retry: 1,
    staleTime: 5 * 60_000,
    enabled: !envClientId,
  });

  const googleClientId = envClientId || oauthConfigQuery.data?.googleClientId || '';

  useEffect(() => {
    if (!googleClientId || !buttonContainerRef.current) {
      return;
    }

    let cancelled = false;
    setScriptError(null);

    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !buttonContainerRef.current) return;
        const gsi = window.google?.accounts?.id;
        if (!gsi) {
          throw new Error('Google Identity Services failed to initialize');
        }

        buttonContainerRef.current.innerHTML = '';
        gsi.initialize({
          client_id: googleClientId,
          callback: (response) => {
            if (response?.credential) {
              void onCredentialRef.current(response.credential);
            } else {
              onErrorRef.current?.('Google did not return an ID token.');
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        const containerWidth = Math.min(
          Math.max(buttonContainerRef.current.offsetWidth || 320, 220),
          400
        );

        gsi.renderButton(buttonContainerRef.current, {
          theme: 'filled_black',
          size: 'large',
          type: 'standard',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: containerWidth,
        });
        setRendered(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setScriptError(
          err instanceof Error ? err.message : 'Unable to load Google Sign-In button.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [googleClientId]);

  if (!envClientId && oauthConfigQuery.isLoading) {
    return (
      <div className="h-10 w-full animate-pulse rounded-lg border border-[#263038] bg-[#0D1012]" />
    );
  }

  if (!googleClientId) {
    return (
      <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5 text-center text-xs text-[#667380]">
        Google Sign-In is unavailable until <code className="font-mono">GOOGLE_CLIENT_ID</code> is
        configured.
      </div>
    );
  }

  if (scriptError) {
    return (
      <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5 text-center text-xs text-[#9BA7B4]">
        {scriptError}
      </div>
    );
  }

  return (
    <div
      className={disabled ? 'pointer-events-none opacity-50' : ''}
      data-testid="google-signin-wrapper"
    >
      <div
        ref={buttonContainerRef}
        className="flex min-h-[40px] w-full items-center justify-center overflow-hidden rounded-lg"
        aria-label="Sign in with Google"
      />
      {!rendered ? (
        <div className="mt-1 text-center text-[11px] text-[#667380]">
          Loading Google Sign-In...
        </div>
      ) : null}
    </div>
  );
}
