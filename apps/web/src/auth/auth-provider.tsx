import type {
  AuthError,
  EmailOtpType,
  Session,
  User,
} from "@supabase/supabase-js";
import { clearSessionListState } from "@/hooks/use-session-list-state";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { supabase } from "@/auth/supabase-client";
import { setApiAccessToken } from "@/api/client";

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isSessionExpired: boolean;
  error: Error | null;
  signInWithPassword(email: string, password: string): Promise<void>;
  signUpWithPassword(
    email: string,
    password: string,
    returnTo?: string,
  ): Promise<{ requiresEmailConfirmation: boolean }>;
  /**
   * Verifies the token_hash from a confirmation, invitation, or recovery
   * email and establishes a session from it. Supabase's own `/auth/v1/verify`
   * redirect link requires the project's API key to be present, which a
   * plain browser navigation from an email client can't supply — so
   * confirmation emails must link back to this app with a token_hash
   * instead, and the app completes verification here via supabase-js
   * (which attaches the API key automatically).
   */
  confirmEmail(tokenHash: string, type: EmailOtpType): Promise<void>;
  signOut(): Promise<void>;
  clearLocalSession(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  verifyCurrentPassword(currentPassword: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  clearError(): void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function toError(error: AuthError | Error | null): Error | null {
  return error ? new Error(error.message) : null;
}

// Signing in remounts the app, so the link page asks twice. A one-time token
// only verifies once, so the second request shares the first one's result.
const verifications = new Map<
  string,
  ReturnType<typeof supabase.auth.verifyOtp>
>();

export function AppAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      setSession(data.session);
      setError(toError(sessionError));
      setIsLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!active) return;

        if (event === "SIGNED_OUT") {
          clearSessionListState();
        }

        setSession(nextSession);
        setIsLoading(false);
      },
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string, expectedUserId?: string) => {
      setError(null);
      const { data, error: signInError } =
        await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
      if (signInError) {
        const nextError = toError(signInError)!;
        setError(nextError);
        throw nextError;
      }
      if (expectedUserId && data.session?.user.id !== expectedUserId) {
        throw new Error("Could not confirm the signed-in account.");
      }
      // Deletion can run before React renders the refreshed auth bridge.
      setApiAccessToken(data.session?.access_token);
      setSession(data.session);
    },
    [],
  );

  const signUpWithPassword = useCallback(
    async (email: string, password: string, returnTo = "/") => {
      setError(null);
      const confirmationUrl = new URL("/auth/confirm", window.location.origin);
      confirmationUrl.searchParams.set("returnTo", returnTo);
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          emailRedirectTo: confirmationUrl.toString(),
        },
      });
      if (signUpError) {
        const nextError = toError(signUpError)!;
        setError(nextError);
        throw nextError;
      }
      setSession(data.session);
      return { requiresEmailConfirmation: data.session === null };
    },
    [],
  );

  const confirmEmail = useCallback(
    async (tokenHash: string, type: EmailOtpType) => {
      setError(null);
      const earlier = verifications.get(tokenHash);
      const request =
        earlier ?? supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      verifications.set(tokenHash, request);
      const { data, error: verifyError } = await request;
      let nextError = toError(verifyError);
      if (nextError) {
        verifications.delete(tokenHash); // A dropped connection can be retried.
      } else if (earlier) {
        // The first request already stored this session. Going back to the link
        // after signing out or switching accounts must not count as success.
        const current = await supabase.auth.getSession();
        if (current.data.session?.user.id !== data.user?.id) {
          nextError = new Error("This link has already been used.");
        }
      }
      if (nextError) {
        setError(nextError);
        throw nextError;
      }
      if (!earlier) setSession(data.session);
    },
    [],
  );

  const signOut = useCallback(async () => {
    setError(null);
    const { error: signOutError } = await supabase.auth.signOut();

    if (signOutError) {
      const nextError = toError(signOutError)!;
      setError(nextError);
      throw nextError;
    }

    clearSessionListState();
    setSession(null);
  }, []);

  const clearLocalSession = useCallback(async () => {
    setError(null);

    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });

    clearSessionListState();
    setSession(null);

    if (signOutError) {
      const nextError = toError(signOutError)!;
      setError(nextError);
      throw nextError;
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    setError(null);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      { redirectTo: `${window.location.origin}/auth/callback` },
    );
    if (resetError) {
      const nextError = toError(resetError)!;
      setError(nextError);
      throw nextError;
    }
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    setError(null);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      const nextError = toError(updateError)!;
      setError(nextError);
      throw nextError;
    }
  }, []);

  const verifyCurrentPassword = useCallback(
    async (currentPassword: string) => {
      const email = session?.user.email;
      if (!email) {
        const nextError = new Error(
          "Your signed-in account does not have an email address.",
        );
        setError(nextError);
        throw nextError;
      }

      await signInWithPassword(email, currentPassword, session.user.id);
    },
    [session?.user, signInWithPassword],
  );

  const isSessionExpired = Boolean(
    session?.expires_at && session.expires_at * 1000 <= Date.now(),
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      isAuthenticated: Boolean(session) && !isSessionExpired,
      isLoading,
      isSessionExpired,
      error,
      signInWithPassword,
      signUpWithPassword,
      confirmEmail,
      signOut,
      clearLocalSession,
      sendPasswordReset,
      verifyCurrentPassword,
      updatePassword,
      clearError: () => setError(null),
    }),
    [
      confirmEmail,
      clearLocalSession,
      error,
      isLoading,
      isSessionExpired,
      sendPasswordReset,
      session,
      signInWithPassword,
      signUpWithPassword,
      signOut,
      updatePassword,
      verifyCurrentPassword,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AppAuthProvider");
  }
  return context;
}
