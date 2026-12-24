import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AUTH_POLICY_TTL_MS,
  isPolicyFresh,
  resolveEmailVerificationState,
  resolveSocialProviderId,
  type AuthPolicyResponse,
  type CachedAuthPolicy,
  type EmailVerificationPolicyState,
} from '../../api/authPolicy';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { ApiError, TravelClient, type Page, type Resource } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { normalizeImageForUpload } from '../../shared/media/normalizeImageForUpload';
import { ConfirmDialog, PageHeader, StatusBadge } from '../../shared/patterns';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Icon,
  Input,
  ShortId,
  localizeModerationStatus,
} from '../../shared/ui';
import { FacebookLogo, GoogleLogo } from '../../shared/ui/BrandLogos';
import { Checkbox } from '../../shared/ui/Checkbox';
import { FileUpload } from '../../shared/ui/FileUpload';
import { RadioGroup, RadioGroupItem } from '../../shared/ui/RadioGroup';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { Switch } from '../../shared/ui/Switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';
import {
  isValidContactPhone,
  isValidTaxCode,
  normalizeTaxCode,
  validateLicenseFile,
  type AccountType,
} from '../../shared/validation/businessKycAndMaps';
import { GoogleSignInDialog } from './GoogleSignInDialog';
import {
  getFacebookAppId,
  getGoogleClientId,
  getLocalhostEquivalentUrl,
  renderGoogleSignInButton,
  requestFacebookAccessToken,
} from './socialAuth';

type GuestMode = 'login' | 'register' | 'verify-email' | 'resend-verification' | 'forgot-password' | 'reset-password';

export function AccountPanel() {
  const {
    user,
    accountType: currentAccountType,
    kycStatus,
    kycRejectionReason,
    businessProfile,
    isBusiness,
    isAuthenticated,
    login,
    socialLogin,
    logout,
    isLoading,
    reloadUser,
    apiClient,
  } = useAuth();
  const { showToast } = useToast();
  const { text, locale, theme } = useAppPreferences();
  const [travel] = useState(() => new TravelClient(apiClient));

  const [mode, setMode] = useState<GuestMode>('login');
  const [registerAccountType, setRegisterAccountType] = useState<AccountType>('USER');
  const [businessLicenseFile, setBusinessLicenseFile] = useState<File | null>(null);
  const [taxCodeInput, setTaxCodeInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showPassword, setShowPassword] = useState(false);

  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'preferences'>('profile');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState('');

  const localMailbox =
    import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(window.location.hostname)
      ? (import.meta.env.VITE_LOCAL_MAILBOX_URL ?? 'http://localhost:59025')
      : '';

  const [profile, setProfile] = useState<Resource | null>(null);
  const [preferences, setPreferences] = useState<Resource | null>(null);
  const [categories, setCategories] = useState<Resource[]>([]);
  const [options, setOptions] = useState<Resource[]>([]);
  const [sessions, setSessions] = useState<Resource[]>([]);
  const [deletion, setDeletion] = useState<Resource | null>(null);

  // Controlled preference states (avoids Radix Checkbox/Switch FormData pitfalls)
  const [prefCategoryIds, setPrefCategoryIds] = useState<string[]>([]);
  const [prefStyleIds, setPrefStyleIds] = useState<string[]>([]);
  const [prefFoodIds, setPrefFoodIds] = useState<string[]>([]);
  const [prefBudgetMin, setPrefBudgetMin] = useState('');
  const [prefBudgetMax, setPrefBudgetMax] = useState('');
  const [prefBudgetLevel, setPrefBudgetLevel] = useState('MID');
  const [prefPersonalization, setPrefPersonalization] = useState(false);

  // Deletion confirmation dialog
  const [deleteConfirmedCheck, setDeleteConfirmedCheck] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [googleDialogOpen, setGoogleDialogOpen] = useState(false);
  const [inlineGoogleReady, setInlineGoogleReady] = useState(false);
  const [authPolicy, setAuthPolicy] = useState<CachedAuthPolicy | null>(null);
  const [pendingPolicyOutcome, setPendingPolicyOutcome] = useState<EmailVerificationPolicyState | null>(null);

  const inlineGoogleRef = useRef<HTMLDivElement>(null);
  const displayNameInputRef = useRef<HTMLInputElement>(null);

  const owner = user?.user_id ?? user?.id ?? null;
  const currentOwner = useRef(owner);
  currentOwner.current = owner;

  const resolvedGoogle = resolveSocialProviderId('google', authPolicy, getGoogleClientId());
  const resolvedFacebook = resolveSocialProviderId('facebook', authPolicy, getFacebookAppId());
  const googleClientId = resolvedGoogle.id;
  const facebookAppId = resolvedFacebook.id;
  const localhostUrl = getLocalhostEquivalentUrl();
  const socialCredentialHandler = useRef<(token: string) => void>(() => {});

  const fetchAuthPolicy = useCallback(
    async (force = false): Promise<CachedAuthPolicy | null> => {
      if (!force && isPolicyFresh(authPolicy, Date.now(), AUTH_POLICY_TTL_MS)) {
        return authPolicy;
      }
      try {
        const data = await apiClient.request<AuthPolicyResponse>('identity', '/api/v1/auth/policy', {
          method: 'GET',
          authenticated: false,
        });
        if (data && typeof data.email_verification_required === 'boolean') {
          const next: CachedAuthPolicy = { data, fetchedAt: Date.now() };
          setAuthPolicy(next);
          return next;
        }
      } catch {
        // Policy remains UNKNOWN on network/upstream error; UI degrades neutrally.
      }
      return null;
    },
    [apiClient, authPolicy],
  );

  useEffect(() => {
    if (!isAuthenticated && !isLoading) {
      void fetchAuthPolicy(false);
    }
  }, [isAuthenticated, isLoading, fetchAuthPolicy]);

  useEffect(() => {
    if (isAuthenticated || !['login', 'register'].includes(mode) || !googleClientId) {
      setInlineGoogleReady(false);
      return;
    }
    const container = inlineGoogleRef.current;
    if (!container) return;
    let cancelled = false;
    renderGoogleSignInButton({
      clientId: googleClientId,
      container,
      onCredential: idToken => socialCredentialHandler.current(idToken),
      theme: theme === 'dark' ? 'filled_black' : 'outline',
      text: 'continue_with',
      width: 240,
      locale,
    })
      .then(() => {
        if (!cancelled) setInlineGoogleReady(true);
      })
      .catch(() => {
        if (!cancelled) setInlineGoogleReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, mode, googleClientId, locale, theme]);

  function handleSocialError(err: unknown, providerLabel: string) {
    if (err instanceof ApiError) {
      if (err.body.code === 'SOCIAL_PROVIDER_NOT_CONFIGURED') {
        setError(
          text(
            `Máy chủ chưa cấu hình đăng nhập ${providerLabel}.`,
            `${providerLabel} sign-in is not configured on the server.`,
          ),
        );
        return;
      }
      if (err.body.code === 'SOCIAL_EMAIL_REQUIRED') {
        setError(
          text(
            `Tài khoản ${providerLabel} cần cấp quyền chia sẻ email để đăng nhập.`,
            `Your ${providerLabel} account must share an email address to sign in.`,
          ),
        );
        return;
      }
      if (err.body.code === 'SOCIAL_EMAIL_NOT_VERIFIED') {
        setError(
          text(
            `Email trên tài khoản ${providerLabel} chưa được xác minh.`,
            `Your ${providerLabel} account email is not verified.`,
          ),
        );
        return;
      }
      if (err.body.code === 'SOCIAL_ACCOUNT_CONFLICT') {
        setError(
          text(
            `Email này đã được liên kết với một tài khoản ${providerLabel} khác.`,
            `This email is already linked to another ${providerLabel} account.`,
          ),
        );
        return;
      }
      if (err.status === 401) {
        setError(
          text(
            `Không thể xác thực tài khoản ${providerLabel} hoặc tài khoản đã bị khóa.`,
            `Unable to verify your ${providerLabel} account or the account is disabled.`,
          ),
        );
        return;
      }
    }
    if (err instanceof Error && err.message === 'FACEBOOK_CANCELLED') {
      setError(text('Bạn đã hủy đăng nhập Facebook.', 'Facebook sign-in was cancelled.'));
      return;
    }
    setError(
      err instanceof Error
        ? err.message
        : text(`Không thể đăng nhập bằng ${providerLabel}.`, `Unable to sign in with ${providerLabel}.`),
    );
  }

  async function completeSocialLogin(provider: 'google' | 'facebook', token: string) {
    const label = provider === 'google' ? 'Google' : 'Facebook';
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await socialLogin(provider, token);
      setGoogleDialogOpen(false);
      showToast(text(`Đăng nhập ${label} thành công!`, `Signed in with ${label}!`), 'success');
    } catch (err) {
      handleSocialError(err, label);
    } finally {
      setBusy(false);
    }
  }
  socialCredentialHandler.current = idToken => {
    void completeSocialLogin('google', idToken);
  };

  function handleOpenGoogleDialog() {
    if (busy || isLoading) return;
    setError('');
    setNotice('');
    setGoogleDialogOpen(true);
  }

  async function handleFacebookLogin() {
    if (busy || isLoading) return;
    if (!resolvedFacebook.enabled || !facebookAppId) {
      setError(
        text(
          'Đăng nhập Facebook hiện chưa được bật trên máy chủ.',
          'Facebook sign-in is not currently enabled on the server.',
        ),
      );
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const accessToken = await requestFacebookAccessToken(facebookAppId);
      await socialLogin('facebook', accessToken);
      showToast(text('Đăng nhập Facebook thành công!', 'Signed in with Facebook!'), 'success');
    } catch (err) {
      handleSocialError(err, 'Facebook');
    } finally {
      setBusy(false);
    }
  }

  function syncPreferencesState(prefs: Resource) {
    setPreferences(prefs);
    setPrefCategoryIds(Array.isArray(prefs.category_ids) ? (prefs.category_ids as string[]) : []);
    setPrefStyleIds(Array.isArray(prefs.travel_style_ids) ? (prefs.travel_style_ids as string[]) : []);
    setPrefFoodIds(Array.isArray(prefs.food_preference_ids) ? (prefs.food_preference_ids as string[]) : []);
    setPrefBudgetMin(prefs.budget_min == null ? '' : String(prefs.budget_min));
    setPrefBudgetMax(prefs.budget_max == null ? '' : String(prefs.budget_max));
    setPrefBudgetLevel(String(prefs.budget_level ?? 'MID'));
    setPrefPersonalization(Boolean(prefs.personalization_enabled));
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'EMAIL_NOT_VERIFIED') {
        setMode('verify-email');
        setNotice(
          text(
            'Email chưa được xác minh. Nhập mã trong email hoặc yêu cầu gửi lại mã bên dưới.',
            'Verify your email using the code, or request a new code below.',
          ),
        );
      } else if (err instanceof ApiError && err.status === 401 && !isAuthenticated) {
        setError(
          mode === 'login'
            ? text(
              'Email hoặc mật khẩu không đúng, hoặc tài khoản không thể đăng nhập.',
              'Incorrect email or password, or the account cannot sign in.',
            )
            : text(
              'Mã không hợp lệ, đã dùng hoặc hết hạn. Hãy yêu cầu mã mới.',
              'The code is invalid, used or expired. Request a new code.',
            ),
        );
      } else if (err instanceof ApiError && err.status === 429) {
        setError(
          err.retryAfterSeconds
            ? text(
              `Bạn đã yêu cầu quá nhiều lần. Vui lòng chờ ${err.retryAfterSeconds} giây rồi thử lại.`,
              `Too many requests. Please wait ${err.retryAfterSeconds} seconds before trying again.`,
            )
            : text(
              'Bạn đã yêu cầu quá nhiều lần. Vui lòng chờ rồi thử lại.',
              'Too many requests. Please wait before trying again.',
            ),
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : text('Không thực hiện được yêu cầu.', 'Unable to complete the request.'),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function allPages(service: 'catalog' | 'identity', path: string) {
    const items: Resource[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await travel.read<Page>(
        service,
        `${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      items.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    return { items };
  }

  async function loadAccount() {
    const loadingOwner = currentOwner.current;
    const [me, prefs, cats, active, choices] = await Promise.all([
      travel.read<Resource>('identity', '/me'),
      travel.read<Resource>('identity', '/me/preferences'),
      allPages('catalog', '/categories'),
      allPages('identity', '/me/sessions'),
      allPages('identity', '/preference-options'),
    ]);
    if (!loadingOwner || currentOwner.current !== loadingOwner) return;
    setProfile(me);
    syncPreferencesState(prefs);
    setCategories(cats.items);
    setSessions(active.items);
    setOptions(choices.items);
  }

  useEffect(() => {
    if (isAuthenticated && !isLoading) {
      void run(loadAccount);
    } else if (!isAuthenticated) {
      setProfile(null);
      setPreferences(null);
      setSessions([]);
      setDeletion(null);
    }
  }, [isAuthenticated, isLoading, owner, travel]);

  function submit(e: FormEvent<HTMLFormElement>, action: (data: FormData) => Promise<void>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    if (busy || isLoading) return;
    setFieldErrors({});
    void run(async () => {
      await action(data);
      form.reset();
    });
  }

  function focusField(id: string) {
    window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el instanceof HTMLElement) el.focus();
    }, 0);
  }

  function toggleInList(list: string[], id: string, checked: boolean): string[] {
    if (checked) return list.includes(id) ? list : [...list, id];
    return list.filter(x => x !== id);
  }

  const fieldValue = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

  const guestTitles: Record<GuestMode, string> = {
    login: text('Đăng nhập tài khoản', 'Sign in to your account'),
    register: text('Đăng ký tài khoản', 'Create an account'),
    'verify-email': text('Xác minh email', 'Verify your email'),
    'resend-verification': text('Gửi lại mã xác minh', 'Resend verification code'),
    'forgot-password': text('Quên mật khẩu', 'Forgot password'),
    'reset-password': text('Đặt lại mật khẩu', 'Reset password'),
  };

  const cooldownSeconds = authPolicy?.data?.resend_cooldown_seconds ?? 60;
  const guestDescriptions: Record<GuestMode, string> = {
    login: text(
      'Nhập thông tin bên dưới để tiếp tục hành trình và quản lý chuyến đi của bạn.',
      'Enter your details to continue your journey and manage your trips.',
    ),
    register: authPolicy
      ? authPolicy.data.email_verification_required
        ? text(
          'Tạo tài khoản mới. Sau khi đăng ký, hệ thống sẽ gửi mã xác minh về email của bạn.',
          'Create an account. After signing up, a verification code will be sent to your email.',
        )
        : text(
          'Tạo tài khoản nhanh chóng và đăng nhập ngay sau khi đăng ký.',
          'Create an account and sign in right after registering.',
        )
      : text(
        'Tạo tài khoản nhanh chóng để lên kế hoạch và lưu giữ kỷ niệm chuyến đi.',
        'Create an account to plan trips and keep your travel memories.',
      ),
    'verify-email': text(
      'Nhập mã xác nhận được gửi trong hòm thư điện tử của bạn.',
      'Enter the verification code sent to your inbox.',
    ),
    'resend-verification': text(
      `Nhập email đã đăng ký. Nếu tài khoản đang chờ xác minh, hệ thống sẽ gửi mã mới; mỗi lần gửi cách nhau ít nhất ${cooldownSeconds} giây.`,
      `Enter your registered email. Pending accounts can receive a new code, with at least ${cooldownSeconds} seconds between requests.`,
    ),
    'forgot-password': text(
      'Nhập email đã đăng ký để nhận mã khôi phục mật khẩu tài khoản.',
      'Enter your account email to receive a password reset code.',
    ),
    'reset-password': text(
      'Nhập mã từ email và thiết lập mật khẩu mới cho tài khoản.',
      'Enter the email code and choose a new password.',
    ),
  };

  const switchMode = (nextMode: GuestMode) => {
    setMode(nextMode);
    setError('');
    setNotice('');
    setFieldErrors({});
  };

  return (
    <div className="account-panel-container w-full">
      {!isAuthenticated ? (
        <div className="grid min-h-screen w-full grid-cols-1 lg:grid-cols-[minmax(360px,42%)_1fr]">
          {/* Left Sticky Editorial Photo Column (Desktop) */}
          <section
            aria-label={text('Giới thiệu SmartTravel', 'About SmartTravel')}
            className="auth-hero-side relative hidden overflow-hidden bg-[var(--brand-navy)] text-[var(--color-text-inverse)] lg:sticky lg:top-[80px] lg:flex lg:h-[calc(100vh-80px)] lg:flex-col lg:justify-between lg:p-10"
          >
            <img
              src="/images/editorial/ha-long.webp"
              alt={text('Vịnh Hạ Long, Việt Nam', 'Ha Long Bay, Vietnam')}
              loading="eager"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[var(--color-ink)]/55"
            />

            <div className="relative z-10 flex flex-col gap-4">
              <Badge variant="neutral" className="w-fit bg-[var(--color-surface)]/90 text-[var(--brand-navy)]">
                <Icon name="compass" size={14} />
                <span>{text('Khám phá Việt Nam', 'Discover Vietnam')}</span>
              </Badge>
              <div className="auth-hero-title text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-[var(--color-text-inverse)]">
                {text('Bắt đầu hành trình cùng SmartTravel!', 'Start your journey with SmartTravel!')}
              </div>
              <p className="m-0 max-w-[42ch] text-[15px] leading-[24px] text-[var(--color-text-inverse)]/90">
                {text(
                  'Khám phá hàng ngàn điểm đến độc đáo, tạo lịch trình cá nhân hóa thông minh và kết nối cùng cộng đồng du lịch xê dịch.',
                  'Explore thousands of unique places, build a smart personalized itinerary, and connect with a community of travelers.',
                )}
              </p>
            </div>

            <div className="relative z-10 flex items-center gap-3 rounded-[16px] border border-[var(--color-text-inverse)]/20 bg-[var(--brand-navy)]/85 px-4 py-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface)]/15 text-[var(--color-text-inverse)]">
                <Icon name="user" size={18} />
              </span>
              <div className="min-w-0">
                <p className="m-0 text-[14px] leading-[20px] font-semibold text-[var(--color-text-inverse)]">
                  {text('Minh Tuấn từ Hà Nội', 'Minh Tuan from Hanoi')}
                </p>
                <p className="m-0 text-[12px] leading-[18px] text-[var(--color-text-inverse)]/85">
                  {text('Vừa lên lịch trình Đà Nẵng 3N2Đ ✓', 'Just planned a 3-day Da Nang trip ✓')}
                </p>
              </div>
            </div>
          </section>

          {/* Right Form Column */}
          <section
            aria-label={guestTitles[mode]}
            className="flex flex-col justify-between bg-[var(--color-background)] px-4 pt-8 pb-10 sm:px-8 lg:px-14 lg:pt-12"
          >
            <div className="mx-auto flex w-full max-w-[520px] flex-col gap-5">
              {/* Mode Pill Tabs */}
              <div
                className="auth-mode-pill-tabs inline-flex w-fit rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-1"
                role="group"
                aria-label={text('Chọn chế độ', 'Choose mode')}
              >
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  aria-pressed={mode === 'login'}
                  disabled={busy || isLoading}
                  className={cn(
                    'rounded-full px-5',
                    mode === 'login' &&
                      'bg-[var(--selection-bg)] text-[var(--selection-fg)] hover:bg-[var(--selection-bg)]',
                  )}
                  onClick={() => switchMode('login')}
                >
                  {text('Đăng nhập', 'Sign in')}
                </Button>
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  aria-pressed={mode === 'register'}
                  disabled={busy || isLoading}
                  className={cn(
                    'rounded-full px-5',
                    mode === 'register' &&
                      'bg-[var(--selection-bg)] text-[var(--selection-fg)] hover:bg-[var(--selection-bg)]',
                  )}
                  onClick={() => switchMode('register')}
                >
                  {text('Đăng ký', 'Sign up')}
                </Button>
              </div>

              <div className="flex flex-col gap-1.5">
                <h2 className="m-0 text-[26px] leading-[34px] font-bold tracking-[-0.02em] text-[var(--color-heading)]">
                  {guestTitles[mode]}
                </h2>
                <p className="m-0 text-[15px] leading-[22px] text-[var(--color-text-secondary)]">
                  {guestDescriptions[mode]}
                </p>
              </div>

              {email && ['verify-email', 'reset-password'].includes(mode) && (
                <p className="m-0 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-[14px] text-[var(--color-text-primary)]">
                  {text('Email nhận mã: ', 'Code recipient: ')}
                  <strong>{email.trim()}</strong>
                </p>
              )}

              {notice && (
                <p
                  role="status"
                  className="auth-flow-notice m-0 rounded-[12px] border border-[var(--color-border)] bg-[var(--status-info-bg)] px-4 py-3 text-[14px] leading-[20px] text-[var(--status-info-fg)]"
                >
                  {notice}
                </p>
              )}

              {pendingPolicyOutcome === 'UNKNOWN' && (
                <div
                  role="region"
                  aria-label={text('Hướng dẫn sau đăng ký', 'Post-registration options')}
                  data-testid="auth-policy-unknown-panel"
                  className="auth-flow-notice flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--status-warning-bg)] p-4 text-[14px] leading-[20px] text-[var(--status-warning-fg)]"
                >
                  <p className="m-0">
                    {text(
                      'Đã tiếp nhận đăng ký, nhưng chưa xác định được máy chủ có yêu cầu xác minh email hay không. Bạn có thể kiểm tra hộp thư, tải lại chính sách hoặc thử đăng nhập.',
                      'Registration was accepted, but the server verification policy could not be determined. You can check your inbox, reload the policy, or try signing in.',
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPendingPolicyOutcome(null);
                        switchMode('verify-email');
                      }}
                    >
                      {text('Nhập mã xác minh email', 'Enter verification code')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void fetchAuthPolicy(true).then(refreshed => {
                          if (!refreshed) return;
                          if (refreshed.data.email_verification_required) {
                            setPendingPolicyOutcome(null);
                            setNotice(
                              text(
                                'Máy chủ yêu cầu xác minh email. Vui lòng kiểm tra hộp thư và nhập mã xác minh.',
                                'Email verification is required. Please check your inbox and enter the code.',
                              ),
                            );
                            setMode('verify-email');
                          } else {
                            setPendingPolicyOutcome(null);
                            setNotice(
                              text(
                                'Máy chủ không yêu cầu xác minh email. Bạn có thể nhập mật khẩu để đăng nhập.',
                                'Email verification is not required. Enter your password to sign in.',
                              ),
                            );
                            setMode('login');
                          }
                        });
                      }}
                    >
                      {text('Thử tải lại chính sách', 'Retry loading policy')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPendingPolicyOutcome(null);
                        switchMode('login');
                      }}
                    >
                      {text('Thử đăng nhập', 'Try signing in')}
                    </Button>
                  </div>
                </div>
              )}

              {localMailbox &&
                ['verify-email', 'resend-verification', 'forgot-password', 'reset-password'].includes(mode) && (
                  <p className="m-0 text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                    {text('Môi trường local nhận thư tại Mailpit. ', 'Local emails are captured in Mailpit. ')}
                    <a
                      href={localMailbox}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[var(--color-link)] underline underline-offset-2"
                    >
                      {text('Mở hộp thư local', 'Open local inbox')}
                    </a>
                  </p>
                )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-[14px] leading-[20px] text-[var(--status-error-fg)]"
                >
                  <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form
                key={`${mode}-${mode === 'register' ? registerAccountType : 'default'}`}
                className="auth-form-body flex flex-col gap-4"
                onSubmit={e =>
                  submit(e, async data => {
                    if (mode === 'login') {
                      await login(fieldValue(data, 'email'), String(data.get('password')));
                      showToast(text('Đăng nhập thành công!', 'Signed in successfully!'), 'success');
                      return;
                    }
                    if (mode === 'register') {
                      if (data.get('password') !== data.get('confirm_password')) {
                        const msg = text('Mật khẩu xác nhận chưa khớp.', 'Passwords do not match.');
                        setFieldErrors({ confirm_password: msg });
                        focusField('confirm-password');
                        throw new Error(msg);
                      }
                      if (registerAccountType === 'BUSINESS') {
                        const cleanTax = normalizeTaxCode(fieldValue(data, 'tax_code'));
                        if (!isValidTaxCode(cleanTax)) {
                          const msg = text(
                            'Mã số thuế doanh nghiệp phải gồm đúng 10 hoặc 13 chữ số.',
                            'Business tax code must contain exactly 10 or 13 digits.',
                          );
                          setFieldErrors({ tax_code: msg });
                          focusField('biz-tax-code');
                          throw new Error(msg);
                        }
                        const phone = fieldValue(data, 'phone');
                        if (!isValidContactPhone(phone)) {
                          const msg = text(
                            'Số điện thoại liên hệ không hợp lệ.',
                            'Invalid contact phone number.',
                          );
                          setFieldErrors({ phone: msg });
                          focusField('register-phone');
                          throw new Error(msg);
                        }
                        const fileErr = validateLicenseFile(businessLicenseFile);
                        if (fileErr) {
                          setFieldErrors({ business_license: fileErr });
                          focusField('biz-license-file');
                          throw new Error(fileErr);
                        }
                        const uploadFd = new FormData();
                        const readyLicenseFile = await normalizeImageForUpload(businessLicenseFile!);
                        uploadFd.append('file', readyLicenseFile);
                        const uploadedDoc = await apiClient.request<{ document_url: string }>(
                          'identity',
                          '/api/v1/auth/kyc-documents',
                          {
                            method: 'POST',
                            multipart: uploadFd,
                            authenticated: false,
                            idempotencyKey: crypto.randomUUID(),
                          },
                        );
                        const companyName = fieldValue(data, 'company_name');
                        const bizBody = {
                          account_type: 'BUSINESS',
                          role: 'BUSINESS',
                          email: fieldValue(data, 'email'),
                          password: String(data.get('password')),
                          phone_number: phone,
                          display_name: companyName,
                          company_name: companyName,
                          tax_code: cleanTax,
                          headquarters_address: fieldValue(data, 'headquarters_address'),
                          business_license_url: uploadedDoc.document_url,
                          bank_name: fieldValue(data, 'bank_name'),
                          bank_branch: fieldValue(data, 'bank_branch'),
                          bank_account_number: fieldValue(data, 'bank_account_number'),
                          bank_account_holder: fieldValue(data, 'bank_account_holder'),
                        };
                        const regRes = await apiClient.requestWithMeta('identity', '/api/v1/auth/register', {
                          method: 'POST',
                          body: bizBody,
                          authenticated: false,
                          idempotencyKey: crypto.randomUUID(),
                        });
                        setEmail(fieldValue(data, 'email'));
                        setBusinessLicenseFile(null);
                        setTaxCodeInput('');
                        setShowPassword(false);
                        const verifyState = resolveEmailVerificationState(
                          regRes.headers,
                          authPolicy,
                          Date.now(),
                          AUTH_POLICY_TTL_MS,
                        );
                        if (verifyState === 'REQUIRED') {
                          setPendingPolicyOutcome(null);
                          setNotice(
                            text(
                              'Đăng ký tài khoản Doanh nghiệp thành công! Mã xác minh đã được gửi tới email của bạn (kiểm tra hộp thư đến hoặc thư rác) — nhập mã bên dưới để kích hoạt tài khoản. Hồ sơ pháp lý (KYB/KYC) sẽ chờ Admin phê duyệt.',
                              'Business registration submitted! A verification code has been sent to your email (check inbox or spam) — enter it below to activate your account. Your KYB/KYC profile is pending Admin approval.',
                            ),
                          );
                          showToast(
                            text(
                              'Đã gửi mã xác minh email và hồ sơ doanh nghiệp!',
                              'Verification email sent and business KYB/KYC submitted!',
                            ),
                            'success',
                          );
                          setMode('verify-email');
                        } else if (verifyState === 'NOT_REQUIRED') {
                          setPendingPolicyOutcome(null);
                          setNotice(
                            text(
                              'Đăng ký tài khoản Doanh nghiệp thành công! Hồ sơ pháp lý (KYB/KYC) của bạn đang chờ Admin hệ thống phê duyệt. Hãy đăng nhập để theo dõi trạng thái hồ sơ.',
                              'Business registration submitted! Your KYB/KYC profile is pending Admin approval. Sign in to track your verification status.',
                            ),
                          );
                          showToast(
                            text(
                              'Đã gửi hồ sơ đăng ký doanh nghiệp chờ Admin phê duyệt!',
                              'Business KYB/KYC registration submitted for review!',
                            ),
                            'success',
                          );
                          setMode('login');
                        } else {
                          setNotice('');
                          setPendingPolicyOutcome('UNKNOWN');
                        }
                        return;
                      }
                    }

                    const body =
                      mode === 'register'
                        ? {
                          email: fieldValue(data, 'email'),
                          password: String(data.get('password')),
                          display_name: fieldValue(data, 'display_name'),
                          account_type: 'USER',
                          role: 'USER',
                        }
                        : mode === 'verify-email'
                          ? { token: fieldValue(data, 'token') }
                          : ['forgot-password', 'resend-verification'].includes(mode)
                            ? { email: fieldValue(data, 'email') }
                            : { token: fieldValue(data, 'token'), password: String(data.get('password')) };

                    const authRes = await apiClient.requestWithMeta('identity', `/api/v1/auth/${mode}`, {
                      method: 'POST',
                      body,
                      authenticated: false,
                      idempotencyKey: crypto.randomUUID(),
                    });

                    if (mode === 'register') {
                      setEmail(fieldValue(data, 'email'));
                      setShowPassword(false);
                      const verifyState = resolveEmailVerificationState(
                        authRes.headers,
                        authPolicy,
                        Date.now(),
                        AUTH_POLICY_TTL_MS,
                      );
                      if (verifyState === 'REQUIRED') {
                        setPendingPolicyOutcome(null);
                        setNotice(
                          text(
                            'Đăng ký thành công. Mã xác minh đã được gửi tới email của bạn (kiểm tra hộp thư đến hoặc thư rác) — nhập mã bên dưới để kích hoạt tài khoản.',
                            'Registration successful. A verification code has been sent to your email (check inbox or spam) — enter the code below to activate your account.',
                          ),
                        );
                        setMode('verify-email');
                      } else if (verifyState === 'NOT_REQUIRED') {
                        setPendingPolicyOutcome(null);
                        setNotice(
                          text(
                            'Đăng ký thành công. Nhập mật khẩu để đăng nhập.',
                            'Registration successful. Enter your password to sign in.',
                          ),
                        );
                        setMode('login');
                      } else {
                        setNotice('');
                        setPendingPolicyOutcome('UNKNOWN');
                      }
                    } else if (mode === 'resend-verification') {
                      setNotice(
                        text(
                          'Đã nhận yêu cầu. Nếu email đủ điều kiện, mã xác minh sẽ được gửi. Chưa nhận được thư? Kiểm tra thư rác hoặc yêu cầu gửi lại mã.',
                          'Request accepted. Eligible accounts will receive a verification code. Check spam or request another code if needed.',
                        ),
                      );
                      setMode('verify-email');
                    } else if (mode === 'forgot-password') {
                      setNotice(
                        text(
                          'Đã nhận yêu cầu. Nếu tài khoản đủ điều kiện, mã đặt lại mật khẩu sẽ được gửi qua email.',
                          'Request accepted. Eligible accounts will receive a password reset code.',
                        ),
                      );
                      setMode('reset-password');
                    } else {
                      setNotice(
                        mode === 'verify-email'
                          ? text('Email đã được xác minh. Bạn có thể đăng nhập.', 'Email verified. You can now sign in.')
                          : text(
                            'Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.',
                            'Password reset. Sign in with your new password.',
                          ),
                      );
                      setMode('login');
                    }
                  })
                }
              >
                {mode === 'register' && (
                  <RadioGroup
                    value={registerAccountType}
                    onValueChange={val => {
                      setRegisterAccountType(val as AccountType);
                      setError('');
                      setFieldErrors({});
                    }}
                    aria-label={text('Chọn loại tài khoản đăng ký', 'Select account type')}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                  >
                    {([
                      {
                        value: 'USER' as const,
                        icon: 'user',
                        title: text('Cá nhân (USER)', 'Personal (USER)'),
                        desc: text('Du khách khám phá & sử dụng ngay', 'Traveler · Instant access'),
                      },
                      {
                        value: 'BUSINESS' as const,
                        icon: 'building',
                        title: text('Doanh nghiệp (BUSINESS)', 'Business (BUSINESS)'),
                        desc: text('Đăng ký pháp nhân KYB/KYC', 'Verified KYB/KYC partner'),
                      },
                    ]).map(item => {
                      const active = registerAccountType === item.value;
                      return (
                        <label
                          key={item.value}
                          className={cn(
                            'flex min-h-11 cursor-pointer items-start gap-3 rounded-[12px] border p-3.5 transition-colors',
                            active
                              ? 'border-[var(--selection-border)] bg-[var(--selection-bg)] text-[var(--selection-fg)]'
                              : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]',
                          )}
                        >
                          <RadioGroupItem
                            value={item.value}
                            disabled={busy || isLoading}
                            className="mt-0.5"
                          />
                          <span className="flex min-w-0 flex-col gap-0.5">
                            <span className="flex items-center gap-1.5 text-[14px] leading-[20px] font-bold">
                              <Icon name={item.icon} size={16} />
                              <span>{item.title}</span>
                            </span>
                            <span className="text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
                              {item.desc}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </RadioGroup>
                )}

                {mode === 'register' && registerAccountType === 'USER' && (
                  <FormField id="register-name" label={text('Tên hiển thị', 'Display name')} required>
                    <Input
                      id="register-name"
                      name="display_name"
                      required
                      maxLength={120}
                      placeholder={text('Nguyễn Văn A', 'Alex Nguyen')}
                    />
                  </FormField>
                )}

                {['login', 'register', 'forgot-password', 'resend-verification'].includes(mode) && (
                  <FormField id="login-email" label="Email" required>
                    <Input
                      id="login-email"
                      name="email"
                      value={email}
                      onChange={event => setEmail(event.target.value)}
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={254}
                      placeholder="vidu@smarttravel.vn"
                    />
                  </FormField>
                )}

                {mode === 'register' && registerAccountType === 'BUSINESS' && (
                  <FormField
                    id="register-phone"
                    label={text('Số điện thoại liên hệ', 'Contact phone')}
                    required
                    error={fieldErrors.phone}
                  >
                    <Input
                      id="register-phone"
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      required
                      maxLength={20}
                      aria-invalid={Boolean(fieldErrors.phone)}
                      placeholder="0901 234 567"
                    />
                  </FormField>
                )}

                {['verify-email', 'reset-password'].includes(mode) && (
                  <FormField
                    id="auth-token"
                    label={text('Mã xác nhận trong email', 'Email verification code')}
                    required
                  >
                    <Input
                      id="auth-token"
                      name="token"
                      autoComplete="one-time-code"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      maxLength={1024}
                      placeholder={text('Nhập mã xác nhận...', 'Enter the verification code...')}
                    />
                  </FormField>
                )}

                {['login', 'register', 'reset-password'].includes(mode) && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="login-password"
                        className="text-[14px] leading-[20px] font-semibold text-[var(--color-text-primary)]"
                      >
                        {text('Mật khẩu', 'Password')}
                      </label>
                      {mode === 'login' && (
                        <Button
                          type="button"
                          variant="subtle"
                          size="sm"
                          className="h-auto min-h-0 px-1 py-0.5 text-[13px] text-[var(--color-link)]"
                          onClick={() => switchMode('forgot-password')}
                        >
                          {text('Quên mật khẩu?', 'Forgot password?')}
                        </Button>
                      )}
                    </div>
                    <div className="relative">
                      <Input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        required
                        minLength={12}
                        maxLength={128}
                        placeholder={text('Ít nhất 12 ký tự', 'At least 12 characters')}
                        className="pr-12"
                      />
                      <Button
                        type="button"
                        variant="subtle"
                        size="icon"
                        onClick={() => setShowPassword(prev => !prev)}
                        aria-label={showPassword ? text('Ẩn mật khẩu', 'Hide password') : text('Hiện mật khẩu', 'Show password')}
                        className="absolute right-1 top-1/2 h-9 w-9 min-h-0 min-w-0 -translate-y-1/2 rounded-full"
                      >
                        <Icon name={showPassword ? 'eyeSlash' : 'eye'} size={18} />
                      </Button>
                    </div>
                  </div>
                )}

                {mode === 'register' && (
                  <FormField
                    id="confirm-password"
                    label={text('Xác nhận mật khẩu', 'Confirm password')}
                    required
                    error={fieldErrors.confirm_password}
                  >
                    <Input
                      id="confirm-password"
                      name="confirm_password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                      aria-invalid={Boolean(fieldErrors.confirm_password)}
                    />
                  </FormField>
                )}

                {mode === 'register' && registerAccountType === 'BUSINESS' && (
                  <fieldset className="flex flex-col gap-4 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5">
                    <legend className="flex items-center gap-2 px-1 text-[14px] leading-[20px] font-bold text-[var(--color-heading)]">
                      <Icon name="shield" size={16} className="text-[var(--color-link)]" />
                      <span>{text('Thông tin Pháp nhân Doanh nghiệp (KYB/KYC)', 'Business Legal & KYB/KYC Information')}</span>
                    </legend>
                    <p className="m-0 text-[13px] leading-[19px] text-[var(--color-text-secondary)]">
                      {text(
                        'Hồ sơ pháp lý sẽ được Admin hệ thống xét duyệt. Sau khi duyệt KYC (APPROVED), doanh nghiệp được đăng tải cơ sở kinh doanh xuất bản trực tiếp.',
                        'Your legal profile will be verified by an Administrator. Once KYC is APPROVED, your business can publish branches directly.',
                      )}
                    </p>

                    <FormField id="biz-company-name" label={text('Tên doanh nghiệp', 'Company name')} required>
                      <Input
                        id="biz-company-name"
                        name="company_name"
                        required
                        maxLength={240}
                        placeholder={text('Công ty TNHH Du lịch & Lữ hành Việt Nam', 'Vietnam Travel Co., Ltd.')}
                      />
                    </FormField>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="biz-tax-code"
                          className="text-[14px] leading-[20px] font-semibold text-[var(--color-text-primary)]"
                        >
                          {text('Mã số thuế (10 hoặc 13 số) *', 'Tax code (10 or 13 digits) *')}
                        </label>
                        <Input
                          id="biz-tax-code"
                          name="tax_code"
                          required
                          inputMode="numeric"
                          maxLength={16}
                          value={taxCodeInput}
                          aria-invalid={
                            (taxCodeInput.trim() !== '' && !isValidTaxCode(taxCodeInput)) ||
                            Boolean(fieldErrors.tax_code)
                          }
                          onChange={ev => {
                            setTaxCodeInput(ev.target.value);
                            if (fieldErrors.tax_code) setFieldErrors(prev => ({ ...prev, tax_code: '' }));
                          }}
                          placeholder="0312345678"
                        />
                        {taxCodeInput.trim() !== '' && !isValidTaxCode(taxCodeInput) && (
                          <span className="auth-field-hint is-invalid text-[12px] leading-[18px] text-[var(--status-error-fg)]">
                            {text('MST phải gồm đúng 10 hoặc 13 chữ số.', 'Tax code must be 10 or 13 digits.')}
                          </span>
                        )}
                      </div>

                      <FormField id="biz-hq-address" label={text('Địa chỉ trụ sở chính', 'Headquarters address')} required>
                        <Input
                          id="biz-hq-address"
                          name="headquarters_address"
                          required
                          maxLength={500}
                          placeholder={text('Số 12 Lê Lợi, Quận 1, TP. Hồ Chí Minh', '12 Le Loi, District 1, HCMC')}
                        />
                      </FormField>
                    </div>

                    <FormField
                      id="biz-license-file"
                      label={text(
                        'Giấy chứng nhận đăng ký doanh nghiệp (PDF/JPG/PNG, tối đa 10MB)',
                        'Business registration certificate (PDF/JPG/PNG, max 10MB)',
                      )}
                      required
                      error={fieldErrors.business_license}
                    >
                      <FileUpload
                        id="biz-license-file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        files={businessLicenseFile ? [businessLicenseFile] : []}
                        buttonLabel={text('Chọn tệp', 'Choose file')}
                        changeLabel={text('Đổi tệp', 'Change')}
                        removeLabel={text('Xóa tệp', 'Remove')}
                        emptyLabel={text(
                          'Chọn tệp PDF, JPG hoặc PNG (tối đa 10MB)',
                          'Choose PDF, JPG, or PNG file (max 10MB)',
                        )}
                        onFilesChange={pickedList => {
                          const picked = pickedList[0] ?? null;
                          if (!picked) {
                            setBusinessLicenseFile(null);
                            return;
                          }
                          const validationMsg = validateLicenseFile(picked);
                          if (validationMsg) {
                            setError(validationMsg);
                            setFieldErrors(prev => ({ ...prev, business_license: validationMsg }));
                            setBusinessLicenseFile(null);
                            return;
                          }
                          setError('');
                          setFieldErrors(prev => ({ ...prev, business_license: '' }));
                          setBusinessLicenseFile(picked);
                        }}
                        onClear={() => setBusinessLicenseFile(null)}
                      />
                    </FormField>

                    <div className="border-t border-[var(--color-border)] pt-3 text-[13px] font-bold text-[var(--color-heading)]">
                      {text('Tài khoản ngân hàng doanh nghiệp', 'Corporate bank account')}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <FormField id="biz-bank-name" label={text('Tên ngân hàng', 'Bank name')} required>
                        <Input id="biz-bank-name" name="bank_name" required maxLength={160} placeholder="Vietcombank" />
                      </FormField>
                      <FormField id="biz-bank-branch" label={text('Chi nhánh ngân hàng', 'Bank branch')} required>
                        <Input
                          id="biz-bank-branch"
                          name="bank_branch"
                          required
                          maxLength={160}
                          placeholder={text('CN Sở Giao Dịch TP.HCM', 'HCMC Main Branch')}
                        />
                      </FormField>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <FormField id="biz-bank-number" label={text('Số tài khoản', 'Account number')} required>
                        <Input
                          id="biz-bank-number"
                          name="bank_account_number"
                          required
                          maxLength={64}
                          placeholder="0071001234567"
                        />
                      </FormField>
                      <FormField id="biz-bank-holder" label={text('Tên chủ tài khoản', 'Account holder')} required>
                        <Input
                          id="biz-bank-holder"
                          name="bank_account_holder"
                          required
                          maxLength={160}
                          placeholder="CONG TY TNHH DU LICH VIET NAM"
                        />
                      </FormField>
                    </div>
                  </fieldset>
                )}

                <Button type="submit" variant="primary" size="lg" loading={busy} disabled={busy || isLoading} className="w-full">
                  {busy
                    ? text('Đang xử lý…', 'Processing…')
                    : mode === 'login'
                      ? text('Đăng nhập', 'Sign in')
                      : mode === 'register'
                        ? registerAccountType === 'BUSINESS'
                          ? text('Gửi hồ sơ đăng ký Doanh nghiệp', 'Submit Business Registration')
                          : text('Đăng ký', 'Sign up')
                        : guestTitles[mode]}
                </Button>
              </form>

              {['login', 'register'].includes(mode) && (
                <div className="flex flex-col gap-3 pt-1">
                  <div className="flex items-center gap-3 text-[13px] text-[var(--color-text-secondary)]">
                    <span className="h-px flex-1 bg-[var(--color-border)]" aria-hidden="true" />
                    <span>{text('Hoặc tiếp tục với tài khoản khác', 'Or continue with another account')}</span>
                    <span className="h-px flex-1 bg-[var(--color-border)]" aria-hidden="true" />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {googleClientId && (
                      <div
                        ref={inlineGoogleRef}
                        className={cn(
                          'flex items-center justify-center',
                          !inlineGoogleReady && 'hidden',
                          (busy || isLoading) && 'pointer-events-none opacity-60',
                        )}
                      />
                    )}
                    {(!googleClientId || !inlineGoogleReady) && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || isLoading}
                        onClick={handleOpenGoogleDialog}
                        className="w-full"
                      >
                        <GoogleLogo size={16} />
                        <span>Google</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || isLoading}
                      onClick={() => void handleFacebookLogin()}
                      className="w-full"
                    >
                      <FacebookLogo size={16} />
                      <span>Facebook</span>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <Button
                      type="button"
                      variant="subtle"
                      size="sm"
                      disabled={busy || isLoading}
                      onClick={handleOpenGoogleDialog}
                      className="h-auto min-h-0 px-0 py-1 text-[var(--color-link)]"
                    >
                      {text(
                        'Mở hộp thoại đăng nhập bằng tài khoản Google khác',
                        'Open Google sign-in dialog for another account',
                      )}
                    </Button>
                    {localhostUrl && (
                      <a href={localhostUrl} className="font-medium text-[var(--color-link)] underline underline-offset-2">
                        {text('Dùng localhost:5173 cho Google OAuth', 'Switch to localhost:5173 for Google OAuth')}
                      </a>
                    )}
                  </div>

                  <GoogleSignInDialog
                    open={googleDialogOpen}
                    busy={busy || isLoading}
                    error={error}
                    clientIdOverride={googleClientId}
                    onClose={() => setGoogleDialogOpen(false)}
                    onCredential={idToken => {
                      void completeSocialLogin('google', idToken);
                    }}
                  />
                </div>
              )}

              <nav
                aria-label={text('Xác thực tài khoản', 'Account access')}
                className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-4"
              >
                {(Object.keys(guestTitles) as GuestMode[])
                  .filter(v => v !== mode)
                  .map(v => (
                    <Button
                      key={v}
                      type="button"
                      variant="subtle"
                      size="sm"
                      disabled={busy || isLoading}
                      onClick={() => switchMode(v)}
                    >
                      {guestTitles[v]}
                    </Button>
                  ))}
              </nav>
            </div>

            <div className="mx-auto mt-10 flex w-full max-w-[520px] flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4 text-[12px] text-[var(--color-text-secondary)]">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  className="h-auto min-h-0 px-1 py-0.5 text-[12px]"
                  onClick={() =>
                    showToast(
                      text(
                        'Chính sách bảo mật: Toàn bộ thông tin được bảo vệ theo chuẩn GDPR.',
                        'Privacy policy: Your information is protected under GDPR standards.',
                      ),
                      'info',
                    )
                  }
                >
                  {text('Chính sách bảo mật', 'Privacy policy')}
                </Button>
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  className="h-auto min-h-0 px-1 py-0.5 text-[12px]"
                  onClick={() =>
                    showToast(
                      text(
                        'Điều khoản dịch vụ: Sử dụng SmartTravel VN cho mục đích cá nhân.',
                        'Terms of service: Use SmartTravel VN for personal purposes.',
                      ),
                      'info',
                    )
                  }
                >
                  {text('Điều khoản dịch vụ', 'Terms of service')}
                </Button>
              </div>
              <span>© 2026 SmartTravel VN. All rights reserved.</span>
            </div>
          </section>
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-6 px-4 pt-8 pb-16 md:px-6 md:pt-10 lg:px-8">
          <PageHeader
            title={text('Tài khoản', 'Account Settings')}
            description={text(
              'Cập nhật hồ sơ cá nhân, bảo mật truy cập, sở thích du lịch và quyền riêng tư của bạn.',
              'Update your profile, security access, travel preferences, and privacy settings.',
            )}
            action={
              <Button
                type="button"
                variant="outline"
                icon="signOut"
                disabled={busy || isLoading}
                onClick={() =>
                  void run(async () => {
                    await logout();
                    showToast(text('Đã đăng xuất.', 'Signed out.'), 'info');
                  })
                }
              >
                {text('Đăng xuất', 'Sign out')}
              </Button>
            }
          />

          {!bannerDismissed && (
            <div
              role="region"
              aria-label={text('Hoàn thiện hồ sơ', 'Complete your profile')}
              className="flex flex-col gap-4 rounded-[16px] border border-[var(--color-border)] bg-[var(--status-info-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface)] text-[var(--status-info-fg)]"
                >
                  <Icon name="user" size={18} />
                </span>
                <div>
                  <p className="m-0 text-[15px] leading-[22px] font-bold text-[var(--color-heading)]">
                    {text('Hoàn thiện hồ sơ cá nhân.', 'Complete your profile.')}
                  </p>
                  <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                    {text(
                      'Cập nhật tên hiển thị, sở thích du lịch và kiểm tra các phiên đăng nhập đang hoạt động.',
                      'Keep your display name, travel preferences, and active sessions up to date.',
                    )}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button type="button" variant="subtle" size="sm" onClick={() => setBannerDismissed(true)}>
                  {text('Ẩn', 'Dismiss')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (activeTab === 'profile') {
                      displayNameInputRef.current?.focus();
                    } else {
                      setActiveTab('profile');
                      window.setTimeout(() => displayNameInputRef.current?.focus(), 40);
                    }
                  }}
                >
                  {text('Cập nhật', 'Update')}
                </Button>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-[14px] leading-[20px] text-[var(--status-error-fg)]"
            >
              <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Tabs value={activeTab} onValueChange={v => setActiveTab(v as 'profile' | 'security' | 'preferences')}>
            <TabsList aria-label={text('Danh mục cài đặt tài khoản', 'Account settings navigation')}>
              <TabsTrigger value="profile">
                <Icon name="user" size={16} />
                <span>{text('Hồ sơ cá nhân', 'My Profile')}</span>
              </TabsTrigger>
              <TabsTrigger value="security">
                <Icon name="shield" size={16} />
                <span>{text('Bảo mật tài khoản', 'Security')}</span>
              </TabsTrigger>
              <TabsTrigger value="preferences">
                <Icon name="sparkle" size={16} />
                <span>{text('Sở thích & Quyền riêng tư', 'Preferences & Privacy')}</span>
              </TabsTrigger>
            </TabsList>

            {/* Profile Tab */}
            <TabsContent value="profile">
              <Card kind="panel">
                <CardHeader>
                  <CardTitle>
                    {String(profile?.display_name ?? user?.display_name ?? text('Hồ sơ cá nhân', 'My profile'))}
                  </CardTitle>
                  <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                    {text('Thông tin tài khoản hiển thị công khai trên SmartTravel VN', 'Public account details')}
                  </p>
                </CardHeader>
                <CardContent className="flex flex-col divide-y divide-[var(--color-border)]">
                  {/* Avatar & Roles */}
                  <div className="grid grid-cols-1 gap-4 py-5 md:grid-cols-[260px_1fr] md:items-center">
                    <div>
                      <p className="m-0 text-[14px] font-semibold text-[var(--color-heading)]">
                        {text('Ảnh đại diện', 'Photo')}
                      </p>
                      <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                        {text('Hiển thị trong đánh giá và lịch trình.', 'Shown in reviews and itineraries.')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--selection-bg)] text-[22px] font-bold text-[var(--selection-fg)]"
                      >
                        {String(profile?.display_name ?? user?.display_name ?? user?.email ?? 'U')
                          .trim()
                          .charAt(0)
                          .toUpperCase()}
                      </span>
                      <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          {(user?.roles ?? []).map(role => (
                            <Badge key={role}>
                              {role === 'USER'
                                ? text('Du khách', 'Traveler')
                                : role === 'ADMIN'
                                  ? text('Quản trị viên', 'Administrator')
                                  : role === 'BUSINESS'
                                    ? text('Doanh nghiệp', 'Business')
                                    : role}
                            </Badge>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5 text-[13px] text-[var(--color-text-secondary)]">
                          <span>{text('Mã tài khoản:', 'Account ID:')}</span>
                          <ShortId value={profile?.user_id ?? user?.user_id ?? ''} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Display name */}
                  <form
                    key={String(profile?.version)}
                    className="grid grid-cols-1 gap-4 py-5 md:grid-cols-[260px_1fr] md:items-center"
                    onSubmit={e =>
                      submit(e, async data => {
                        const current = await travel.read<Resource>('identity', '/me');
                        setProfile(
                          await travel.mutate(
                            'identity',
                            '/me',
                            { display_name: fieldValue(data, 'display_name') },
                            'PATCH',
                            Number(current.version),
                          ),
                        );
                        await reloadUser();
                        showToast(text('Đã cập nhật hồ sơ.', 'Profile updated.'), 'success');
                      })
                    }
                  >
                    <div>
                      <label htmlFor="display-name" className="text-[14px] font-semibold text-[var(--color-heading)]">
                        {text('Tên hiển thị', 'Full name')}
                      </label>
                      <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                        {text('Sử dụng xuyên suốt không gian SmartTravel.', 'Used across the workspace.')}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        ref={displayNameInputRef}
                        id="display-name"
                        name="display_name"
                        required
                        maxLength={1024}
                        defaultValue={String(profile?.display_name ?? user?.display_name ?? '')}
                        className="flex-1"
                      />
                      <Button type="submit" variant="primary" disabled={busy || !profile} className="shrink-0">
                        {text('Lưu hồ sơ', 'Save profile')}
                      </Button>
                    </div>
                  </form>

                  {/* Email */}
                  <div className="grid grid-cols-1 gap-4 py-5 md:grid-cols-[260px_1fr] md:items-center">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-[var(--color-heading)]">
                          {text('Địa chỉ email', 'Email address')}
                        </span>
                        <Badge variant="success">{text('Đã xác minh', 'Verified')}</Badge>
                      </div>
                      <span className="text-[13px] text-[var(--color-text-secondary)]">
                        {text('Email đăng nhập chính của tài khoản.', 'Primary sign-in email.')}
                      </span>
                    </div>
                    <Input
                      type="email"
                      readOnly
                      aria-label={text('Địa chỉ email', 'Email address')}
                      value={String(profile?.email ?? user?.email ?? '')}
                    />
                  </div>

                  {/* Role / KYC / Timezone */}
                  <div className="grid grid-cols-1 gap-4 py-5 md:grid-cols-[260px_1fr]">
                    <div>
                      <p className="m-0 text-[14px] font-semibold text-[var(--color-heading)]">
                        {text('Chi tiết tài khoản', 'Profile details')}
                      </p>
                      <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                        {text('Vai trò và múi giờ áp dụng cho lịch trình.', 'Account role and timezone for itineraries.')}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                        <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">{text('Vai trò', 'Role')}</p>
                        <p className="m-0 text-[14px] font-semibold text-[var(--color-heading)]">
                          {(user?.roles ?? ['USER'])
                            .map(r =>
                              r === 'USER'
                                ? text('Du khách', 'Traveler')
                                : r === 'ADMIN'
                                  ? text('Quản trị viên', 'Administrator')
                                  : r === 'BUSINESS'
                                    ? text('Doanh nghiệp', 'Business')
                                    : r,
                            )
                            .join(', ')}
                        </p>
                      </div>

                      <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                        <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">{text('Loại tài khoản', 'Account type')}</p>
                        <p className="m-0 text-[14px] font-semibold text-[var(--color-heading)]">
                          {currentAccountType === 'BUSINESS'
                            ? text('Doanh nghiệp', 'Business')
                            : text('Cá nhân', 'Personal')}
                        </p>
                      </div>

                      {isBusiness && (
                        <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 sm:col-span-2">
                          <p className="m-0 mb-1.5 text-[12px] text-[var(--color-text-secondary)]">
                            {text('Trạng thái xác thực KYC', 'KYC Verification')}
                          </p>
                          <div className="flex flex-col gap-1.5">
                            <StatusBadge
                              status={kycStatus}
                              label={
                                kycStatus === 'APPROVED'
                                  ? text('Đã xác thực', 'Verified')
                                  : kycStatus === 'REJECTED'
                                    ? text('Bị từ chối', 'Rejected')
                                    : text('Chờ Admin duyệt', 'Pending review')
                              }
                            />
                            {businessProfile?.tax_code != null && (
                              <span className="text-[13px] text-[var(--color-text-secondary)]">
                                {text('MST:', 'Tax ID:')} {String(businessProfile.tax_code)} · {String(businessProfile.company_name ?? '')}
                              </span>
                            )}
                            {kycStatus === 'REJECTED' && kycRejectionReason && (
                              <span className="text-[13px] font-medium text-[var(--status-error-fg)]">
                                {text('Lý do từ chối: ', 'Reason: ')}
                                {kycRejectionReason}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 sm:col-span-2">
                        <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">{text('Múi giờ', 'Time zone')}</p>
                        <p className="m-0 text-[14px] font-semibold text-[var(--color-heading)]">
                          UTC+7 (Asia/Ho_Chi_Minh)
                        </p>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Security Tab */}
            <TabsContent value="security">
              <div className="flex flex-col gap-6">
                <Card kind="panel">
                  <CardHeader>
                    <CardTitle>{text('Đổi mật khẩu', 'Change password')}</CardTitle>
                    <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                      {text(
                        'Cập nhật mật khẩu tối thiểu 12 ký tự để bảo vệ tài khoản.',
                        'Use at least 12 characters to keep your account secure.',
                      )}
                    </p>
                  </CardHeader>
                  <CardContent>
                    <form
                      className="flex flex-col gap-4 max-w-[520px]"
                      onSubmit={e =>
                        submit(e, async data => {
                          await travel.mutate(
                            'identity',
                            '/me/password',
                            {
                              current_password: String(data.get('current_password')),
                              new_password: String(data.get('new_password')),
                            },
                            'PUT',
                          );
                          showToast(
                            text(
                              'Đã cập nhật mật khẩu. Vui lòng đăng nhập lại nếu phiên đã bị thu hồi.',
                              'Password updated. Please sign in again if your session was revoked.',
                            ),
                            'success',
                          );
                        })
                      }
                    >
                      <FormField
                        id="current-pass"
                        label={text('Mật khẩu hiện tại', 'Current password')}
                        helperText={text('Xác nhận mật khẩu đang dùng.', 'Confirm your existing password.')}
                        required
                      >
                        <Input
                          id="current-pass"
                          name="current_password"
                          type="password"
                          autoComplete="current-password"
                          required
                          minLength={12}
                          maxLength={128}
                        />
                      </FormField>

                      <FormField
                        id="new-pass"
                        label={text('Mật khẩu mới', 'New password')}
                        helperText={text('Tối thiểu 12 ký tự.', 'Minimum 12 characters.')}
                        required
                      >
                        <Input
                          id="new-pass"
                          name="new_password"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={12}
                          maxLength={128}
                        />
                      </FormField>

                      <div>
                        <Button type="submit" variant="primary" disabled={busy}>
                          {text('Lưu mật khẩu', 'Save password')}
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>

                <Card kind="panel">
                  <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>{text('Phiên đăng nhập', 'Active sessions')}</CardTitle>
                      <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                        {text(
                          'Theo dõi và thu hồi các thiết bị đang giữ phiên đăng nhập.',
                          'Monitor and revoke active sign-in sessions.',
                        )}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      icon="refresh"
                      disabled={busy}
                      onClick={() => void run(loadAccount)}
                    >
                      {text('Tải lại phiên', 'Reload sessions')}
                    </Button>
                  </CardHeader>
                  <CardContent className="flex flex-col divide-y divide-[var(--color-border)]">
                    {sessions.length === 0 ? (
                      <p className="m-0 py-3 text-[14px] text-[var(--color-text-secondary)]">
                        {text('Không có phiên đăng nhập nào khác.', 'No active sessions listed.')}
                      </p>
                    ) : (
                      sessions.map(session => {
                        const sid = String(session.session_id ?? session.id);
                        const createdFmt = session.created_at
                          ? new Date(String(session.created_at)).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')
                          : '';
                        return (
                          <div key={sid} className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div className="flex flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[14px] font-semibold text-[var(--color-heading)]">
                                  {text('Phiên thiết bị', 'Device session')}
                                </span>
                                <ShortId value={sid} />
                              </div>
                              {createdFmt && (
                                <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                                  {createdFmt}
                                </span>
                              )}
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              className="text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                              onClick={() =>
                                void run(async () => {
                                  await travel.mutate(
                                    'identity',
                                    `/me/sessions/${encodeURIComponent(sid)}`,
                                    undefined,
                                    'DELETE',
                                  );
                                  await loadAccount();
                                })
                              }
                            >
                              {text('Thu hồi phiên', 'Revoke session')}
                            </Button>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Preferences & Privacy Tab */}
            <TabsContent value="preferences">
              <div className="flex flex-col gap-6">
                <Card kind="panel">
                  <CardHeader>
                    <CardTitle>{text('Sở thích du lịch', 'Travel preferences')}</CardTitle>
                    <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                      {text(
                        'Cá nhân hóa gợi ý điểm đến, phong cách và ngân sách của bạn.',
                        'Tailor destination recommendations, travel style, and budget.',
                      )}
                    </p>
                  </CardHeader>
                  <CardContent>
                    {preferences ? (
                      <form
                        key={String(preferences.version)}
                        className="flex flex-col gap-6"
                        onSubmit={e => {
                          e.preventDefault();
                          if (busy || isLoading) return;
                          void run(async () => {
                            const saved = await travel.mutate<Resource>(
                              'identity',
                              '/me/preferences',
                              {
                                category_ids: prefCategoryIds,
                                travel_style_ids: prefStyleIds,
                                food_preference_ids: prefFoodIds,
                                budget_min: prefBudgetMin.trim() === '' ? null : Number(prefBudgetMin),
                                budget_max: prefBudgetMax.trim() === '' ? null : Number(prefBudgetMax),
                                budget_level: prefBudgetLevel,
                                currency: 'VND',
                                personalization_enabled: prefPersonalization,
                                consent_version: Number(preferences.consent_version),
                              },
                              'PUT',
                              Number(preferences.version),
                            );
                            syncPreferencesState(saved);
                            showToast(text('Đã lưu sở thích.', 'Preferences saved.'), 'success');
                          });
                        }}
                      >
                        {/* Categories */}
                        <fieldset className="flex flex-col gap-2.5 border-0 p-0 m-0">
                          <legend className="text-[14px] font-semibold text-[var(--color-heading)]">
                            {text('Danh mục yêu thích', 'Favorite categories')}
                          </legend>
                          <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                            {text('Chọn các chủ đề bạn thích khám phá.', 'Select categories you enjoy exploring.')}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {categories.map(category => {
                              const cid = String(category.category_id ?? category.id);
                              const checked = prefCategoryIds.includes(cid);
                              return (
                                <label
                                  key={cid}
                                  className={cn(
                                    'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-[14px] transition-colors',
                                    checked
                                      ? 'border-[var(--selection-border)] bg-[var(--selection-bg)] text-[var(--selection-fg)] font-semibold'
                                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]',
                                  )}
                                >
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={val =>
                                      setPrefCategoryIds(prev => toggleInList(prev, cid, val === true))
                                    }
                                  />
                                  <span>{String(category.name)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>

                        {/* Travel styles & Food preferences */}
                        {(['TRAVEL_STYLE', 'FOOD_PREFERENCE'] as const).map(kind => {
                          const isStyle = kind === 'TRAVEL_STYLE';
                          const selectedIds = isStyle ? prefStyleIds : prefFoodIds;
                          const setSelectedIds = isStyle ? setPrefStyleIds : setPrefFoodIds;
                          const title = isStyle
                            ? text('Phong cách du lịch', 'Travel style')
                            : text('Sở thích ẩm thực', 'Food preferences');
                          const hint = isStyle
                            ? text('Nhịp độ và trải nghiệm ưu tiên.', 'Preferred pace and experience.')
                            : text('Khẩu vị và món ăn mong muốn.', 'Culinary preferences.');
                          return (
                            <fieldset key={kind} className="flex flex-col gap-2.5 border-0 p-0 m-0">
                              <legend className="text-[14px] font-semibold text-[var(--color-heading)]">{title}</legend>
                              <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">{hint}</p>
                              <div className="flex flex-wrap gap-2">
                                {options
                                  .filter(opt => opt.type === kind || opt.kind === kind)
                                  .map(opt => {
                                    const oid = String(opt.option_id ?? opt.id);
                                    const checked = selectedIds.includes(oid);
                                    return (
                                      <label
                                        key={oid}
                                        className={cn(
                                          'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-[14px] transition-colors',
                                          checked
                                            ? 'border-[var(--selection-border)] bg-[var(--selection-bg)] text-[var(--selection-fg)] font-semibold'
                                            : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]',
                                        )}
                                      >
                                        <Checkbox
                                          checked={checked}
                                          onCheckedChange={val =>
                                            setSelectedIds(prev => toggleInList(prev, oid, val === true))
                                          }
                                        />
                                        <span>{String(opt.name ?? opt.label)}</span>
                                      </label>
                                    );
                                  })}
                              </div>
                            </fieldset>
                          );
                        })}

                        {/* Budget */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <FormField id="budget-min" label={text('Ngân sách tối thiểu (VND)', 'Minimum budget (VND)')}>
                            <Input
                              id="budget-min"
                              name="budget_min"
                              type="number"
                              min="0"
                              value={prefBudgetMin}
                              onChange={e => setPrefBudgetMin(e.target.value)}
                            />
                          </FormField>
                          <FormField id="budget-max" label={text('Ngân sách tối đa (VND)', 'Maximum budget (VND)')}>
                            <Input
                              id="budget-max"
                              name="budget_max"
                              type="number"
                              min="0"
                              value={prefBudgetMax}
                              onChange={e => setPrefBudgetMax(e.target.value)}
                            />
                          </FormField>
                          <FormField id="budget-level" label={text('Mức ngân sách', 'Budget level')}>
                            <Select value={prefBudgetLevel} onValueChange={setPrefBudgetLevel}>
                              <SelectTrigger id="budget-level" aria-label={text('Mức ngân sách', 'Budget level')}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="LOW">{text('Thấp', 'Low')}</SelectItem>
                                <SelectItem value="MID">{text('Trung bình', 'Medium')}</SelectItem>
                                <SelectItem value="HIGH">{text('Cao', 'High')}</SelectItem>
                                <SelectItem value="CUSTOM">
                                  {text('Tùy chỉnh (giữ khoảng đã lưu)', 'Custom (keep saved range)')}
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </FormField>
                        </div>

                        {/* Personalization Switch */}
                        <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-col gap-0.5">
                            <label
                              htmlFor="personalization-switch"
                              className="text-[14px] font-semibold text-[var(--color-heading)]"
                            >
                              {text('Cá nhân hóa', 'Personalization')}
                            </label>
                            <span className="text-[13px] text-[var(--color-text-secondary)]">
                              {text(
                                'Đồng ý dùng dữ liệu để cá nhân hóa theo chính sách hiện tại',
                                'Consent to use your data to personalize recommendations under current policy.',
                              )}
                            </span>
                          </div>
                          <Switch
                            id="personalization-switch"
                            checked={prefPersonalization}
                            onCheckedChange={setPrefPersonalization}
                          />
                        </div>

                        <div>
                          <Button type="submit" variant="primary" disabled={busy}>
                            {text('Lưu sở thích', 'Save preferences')}
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <p role="status" className="m-0 text-[14px] text-[var(--color-text-secondary)]">
                        {text('Đang tải sở thích du lịch…', 'Loading preferences…')}
                      </p>
                    )}
                  </CardContent>
                </Card>

                {/* Privacy / Account Deletion */}
                <Card kind="panel" className="border-[var(--status-error-fg)]/40">
                  <CardHeader>
                    <CardTitle className="text-[var(--status-error-fg)]">
                      {text('Yêu cầu xóa dữ liệu cá nhân', 'Personal data deletion request')}
                    </CardTitle>
                    <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                      {text(
                        'Yêu cầu xóa dữ liệu được xử lý bất đồng bộ trên các service. Thao tác này có thể không khôi phục được.',
                        'Deletion requests are processed asynchronously across services and may be irreversible.',
                      )}
                    </p>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] text-[var(--color-text-primary)]">
                      <Checkbox
                        checked={deleteConfirmedCheck}
                        onCheckedChange={v => setDeleteConfirmedCheck(v === true)}
                      />
                      <span>
                        {text(
                          'Tôi xác nhận yêu cầu xóa dữ liệu của mình',
                          'I confirm that I want to delete my personal data',
                        )}
                      </span>
                    </label>
                    <div>
                      <Button
                        type="button"
                        variant="danger"
                        disabled={busy || !deleteConfirmedCheck}
                        onClick={() => setDeleteDialogOpen(true)}
                      >
                        {text('Gửi yêu cầu xóa dữ liệu', 'Submit data deletion request')}
                      </Button>
                    </div>

                    {deletion && (
                      <p
                        role="status"
                        className="m-0 flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-[14px]"
                      >
                        <span>{text('Yêu cầu', 'Request')}</span>
                        <ShortId value={deletion.request_id} /> ·{' '}
                        <span>{localizeModerationStatus(deletion.status, text)}</span>
                      </p>
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>

          <ConfirmDialog
            open={deleteDialogOpen}
            onOpenChange={setDeleteDialogOpen}
            title={text('Xác nhận gửi yêu cầu xóa dữ liệu?', 'Confirm data deletion request?')}
            description={text(
              'Hồ sơ, sở thích và dữ liệu cá nhân liên quan sẽ được đưa vào hàng đợi xóa bất đồng bộ. Bạn có thể không khôi phục được sau khi xử lý.',
              'Your profile, preferences, and related personal data will be queued for asynchronous deletion. This action may not be reversible.',
            )}
            confirmLabel={text('Xác nhận xóa', 'Confirm deletion')}
            cancelLabel={text('Hủy', 'Cancel')}
            destructive
            loading={busy}
            onConfirm={() => {
              setDeleteDialogOpen(false);
              void run(async () => {
                setDeletion(await travel.mutate('identity', '/me/deletion-requests', { policy_version: 1 }));
                setDeleteConfirmedCheck(false);
              });
            }}
          />
        </div>
      )}
    </div>
  );
}
