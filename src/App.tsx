import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MenuView } from './components/MenuView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { VendorView } from './components/VendorView';
import {
  ADMIN_EMAIL,
  ADMIN_NAME,
  INITIAL_CART,
  INITIAL_LICENSE,
  INITIAL_PAUSED_IDS,
  formatBRL,
  isValidDateTimeBR,
  parseDateTimeBR,
  type DeliveryMode,
  type LicenseState,
  type Order,
  type PaymentMethod,
  type StaffRoleEntry,
  type UserRole,
} from './data/menuData';
import { getBrowserSupabaseClient } from './supabaseClient';

type ActiveScreen = 'menu' | 'vendor' | 'split';

const CART_STORAGE_KEY = 'raquel_hamburgueria_cart_v2';
const LEGACY_CART_STORAGE_KEY = 'raquel_hamburgueria_cart_v1';
const SOUND_STORAGE_KEY = 'raquel_hamburgueria_sound_v1';
const ACTIVE_SCREEN_STORAGE_KEY = 'raquel_hamburgueria_screen_v1';

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function loadSavedScreen(): ActiveScreen {
  try {
    const raw = localStorage.getItem(ACTIVE_SCREEN_STORAGE_KEY);
    if (raw === 'menu' || raw === 'vendor' || raw === 'split') {
      return raw;
    }
  } catch {
    // Ignore storage read issues
  }
  return 'vendor';
}

function saveActiveScreen(screen: ActiveScreen | null): void {
  try {
    if (screen) {
      localStorage.setItem(ACTIVE_SCREEN_STORAGE_KEY, screen);
    } else {
      localStorage.removeItem(ACTIVE_SCREEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write issues
  }
}

function loadInitialCart(): Record<string, number> {
  try {
    localStorage.removeItem(LEGACY_CART_STORAGE_KEY);
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, number>;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read issues
  }
  return INITIAL_CART;
}

function loadInitialSound(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === '0') return false;
  } catch {
    // Ignore storage read issues
  }
  return true;
}

function playNewOrderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.3);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 800);
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

export default function App() {
  const [screen, setScreen] = useState<ActiveScreen>('menu');
  const [isDark, setIsDark] = useState(true);
  const [cart, setCart] = useState<Record<string, number>>(loadInitialCart);

  // Server-backed session state: token kept strictly in memory alongside server HttpOnly cookie
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRole>('cliente');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const [supabasePublicConfig, setSupabasePublicConfig] = useState<{
    url: string;
    publishableKey: string;
  } | null>(null);
  const [supabaseConfigured, setSupabaseConfigured] = useState(true);
  const [vendorPasswordConfigured, setVendorPasswordConfigured] = useState(true);
  const [adminVendorPasswordSet, setAdminVendorPasswordSet] = useState(false);
  const [licenseKeyInDb, setLicenseKeyInDb] = useState(false);
  const [envLicenseKeyConfigured, setEnvLicenseKeyConfigured] = useState(false);
  const [adminPasswordConfigured, setAdminPasswordConfigured] = useState(false);
  const [supabaseNeedsSchema, setSupabaseNeedsSchema] = useState(false);

  // Public store state (synced from /api/store/public -> Supabase)
  const [storeOpen, setStoreOpen] = useState(true);
  const [pausedIds, setPausedIds] = useState<string[]>(INITIAL_PAUSED_IDS);
  const [isLocked, setIsLocked] = useState(INITIAL_LICENSE.isLocked);
  const [expiryDate, setExpiryDate] = useState(INITIAL_LICENSE.expiryDate);
  const [licenseKeyConfigured, setLicenseKeyConfigured] = useState(false);

  // Staff-only state (synced from /api/* -> Supabase)
  const [currentKey, setCurrentKey] = useState(INITIAL_LICENSE.currentKey);
  const [ordersTodayBase, setOrdersTodayBase] = useState(0);
  const [revenueTodayBase, setRevenueTodayBase] = useState(0);
  const [orders, setOrders] = useState<Order[]>([]);
  const [staffRoles, setStaffRoles] = useState<StaffRoleEntry[]>([]);

  const [vendorTabRequest, setVendorTabRequest] = useState<'orders' | 'menu' | 'team'>('orders');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(loadInitialSound);
  const [latestIncomingOrder, setLatestIncomingOrder] = useState<Order | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  const hasLoadedInitialOrdersRef = useRef(false);
  const seenOrderCodesRef = useRef<Set<string>>(new Set());
  const authTokenRef = useRef<string | null>(authToken);

  const isStaff = userRole === 'vendedor' || userRole === 'administrador';
  const isStaffRef = useRef(isStaff);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    isStaffRef.current = isStaff;
  }, [isStaff]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage write issues
    }
  }, [cart]);

  useEffect(() => {
    if (!isStaff && screen !== 'menu') {
      setScreen('menu');
    } else if (isStaff) {
      saveActiveScreen(screen);
    }
  }, [isStaff, screen]);

  useEffect(() => {
    if (userRole !== 'administrador' && vendorTabRequest === 'team') {
      setVendorTabRequest('orders');
    }
  }, [userRole, vendorTabRequest]);

  const apiFetch = useCallback(
    async <T,>(url: string, init: RequestInit = {}, overrideToken?: string | null): Promise<T> => {
      const headers = new Headers(init.headers);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      headers.set('X-Requested-With', 'XMLHttpRequest');
      const tokenToUse = overrideToken !== undefined ? overrideToken : authTokenRef.current;
      if (tokenToUse) {
        headers.set('Authorization', `Bearer ${tokenToUse}`);
      }
      const res = await fetch(url, {
        ...init,
        headers,
        credentials: 'same-origin',
      });
      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const payload = isJson ? ((await res.json().catch(() => ({}))) as T & { error?: string }) : ({} as T & { error?: string });
      if (!res.ok) {
        throw new ApiError(payload.error || 'Erro ao comunicar com o servidor.', res.status);
      }
      if (!isJson) {
        throw new ApiError('Resposta inesperada do servidor.', res.status);
      }
      return payload;
    },
    [],
  );

  const applyStaffSession = useCallback(
    (
      token: string | null,
      role: 'vendedor' | 'administrador',
      displayLabel: string,
      targetScreen: ActiveScreen = 'vendor',
      preferredVendorTab?: 'orders' | 'menu' | 'team',
    ) => {
      authTokenRef.current = token;
      isStaffRef.current = true;
      setAuthToken(token);
      setUserRole(role);
      setUserEmail(displayLabel);
      saveActiveScreen(targetScreen);
      setVendorTabRequest(
        role === 'administrador' ? preferredVendorTab || 'team' : 'orders',
      );
      setScreen(targetScreen);
    },
    [],
  );

  const clearStaffSession = useCallback(() => {
    authTokenRef.current = null;
    isStaffRef.current = false;
    setAuthToken(null);
    setUserRole('cliente');
    setUserEmail(null);
    setVendorTabRequest('orders');
    setScreen('menu');
    saveActiveScreen(null);
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiFetch<{
        supabaseConfigured: boolean;
        supabaseTablesReady: boolean;
        supabaseUrl?: string;
        supabasePublishableKey?: string;
        vendorPasswordConfigured: boolean;
        adminVendorPasswordSet: boolean;
        licenseKeyInDb?: boolean;
        envLicenseKeyConfigured?: boolean;
        adminPasswordConfigured?: boolean;
      }>('/api/auth/status', {}, null);
      setSupabaseConfigured(Boolean(status.supabaseConfigured));
      setVendorPasswordConfigured(Boolean(status.vendorPasswordConfigured));
      setAdminVendorPasswordSet(Boolean(status.adminVendorPasswordSet));
      setLicenseKeyInDb(Boolean(status.licenseKeyInDb));
      setEnvLicenseKeyConfigured(Boolean(status.envLicenseKeyConfigured));
      setAdminPasswordConfigured(Boolean(status.adminPasswordConfigured));
      setSupabaseNeedsSchema(Boolean(status.supabaseConfigured && !status.supabaseTablesReady));
      if (status.supabaseUrl && status.supabasePublishableKey) {
        const nextUrl = status.supabaseUrl;
        const nextKey = status.supabasePublishableKey;
        setSupabasePublicConfig((prev) =>
          prev && prev.url === nextUrl && prev.publishableKey === nextKey
            ? prev
            : { url: nextUrl, publishableKey: nextKey },
        );
      }
    } catch {
      // Keep defaults on transient load failure
    }
  }, [apiFetch]);

  const supabaseClient = useMemo(() => {
    if (!supabasePublicConfig) return null;
    return getBrowserSupabaseClient(
      supabasePublicConfig.url,
      supabasePublicConfig.publishableKey,
    );
  }, [supabasePublicConfig]);

  const refreshPublicStore = useCallback(async () => {
    try {
      const pub = await apiFetch<{
        storeOpen: boolean;
        isLocked: boolean;
        expiryDate: string;
        pausedIds: string[];
        licenseKeyConfigured?: boolean;
      }>('/api/store/public', {}, null);
      setStoreOpen(pub.storeOpen);
      setIsLocked(pub.isLocked);
      setExpiryDate(pub.expiryDate);
      setLicenseKeyConfigured(Boolean(pub.licenseKeyConfigured));
      setPausedIds(Array.isArray(pub.pausedIds) ? pub.pausedIds : []);
    } catch {
      // Ignore transient poll errors
    }
  }, [apiFetch]);

  // Initial load & polling for public store and auth configuration status
  useEffect(() => {
    void refreshAuthStatus();
    void refreshPublicStore();
    const timer = window.setInterval(() => {
      void refreshAuthStatus();
      void refreshPublicStore();
    }, 5000);
    const onFocus = () => {
      void refreshAuthStatus();
      void refreshPublicStore();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshAuthStatus, refreshPublicStore]);

  // Restore persisted Vendor/Admin session once on startup via HttpOnly cookie
  useEffect(() => {
    let cancelled = false;
    void apiFetch<{
      authenticated: boolean;
      role?: 'vendedor' | 'administrador';
      name?: string;
      identifier?: string;
    }>('/api/auth/session', {}, null)
      .then((data) => {
        if (cancelled || !data.authenticated || !data.role) return;
        const savedScreen = loadSavedScreen();
        const label =
          data.role === 'administrador'
            ? data.identifier || ADMIN_EMAIL
            : data.name || 'Vendedora Raquel';
        applyStaffSession(
          null,
          data.role,
          label,
          savedScreen,
          data.role === 'administrador' ? 'team' : 'orders',
        );
      })
      .catch(() => {
        // Ignore transient network errors on initial session check
      });

    return () => {
      cancelled = true;
    };
  }, [apiFetch, applyStaffSession]);

  // Restore Supabase Auth Admin/Staff session on page load or recovery callback
  useEffect(() => {
    if (!supabaseClient) return;

    const exchangeSession = async (accessToken: string | undefined) => {
      if (!accessToken || isStaffRef.current) return;
      try {
        const data = await apiFetch<{
          token: string;
          role: 'vendedor' | 'administrador';
          email: string;
        }>(
          '/api/auth/admin-supabase',
          {
            method: 'POST',
            body: JSON.stringify({ accessToken }),
          },
          null,
        );
        applyStaffSession(
          data.token,
          data.role,
          data.email,
          loadSavedScreen(),
          data.role === 'administrador' ? 'team' : 'orders',
        );
      } catch {
        // Non-staff or unverified session stays as cliente
      }
    };

    void supabaseClient.auth.getSession().then(({ data }) => {
      void exchangeSession(data.session?.access_token);
    });

    const {
      data: { subscription },
    } = supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void exchangeSession(session?.access_token);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [apiFetch, applyStaffSession, supabaseClient]);

  const processIncomingOrders = useCallback((list: Order[]) => {
    const safeList = Array.isArray(list) ? list : [];
    setOrders(safeList);

    if (!hasLoadedInitialOrdersRef.current) {
      for (const item of safeList) {
        seenOrderCodesRef.current.add(item.id);
      }
      hasLoadedInitialOrdersRef.current = true;
      return;
    }

    const newlyAdded = safeList.filter((item) => !seenOrderCodesRef.current.has(item.id));
    for (const item of safeList) {
      seenOrderCodesRef.current.add(item.id);
    }

    if (newlyAdded.length > 0) {
      const newest = newlyAdded[0];
      if (newest.status === 'Novo') {
        setLatestIncomingOrder(newest);
        if (soundEnabledRef.current) {
          playNewOrderChime();
        }
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(`Novo pedido ${newest.id} • Raquel Hamburgueria`, {
              body: `${newest.customerName} (${newest.customerPhone}) — ${newest.itemsSummary}`,
            });
          } catch {
            // Ignore embedded notification restrictions
          }
        }
      }
    }
  }, []);

  const refreshStaffData = useCallback(async () => {
    if (!isStaff) return;
    try {
      const [priv, ordersRes] = await Promise.all([
        apiFetch<{
          currentKey: string;
          ordersTodayBase: number;
          revenueTodayBase: number;
        }>('/api/store/private'),
        apiFetch<{ orders: Order[] }>('/api/orders'),
      ]);
      setCurrentKey(priv.currentKey || INITIAL_LICENSE.currentKey);
      setOrdersTodayBase(Number(priv.ordersTodayBase) || 0);
      setRevenueTodayBase(Number(priv.revenueTodayBase) || 0);
      if (Array.isArray(ordersRes?.orders)) {
        processIncomingOrders(ordersRes.orders);
      }

      if (userRole === 'administrador') {
        const rolesRes = await apiFetch<{ staffRoles: StaffRoleEntry[] }>('/api/staff-roles');
        setStaffRoles(Array.isArray(rolesRes?.staffRoles) ? rolesRes.staffRoles : []);
      }
    } catch (error) {
      if (
        (error instanceof ApiError && (error.status === 401 || error.status === 403)) ||
        (error instanceof Error && error.message.includes('Sessão expirada'))
      ) {
        clearStaffSession();
      }
    }
  }, [apiFetch, clearStaffSession, isStaff, processIncomingOrders, userRole]);

  // Poll staff orders & store private info when logged into Painel do Vendedor / Admin
  useEffect(() => {
    if (!isStaff) {
      setOrders([]);
      setStaffRoles([]);
      setLatestIncomingOrder(null);
      hasLoadedInitialOrdersRef.current = false;
      seenOrderCodesRef.current.clear();
      return;
    }

    void refreshStaffData();
    const timer = window.setInterval(() => {
      void refreshStaffData();
    }, 3000);

    return () => {
      window.clearInterval(timer);
    };
  }, [isStaff, authToken, refreshStaffData]);

  const isExpiredByTime = useMemo(() => {
    const parsed = parseDateTimeBR(expiryDate);
    return parsed ? Date.now() > parsed.getTime() : false;
  }, [expiryDate]);

  const license: LicenseState = useMemo(
    () => ({
      isLocked: isLocked || isExpiredByTime,
      expiryDate,
      currentKey,
      keyConfigured: licenseKeyConfigured,
    }),
    [isLocked, isExpiredByTime, expiryDate, currentKey, licenseKeyConfigured],
  );

  const ordersToday = ordersTodayBase + orders.length;
  const revenueToday = useMemo(
    () => revenueTodayBase + orders.reduce((acc, o) => acc + o.total, 0),
    [revenueTodayBase, orders],
  );

  const translateSupabaseAuthError = (message: string): string => {
    const lower = message.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'E-mail ou senha incorretos.';
    }
    if (lower.includes('email not confirmed')) {
      return 'E-mail ainda não confirmado. Verifique o link enviado para sua caixa de entrada.';
    }
    if (lower.includes('user already registered')) {
      return 'Este e-mail já possui conta no Supabase. Use "Entrar" ou recupere a senha.';
    }
    if (lower.includes('password should be at least')) {
      return 'A senha deve ter pelo menos 6 caracteres.';
    }
    if (lower.includes('invalid format') || lower.includes('unable to validate email')) {
      return 'Informe um endereço de e-mail válido.';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
    }
    return message || 'Não foi possível concluir o acesso pelo Supabase.';
  };

  const exchangeSupabaseAccessToken = async (accessToken: string): Promise<boolean> => {
    const data = await apiFetch<{
      token: string;
      role: 'vendedor' | 'administrador';
      email: string;
    }>(
      '/api/auth/admin-supabase',
      {
        method: 'POST',
        body: JSON.stringify({ accessToken }),
      },
      null,
    );
    applyStaffSession(data.token, data.role, data.email, 'vendor');
    return true;
  };

  const handleSignInAdmin = async (email: string, password: string): Promise<boolean> => {
    setAuthError('');
    setAdminNotice('');
    setAuthLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        role: 'vendedor' | 'administrador';
        email: string;
      }>(
        '/api/auth/admin-supabase-login',
        {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim().toLowerCase(),
            password,
          }),
        },
        null,
      );
      applyStaffSession(data.token, data.role, data.email, 'vendor');
      return true;
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Não foi possível concluir o login do administrador.',
      );
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignUpAdmin = async (email: string, password: string): Promise<boolean> => {
    setAuthError('');
    setAdminNotice('');
    setAuthLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const data = await apiFetch<{
        token?: string;
        role?: 'vendedor' | 'administrador';
        email?: string;
        needsConfirmation?: boolean;
        message?: string;
      }>(
        '/api/auth/admin-supabase-signup',
        {
          method: 'POST',
          body: JSON.stringify({
            email: cleanEmail,
            password,
            redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          }),
        },
        null,
      );

      if (data.token && data.role && data.email) {
        applyStaffSession(data.token, data.role, data.email, 'vendor');
        return true;
      }

      setAdminNotice(
        data.message ||
          `Conta criada no Supabase! Enviamos um link de confirmação para ${cleanEmail}. Confirme na sua caixa de entrada e depois faça login.`,
      );
      return false;
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar a conta no Supabase.',
      );
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetAdminPassword = async (email: string): Promise<void> => {
    setAuthError('');
    setAdminNotice('');
    setAuthLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const data = await apiFetch<{ ok?: boolean; message?: string }>(
        '/api/auth/admin-supabase-reset',
        {
          method: 'POST',
          body: JSON.stringify({
            email: cleanEmail,
            redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          }),
        },
        null,
      );
      setAdminNotice(
        data.message ||
          `Enviamos um link de redefinição de senha para ${cleanEmail}. Verifique sua caixa de entrada.`,
      );
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Não foi possível enviar o e-mail de redefinição.',
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCompletePasswordRecovery = async (newPassword: string): Promise<boolean> => {
    setAuthError('');
    setAdminNotice('');
    if (!supabaseClient) {
      setAuthError('Conexão Supabase Auth ainda não disponível.');
      return false;
    }
    setAuthLoading(true);
    try {
      const { error } = await supabaseClient.auth.updateUser({ password: newPassword });
      if (error) {
        setAuthError(translateSupabaseAuthError(error.message));
        return false;
      }
      setPasswordRecoveryMode(false);
      const { data } = await supabaseClient.auth.getSession();
      if (data.session?.access_token) {
        return await exchangeSupabaseAccessToken(data.session.access_token);
      }
      setAdminNotice('Senha atualizada com sucesso! Agora você já pode entrar.');
      return false;
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Não foi possível atualizar a senha.',
      );
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignInAdminPassword = async (password: string): Promise<boolean> => {
    setAuthError('');
    setAdminNotice('');
    setAuthLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        role: 'administrador';
        email: string;
      }>(
        '/api/auth/admin-login',
        {
          method: 'POST',
          body: JSON.stringify({ password }),
        },
        null,
      );
      applyStaffSession(data.token, 'administrador', data.email, 'vendor', 'team');
      return true;
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Senha do Administrador incorreta.',
      );
      void refreshAuthStatus();
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleBootstrapAdminPassword = async (password: string): Promise<boolean> => {
    setAuthError('');
    setAdminNotice('');
    setAuthLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        role: 'administrador';
        email: string;
      }>(
        '/api/auth/admin-bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({ password }),
        },
        null,
      );
      setAdminPasswordConfigured(true);
      applyStaffSession(data.token, 'administrador', data.email, 'vendor', 'team');
      return true;
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar a senha inicial do Administrador.',
      );
      void refreshAuthStatus();
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignInVendor = async (password: string): Promise<boolean> => {
    setAuthError('');
    setAdminNotice('');
    setAuthLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        role: 'vendedor';
        name: string;
      }>(
        '/api/auth/vendor-login',
        {
          method: 'POST',
          body: JSON.stringify({ password }),
        },
        null,
      );
      applyStaffSession(
        data.token,
        'vendedor',
        data.name || 'Vendedora Raquel',
        'vendor',
        'orders',
      );
      void refreshPublicStore();
      return true;
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Senha incorreta. Tente novamente.',
      );
      void refreshAuthStatus();
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    clearStaffSession();
    setAdminNotice('');
    setPasswordRecoveryMode(false);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' }, null);
    } catch {
      // Ignore logout network error
    }
    try {
      if (supabaseClient) {
        await supabaseClient.auth.signOut();
      }
    } catch {
      // Ignore Supabase sign-out errors
    }
  };

  const handleUpdateQty = (id: string, delta: number) => {
    setCart((prev) => {
      if (delta > 0 && pausedIds.includes(id)) return prev;
      const nextCart = { ...prev };
      const nextQty = (nextCart[id] || 0) + delta;
      if (nextQty <= 0) {
        delete nextCart[id];
      } else {
        nextCart[id] = nextQty;
      }
      return nextCart;
    });
  };

  const handleToggleStore = async () => {
    if (!isStaff) return;
    const pub = await apiFetch<{
      storeOpen: boolean;
      isLocked: boolean;
      expiryDate: string;
      pausedIds: string[];
    }>('/api/store/public', {
      method: 'PATCH',
      body: JSON.stringify({ storeOpen: !storeOpen }),
    });
    setStoreOpen(Boolean(pub.storeOpen));
    setIsLocked(Boolean(pub.isLocked));
    if (pub.expiryDate) setExpiryDate(pub.expiryDate);
    setPausedIds(Array.isArray(pub.pausedIds) ? pub.pausedIds : []);
  };

  const handleToggleLockSim = async () => {
    if (userRole !== 'administrador') return;
    const pub = await apiFetch<{
      storeOpen: boolean;
      isLocked: boolean;
      expiryDate: string;
      pausedIds: string[];
    }>('/api/store/public', {
      method: 'PATCH',
      body: JSON.stringify({ isLocked: !isLocked }),
    });
    setStoreOpen(Boolean(pub.storeOpen));
    setIsLocked(Boolean(pub.isLocked));
    if (pub.expiryDate) setExpiryDate(pub.expiryDate);
    setPausedIds(Array.isArray(pub.pausedIds) ? pub.pausedIds : []);
  };

  const handleSaveAdminLicense = async (newKey: string, newExpiry: string) => {
    if (userRole !== 'administrador') return;
    const sanitizedKey = newKey.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
    const trimmedExpiry = newExpiry.trim();
    if (sanitizedKey.length < 4 || !isValidDateTimeBR(trimmedExpiry)) {
      throw new Error('Informe uma senha válida (mínimo 4 caracteres) e data/hora de vencimento no formato DD/MM/AAAA HH:mm.');
    }

    const data = await apiFetch<{
      public: {
        storeOpen: boolean;
        isLocked: boolean;
        expiryDate: string;
        pausedIds: string[];
        licenseKeyConfigured?: boolean;
      };
      private: { currentKey: string };
    }>('/api/store/license', {
      method: 'PUT',
      body: JSON.stringify({ currentKey: sanitizedKey, expiryDate: trimmedExpiry }),
    });
    setIsLocked(Boolean(data.public?.isLocked));
    if (data.public?.expiryDate) setExpiryDate(data.public.expiryDate);
    if (data.private?.currentKey !== undefined) setCurrentKey(data.private.currentKey);
    setLicenseKeyConfigured(Boolean(data.public?.licenseKeyConfigured ?? data.private?.currentKey));
    setLicenseKeyInDb(true);
    setAdminVendorPasswordSet(true);
  };

  const handleClearLicenseKeyOverride = async () => {
    if (userRole !== 'administrador') return;
    const data = await apiFetch<{
      public: {
        storeOpen: boolean;
        isLocked: boolean;
        expiryDate: string;
        pausedIds: string[];
        licenseKeyConfigured?: boolean;
      };
      private: { currentKey: string };
    }>('/api/store/license-key', {
      method: 'DELETE',
    });
    setIsLocked(Boolean(data.public?.isLocked));
    if (data.public?.expiryDate) setExpiryDate(data.public.expiryDate);
    setCurrentKey(data.private?.currentKey || '');
    setLicenseKeyConfigured(Boolean(data.public?.licenseKeyConfigured));
    setLicenseKeyInDb(false);
    setAdminVendorPasswordSet(false);
  };

  const handleUnlockWithKey = async (
    enteredKey: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!isStaff) return { ok: false, error: 'Acesso não autorizado.' };
    try {
      const data = await apiFetch<{
        unlocked: boolean;
        public: { isLocked: boolean; licenseKeyConfigured?: boolean };
      }>('/api/store/unlock', {
        method: 'POST',
        body: JSON.stringify({ key: enteredKey }),
      });
      if (data.unlocked) {
        setIsLocked(Boolean(data.public?.isLocked));
        if (typeof data.public?.licenseKeyConfigured === 'boolean') {
          setLicenseKeyConfigured(data.public.licenseKeyConfigured);
        }
        return { ok: true };
      }
      return { ok: false, error: 'Senha de liberação incorreta.' };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Não foi possível validar a senha de liberação.',
      };
    }
  };

  const handlePlaceOrder = async ({
    customerName,
    customerPhone,
    deliveryMode,
    deliveryAddress,
    deliveryNeighborhood,
    deliveryReference,
    paymentMethod,
    changeFor,
    orderNotes,
  }: {
    customerName: string;
    customerPhone: string;
    deliveryMode: DeliveryMode;
    deliveryAddress: string;
    deliveryNeighborhood: string;
    deliveryReference: string;
    paymentMethod: PaymentMethod;
    changeFor: string;
    orderNotes: string;
  }): Promise<string> => {
    const data = await apiFetch<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        cart,
        customerName,
        customerPhone,
        deliveryMode,
        deliveryAddress,
        deliveryNeighborhood,
        deliveryReference,
        paymentMethod,
        changeFor,
        orderNotes,
      }),
    });
    setCart({});
    if (isStaff) {
      void refreshStaffData();
    }
    return data.order.id;
  };

  const handleResetMetrics = async () => {
    if (userRole !== 'administrador') return;
    const data = await apiFetch<{
      private: { currentKey: string; ordersTodayBase: number; revenueTodayBase: number };
      orders: Order[];
    }>('/api/store/reset-metrics', {
      method: 'POST',
    });
    setOrdersTodayBase(Number(data.private?.ordersTodayBase) || 0);
    setRevenueTodayBase(Number(data.private?.revenueTodayBase) || 0);
    setOrders(Array.isArray(data.orders) ? data.orders : []);
    setLatestIncomingOrder(null);
    seenOrderCodesRef.current.clear();
  };

  const handleAdvanceOrder = async (orderCode: string) => {
    if (!isStaff) return;
    const data = await apiFetch<{ order: Order }>(
      `/api/orders/${encodeURIComponent(orderCode)}/advance`,
      { method: 'PATCH' },
    );
    if (!data?.order) return;
    setOrders((prev) => prev.map((o) => (o.id === data.order.id ? data.order : o)));
  };

  const handleToggleItemAvailability = async (itemId: string) => {
    if (userRole !== 'administrador') return;
    const exists = pausedIds.includes(itemId);
    const nextPaused = exists
      ? pausedIds.filter((id) => id !== itemId)
      : [...pausedIds, itemId];

    const pub = await apiFetch<{ pausedIds: string[] }>('/api/store/public', {
      method: 'PATCH',
      body: JSON.stringify({ pausedIds: nextPaused }),
    });
    setPausedIds(Array.isArray(pub.pausedIds) ? pub.pausedIds : []);
    if (!exists) {
      setCart((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }
  };

  const handleUpdateVendorPassword = async (password: string): Promise<void> => {
    if (userRole !== 'administrador') return;
    await apiFetch('/api/auth/vendor-password', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    setVendorPasswordConfigured(true);
    setAdminVendorPasswordSet(true);
  };

  const handleResetVendorPasswordOverride = async (): Promise<void> => {
    if (userRole !== 'administrador') return;
    const res = await apiFetch<{ ok: boolean; vendorPasswordConfigured: boolean }>(
      '/api/auth/vendor-password',
      { method: 'DELETE' },
    );
    setAdminVendorPasswordSet(false);
    setVendorPasswordConfigured(Boolean(res.vendorPasswordConfigured));
  };

  const handleUpdateAdminPassword = async (password: string): Promise<void> => {
    if (userRole !== 'administrador') return;
    await apiFetch('/api/auth/admin-password', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    setAdminPasswordConfigured(true);
  };

  const handleAddGoogleStaffAccess = async ({
    name,
    email,
    role,
  }: {
    name: string;
    email: string;
    role: 'vendedor' | 'administrador';
  }): Promise<void> => {
    if (userRole !== 'administrador') return;
    const res = await apiFetch<{ staffRoles: StaffRoleEntry[] }>('/api/staff-roles', {
      method: 'POST',
      body: JSON.stringify({ name, email, role }),
    });
    setStaffRoles(Array.isArray(res.staffRoles) ? res.staffRoles : []);
  };

  const handleRemoveStaffRole = async (email: string) => {
    if (userRole !== 'administrador') return;
    const res = await apiFetch<{ staffRoles: StaffRoleEntry[] }>(
      `/api/staff-roles/${encodeURIComponent(email)}`,
      { method: 'DELETE' },
    );
    setStaffRoles(Array.isArray(res.staffRoles) ? res.staffRoles : []);
  };

  const pendingOrdersCount = orders.filter((o) => o.status !== 'Pronto').length;

  useEffect(() => {
    const defaultTitle = 'Raquel Hamburgueria • Cardápio Digital';
    if (isStaff && pendingOrdersCount > 0) {
      document.title = `(${pendingOrdersCount}) Pedido no App • Raquel Hamburgueria`;
    } else {
      document.title = defaultTitle;
    }
    return () => {
      document.title = defaultTitle;
    };
  }, [isStaff, pendingOrdersCount]);

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write issues
      }
      if (next) {
        playNewOrderChime();
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface transition-colors">
      {/* Top Workspace Switcher Bar — Rendered ONLY for Vendedor and Administrador */}
      {isStaff && (
        <nav
          aria-label="Alternar visualização"
          className="w-full bg-light-surface-container-low dark:bg-dark-surface-container-lowest border-b border-light-outline-variant dark:border-dark-outline-variant px-4 py-2"
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <span className="font-display text-title-lg uppercase tracking-tight text-light-on-surface dark:text-dark-on-surface whitespace-nowrap shrink-0 hidden sm:inline">
              Raquel • {userRole === 'administrador' ? `Admin. ${ADMIN_NAME}` : 'Vendedora Raquel'}
            </span>

            <div className="flex items-center gap-1 p-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant mx-auto sm:mx-0 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setScreen('menu')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  screen === 'menu'
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  restaurant_menu
                </span>
                <span>{userRole === 'administrador' ? 'Cardápio Digital' : 'Aplicativo'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setVendorTabRequest('orders');
                  setScreen('vendor');
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  screen === 'vendor' && vendorTabRequest !== 'team'
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  receipt_long
                </span>
                <span>
                  Pedidos{pendingOrdersCount > 0 ? ` (${pendingOrdersCount})` : ''}
                </span>
              </button>

              {userRole === 'administrador' && (
                <button
                  type="button"
                  onClick={() => {
                    setVendorTabRequest('team');
                    setScreen('vendor');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    screen === 'vendor' && vendorTabRequest === 'team'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    admin_panel_settings
                  </span>
                  <span>Admin • {ADMIN_NAME}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setScreen('split')}
                className={`hidden xl:inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  screen === 'split'
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  view_column_2
                </span>
                <span>Lado a Lado</span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {isDark ? 'light_mode' : 'dark_mode'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sair do painel"
                className="inline-flex items-center gap-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  logout
                </span>
                <span className="hidden sm:inline">Sair</span>
              </button>
            </div>
          </div>
        </nav>
      )}

      {/* Live In-App Incoming Order Alert Banner — Rendered ONLY for Vendedor & Administrador */}
      {isStaff && !license.isLocked && latestIncomingOrder && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container border-b border-light-outline-variant dark:border-dark-outline-variant px-4 py-3"
        >
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[22px] shrink-0 mt-0.5" aria-hidden="true">
                notifications_active
              </span>
              <div className="min-w-0 text-body-sm">
                <p className="font-title text-title-md leading-snug">
                  Novo pedido chegou no app: {latestIncomingOrder.id} • {formatBRL(latestIncomingOrder.total)}
                </p>
                <p className="font-body opacity-95 truncate">
                  <strong>{latestIncomingOrder.customerName}</strong> ({latestIncomingOrder.customerPhone}) — {latestIncomingOrder.itemsSummary}
                </p>
                <p className="font-body opacity-90 truncate">
                  {latestIncomingOrder.deliveryMode === 'entrega' ? 'Entrega: ' : 'Retirada: '}
                  {latestIncomingOrder.addressOrNote}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => {
                  setVendorTabRequest('orders');
                  setScreen('vendor');
                  setLatestIncomingOrder(null);
                }}
                className="rounded-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-sm cursor-pointer hover:opacity-90 transition-opacity"
              >
                Ver no Painel
              </button>
              <button
                type="button"
                onClick={() => setLatestIncomingOrder(null)}
                aria-label="Fechar aviso de novo pedido"
                className="rounded-full border border-current/30 px-3 py-1.5 font-label text-label-sm cursor-pointer hover:opacity-80 transition-opacity"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Screen(s) */}
      {(!isStaff || screen === 'menu') && (
        <MenuView
          cart={cart}
          onUpdateQty={handleUpdateQty}
          pausedIds={pausedIds}
          storeOpen={storeOpen}
          license={license}
          onSaveAdminLicense={handleSaveAdminLicense}
          onUnlockWithKey={handleUnlockWithKey}
          onPlaceOrder={handlePlaceOrder}
          userRole={userRole}
          userEmail={userEmail}
          authLoading={authLoading}
          authError={authError}
          adminNotice={adminNotice}
          passwordRecoveryMode={passwordRecoveryMode}
          vendorPasswordConfigured={vendorPasswordConfigured}
          adminPasswordConfigured={adminPasswordConfigured}
          supabaseConfigured={supabaseConfigured}
          onSignInAdmin={handleSignInAdmin}
          onSignInAdminPassword={handleSignInAdminPassword}
          onBootstrapAdminPassword={handleBootstrapAdminPassword}
          onSignUpAdmin={handleSignUpAdmin}
          onResetAdminPassword={handleResetAdminPassword}
          onCompletePasswordRecovery={handleCompletePasswordRecovery}
          onSignInVendor={handleSignInVendor}
          onSignOut={handleSignOut}
          onOpenVendorPanel={(tab = 'orders') => {
            if (isStaff) {
              setVendorTabRequest(tab === 'team' && userRole === 'administrador' ? 'team' : 'orders');
              setScreen('vendor');
            }
          }}
        />
      )}

      {isStaff && screen === 'vendor' && (
        <VendorView
          userRole={userRole}
          userEmail={userEmail}
          requestedTab={vendorTabRequest}
          onTabChange={setVendorTabRequest}
          storeOpen={storeOpen}
          onToggleStore={handleToggleStore}
          license={license}
          onToggleLockSim={handleToggleLockSim}
          onSaveAdminLicense={handleSaveAdminLicense}
          onClearLicenseKeyOverride={handleClearLicenseKeyOverride}
          licenseKeyInDb={licenseKeyInDb}
          envLicenseKeyConfigured={envLicenseKeyConfigured}
          onUnlockWithKey={handleUnlockWithKey}
          ordersToday={ordersToday}
          revenueToday={revenueToday}
          orders={orders}
          onAdvanceOrder={handleAdvanceOrder}
          pausedIds={pausedIds}
          onToggleItemAvailability={handleToggleItemAvailability}
          staffRoles={staffRoles}
          adminVendorPasswordSet={adminVendorPasswordSet}
          onUpdateVendorPassword={handleUpdateVendorPassword}
          onResetVendorPasswordOverride={handleResetVendorPasswordOverride}
          onUpdateAdminPassword={handleUpdateAdminPassword}
          onAddGoogleStaffAccess={handleAddGoogleStaffAccess}
          onRemoveStaffRole={handleRemoveStaffRole}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onResetMetrics={handleResetMetrics}
          supabaseNeedsSchema={supabaseNeedsSchema}
        />
      )}

      {isStaff && screen === 'split' && (
        <div className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            <MenuView
              cart={cart}
              onUpdateQty={handleUpdateQty}
              pausedIds={pausedIds}
              storeOpen={storeOpen}
              license={license}
              onSaveAdminLicense={handleSaveAdminLicense}
              onUnlockWithKey={handleUnlockWithKey}
              onPlaceOrder={handlePlaceOrder}
              userRole={userRole}
              userEmail={userEmail}
              authLoading={authLoading}
              authError={authError}
              adminNotice={adminNotice}
              passwordRecoveryMode={passwordRecoveryMode}
              vendorPasswordConfigured={vendorPasswordConfigured}
              adminPasswordConfigured={adminPasswordConfigured}
              supabaseConfigured={supabaseConfigured}
              onSignInAdmin={handleSignInAdmin}
              onSignInAdminPassword={handleSignInAdminPassword}
              onBootstrapAdminPassword={handleBootstrapAdminPassword}
              onSignUpAdmin={handleSignUpAdmin}
              onResetAdminPassword={handleResetAdminPassword}
              onCompletePasswordRecovery={handleCompletePasswordRecovery}
              onSignInVendor={handleSignInVendor}
              onSignOut={handleSignOut}
              onOpenVendorPanel={(tab = 'orders') => {
                setVendorTabRequest(tab === 'team' && userRole === 'administrador' ? 'team' : 'orders');
                setScreen('vendor');
              }}
              compactWidth
            />
          </div>
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            <VendorView
              userRole={userRole}
              userEmail={userEmail}
              requestedTab={vendorTabRequest}
              onTabChange={setVendorTabRequest}
              storeOpen={storeOpen}
              onToggleStore={handleToggleStore}
              license={license}
              onToggleLockSim={handleToggleLockSim}
              onSaveAdminLicense={handleSaveAdminLicense}
              onClearLicenseKeyOverride={handleClearLicenseKeyOverride}
              licenseKeyInDb={licenseKeyInDb}
              envLicenseKeyConfigured={envLicenseKeyConfigured}
              onUnlockWithKey={handleUnlockWithKey}
              ordersToday={ordersToday}
              revenueToday={revenueToday}
              orders={orders}
              onAdvanceOrder={handleAdvanceOrder}
              pausedIds={pausedIds}
              onToggleItemAvailability={handleToggleItemAvailability}
              staffRoles={staffRoles}
              adminVendorPasswordSet={adminVendorPasswordSet}
              onUpdateVendorPassword={handleUpdateVendorPassword}
              onResetVendorPasswordOverride={handleResetVendorPasswordOverride}
              onUpdateAdminPassword={handleUpdateAdminPassword}
              onAddGoogleStaffAccess={handleAddGoogleStaffAccess}
              onRemoveStaffRole={handleRemoveStaffRole}
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleSound}
              onResetMetrics={handleResetMetrics}
              supabaseNeedsSchema={supabaseNeedsSchema}
              compactWidth
            />
          </div>
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
