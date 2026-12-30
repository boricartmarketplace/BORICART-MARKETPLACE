import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signOut,
} from 'firebase/auth';
import { auth } from '../firebase/config';
import { AdminRole, AdminUser } from '../types';

interface AuthContextType {
  user: User | null;
  isAdmin: boolean;
  adminRole: AdminRole;
  baseRole: AdminRole;
  financeOwner: boolean;
  hrAccess: boolean;
  staffUser: AdminUser | null;
  isLoading: boolean;
  authError: string | null;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  loginWithGoogle: () => Promise<void>;
  loginWithEmailPassword: (email: string, password: string) => Promise<void>;
  switchRole: (role: AdminRole) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Legacy insecure localStorage keys — actively purged on startup and sign-out
const LEGACY_INSECURE_KEYS = [
  'boricart_admin_session',
  'boricart_admin_role',
  'boricart_admin_base_role',
  'boricart_staff_credentials',
  'boricart_customer_orders',
  'boricart_staff_members',
];

function purgeLegacyInsecureStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_INSECURE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted WebViews
  }
}

interface VerifiedStaffMeResponse {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  role: AdminRole;
  status: 'active' | 'suspended';
  financeOwner?: boolean;
  hrAccess?: boolean;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [adminRole, setAdminRole] = useState<AdminRole>('order_dispatcher');
  const [financeOwner,setFinanceOwner]=useState(false);
  const [hrAccess,setHrAccess]=useState(false);
  const [baseRole, setBaseRole] = useState<AdminRole>('order_dispatcher');
  const [staffUser, setStaffUser] = useState<AdminUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const resetAuthState = useCallback(() => {
    setIsAdmin(false);
    setFinanceOwner(false);
    setHrAccess(false);
    setStaffUser(null);
    setBaseRole('order_dispatcher');
    setAdminRole('order_dispatcher');
  }, []);

  const verifyWithServer = useCallback(async (firebaseUser: User): Promise<VerifiedStaffMeResponse> => {
    const idToken = await firebaseUser.getIdToken(true);
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });

    if (!res.ok) {
      let message = 'Access denied. This account is not authorized as active Boricart staff.';
      try {
        const body = await res.json();
        if (typeof body?.error === 'string' && body.error.trim()) {
          message = body.error;
        }
      } catch {
        // Keep default message
      }
      throw new Error(message);
    }

    const data = (await res.json()) as VerifiedStaffMeResponse;
    if (!data?.role || data.status !== 'active') {
      throw new Error('This staff account is inactive or suspended.');
    }
    return data;
  }, []);

  const applyVerifiedStaff = useCallback((verified: VerifiedStaffMeResponse) => {
    setFinanceOwner(verified.financeOwner===true&&verified.role==='overall_admin');
    setHrAccess(verified.hrAccess===true);
    setBaseRole(verified.role);
    setAdminRole(verified.role);
    setStaffUser({
      id: verified.uid,
      name: verified.name || verified.email,
      email: verified.email,
      role: verified.role,
      status: 'active',
      createdAt: new Date().toISOString(),
    });
    setIsAdmin(true);
    setAuthError(null);
  }, []);

  useEffect(() => {
    purgeLegacyInsecureStorage();

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        resetAuthState();
        setIsLoading(false);
        return;
      }

      try {
        const verified = await verifyWithServer(firebaseUser);
        applyVerifiedStaff(verified);
      } catch (err: any) {
        resetAuthState();
        setAuthError(err?.message || 'Unable to verify staff permissions.');
      } finally {
        setIsLoading(false);
      }
    });

    return () => unsubscribe();
  }, [applyVerifiedStaff, resetAuthState, verifyWithServer]);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }, []);

  const loginWithGoogle = async () => {
    setIsLoading(true);
    setAuthError(null);
    purgeLegacyInsecureStorage();

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      const verified = await verifyWithServer(result.user);
      setUser(result.user);
      applyVerifiedStaff(verified);
    } catch (error: any) {
      resetAuthState();
      try {
        await signOut(auth);
      } catch {
        // Ignore cleanup sign-out error
      }
      const message = error?.message || 'Google sign-in failed or account is not authorized.';
      setAuthError(message);
      throw new Error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithEmailPassword = async (email: string, password: string) => {
    setIsLoading(true);
    setAuthError(null);
    purgeLegacyInsecureStorage();

    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password;

    try {
      if (!cleanEmail) throw new Error('Please enter your email address.');
      if (!cleanPass) throw new Error('Please enter your password.');

      const cred = await signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
      const verified = await verifyWithServer(cred.user);
      setUser(cred.user);
      applyVerifiedStaff(verified);
    } catch (error: any) {
      resetAuthState();
      try {
        await signOut(auth);
      } catch {
        // Ignore cleanup sign-out error
      }
      let message = error?.message || 'Authentication failed. Please check your credentials.';
      if (
        error?.code === 'auth/operation-not-allowed'
      ) {
        message = 'Email/Password sign-in is not enabled in Firebase Authentication. Please use Sign In with Google.';
      } else if (
        error?.code === 'auth/wrong-password' ||
        error?.code === 'auth/user-not-found' ||
        error?.code === 'auth/invalid-credential' ||
        error?.code === 'auth/invalid-login-credentials'
      ) {
        message = 'Invalid email or password.';
      } else if (error?.code === 'auth/too-many-requests') {
        message = 'Too many failed attempts. Please wait a few minutes and try again.';
      }
      setAuthError(message);
      throw new Error(message);
    } finally {
      setIsLoading(false);
    }
  };

  // UI preview switcher strictly for verified overall_admin accounts.
  // Never changes server-verified token claims, backend permissions, or localStorage.
  const switchRole = (role: AdminRole) => {
    if (!isAdmin || baseRole !== 'overall_admin') return;
    setAdminRole(role);
  };

  const logout = async () => {
    try {
      purgeLegacyInsecureStorage();
      resetAuthState();
      setAuthError(null);
      await signOut(auth);
    } catch (error) {
      console.error('Sign-out error:', error);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        adminRole,
        baseRole,
        financeOwner,
        hrAccess,
        staffUser,
        isLoading,
        authError,
        getIdToken,
        loginWithGoogle,
        loginWithEmailPassword,
        switchRole,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
