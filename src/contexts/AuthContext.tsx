import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { getAuthRedirectUrl } from "../utils/authUrls";

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  rent_collection_method: "prepaid" | "postpaid" | null;
  default_due_day: number | null;
  grace_period_days: number | null;
  setup_completed: boolean;
}

export type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileState: "Loading" | "Loaded" | "Missing" | "Error";
  isLoading: boolean;
  signOut: () => Promise<void>;
  updateProfile: (updates: Partial<Profile>) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileState, setProfileState] = useState<"Loading" | "Loaded" | "Missing" | "Error">(
    "Loading"
  );

  // Profile fetch in-flight tracking
  let fetchInFlight = false;
  let lastFetchUserId: string | null = null;

  useEffect(() => {
    let mounted = true;

    async function loadSession() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (mounted) {
          setSession(session);
          setUser(session?.user ?? null);

          // Clear stale profile when user changes
          if (lastFetchUserId !== session?.user?.id) {
            setProfile(null);
            setProfileState("Loading");
            lastFetchUserId = session?.user?.id ?? null;
          }

          if (session?.user) {
            await fetchProfile(session.user.id);
          } else {
            setProfile(null);
            setProfileState("Missing");
          }
        }
      } catch (error) {
        console.error("Error loading session:", error);
        if (mounted) {
          setIsLoading(false);
          setProfile(null);
          setProfileState("Error");
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }

    async function fetchProfile(userId: string) {
      if (fetchInFlight) return; // Prevent concurrent fetches
      fetchInFlight = true;

      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", userId)
          .single();

        if (error) {
          // Profile doesn't exist yet or database error
          setProfile(null);
          setProfileState("Missing");
          console.error("Error loading profile:", error);
        } else if (mounted && data) {
          setProfile(data as Profile);
          setProfileState("Loaded");
        }
      } catch (err) {
        setProfile(null);
        setProfileState("Error");
        console.error("Error loading profile:", err);
      } finally {
        fetchInFlight = false;
      }
    }

    loadSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        window.location.hash = "#/reset-password";
      }

      if (mounted) {
        setSession(session);
        setUser(session?.user ?? null);

        // Clear and refetch profile on user change
        if (session?.user?.id && session?.user?.id !== lastFetchUserId) {
          setProfile(null);
          setProfileState("Loading");
          lastFetchUserId = session!.user!.id;
          fetchProfile(session!.user!.id);
        } else if (session === null || session?.user === null) {
          setProfile(null);
          setProfileState("Missing");
        }
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    try {
      await supabase.auth.signOut();
      setSession(null);
      setUser(null);
      setProfile(null);
      setProfileState("Missing");
    } catch (error) {
      console.error("Error signing out:", error);
    }
  };

  // Google OAuth sign-in
  const signInWithGoogle = async () => {
    try {
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: getAuthRedirectUrl("/auth/callback"),
        },
      });
      // Session is established by the OAuth callback and AuthProvider
      // onAuthStateChange handler; no immediate profile fetch needed here.
    } catch (err: any) {
      console.error("Google sign-in error:", err.message);
      throw err;
    }
  };

  const updateProfile = async (updates: Partial<Profile>) => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from("profiles")
        .update(updates)
        .eq("id", user.id)
        .select("*")
        .single();

      if (error) throw error;
      if (!data) {
        throw new Error("No profile row found for user ID " + user.id);
      }

      setProfile(data as Profile);
      setProfileState("Loaded");
    } catch (err) {
      console.error("Error updating profile:", err);
      throw err;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        profileState,
        isLoading,
        signOut,
        updateProfile,
        signInWithGoogle,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}