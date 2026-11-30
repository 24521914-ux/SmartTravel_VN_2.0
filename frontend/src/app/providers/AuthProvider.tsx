import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiClient, IdentityClient, type AuthTokens, type Resource } from '../../shared/api';
import { apiClient, identityClient, tokenStore } from '../../api/session';
import {
  decodeJwtAccountClaims,
  type AccountType,
  type KycStatus,
} from '../../shared/validation/businessKycAndMaps';

export interface UserProfile {
  user_id: string;
  id?: string;
  email?: string;
  version: number;
  display_name?: string;
  roles?: string[];
  status?: string;
  avatar_url?: string;
  created_at?: string;
  account_type?: AccountType;
  kyc_status?: KycStatus;
  rejection_reason?: string | null;
  phone_number?: string | null;
  business_profile?: Resource | null;
}

interface KycStatusPayload {
  account_type?: string;
  kyc_status?: string;
  rejection_reason?: string | null;
  phone_number?: string | null;
  business_profile?: Resource | null;
}

interface AuthContextType {
  tokens: AuthTokens | null;
  user: UserProfile | null;
  accountType: AccountType;
  kycStatus: KycStatus;
  kycRejectionReason: string | null;
  businessProfile: Resource | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isBusiness: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthTokens>;
  socialLogin: (provider: 'google' | 'facebook', token: string) => Promise<AuthTokens>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
  refreshKycStatus: () => Promise<void>;
  apiClient: ApiClient;
  identityClient: IdentityClient;
}

const AuthContext = createContext<AuthContextType | null>(null);

function normalizeAccountType(raw: unknown, roles: string[]): AccountType {
  const upper = String(raw ?? '').toUpperCase();
  if (upper === 'BUSINESS') return 'BUSINESS';
  if (roles.some(r => r.toUpperCase() === 'BUSINESS')) return 'BUSINESS';
  return 'USER';
}

function normalizeKycStatus(raw: unknown, isBusiness: boolean): KycStatus {
  const upper = String(raw ?? '').toUpperCase();
  if (upper === 'PENDING' || upper === 'APPROVED' || upper === 'REJECTED' || upper === 'NONE') {
    return upper;
  }
  return isBusiness ? 'PENDING' : 'NONE';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [tokens, setTokens] = useState<AuthTokens | null>(() => tokenStore.get());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const profileRequest = useRef(0);

  async function fetchKycEnvelope(): Promise<KycStatusPayload | null> {
    try {
      return await apiClient.request<KycStatusPayload>('identity', '/api/v1/me/kyc-status');
    } catch {
      return null;
    }
  }

  async function fetchCurrentUser(throwOnError = false) {
    const request = ++profileRequest.current;
    const curTokens = tokenStore.get();
    if (!curTokens) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const [profile, kycEnvelope] = await Promise.all([
        apiClient.request<UserProfile>('identity', '/api/v1/me'),
        fetchKycEnvelope(),
      ]);
      if (request === profileRequest.current && tokenStore.get()) {
        const roles = profile.roles ?? [];
        const jwtClaims = decodeJwtAccountClaims(tokenStore.get()?.access_token);
        const resolvedAccountType = normalizeAccountType(
          kycEnvelope?.account_type ?? profile.account_type ?? jwtClaims.accountType,
          roles,
        );
        const resolvedKycStatus = normalizeKycStatus(
          kycEnvelope?.kyc_status ?? profile.kyc_status ?? jwtClaims.kycStatus,
          resolvedAccountType === 'BUSINESS',
        );
        setUser({
          ...profile,
          account_type: resolvedAccountType,
          kyc_status: resolvedKycStatus,
          rejection_reason: kycEnvelope?.rejection_reason ?? profile.rejection_reason ?? null,
          phone_number: kycEnvelope?.phone_number ?? profile.phone_number ?? null,
          business_profile: kycEnvelope?.business_profile ?? profile.business_profile ?? null,
        });
      }
    } catch (error) {
      // The shared API client already refreshes once on 401. An outage must
      // not revoke a valid session or consume a second refresh token.
      if (request === profileRequest.current) setUser(null);
      if (throwOnError) throw error;
    } finally {
      if (request === profileRequest.current) setIsLoading(false);
    }
  }

  async function refreshKycStatus() {
    if (!tokenStore.get()) return;
    const kycEnvelope = await fetchKycEnvelope();
    if (!kycEnvelope) return;
    setUser(prev => {
      if (!prev) return prev;
      const roles = prev.roles ?? [];
      const resolvedAccountType = normalizeAccountType(kycEnvelope.account_type ?? prev.account_type, roles);
      const resolvedKycStatus = normalizeKycStatus(
        kycEnvelope.kyc_status ?? prev.kyc_status,
        resolvedAccountType === 'BUSINESS',
      );
      return {
        ...prev,
        account_type: resolvedAccountType,
        kyc_status: resolvedKycStatus,
        rejection_reason: kycEnvelope.rejection_reason ?? null,
        phone_number: kycEnvelope.phone_number ?? prev.phone_number ?? null,
        business_profile: kycEnvelope.business_profile ?? prev.business_profile ?? null,
      };
    });
  }

  useEffect(() => {
    void fetchCurrentUser();
  }, [tokens?.access_token]);

  useEffect(() => {
    const sync = () => setTokens(tokenStore.get());
    window.addEventListener('smarttravel:session-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('smarttravel:session-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  async function handleLogin(email: string, pass: string) {
    setIsLoading(true);
    try {
      const pair = await identityClient.login(email, pass);
      setTokens(pair);
      await fetchCurrentUser(true);
      return pair;
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSocialLogin(provider: 'google' | 'facebook', token: string) {
    setIsLoading(true);
    try {
      const pair = await identityClient.socialLogin(provider, token);
      setTokens(pair);
      await fetchCurrentUser(true);
      return pair;
    } finally {
      setIsLoading(false);
    }
  }

  async function handleLogout() {
    ++profileRequest.current;
    setIsLoading(true);
    try {
      await identityClient.logout();
    } finally {
      tokenStore.set(null);
      setTokens(null);
      setUser(null);
      setIsLoading(false);
    }
  }

  const isAuthenticated = Boolean(tokens && user);
  const roles = user?.roles ?? [];
  const isAdmin = roles.includes('ADMIN') || roles.includes('admin');
  const accountType: AccountType =
    user?.account_type === 'BUSINESS' || roles.includes('BUSINESS') || roles.includes('business')
      ? 'BUSINESS'
      : 'USER';
  const isBusiness = accountType === 'BUSINESS';
  const kycStatus: KycStatus = user?.kyc_status ?? (isBusiness ? 'PENDING' : 'NONE');
  const kycRejectionReason = user?.rejection_reason ?? null;
  const businessProfile = user?.business_profile ?? null;

  return (
    <AuthContext.Provider
      value={{
        tokens,
        user,
        accountType,
        kycStatus,
        kycRejectionReason,
        businessProfile,
        isAuthenticated,
        isAdmin,
        isBusiness,
        isLoading,
        login: handleLogin,
        socialLogin: handleSocialLogin,
        logout: handleLogout,
        reloadUser: fetchCurrentUser,
        refreshKycStatus,
        apiClient,
        identityClient
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
